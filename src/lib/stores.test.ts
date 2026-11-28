import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	effectiveUpdateInterval,
	errorDelay,
	MAX_ERROR_DELAY_MS,
	MIN_POLL_DELAY_MS,
	NOT_READY_DEFAULT_DELAY_MS,
	NOT_READY_ERROR_AFTER,
	NOT_READY_MAX_DELAY_MS,
	NOT_READY_MIN_DELAY_MS,
	notReadyDelay,
	POLL_GRACE_MS,
	SnapshotStore,
	snapshotSignature,
	successDelay,
	unchangedDelay,
	VISIBLE_RETRY_AFTER_MS
} from './stores.svelte.js';
import { NotReadyError } from './server-data.js';
import type { SnapshotContainer } from './types.js';

const T0 = Date.parse('2026-01-10T12:00:00Z');

function makeSnap(captureTime: number, pkg = 'pkgA', update_interval = 300): SnapshotContainer {
	return {
		update_interval,
		snapshot: {
			capture_time: new Date(captureTime).toISOString(),
			capture_duration: 1000,
			submissions: [
				{
					request_time: new Date(captureTime).toISOString(),
					folder: 'pretest',
					file_time: '2026-01-09T10:00:00Z',
					file_bytes: 1,
					pkg_name: pkg,
					pkg_version: '1.0'
				}
			]
		}
	};
}

class FakeDocument extends EventTarget {
	hidden = false;
	setHidden(hidden: boolean) {
		this.hidden = hidden;
		this.dispatchEvent(new Event('visibilitychange'));
	}
}

describe('poll delays', () => {
	it('aligns to capture_time + update_interval + grace', () => {
		// captured 100 s ago, interval 300 s -> next capture in 200 s
		expect(successDelay(makeSnap(T0 - 100_000), T0)).toBe(200_000 + POLL_GRACE_MS);
	});
	it('never polls sooner than the minimum', () => {
		expect(successDelay(makeSnap(T0 - 1_000_000), T0)).toBe(MIN_POLL_DELAY_MS);
		expect(successDelay(makeSnap(T0, 'x', 1), T0)).toBe(MIN_POLL_DELAY_MS);
	});
	it('caps the delay at one interval (clock skew)', () => {
		expect(successDelay(makeSnap(T0 + 3_600_000), T0)).toBe(300_000 + POLL_GRACE_MS);
	});
	it('falls back to the default interval for bad input', () => {
		const snap = makeSnap(T0, 'x', 0);
		snap.snapshot.capture_time = 'garbage';
		expect(successDelay(snap, T0)).toBe(300_000 + POLL_GRACE_MS);
	});
	it('backs off for unchanged snapshots up to one interval', () => {
		const snap = makeSnap(T0);
		expect([1, 2, 3, 4, 5].map((n) => unchangedDelay(snap, n))).toEqual([
			60_000, 120_000, 240_000, 305_000, 305_000
		]);
	});
	it('clamps the not-ready delay to 5-60 s', () => {
		expect(notReadyDelay(null)).toBe(NOT_READY_DEFAULT_DELAY_MS);
		expect(notReadyDelay(0)).toBe(5_000);
		expect(notReadyDelay(20_000)).toBe(20_000);
		expect(notReadyDelay(3_600_000)).toBe(60_000);
	});
	it('falls back to the default update interval', () => {
		expect(effectiveUpdateInterval(120)).toBe(120);
		expect(effectiveUpdateInterval(0)).toBe(300);
		expect(effectiveUpdateInterval(undefined)).toBe(300);
	});
	it('backs off exponentially after errors', () => {
		expect([1, 2, 3, 4].map(errorDelay)).toEqual([30_000, 60_000, 120_000, 240_000]);
		expect(errorDelay(20)).toBe(MAX_ERROR_DELAY_MS);
	});
});

