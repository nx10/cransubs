<script lang="ts">
	import { fetchPretest, pretestCache, type PretestResult } from '$lib/pretest.js';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';

	let {
		pkg,
		version,
		showVersion = false
	}: {
		pkg: string;
		version: string;
		/** Prefix with the version (for other submitted versions of the package). */
		showVersion?: boolean;
	} = $props();

	let result: PretestResult | 'loading' = $state('loading');
	/** The spinner appears only if the lookup takes a moment, so fast 404s don't flash it. */
	let showSpinner = $state(false);

	// Runs after render and again only if pkg/version change (not on every snapshot poll, since
	// those are compared by value). Navigating away aborts the request.
	$effect(() => {
		const p = pkg;
		const v = version;
		const cached = pretestCache.get(p, v);
		if (cached) {
			result = cached;
			return;
		}
		result = 'loading';
		showSpinner = false;
		const spinnerTimer = setTimeout(() => (showSpinner = true), 400);
		const controller = new AbortController();
		void fetchPretest(p, v, { signal: controller.signal }).then((r) => {
			if (controller.signal.aborted) return;
			pretestCache.set(p, v, r);
			result = r;
			clearTimeout(spinnerTimer);
		});
		return () => {
			clearTimeout(spinnerTimer);
			controller.abort();
		};
	});

	const linkClass =
		'text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm underline transition-colors';
</script>

{#if result === 'loading' ? showSpinner : result.status !== 'unavailable'}
	<span
		class="{showVersion ? 'flex' : 'inline-flex'} flex-wrap items-center gap-x-4 gap-y-1"
		aria-live="polite"
	>
		{#if showVersion}
			<span class="text-muted-foreground font-mono text-xs">v{version}:</span>
		{/if}
		{#if result === 'loading'}
			<span class="text-muted-foreground inline-flex items-center gap-1.5 text-sm">
				<LoaderCircle class="size-3 animate-spin" aria-hidden="true" />
				Looking for pretest results…
			</span>
		{:else if result.status === 'found'}
			<a href={result.links.results} class={linkClass}>
				Pretest results
				<ExternalLink class="size-3" />
			</a>
			{#if result.links.windows}
				<a href={result.links.windows} class={linkClass}>
					Windows check log
					<ExternalLink class="size-3" />
				</a>
			{/if}
			{#if result.links.debian}
				<a href={result.links.debian} class={linkClass}>
					Debian check log
					<ExternalLink class="size-3" />
				</a>
			{/if}
		{:else}
			<span class="text-muted-foreground text-sm">No pretest results yet</span>
		{/if}
	</span>
{/if}
