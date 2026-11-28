import { browser } from '$app/env';

export const CLOCK_TICK_MS = 30_000;

export interface ClockDeps {
	now: () => number;
	setInterval: (fn: () => void, ms: number) => unknown;
	clearInterval: (handle: unknown) => void;
	document?: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
}

/**
 * A reactive "now" for relative times ("5 minutes ago"). Ticks every 30 s while the page is
 * visible, and once right away when it becomes visible again.
 */
export class Clock {
	now = $state(Date.now());

	#deps: ClockDeps;
	#timer: unknown = null;
	#running = false;

	constructor(deps: ClockDeps) {
		this.#deps = deps;
		this.now = deps.now();
	}

	/** Start ticking. Returns a stop function. */
	start(): () => void {
		if (!this.#running) {
			this.#running = true;
			this.#deps.document?.addEventListener('visibilitychange', this.#onVisibilityChange);
			this.#onVisibilityChange();
		}
		return () => this.stop();
	}

	stop() {
		this.#running = false;
		this.#clear();
		this.#deps.document?.removeEventListener('visibilitychange', this.#onVisibilityChange);
	}

	#clear() {
		if (this.#timer !== null) {
			this.#deps.clearInterval(this.#timer);
			this.#timer = null;
		}
	}

	#onVisibilityChange = () => {
		this.#clear();
		if (!this.#running || this.#deps.document?.hidden) return;
		this.now = this.#deps.now();
		this.#timer = this.#deps.setInterval(() => (this.now = this.#deps.now()), CLOCK_TICK_MS);
	};
}

/** App-wide clock. Started by the root layout (browser only). */
export const clock = new Clock({
	now: () => Date.now(),
	setInterval: (fn, ms) => setInterval(fn, ms),
	clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
	document: browser ? document : undefined
});
