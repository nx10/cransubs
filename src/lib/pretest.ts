import { API_BASE_URL } from './server-data.js';
import { timeoutSignal } from './utils.js';
import type { ApiPretest } from './types.js';

/** The server answers /pretest within 55 s of the request (including a cold-start wait). */
export const PRETEST_TIMEOUT_MS = 60_000;
/** A pretest may still be running: re-ask about missing or partial results after this long. */
export const PRETEST_NONE_TTL_MS = 5 * 60_000;
/** After a failed lookup (timeout, 404, ...), retry once after this long. */
export const PRETEST_RETRY_MS = 30_000;

const PRETEST_BASE = 'https://win-builder.r-project.org/incoming_pretest/';

export interface PretestLinks {
	/** Directory listing with all pretest results. */
	results: string;
	/** `Windows/00check.log`, if the Windows check exists. */
	windows: string | null;
	/** `Debian/00check.log`, if the Debian check exists. */
	debian: string | null;
}

/**
 * - `found`: links to the win-builder pretest results.
 * - `none`: the server looked, but there are no results (yet).
 * - `unavailable`: 404 (unknown to the server, or an older server), network error, timeout,
 *   bad response or aborted. The UI shows nothing for this.
 */
export type PretestResult =
	{ status: 'found'; links: PretestLinks } | { status: 'none' } | { status: 'unavailable' };

export function pretestLinks(info: ApiPretest): PretestLinks | null {
	const dir = info.pretest_dir;
	if (typeof dir !== 'string' || !dir || dir.includes('/')) return null;
	const results = PRETEST_BASE + encodeURIComponent(dir) + '/';
	return {
		results,
		windows: info.windows === true ? results + 'Windows/00check.log' : null,
		debian: info.debian === true ? results + 'Debian/00check.log' : null
	};
}

export interface FetchPretestOptions {
	fetchFn?: typeof fetch;
	timeoutMs?: number;
	/** E.g. aborted on navigation. */
	signal?: AbortSignal;
	apiBaseUrl?: string;
}

/** `GET /pretest/{pkg}/{version}`. Never throws. */
export async function fetchPretest(
	pkg: string,
	version: string,
	{
		fetchFn = fetch,
		timeoutMs = PRETEST_TIMEOUT_MS,
		signal,
		apiBaseUrl = API_BASE_URL
	}: FetchPretestOptions = {}
): Promise<PretestResult> {
	const url = `${apiBaseUrl}/pretest/${encodeURIComponent(pkg)}/${encodeURIComponent(version)}`;
	const timeout = timeoutSignal(timeoutMs, signal);
	try {
		const response = await fetchFn(url, { signal: timeout.signal });
		if (!response.ok) return { status: 'unavailable' };
		const data = (await response.json()) as ApiPretest | null;
		if (!data || typeof data !== 'object' || !('pretest_dir' in data)) {
			return { status: 'unavailable' };
		}
		if (data.pretest_dir === null) return { status: 'none' };
		const links = pretestLinks(data);
		return links ? { status: 'found', links } : { status: 'unavailable' };
	} catch {
		return { status: 'unavailable' };
	} finally {
		timeout.dispose();
	}
}

/** Results with both the Windows and the Debian check are final. */
export function isCompletePretest(result: PretestResult): boolean {
	return result.status === 'found' && !!result.links.windows && !!result.links.debian;
}

/**
 * When to look again while the page stays open, or `null` for never:
 * complete results are final; missing or partial ones are re-asked after the TTL; failures are
 * retried once after {@link PRETEST_RETRY_MS} (`failures` = consecutive failures), then after the TTL.
 */
export function pretestRefetchDelay(result: PretestResult, failures: number): number | null {
	if (isCompletePretest(result)) return null;
	if (result.status === 'unavailable' && failures <= 1) return PRETEST_RETRY_MS;
	return PRETEST_NONE_TTL_MS;
}

/** Identifies one submission: a resubmission of the same version gets its own entry. */
export interface PretestKey {
	pkg: string;
	version: string;
	file_time: string;
	folder: string;
}

export interface CacheEntry {
	result: PretestResult;
	at: number;
}

/**
 * Session cache, so that polls and back/forward navigation don't refetch.
 * Complete results are kept for the session, missing or partial ones for
 * {@link PRETEST_NONE_TTL_MS}, failures not at all.
 */
