import { browser } from '$app/environment';
import { getSnap, NotReadyError, SubmissionRepo } from './server-data.js';
import type { SnapshotContainer } from './types.js';

/** Never poll more often than this, whatever the server says. */
export const MIN_POLL_DELAY_MS = 30_000;
/** Extra wait after the server's next expected capture, so the new snapshot is ready. */
export const POLL_GRACE_MS = 5_000;
/** Used when the server reports no (or a nonsensical) update interval. */
export const DEFAULT_UPDATE_INTERVAL_S = 300;
/** Upper bound for the retry delay after repeated errors. */
export const MAX_ERROR_DELAY_MS = 10 * 60_000;
/** Retry delay while the server is starting up, unless it sends `Retry-After` (clamped below). */
export const NOT_READY_DEFAULT_DELAY_MS = 10_000;
export const NOT_READY_MIN_DELAY_MS = 5_000;
export const NOT_READY_MAX_DELAY_MS = 60_000;
/** Without data, show "still starting" as an error only after this many not-ready replies in a row. */
export const NOT_READY_ERROR_AFTER = 6;

/** The server's capture interval in seconds, with a fallback for missing/nonsensical values. */
export function effectiveUpdateInterval(update_interval: number | undefined): number {
	return update_interval !== undefined && update_interval > 0
		? update_interval
		: DEFAULT_UPDATE_INTERVAL_S;
}

/** Longest delay between polls: one interval (plus grace). */
function maxPollDelay(snap: SnapshotContainer): number {
	return (
		Math.max(effectiveUpdateInterval(snap.update_interval) * 1000, MIN_POLL_DELAY_MS) +
		POLL_GRACE_MS
	);
}

/** Delay until the next poll after a successful fetch. */
export function successDelay(snap: SnapshotContainer, now: number): number {
	const intervalMs = effectiveUpdateInterval(snap.update_interval) * 1000;
	const captured = Date.parse(snap.snapshot.capture_time);
	// Without a usable capture time, fall back to one full interval.
	const target = Number.isFinite(captured)
		? captured + intervalMs + POLL_GRACE_MS - now
		: intervalMs + POLL_GRACE_MS;
	// Clamp: at least MIN_POLL_DELAY_MS, and never more than one interval (guards against clock skew).
	return Math.min(Math.max(target, MIN_POLL_DELAY_MS), maxPollDelay(snap));
}

/**
 * Minimum delay after the `unchanged`-th poll in a row (1-based) that returned the snapshot we
 * already had: 60 s, 120 s, ... up to one interval. Stops a skewed client clock (or a server that
 * keeps serving old data) from polling at the 30 s floor forever. One quick follow-up after the
 * server's stale-while-revalidate reply is expected; that is the first step.
 */
export function unchangedDelay(snap: SnapshotContainer, unchanged: number): number {
	return Math.min(MIN_POLL_DELAY_MS * 2 ** Math.max(unchanged, 1), maxPollDelay(snap));
}

/** Retry delay while the server is starting up: `Retry-After` if given, clamped to 5-60 s. */
export function notReadyDelay(retryAfterMs: number | null): number {
	const ms = retryAfterMs ?? NOT_READY_DEFAULT_DELAY_MS;
	return Math.min(Math.max(ms, NOT_READY_MIN_DELAY_MS), NOT_READY_MAX_DELAY_MS);
}

/** Exponential backoff after `failures` consecutive errors (1-based). */
export function errorDelay(failures: number): number {
	return Math.min(MIN_POLL_DELAY_MS * 2 ** Math.max(failures - 1, 0), MAX_ERROR_DELAY_MS);
}

export interface SnapshotStoreDeps {
	fetchSnapshot: () => Promise<SnapshotContainer>;
	now: () => number;
	setTimeout: (fn: () => void, ms: number) => unknown;
	clearTimeout: (handle: unknown) => void;
	/** Page visibility; omit outside the browser. */
	document?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
}

/**
 * Holds the last good snapshot and polls the server for new ones.
 *
 * - `repo` is `null` until the first successful fetch, then only ever replaced by newer good data.
 * - `error` is the error of the most recent fetch, or `null` if it succeeded.
 *   With `repo` set, an error means the shown data may be stale.
 *   While the server is still starting up and there is no data yet, `error` stays `null` (the UI
 *   keeps showing its loading state) for the first few retries.
 * - Polls are aligned to the server's capture schedule, back off after errors and while the
 *   server keeps returning the same snapshot, and pause while the page is hidden.
 */
