import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	fetchPretest,
	isCompletePretest,
	PRETEST_NONE_TTL_MS,
	PRETEST_RETRY_MS,
	PretestCache,
	pretestLinks,
	pretestRefetchDelay,
	PretestWatcher,
	type PretestKey,
	type PretestResult
} from './pretest.js';

const API = 'https://api.test';
const BASE = 'https://win-builder.r-project.org/incoming_pretest/';

/** A fetch that only settles when its signal aborts. */
const hangingFetch = () =>
	vi.fn(
		(_url: string | URL | Request, init?: RequestInit) =>
			new Promise<Response>((_, reject) => {
				init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
			})
	);

describe('fetchPretest', () => {
	afterEach(() => vi.useRealTimers());

	it('returns links on success and encodes the URL', async () => {
		const fetchFn = vi.fn(async () =>
			Response.json({ pretest_dir: 'foo_1.0_20261120_091359', windows: true, debian: false })
		);
		await expect(fetchPretest('foo', '1.0-1', { fetchFn, apiBaseUrl: API })).resolves.toEqual({
			status: 'found',
			links: {
				results: BASE + 'foo_1.0_20261120_091359/',
				windows: BASE + 'foo_1.0_20261120_091359/Windows/00check.log',
				debian: null
			}
		});
		expect(fetchFn).toHaveBeenCalledWith(`${API}/pretest/foo/1.0-1`, expect.anything());

		await fetchPretest('a b', '1/2', { fetchFn, apiBaseUrl: API });
		expect(fetchFn).toHaveBeenLastCalledWith(`${API}/pretest/a%20b/1%2F2`, expect.anything());
	});

	it('treats missing windows/debian flags as false', async () => {
		const fetchFn = vi.fn(async () => Response.json({ pretest_dir: 'd' }));
		await expect(fetchPretest('foo', '1', { fetchFn, apiBaseUrl: API })).resolves.toEqual({
			status: 'found',
			links: { results: BASE + 'd/', windows: null, debian: null }
		});
	});

	it('returns none for a null pretest_dir', async () => {
		const fetchFn = vi.fn(async () =>
			Response.json({ pretest_dir: null, windows: false, debian: false })
		);
		await expect(fetchPretest('foo', '1', { fetchFn, apiBaseUrl: API })).resolves.toEqual({
			status: 'none'
		});
	});

	it('returns unavailable on 404, other errors, bad JSON and network errors', async () => {
		const cases: (typeof fetch)[] = [
			vi.fn(async () => new Response('', { status: 404 })),
			vi.fn(async () => new Response('', { status: 500 })),
			vi.fn(async () => new Response('not json')),
			vi.fn(async () => Response.json({ something: 'else' })),
			vi.fn(async () => Response.json({ pretest_dir: '../x/y' })),
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		];
		for (const fetchFn of cases) {
			await expect(fetchPretest('foo', '1', { fetchFn, apiBaseUrl: API })).resolves.toEqual({
				status: 'unavailable'
			});
		}
	});

	it('returns unavailable after the timeout and cleans up its timer', async () => {
		vi.useFakeTimers();
		const promise = fetchPretest('foo', '1', {
			fetchFn: hangingFetch(),
			apiBaseUrl: API,
			timeoutMs: 60_000
		});
		await vi.advanceTimersByTimeAsync(59_999);
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(1);
		await expect(promise).resolves.toEqual({ status: 'unavailable' });
		expect(vi.getTimerCount()).toBe(0);
	});

	it('aborts with the caller signal (navigation)', async () => {
		const controller = new AbortController();
		const fetchFn = hangingFetch();
		const promise = fetchPretest('foo', '1', {
			fetchFn,
			apiBaseUrl: API,
			signal: controller.signal
		});
		controller.abort();
		await expect(promise).resolves.toEqual({ status: 'unavailable' });
	});
});

describe('pretestLinks', () => {
	it('builds all three links', () => {
		expect(pretestLinks({ pretest_dir: 'p_1_x', windows: true, debian: true })).toEqual({
			results: BASE + 'p_1_x/',
			windows: BASE + 'p_1_x/Windows/00check.log',
			debian: BASE + 'p_1_x/Debian/00check.log'
		});
		expect(pretestLinks({ pretest_dir: null })).toBeNull();
	});
});

const KEY: PretestKey = {
	pkg: 'a',
	version: '1',
	file_time: '2026-11-20T08:13:00Z',
	folder: 'pretest'
};
const key = (over: Partial<PretestKey> = {}): PretestKey => ({ ...KEY, ...over });
const found = (windows: boolean, debian: boolean): PretestResult => ({
	status: 'found',
	links: { results: 'r', windows: windows ? 'w' : null, debian: debian ? 'd' : null }
});

describe('pretestRefetchDelay', () => {
	it('stops for complete results, re-asks for missing/partial ones and retries failures', () => {
		expect(isCompletePretest(found(true, true))).toBe(true);
		expect(pretestRefetchDelay(found(true, true), 0)).toBeNull();
		expect(pretestRefetchDelay(found(true, false), 0)).toBe(PRETEST_NONE_TTL_MS);
		expect(pretestRefetchDelay({ status: 'none' }, 0)).toBe(PRETEST_NONE_TTL_MS);
		expect(pretestRefetchDelay({ status: 'unavailable' }, 1)).toBe(PRETEST_RETRY_MS);
		expect(pretestRefetchDelay({ status: 'unavailable' }, 2)).toBe(PRETEST_NONE_TTL_MS);
	});
});

