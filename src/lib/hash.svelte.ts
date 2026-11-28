import { page } from '$app/state';
import { on } from 'svelte/events';

/**
 * Reactive `location.hash` for the current page. Call during component initialisation.
 *
 * Follows SvelteKit navigations via `page.url`, plus native `hashchange` events. The latter are
 * needed because SvelteKit does not update `page.url` on back/forward between hash entries that
 * were created outside its router (address-bar edits, `location.hash = ...`).
 */
export function useLocationHash() {
	// Writable derived: recomputed whenever SvelteKit updates `page.url`, overwritten by `hashchange`.
	let hash = $derived(page.url.hash);

	$effect(() => on(window, 'hashchange', () => (hash = location.hash)));

	return {
		get current() {
			return hash;
		}
	};
}