export class SnapshotStore {
	repo = $state.raw<SubmissionRepo | null>(null);
	error = $state.raw<Error | null>(null);
	loading = $state(false);

	#deps: SnapshotStoreDeps;
	#running = false;
	#timer: unknown = null;
	/** Timestamp (ms) at which the next fetch is due. */
	#dueAt = 0;
	#failures = 0;
	/** Consecutive "server not ready" replies. */
	#notReady = 0;
	/** Consecutive successful polls that returned the snapshot already held. */
	#unchanged = 0;

	constructor(deps: SnapshotStoreDeps) {
		this.#deps = deps;
	}

	/** True when data is shown but the most recent refresh failed. */
	get stale(): boolean {
		return this.repo !== null && this.error !== null;
	}

	/** Start polling. Fetches immediately unless the page is hidden. Returns a stop function. */
	start(): () => void {
		if (this.#running) return () => this.stop();
		this.#running = true;
		this.#deps.document?.addEventListener('visibilitychange', this.#onVisibilityChange);
		this.#dueAt = this.#deps.now();
		if (!this.#hidden()) void this.refresh();
		return () => this.stop();
	}

	stop() {
		this.#running = false;
		this.#clearTimer();
		this.#deps.document?.removeEventListener('visibilitychange', this.#onVisibilityChange);
	}

	/** Fetch now (no-op if a fetch is already in flight). */
	async refresh(): Promise<void> {
		if (this.loading) return;
		this.#clearTimer();
		this.loading = true;
		try {
			const snap = await this.#deps.fetchSnapshot();
			if (!this.#running) return;
			const unchanged = this.repo !== null && snap.snapshot.capture_time === this.repo.capture_time;
			this.#unchanged = unchanged ? this.#unchanged + 1 : 0;
			if (!unchanged) this.repo = new SubmissionRepo(snap);
			this.error = null;
			this.#failures = 0;
			this.#notReady = 0;
			const now = this.#deps.now();
			let delay = successDelay(snap, now);
			if (this.#unchanged > 0) delay = Math.max(delay, unchangedDelay(snap, this.#unchanged));
			this.#dueAt = now + delay;
		} catch (e) {
			if (!this.#running) return;
			const error = e instanceof Error ? e : new Error(String(e));
			if (error instanceof NotReadyError) {
				this.#notReady++;
				// No data yet: keep the loading state for a while; it is not a real failure.
				this.error = this.repo === null && this.#notReady < NOT_READY_ERROR_AFTER ? null : error;
				this.#dueAt = this.#deps.now() + notReadyDelay(error.retryAfterMs);
			} else {
				this.error = error;
				this.#notReady = 0;
				this.#failures++;
				this.#dueAt = this.#deps.now() + errorDelay(this.#failures);
			}
		} finally {
			this.loading = false;
		}
		this.#schedule();
	}

	#hidden() {
		return this.#deps.document?.hidden ?? false;
	}

	#clearTimer() {
		if (this.#timer !== null) {
			this.#deps.clearTimeout(this.#timer);
			this.#timer = null;
		}
	}

	#schedule() {
		this.#clearTimer();
		if (!this.#running || this.#hidden()) return;
		const delay = Math.max(this.#dueAt - this.#deps.now(), 0);
		this.#timer = this.#deps.setTimeout(() => {
			this.#timer = null;
			void this.refresh();
		}, delay);
	}

	#onVisibilityChange = () => {
		if (!this.#running) return;
		if (this.#hidden()) {
			this.#clearTimer();
		} else if (this.#deps.now() >= this.#dueAt) {
			// A poll (or retry) came due while hidden: refresh right away.
			void this.refresh();
		} else {
			// Not due yet, also after errors: keep the backoff.
			this.#schedule();
		}
	};
}

/** App-wide snapshot store. Polling is started by the root layout (browser only). */
export const snapshots = new SnapshotStore({
	fetchSnapshot: () => getSnap(),
	now: () => Date.now(),
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
	document: browser ? document : undefined
});
