import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatSeconds, iso2ago, isTimeoutError, timeoutSignal } from './utils.js';

describe('formatSeconds', () => {
	it('formats durations', () => {
		expect(formatSeconds(0.4)).toBe('0.4 s');
		expect(formatSeconds(21.169)).toBe('21 s');
		expect(formatSeconds(300)).toBe('5 min');
		expect(formatSeconds(150)).toBe('2.5 min');
		expect(formatSeconds(NaN)).toBe('?');
	});

	it('formats relative times against an explicit now', () => {
		const now = Date.parse('2026-11-28T05:00:00Z');
		expect(iso2ago('2026-11-28T04:37:00Z', now)).toBe('23 minutes ago');
		expect(iso2ago('2026-11-28T04:37:00Z', now + 60 * 60_000)).toBe('about 1 hour ago');
		// slightly in the future (stale tick, clock skew)
		expect(iso2ago('2026-11-28T05:00:20Z', now)).toBe('less than a minute ago');
	});
});

describe('timeoutSignal', () => {
	afterEach(() => vi.useRealTimers());

	it('aborts with a TimeoutError after the delay', async () => {
		vi.useFakeTimers();
		const t = timeoutSignal(1000);
		await vi.advanceTimersByTimeAsync(999);
		expect(t.signal.aborted).toBe(false);
		expect(t.timedOut).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(t.signal.aborted).toBe(true);
		expect(t.timedOut).toBe(true);
		expect(isTimeoutError(t.signal.reason)).toBe(true);
	});

	it('follows the parent signal and cleans up on dispose', () => {
		vi.useFakeTimers();
		const parent = new AbortController();
		const t = timeoutSignal(1000, parent.signal);
		parent.abort('navigated');
		expect(t.signal.aborted).toBe(true);
		expect(t.timedOut).toBe(false);
		expect(t.signal.reason).toBe('navigated');
		t.dispose();
		expect(vi.getTimerCount()).toBe(0);

		const aborted = new AbortController();
		aborted.abort();
		expect(timeoutSignal(1000, aborted.signal).signal.aborted).toBe(true);
	});
});
