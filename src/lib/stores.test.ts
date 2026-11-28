import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	errorDelay,
	MAX_ERROR_DELAY_MS,
	MIN_POLL_DELAY_MS,
	POLL_GRACE_MS,
	SnapshotStore,
	successDelay
} from './stores.svelte.js';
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
	it('backs off exponentially after errors', () => {
		expect([1, 2, 3, 4].map(errorDelay)).toEqual([30_000, 60_000, 120_000, 240_000]);
		expect(errorDelay(20)).toBe(MAX_ERROR_DELAY_MS);
	});
});

describe('SnapshotStore', () => {
	let doc: FakeDocument;
	let fetchSnapshot: ReturnType<typeof vi.fn<() => Promise<SnapshotContainer>>>;
	let store: SnapshotStore;
	let stop: () => void;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(T0);
		doc = new FakeDocument();
		fetchSnapshot = vi.fn<() => Promise<SnapshotContainer>>();
		store = new SnapshotStore({
			fetchSnapshot,
			now: () => Date.now(),
			setTimeout: (fn, ms) => setTimeout(fn, ms),
			clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
			document: doc as unknown as Document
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
});
