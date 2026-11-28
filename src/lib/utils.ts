import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { formatDistance, format, parseISO } from 'date-fns';

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChild<T> = T extends { child?: any } ? Omit<T, 'child'> : T;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChildren<T> = T extends { children?: any } ? Omit<T, 'children'> : T;
export type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>;
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null };

export function humanReadableMemoryUnits(bytes: number) {
	const units = ['kB', 'MB', 'GB', 'TB'];
	let size = bytes;
	let i = 0;
	for (; i < units.length - 1; i++) {
		size /= 1024;
		if (size <= 1024) {
			break;
		}
	}
	return Math.max(size, 0.1).toFixed(1) + ' ' + units[i];
}

export function iso2locale(iso: string) {
	return format(parseISO(iso), 'PPPPp');
}

/**
 * Relative time, e.g. "5 minutes ago". Pass `clock.now` in components so it stays current.
 * Times slightly ahead of `now` (clock skew, or a tick that is up to 30 s old) read as "now".
 */
export function iso2ago(iso: string, now: number = Date.now()) {
	return formatDistance(Math.min(parseISO(iso).getTime(), now), now, { addSuffix: true });
}

export async function copyToClipboard(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}

/** Format a duration in seconds for display, e.g. `0.4 s`, `21 s`, `5 min`, `2.5 min`. */
export function formatSeconds(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) return '?';
	if (seconds < 10) return `${Math.round(seconds * 10) / 10} s`;
	if (seconds < 60) return `${Math.round(seconds)} s`;
	const min = Math.round((seconds / 60) * 10) / 10;
	return `${min} min`;
}

export interface TimeoutSignal {
	signal: AbortSignal;
	/**
	 * True once the timeout fired. Check this rather than the abort reason: older Safari ignores
	 * the reason passed to `abort()` and rejects with a plain `AbortError`.
	 */
	readonly timedOut: boolean;
	/** Clear the timer and detach from the parent signal. Call once the request is done. */
	dispose(): void;
}

/**
 * An AbortSignal that aborts after `ms` (reason: a `TimeoutError` DOMException) or when `parent`
 * aborts (reason: the parent's reason).
 *
 * Implemented with a plain AbortController + setTimeout rather than `AbortSignal.timeout` /
 * `AbortSignal.any`, which are missing in older Safari/iOS (< 16 / < 17.4).
 */
export function timeoutSignal(ms: number, parent?: AbortSignal): TimeoutSignal {
	const controller = new AbortController();
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort(new DOMException(`Timed out after ${ms} ms`, 'TimeoutError'));
	}, ms);
	const onParentAbort = () => controller.abort(parent?.reason);
	if (parent?.aborted) onParentAbort();
	else parent?.addEventListener('abort', onParentAbort, { once: true });
	return {
		signal: controller.signal,
		get timedOut() {
			return timedOut;
		},
		dispose() {
			clearTimeout(timer);
			parent?.removeEventListener('abort', onParentAbort);
		}
	};
}

/** True if `e` is the abort reason produced by {@link timeoutSignal} (or `AbortSignal.timeout`). */
export function isTimeoutError(e: unknown): boolean {
	return e instanceof DOMException && e.name === 'TimeoutError';
}