describe('PretestCache', () => {
	it('keeps complete hits, expires missing/partial ones after the TTL, never stores failures', () => {
		let now = 0;
		const cache = new PretestCache(() => now);
		const complete = found(true, true);
		const partial = found(true, false);
		cache.set(key(), complete);
		cache.set(key({ pkg: 'b' }), { status: 'none' });
		cache.set(key({ pkg: 'c' }), { status: 'unavailable' });
		cache.set(key({ pkg: 'd' }), partial);
		expect(cache.get(key())).toBe(complete);
		expect(cache.get(key({ pkg: 'b' }))).toEqual({ status: 'none' });
		expect(cache.get(key({ pkg: 'c' }))).toBeUndefined();
		expect(cache.get(key({ pkg: 'd' }))).toBe(partial);
		expect(cache.get(key({ version: '2' }))).toBeUndefined();

		now = PRETEST_NONE_TTL_MS + 1;
		expect(cache.get(key())).toBe(complete);
		expect(cache.get(key({ pkg: 'b' }))).toBeUndefined();
		expect(cache.get(key({ pkg: 'd' }))).toBeUndefined();
	});

	it('keys on the submission, so a resubmission of the same version is looked up again', () => {
		const cache = new PretestCache(() => 0);
		cache.set(key(), found(true, true));
		expect(cache.get(key({ file_time: '2026-11-21T09:00:00Z' }))).toBeUndefined();
		expect(cache.get(key({ folder: 'newbies' }))).toBeUndefined();
	});
});

class FakeDocument extends EventTarget {
	hidden = false;
	setHidden(hidden: boolean) {
		this.hidden = hidden;
		this.dispatchEvent(new Event('visibilitychange'));
	}
}

describe('PretestWatcher', () => {
	afterEach(() => vi.useRealTimers());

	function setup(
		results: PretestResult[],
		{ shown = null, cache }: { shown?: PretestResult | null; cache?: PretestCache } = {}
	) {
		vi.useFakeTimers();
		const doc = new FakeDocument();
		const seen: PretestResult[] = [];
		const fetch = vi.fn(async () => results.shift() ?? { status: 'unavailable' as const });
		const watcher = new PretestWatcher(
			KEY,
			(r) => seen.push(r),
			{
				fetch,
				cache: cache ?? new PretestCache(() => Date.now()),
				now: () => Date.now(),
				setTimeout: (fn, ms) => setTimeout(fn, ms),
				clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
				document: doc as unknown as Document
			},
			shown
		);
		return { doc, seen, fetch, watcher };
	}

	it('keeps a result shown before a folder move while re-checking, also if the check fails', async () => {
		const before = found(true, false);
		const { seen, fetch, watcher } = setup([{ status: 'unavailable' }, found(true, true)], {
			shown: before
		});
		watcher.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(seen).toEqual([]); // the failed check did not replace the shown result
		await vi.advanceTimersByTimeAsync(PRETEST_RETRY_MS);
		expect(seen).toEqual([found(true, true)]);
		watcher.stop();
	});

	it('re-checks a cached result when its cache entry expires', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(0);
		const cache = new PretestCache(() => Date.now());
		cache.set(KEY, { status: 'none' });
		vi.setSystemTime(2 * 60_000);
		const { seen, fetch, watcher } = setup([{ status: 'none' }], { cache });
		watcher.start();
		expect(seen).toEqual([{ status: 'none' }]);
		expect(fetch).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(PRETEST_NONE_TTL_MS - 2 * 60_000 - 1);
		expect(fetch).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(fetch).toHaveBeenCalledTimes(1);
		watcher.stop();
	});

	it('retries a failure once after 30 s, then after the TTL, keeping shown results', async () => {
		const { seen, fetch, watcher } = setup([
			{ status: 'unavailable' },
			{ status: 'none' },
			{ status: 'unavailable' },
			found(true, true)
		]);
		watcher.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(seen).toEqual([{ status: 'unavailable' }]);
		await vi.advanceTimersByTimeAsync(PRETEST_RETRY_MS);
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(seen.at(-1)).toEqual({ status: 'none' });
		// "none" is re-asked after the TTL; a failed re-check keeps showing "none".
		await vi.advanceTimersByTimeAsync(PRETEST_NONE_TTL_MS);
		expect(fetch).toHaveBeenCalledTimes(3);
		expect(seen.at(-1)).toEqual({ status: 'none' });
		await vi.advanceTimersByTimeAsync(PRETEST_RETRY_MS);
		expect(fetch).toHaveBeenCalledTimes(4);
		expect(seen.at(-1)).toEqual(found(true, true));
		// Complete: no more requests.
		await vi.advanceTimersByTimeAsync(10 * PRETEST_NONE_TTL_MS);
		expect(fetch).toHaveBeenCalledTimes(4);
		watcher.stop();
	});

	it('pauses while hidden and catches up when visible again', async () => {
		const { doc, fetch, watcher } = setup([{ status: 'none' }, { status: 'none' }]);
		watcher.start();
		await vi.advanceTimersByTimeAsync(0);
		doc.setHidden(true);
		await vi.advanceTimersByTimeAsync(2 * PRETEST_NONE_TTL_MS);
		expect(fetch).toHaveBeenCalledTimes(1);
		doc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);
		expect(fetch).toHaveBeenCalledTimes(2);
		watcher.stop();
	});

	it('stops cleanly: aborts the request and clears timers', async () => {
		const { fetch, watcher } = setup([{ status: 'none' }]);
		watcher.start();
		const signal = (fetch.mock.calls[0] as unknown as [PretestKey, AbortSignal])[1];
		watcher.stop();
		expect(signal.aborted).toBe(true);
		await vi.advanceTimersByTimeAsync(10 * PRETEST_NONE_TTL_MS);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);
	});
});
