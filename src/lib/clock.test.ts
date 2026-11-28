import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clock, CLOCK_TICK_MS } from './clock.svelte.js';

class FakeDocument extends EventTarget {
	hidden = false;
	setHidden(hidden: boolean) {
		this.hidden = hidden;
		this.dispatchEvent(new Event('visibilitychange'));
	}
}

describe('Clock', () => {
	let doc: FakeDocument;
	let clock: Clock;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(0);
		doc = new FakeDocument();
		clock = new Clock({
			now: () => Date.now(),
			setInterval: (fn, ms) => setInterval(fn, ms),
			clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
			document: doc as unknown as Document
		});
	});
	afterEach(() => vi.useRealTimers());

	it('ticks every 30 s, pauses while hidden and catches up when visible', () => {
		const stop = clock.start();
		vi.advanceTimersByTime(CLOCK_TICK_MS - 1);
		expect(clock.now).toBe(0);
		vi.advanceTimersByTime(1);
		expect(clock.now).toBe(CLOCK_TICK_MS);

		doc.setHidden(true);
		expect(vi.getTimerCount()).toBe(0);
		vi.advanceTimersByTime(10 * CLOCK_TICK_MS);
		expect(clock.now).toBe(CLOCK_TICK_MS);
		doc.setHidden(false);
		expect(clock.now).toBe(11 * CLOCK_TICK_MS);

		stop();
		expect(vi.getTimerCount()).toBe(0);
	});
});
