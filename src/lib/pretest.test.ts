import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	fetchPretest,
	PRETEST_NONE_TTL_MS,
	PretestCache,
	pretestLinks,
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
			timeoutMs: 20_000
		});
		await vi.advanceTimersByTimeAsync(19_999);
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

describe('PretestCache', () => {
	it('keeps hits, expires "none" after the TTL and never stores failures', () => {
		let now = 0;
		const cache = new PretestCache(() => now);
		const found: PretestResult = {
			status: 'found',
			links: { results: 'r', windows: null, debian: null }
		};
		cache.set('a', '1', found);
		cache.set('b', '1', { status: 'none' });
		cache.set('c', '1', { status: 'unavailable' });
		expect(cache.get('a', '1')).toBe(found);
		expect(cache.get('b', '1')).toEqual({ status: 'none' });
		expect(cache.get('c', '1')).toBeUndefined();
		expect(cache.get('a', '2')).toBeUndefined();

		now = PRETEST_NONE_TTL_MS + 1;
		expect(cache.get('a', '1')).toBe(found);
		expect(cache.get('b', '1')).toBeUndefined();
	});
});
