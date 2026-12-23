<script lang="ts">
	import { untrack } from 'svelte';
	import { browser } from '$app/env';
	import { fetchPretest, pretestCache, PretestWatcher, type PretestResult } from '#lib/pretest.js';
	import type { Submission } from '#lib/types.js';
	import { cn } from '#lib/utils.js';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';

	let {
		sub,
		linkClass,
		class: className = ''
	}: {
		sub: Pick<Submission, 'pkg_name' | 'pkg_version' | 'file_time' | 'folder'>;
		/** Classes for each link, so they match the links next to them. */
		linkClass: string;
		class?: string;
	} = $props();

	let result: PretestResult | 'loading' = $state('loading');
	/** The spinner appears only if the lookup takes a moment, so fast 404s don't flash it. */
	let showSpinner = $state(false);

	// Compared by value, so snapshot polls (new objects, same submission) don't restart the lookup.
	let pkg = $derived(sub.pkg_name);
	let version = $derived(sub.pkg_version);
	let fileTime = $derived(sub.file_time);
	let folder = $derived(sub.folder);

	/** Package and version of the previous run, to tell a folder move from a different package. */
	let shownFor: string | null = null;

	// Runs after render. Navigating away (or to another submission) stops it and aborts the request.
	$effect(() => {
		const key = { pkg, version, file_time: fileTime, folder };
		const id = JSON.stringify([pkg, version]);
		// Same package and version (it moved folder or was re-uploaded): keep showing what we had
		// while re-checking. Otherwise start over.
		const previous = untrack(() => result);
		const shown = id === shownFor && previous !== 'loading' ? previous : null;
		shownFor = id;
		let spinnerTimer: ReturnType<typeof setTimeout> | undefined;
		if (!shown) {
			result = 'loading';
			showSpinner = false;
			spinnerTimer = setTimeout(() => (showSpinner = true), 400);
		}
		const watcher = new PretestWatcher(
			key,
			(r) => {
				clearTimeout(spinnerTimer);
				result = r;
			},
			{
				fetch: (k, signal) => fetchPretest(k.pkg, k.version, { signal }),
				cache: pretestCache,
				now: () => Date.now(),
				setTimeout: (fn, ms) => setTimeout(fn, ms),
				clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
				document: browser ? document : undefined
			},
			shown
		);
		watcher.start();
		return () => {
			clearTimeout(spinnerTimer);
			watcher.stop();
		};
	});
</script>

{#if result === 'loading' ? showSpinner : result.status !== 'unavailable'}
	<span class={cn('inline-flex flex-wrap items-center gap-2', className)} aria-live="polite">
		{#if result === 'loading'}
			<span class="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
				<LoaderCircle class="size-3 motion-safe:animate-spin" aria-hidden="true" />
				Looking for pretest results…
			</span>
		{:else if result.status === 'found'}
			<a href={result.links.results} class={linkClass}>
				Pretest results
				<ExternalLink class="size-3 opacity-60" aria-hidden="true" />
			</a>
			{#if result.links.windows}
				<a href={result.links.windows} class={linkClass}>
					Windows check log
					<ExternalLink class="size-3 opacity-60" aria-hidden="true" />
				</a>
			{/if}
			{#if result.links.debian}
				<a href={result.links.debian} class={linkClass}>
					Debian check log
					<ExternalLink class="size-3 opacity-60" aria-hidden="true" />
				</a>
			{/if}
		{:else}
			<span class="text-muted-foreground text-xs">No pretest results yet</span>
		{/if}
	</span>
{/if}
