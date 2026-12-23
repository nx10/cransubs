<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toggleTheme, getIsDark } from '#lib/theme.svelte.js';
	import { effectiveUpdateInterval, snapshots } from '#lib/stores.svelte.js';
	import { formatSeconds, iso2ago } from '#lib/utils.js';
	import { clock } from '#lib/clock.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import { TooltipProvider } from '#lib/components/ui/tooltip/index.js';
	import Sun from '@lucide/svelte/icons/sun';
	import Moon from '@lucide/svelte/icons/moon';
	import Package from '@lucide/svelte/icons/package';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	let { children } = $props();

	// Polling only ever runs in the browser, never during prerendering.
	onMount(() => {
		const stopSnapshots = snapshots.start();
		const stopClock = clock.start();
		return () => {
			stopSnapshots();
			stopClock();
		};
	});
</script>

<Toaster />
<TooltipProvider>
	<div class="flex min-h-screen flex-col">
		<!-- Sticky navbar -->
		<header class="bg-background/80 sticky top-0 z-50 border-b backdrop-blur-lg">
			<nav class="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
				<a
					href={resolve('/')}
					class="text-foreground text-lg font-semibold tracking-tight whitespace-nowrap transition-colors hover:opacity-80"
				>
					CRAN Submissions
				</a>

				<div class="flex items-center gap-1">
					{#if snapshots.stale}
						<button
							type="button"
							class="mr-2 flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-500/10 disabled:cursor-default dark:text-amber-400"
							title="{snapshots.error?.message} Click to retry."
							aria-label="Refresh failed, data may be stale. Retry now."
							onclick={() => snapshots.refresh()}
							disabled={snapshots.loading}
						>
							<TriangleAlert class="size-3" aria-hidden="true" />
							<span class="hidden sm:inline">Refresh failed, data may be stale</span>
							<span class="sm:hidden">Stale</span>
						</button>
					{/if}

					{#if snapshots.repo}
						<div
							class="bg-muted text-muted-foreground mr-2 flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors"
						>
							<Package class="size-3" aria-hidden="true" />
							<span>
								{snapshots.repo.total_packages}<span class="sr-only sm:not-sr-only">
									&nbsp;packages
								</span>
							</span>
						</div>
					{/if}

					<a
						href={resolve('about')}
						class="text-muted-foreground hover:text-foreground rounded-md px-3 py-1.5 text-sm transition-colors"
						class:text-foreground={page.url.pathname.includes('/about')}
					>
						About
					</a>

					<Button
						variant="ghost"
						size="icon-sm"
						onclick={toggleTheme}
						aria-label="Toggle dark mode"
						class="ml-1"
					>
						{#if getIsDark()}
							<Sun class="size-4" />
						{:else}
							<Moon class="size-4" />
						{/if}
					</Button>
				</div>
			</nav>
		</header>

		<!-- Main content -->
		<main class="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
			{@render children()}
		</main>

		<!-- Footer -->
		<footer class="border-t">
			<div
				class="text-muted-foreground mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs"
			>
				{#if snapshots.repo}
					{@const repo = snapshots.repo}
					<span>
						Updated {iso2ago(repo.capture_time, clock.now)} in {formatSeconds(
							repo.capture_duration / 1000
						)}. Refreshes every {formatSeconds(effectiveUpdateInterval(repo.update_interval))}.
					</span>
				{/if}

				<div class="flex items-center gap-3">
					<a
						href="https://github.com/nx10/cransubs"
						class="hover:text-foreground transition-colors"
					>
						GitHub
					</a>
					<a
						href="https://github.com/nx10/cransubs/issues"
						class="hover:text-foreground transition-colors"
					>
						Report Issue
					</a>
				</div>
			</div>
		</footer>
	</div>
</TooltipProvider>
