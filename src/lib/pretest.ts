import { API_BASE_URL } from './server-data.js';
import { timeoutSignal } from './utils.js';
import type { ApiPretest } from './types.js';

export const PRETEST_TIMEOUT_MS = 20_000;
/** A pretest may still be running: re-ask about "no results" after this long. */
export const PRETEST_NONE_TTL_MS = 5 * 60_000;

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

interface CacheEntry {
	result: PretestResult;
	at: number;
}

/**
 * Session cache, so that polls and back/forward navigation don't refetch.
 * `found` is kept for the session, `none` for {@link PRETEST_NONE_TTL_MS}, `unavailable` not at all.
 */
export class PretestCache {
	#entries = new Map<string, CacheEntry>();
	#now: () => number;

	constructor(now: () => number = Date.now) {
		this.#now = now;
	}

	static key(pkg: string, version: string) {
		return pkg + '\u0000' + version;
	}

	get(pkg: string, version: string): PretestResult | undefined {
		const key = PretestCache.key(pkg, version);
		const entry = this.#entries.get(key);
		if (!entry) return undefined;
		if (entry.result.status === 'none' && this.#now() - entry.at > PRETEST_NONE_TTL_MS) {
			this.#entries.delete(key);
			return undefined;
		}
		return entry.result;
	}

	set(pkg: string, version: string, result: PretestResult) {
		if (result.status === 'unavailable') return;
		this.#entries.set(PretestCache.key(pkg, version), { result, at: this.#now() });
	}
}

export const pretestCache = new PretestCache();