describe('SnapshotStore', () => {
	let doc: FakeDocument;
	let win: EventTarget;
	let fetchSnapshot: ReturnType<typeof vi.fn<() => Promise<SnapshotContainer>>>;
	let store: SnapshotStore;
	let stop: () => void;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(T0);
		doc = new FakeDocument();
		win = new EventTarget();
		fetchSnapshot = vi.fn<() => Promise<SnapshotContainer>>();
		store = new SnapshotStore({
			fetchSnapshot,
			now: () => Date.now(),
			setTimeout: (fn, ms) => setTimeout(fn, ms),
			clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
			document: doc as unknown as Document,
			window: win as unknown as Window
		});
	});

	afterEach(() => {
		stop?.();
		vi.useRealTimers();
	});

	it('loads initially, then swaps data only on successful refreshes', async () => {
		fetchSnapshot.mockResolvedValueOnce(makeSnap(T0, 'first'));
		expect(store.repo).toBeNull();
		stop = store.start();
		expect(store.loading).toBe(true);
		await vi.advanceTimersByTimeAsync(0);
		expect(store.loading).toBe(false);
		const first = store.repo;
		expect(first?.queues[0].queue[0].pkg_name).toBe('first');
		expect(store.stale).toBe(false);

		// Next poll is due at capture + 300 s + grace; a failure keeps the old data.
		fetchSnapshot.mockRejectedValueOnce(new Error('boom'));
		await vi.advanceTimersByTimeAsync(300_000 + POLL_GRACE_MS - 1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
		expect(store.repo).toBe(first);
		expect(store.error?.message).toBe('boom');
		expect(store.stale).toBe(true);

		// Retry after the backoff; success replaces data and clears the error.
		fetchSnapshot.mockResolvedValueOnce(makeSnap(Date.now(), 'second'));
		await vi.advanceTimersByTimeAsync(errorDelay(1));
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
		expect(store.repo).not.toBe(first);
		expect(store.repo?.queues[0].queue[0].pkg_name).toBe('second');
		expect(store.error).toBeNull();
		expect(store.stale).toBe(false);
	});

	it('exposes the initial-load error and recovers via refresh()', async () => {
		fetchSnapshot.mockRejectedValueOnce(new Error('down'));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(store.repo).toBeNull();
		expect(store.error?.message).toBe('down');
		expect(store.stale).toBe(false);

		fetchSnapshot.mockResolvedValueOnce(makeSnap(T0));
		await store.refresh();
		expect(store.repo).not.toBeNull();
		expect(store.error).toBeNull();
		// the manual refresh replaced the pending backoff timer
		expect(vi.getTimerCount()).toBe(1);
	});

	it('backs off exponentially on repeated failures', async () => {
		fetchSnapshot.mockRejectedValue(new Error('down'));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(30_000);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(59_999);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
	});

	it('does not overlap fetches', async () => {
		let resolve!: (s: SnapshotContainer) => void;
		fetchSnapshot.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
		stop = store.start();
		void store.refresh();
		void store.refresh();
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
		resolve(makeSnap(T0));
		await vi.advanceTimersByTimeAsync(0);
		expect(store.repo).not.toBeNull();
	});

	it('pauses while hidden and refetches on return only if stale', async () => {
		fetchSnapshot.mockResolvedValue(makeSnap(T0));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);

		// Hidden briefly, back before the next poll is due: no extra fetch, timer resumes.
		doc.setHidden(true);
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(60_000);
		doc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(1);

		// Hidden past the due time: nothing fetched while hidden, immediate fetch on return.
		doc.setHidden(true);
		await vi.advanceTimersByTimeAsync(3_600_000);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
		doc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
	});

	it('does not fetch on start while hidden', async () => {
		doc.hidden = true;
		fetchSnapshot.mockResolvedValue(makeSnap(T0));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(600_000);
		expect(fetchSnapshot).not.toHaveBeenCalled();
		doc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
	});

	it('stops cleanly and ignores late results', async () => {
		let resolve!: (s: SnapshotContainer) => void;
		fetchSnapshot.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
		stop = store.start();
		store.stop();
		resolve(makeSnap(T0));
		await vi.advanceTimersByTimeAsync(600_000);
		expect(store.repo).toBeNull();
		expect(vi.getTimerCount()).toBe(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
	});

	it('keeps the loading state while the server is starting, honouring Retry-After', async () => {
		fetchSnapshot
			.mockRejectedValueOnce(new NotReadyError('starting', 7_000))
			.mockRejectedValueOnce(new NotReadyError('starting', 1_000)) // clamped up to 5 s
			.mockRejectedValueOnce(new NotReadyError('starting', 600_000)) // clamped down to 60 s
			.mockResolvedValueOnce(makeSnap(T0));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
		expect(store.repo).toBeNull();
		expect(store.error).toBeNull();

		await vi.advanceTimersByTimeAsync(6_999);
		expect(fetchSnapshot).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(NOT_READY_MIN_DELAY_MS);
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(NOT_READY_MAX_DELAY_MS - 1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(4);
		expect(store.repo).not.toBeNull();
		expect(store.error).toBeNull();
	});

	it('uses the default delay without Retry-After and eventually reports a stuck start-up', async () => {
		fetchSnapshot.mockRejectedValue(new NotReadyError('starting'));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 1; i < NOT_READY_ERROR_AFTER; i++) {
			expect(store.error).toBeNull();
			await vi.advanceTimersByTimeAsync(NOT_READY_DEFAULT_DELAY_MS);
		}
		expect(fetchSnapshot).toHaveBeenCalledTimes(NOT_READY_ERROR_AFTER);
		expect(store.error).toBeInstanceOf(NotReadyError);

		// From now on, not-ready replies back off exponentially like other errors.
		const calls = fetchSnapshot.mock.calls.length;
		await vi.advanceTimersByTimeAsync(errorDelay(1));
		expect(fetchSnapshot).toHaveBeenCalledTimes(calls + 1);
		await vi.advanceTimersByTimeAsync(errorDelay(2) - 1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(calls + 1);
		await vi.advanceTimersByTimeAsync(1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(calls + 2);
	});

	it('notices changed kind values even when the number of known kinds is the same', async () => {
		const a = makeSnap(T0);
		a.snapshot.submissions[0].kind = 'new';
		const b = structuredClone(a);
		b.snapshot.submissions[0].kind = 'unarchival';
		expect(snapshotSignature(a)).not.toBe(snapshotSignature(b));
		expect(snapshotSignature(a)).toBe(snapshotSignature(structuredClone(a)));

		fetchSnapshot.mockResolvedValueOnce(a);
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		fetchSnapshot.mockResolvedValueOnce(b);
		await store.refresh();
		expect(store.repo?.queues[0].queue[0].kind).toBe('unarchival');
	});

	it('takes enrichment that arrives later for the same capture_time', async () => {
		const plain = makeSnap(T0);
		const enriched = makeSnap(T0);
		enriched.snapshot.submissions[0].kind = 'new';
		const withPub = structuredClone(enriched);
		withPub.snapshot.latest_publication = {
			time: '2026-01-10T11:00:00Z',
			pkg_name: 'x',
			pkg_version: '1'
		};
		fetchSnapshot.mockResolvedValueOnce(plain);
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		const first = store.repo;

		fetchSnapshot.mockResolvedValueOnce(enriched);
		await store.refresh();
		expect(store.repo).not.toBe(first);
		expect(store.repo?.queues[0].queue[0].kind).toBe('new');

		const second = store.repo;
		fetchSnapshot.mockResolvedValueOnce(withPub);
		await store.refresh();
		expect(store.repo).not.toBe(second);
		expect(store.repo?.latest_publication?.pkg_name).toBe('x');

		// Truly unchanged: kept, and counted for the backoff.
		const third = store.repo;
		fetchSnapshot.mockResolvedValueOnce(structuredClone(withPub));
		await store.refresh();
		expect(store.repo).toBe(third);
	});

	it('refreshes on return to the tab after an error once the last attempt is over 60 s old', async () => {
		fetchSnapshot.mockRejectedValue(new Error('down'));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(errorDelay(1));
		await vi.advanceTimersByTimeAsync(errorDelay(2));
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
		// The next retry is due in errorDelay(3) = 120 s. After 61 s hidden it is not due yet,
		// but the last attempt is over a minute old, so returning refreshes at once.
		doc.setHidden(true);
		await vi.advanceTimersByTimeAsync(VISIBLE_RETRY_AFTER_MS + 1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
		doc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(4);
	});

	it('retries at once when the browser comes back online after an error', async () => {
		fetchSnapshot.mockRejectedValueOnce(new Error('offline'));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(store.error).not.toBeNull();
		fetchSnapshot.mockResolvedValueOnce(makeSnap(T0));
		win.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
		expect(store.error).toBeNull();
		// No error: `online` does nothing.
		win.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
	});

	it('backs off when polls keep returning the same snapshot (client clock ahead)', async () => {
		// The client clock is 10 min ahead, so every capture looks overdue and successDelay()
		// always hits the 30 s floor. The server keeps serving the same capture.
		const skewed = makeSnap(T0 - 600_000);
		fetchSnapshot.mockResolvedValue(skewed);
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		const first = store.repo;
		const callTimes: number[] = [];
		fetchSnapshot.mockImplementation(async () => {
			callTimes.push(Date.now() - T0);
			return skewed;
		});
		await vi.advanceTimersByTimeAsync(2_000_000);
		const gaps = callTimes.map((t, i) => t - (callTimes[i - 1] ?? 0));
		// 30 s floor, then 60 s, 120 s, 240 s, then capped at one interval (+ grace).
		expect(gaps.slice(0, 6)).toEqual([30_000, 60_000, 120_000, 240_000, 305_000, 305_000]);
		// Unchanged data is not swapped (no needless re-render).
		expect(store.repo).toBe(first);

		// A new capture is swapped in and resets the backoff to the 30 s floor.
		const calls = fetchSnapshot.mock.calls.length;
		fetchSnapshot.mockResolvedValue(makeSnap(T0 - 500_000));
		await vi.advanceTimersByTimeAsync(305_000);
		expect(store.repo).not.toBe(first);
		expect(fetchSnapshot.mock.calls.length).toBe(calls + 1);
		await vi.advanceTimersByTimeAsync(MIN_POLL_DELAY_MS);
		expect(fetchSnapshot.mock.calls.length).toBe(calls + 2);
	});

	it('allows one quick follow-up after a stale-while-revalidate reply', async () => {
		// Poll at capture + interval gets the old capture; the follow-up gets the new one.
		fetchSnapshot.mockResolvedValueOnce(makeSnap(T0));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		fetchSnapshot.mockResolvedValueOnce(makeSnap(T0));
		await vi.advanceTimersByTimeAsync(300_000 + POLL_GRACE_MS);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
		fetchSnapshot.mockResolvedValueOnce(makeSnap(T0 + 300_000 + POLL_GRACE_MS + 20_000, 'new'));
		await vi.advanceTimersByTimeAsync(2 * MIN_POLL_DELAY_MS);
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
		expect(store.repo?.queues[0].queue[0].pkg_name).toBe('new');
	});

	it('keeps the error backoff when the tab becomes visible again', async () => {
		fetchSnapshot.mockRejectedValue(new Error('down'));
		stop = store.start();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(errorDelay(1));
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
		// Next retry is due in errorDelay(2) = 60 s. A quick hide/show must not fetch early.
		doc.setHidden(true);
		await vi.advanceTimersByTimeAsync(10_000);
		doc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(errorDelay(2) - 10_000);
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
		// Hidden past the due time: fetch immediately on return.
		doc.setHidden(true);
		await vi.advanceTimersByTimeAsync(errorDelay(3) + 1);
		expect(fetchSnapshot).toHaveBeenCalledTimes(3);
		doc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);
		expect(fetchSnapshot).toHaveBeenCalledTimes(4);
	});
});
