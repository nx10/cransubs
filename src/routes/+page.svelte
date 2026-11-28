<script lang="ts">
	import { resolve } from '$app/paths';
	import { useLocationHash } from '#lib/hash.svelte.js';
	import { iso2ago } from '#lib/utils.js';
	import { clock } from '#lib/clock.svelte.js';
	import {
		latestPublicationTile,
		pkg_hash_full,
		safeDecodeURIComponent
	} from '#lib/server-data.js';
	import { kindBadge, kindCounts } from '#lib/kind.js';
	import { snapshots } from '#lib/stores.svelte.js';
	import KindBadge from '#lib/components/kind-badge.svelte';
	import LoadError from '#lib/components/load-error.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import Search from '@lucide/svelte/icons/search';
	import Package from '@lucide/svelte/icons/package';
	import Clock from '@lucide/svelte/icons/clock';
	import Hourglass from '@lucide/svelte/icons/hourglass';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	// `/#term` pre-fills the search. Follows hash changes (e.g. back/forward); typing overrides it.
	const hash = useLocationHash();
	let search = $derived(safeDecodeURIComponent(hash.current.substring(1)));

	let subrepoFiltered = $derived(snapshots.repo?.filter(search) ?? null);

	let stats = $derived(snapshots.repo?.summary_stats() ?? null);

	// Hidden when the server sends no (valid) `latest_publication`, e.g. older servers.
	let latest = $derived(latestPublicationTile(snapshots.repo?.latest_publication, clock.now));

	/** Kinds counted in queue headers; updates are the common case and not counted. */
	const COUNTED_KINDS = ['new', 'unarchival'] as const;

	let expandedNames: Set<string> = $state(new Set());

	function expandQueue(queueName: string) {
		expandedNames = new Set([...expandedNames, queueName]);
	}
</script>

<svelte:head>
	<title>CRAN Submissions</title>
</svelte:head>

<h1 class="sr-only">CRAN incoming submission queue</h1>

<!-- Search -->
<div class="animate-fade-in relative">
	<label for="search" class="sr-only">Search packages</label>
	<Search
		class="text-muted-foreground absolute top-0 bottom-0 left-3 my-auto size-4"
		aria-hidden="true"
	/>
	<Input
		id="search"
		type="text"
		placeholder="Search packages..."
		class="border-border/60 bg-muted/30 pl-10 transition-all duration-200 focus:shadow-sm focus:ring-2"
		bind:value={search}
	/>
</div>