export class PretestCache {
	#entries = new Map<string, CacheEntry>();
	#now: () => number;

	constructor(now: () => number = Date.now) {
		this.#now = now;
	}

	static key(k: PretestKey) {
		return JSON.stringify([k.pkg, k.version, k.file_time, k.folder]);
	}

	get(k: PretestKey): PretestResult | undefined {
		return this.getEntry(k)?.result;
	}

	/** The cached result and when it was fetched, unless expired. */
	getEntry(k: PretestKey): CacheEntry | undefined {
		const key = PretestCache.key(k);
		const entry = this.#entries.get(key);
		if (!entry) return undefined;
		if (!isCompletePretest(entry.result) && this.#now() - entry.at > PRETEST_NONE_TTL_MS) {
			this.#entries.delete(key);
			return undefined;
		}
		return entry;
	}

	set(k: PretestKey, result: PretestResult) {
		if (result.status === 'unavailable') return;
		this.#entries.set(PretestCache.key(k), { result, at: this.#now() });
	}
}

export const pretestCache = new PretestCache();

export interface PretestWatcherDeps {
	fetch: (key: PretestKey, signal: AbortSignal) => Promise<PretestResult>;
	cache: PretestCache;
	now: () => number;
	setTimeout: (fn: () => void, ms: number) => unknown;
	clearTimeout: (handle: unknown) => void;
	document?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
}

/**
 * Looks up the pretest results for one submission while its page is open, re-asking per
 * {@link pretestRefetchDelay}. Timers pause while the tab is hidden; a check that came due
 * meanwhile runs when it becomes visible again.
 */
export class PretestWatcher {
	#deps: PretestWatcherDeps;
	#key: PretestKey;
	#onResult: (result: PretestResult) => void;
	#result: PretestResult | null = null;
	#failures = 0;
	#dueAt: number | null = null;
	#timer: unknown = null;
	#controller: AbortController | null = null;
	#stopped = false;

	/**
	 * @param shown A result already on screen for the same package and version (e.g. before the
	 *   submission moved to another folder). It stays shown until a check returns something better.
	 */
	constructor(
		key: PretestKey,
		onResult: (result: PretestResult) => void,
		deps: PretestWatcherDeps,
		shown: PretestResult | null = null
	) {
		this.#key = key;
		this.#onResult = onResult;
		this.#deps = deps;
		this.#result = shown;
	}

	start() {
		this.#deps.document?.addEventListener('visibilitychange', this.#arm);
		const cached = this.#deps.cache.getEntry(this.#key);
		if (cached) {
			this.#emit(cached.result);
			// Re-check when the cached entry expires, not a full TTL from now.
			const delay = pretestRefetchDelay(cached.result, 0);
			this.#dueAt = delay === null ? null : cached.at + delay;
			this.#arm();
		} else {
			void this.#run();
		}
	}

	stop() {
		this.#stopped = true;
		this.#controller?.abort();
		this.#clearTimer();
		this.#deps.document?.removeEventListener('visibilitychange', this.#arm);
	}

	async #run() {
		this.#dueAt = null;
		this.#controller = new AbortController();
		const result = await this.#deps.fetch(this.#key, this.#controller.signal);
		if (this.#stopped) return;
		this.#deps.cache.set(this.#key, result);
		this.#failures = result.status === 'unavailable' ? this.#failures + 1 : 0;
		// A failed re-check keeps showing the previous result.
		if (result.status !== 'unavailable' || this.#result === null) this.#emit(result);
		this.#schedule(pretestRefetchDelay(result, this.#failures));
	}

	#emit(result: PretestResult) {
		this.#result = result;
		this.#onResult(result);
	}

	#schedule(delay: number | null) {
		this.#dueAt = delay === null ? null : this.#deps.now() + delay;
		this.#arm();
	}

	#clearTimer() {
		if (this.#timer !== null) {
			this.#deps.clearTimeout(this.#timer);
			this.#timer = null;
		}
	}

	#arm = () => {
		this.#clearTimer();
		if (this.#stopped || this.#dueAt === null || this.#deps.document?.hidden) return;
		this.#timer = this.#deps.setTimeout(
			() => {
				this.#timer = null;
				void this.#run();
			},
			Math.max(this.#dueAt - this.#deps.now(), 0)
		);
	};
}
