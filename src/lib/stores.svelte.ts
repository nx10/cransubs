import { browser } from '$app/environment';
import { getSnap, SubmissionRepo } from './server-data.js';
import type { SnapshotContainer } from './types.js';

/** Never poll more often than this, whatever the server says. */
export const MIN_POLL_DELAY_MS = 30_000;
/** Extra wait after the server's next expected capture, so the new snapshot is ready. */
export const POLL_GRACE_MS = 5_000;
/** Used when the server reports no (or a nonsensical) update interval. */
export const DEFAULT_UPDATE_INTERVAL_S = 300;
/** Upper bound for the retry delay after repeated errors. */
export const MAX_ERROR_DELAY_MS = 10 * 60_000;

/** Delay until the next poll after a successful fetch. */
export function successDelay(snap: SnapshotContainer, now: number): number {
	const interval = snap.update_interval > 0 ? snap.update_interval : DEFAULT_UPDATE_INTERVAL_S;
	const intervalMs = interval * 1000;
	const captured = Date.parse(snap.snapshot.capture_time);
	// Without a usable capture time, fall back to one full interval.
	const target = Number.isFinite(captured)
		? captured + intervalMs + POLL_GRACE_MS - now
		: intervalMs + POLL_GRACE_MS;
	// Clamp: at least MIN_POLL_DELAY_MS, and never more than one interval (guards against clock skew).
	return Math.min(
		Math.max(target, MIN_POLL_DELAY_MS),
		Math.max(intervalMs, MIN_POLL_DELAY_MS) + POLL_GRACE_MS
	);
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
 * - Polls are aligned to the server's capture schedule, back off after errors,
 *   and pause while the page is hidden.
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
			this.repo = new SubmissionRepo(snap);
			this.error = null;
			this.#failures = 0;
			this.#dueAt = this.#deps.now() + successDelay(snap, this.#deps.now());
		} catch (e) {
			if (!this.#running) return;
			this.error = e instanceof Error ? e : new Error(String(e));
			this.#failures++;
			this.#dueAt = this.#deps.now() + errorDelay(this.#failures);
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
		} else if (this.error !== null || this.#deps.now() >= this.#dueAt) {
			// Stale data, or the last attempt failed: refresh right away.
			void this.refresh();
		} else {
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