<!-- Stats summary -->
{#if stats}
	{@const data = stats}
	<div
		class="text-muted-foreground animate-fade-in-up mt-5 flex flex-wrap items-stretch justify-center gap-6 sm:justify-start"
		style="animation-delay: 50ms"
	>
		<div class="flex items-center gap-2">
			<Package class="size-4 opacity-60" />
			<div>
				<div class="text-foreground text-sm font-semibold">{data.totalPackages}</div>
				<div class="text-xs">total packages</div>
			</div>
		</div>
		<div class="bg-border hidden h-8 w-px self-center sm:block" aria-hidden="true"></div>
		<div class="flex items-center gap-2">
			<Clock class="size-4 opacity-60" />
			<div>
				<div class="text-foreground text-sm font-semibold">
					{iso2ago(data.newestTime, clock.now)}
				</div>
				<div class="text-xs">newest submission</div>
			</div>
		</div>
		<div class="bg-border hidden h-8 w-px self-center sm:block" aria-hidden="true"></div>
		<div class="flex items-center gap-2">
			<Hourglass class="size-4 opacity-60" />
			<div>
				<div class="text-foreground text-sm font-semibold">
					{iso2ago(data.oldestTime, clock.now)}
				</div>
				<div class="text-xs">oldest submission</div>
			</div>
		</div>
		{#if latest}
			<div class="bg-border hidden h-8 w-px self-center sm:block" aria-hidden="true"></div>
			<div class="flex items-center gap-2">
				<PackageCheck class="size-4 opacity-60" />
				<div>
					<div class="text-foreground text-sm font-semibold">
						<time datetime={latest.time}>{latest.ago}</time>
					</div>
					<div class="text-xs">
						last on CRAN:
						<a
							href={latest.href}
							class="hover:text-foreground underline transition-colors"
							title="{latest.pkg_name} {latest.pkg_version} on CRAN"
						>
							{latest.pkg_name}
						</a>
					</div>
				</div>
			</div>
		{/if}
	</div>
{/if}

<!-- Queues -->
{#if subrepoFiltered}
	{@const subrepo = subrepoFiltered}
	<div class="mt-8 space-y-2">
		{#each subrepo.queues as queue, idx (queue.info.name)}
			{@const counts = kindCounts(queue.queue)}
			<section class="animate-fade-in-up" style="animation-delay: {Math.min(idx * 50, 300)}ms">
				<!-- Queue header -->
				<div class="mb-1 flex items-baseline gap-2.5 pt-5 pb-2">
					<h2 class="text-foreground text-lg font-semibold">
						<Tooltip.Root>
							<Tooltip.Trigger class="cursor-default">{queue.info.name}</Tooltip.Trigger>
							<Tooltip.Portal>
								<Tooltip.Content>
									<p class="max-w-xs text-sm">{queue.info.description}</p>
								</Tooltip.Content>
							</Tooltip.Portal>
						</Tooltip.Root>
					</h2>
					<Badge variant="secondary" class="text-xs font-normal">{queue.queue.length}</Badge>
					{#each COUNTED_KINDS as kind (kind)}
						{#if counts[kind] > 0}
							<KindBadge {kind} count={counts[kind]} focusable class="self-center" />
						{/if}
					{/each}
					<span class="text-muted-foreground hidden text-sm sm:inline">
						{queue.info.description}
					</span>
				</div>

				<!-- Submission rows -->
				<div class="rounded-lg border">
					{#each queue.queue as sub, idx_sub (sub.pkg_name + sub.file_time)}
						{#if expandedNames.has(queue.info.name) || idx_sub < 5 || idx_sub > queue.queue.length - 6}
							{@const kind = kindBadge(sub)}
							<a
								href={resolve('pkg') + pkg_hash_full(sub)}
								class="hover:bg-muted/50 flex items-center gap-2 border-b px-4 py-2 transition-colors last:border-b-0 sm:gap-3"
							>
								<span
									class="text-muted-foreground hidden w-10 text-right font-mono text-xs sm:inline-block"
								>
									#{sub.original_position ?? idx_sub + 1}
								</span>
								<span class="text-foreground min-w-0 flex-shrink-0 text-sm font-medium">
									{sub.pkg_name}
								</span>
								<span class="text-muted-foreground text-xs">{sub.pkg_version}</span>
								{#if kind}
									<KindBadge {kind} />
								{/if}
								<span class="text-muted-foreground ml-auto flex-shrink-0 text-xs">
									{iso2ago(sub.file_time, clock.now)}
								</span>
							</a>
						{:else if idx_sub === 5}
							<button
								type="button"
								class="text-muted-foreground hover:text-foreground hover:bg-muted/50 flex w-full cursor-pointer items-center justify-center gap-1 border-b py-2 text-sm transition-colors"
								onclick={() => expandQueue(queue.info.name)}
							>
								<ChevronDown class="size-3.5" />
								Show {queue.queue.length - 10} more
							</button>
						{/if}
					{/each}
				</div>
			</section>
		{:else}
			<p class="text-muted-foreground mt-8 text-center text-sm">
				{search ? 'No submissions match your search.' : 'The submission queue is currently empty.'}
			</p>
		{/each}
	</div>
{:else if snapshots.error}
	<LoadError class="mt-8" />
{:else}
	<div class="mt-8 space-y-6">
		{#each [0, 1, 2] as i (i)}
			<div class="space-y-3">
				<Skeleton class="h-6 w-40" />
				<Skeleton class="h-3 w-56" />
				<Skeleton class="h-48 w-full rounded-lg" />
			</div>
		{/each}
	</div>
{/if}
