<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { format, parseISO } from 'date-fns';
	import { useLocationHash } from '#lib/hash.svelte.js';
	import {
		iso2ago,
		iso2locale,
		humanReadableMemoryUnits,
		copyToClipboard,
		cn
	} from '#lib/utils.js';
	import { clock } from '#lib/clock.svelte.js';
	import {
		CRAN_QUEUES,
		SITE_URL,
		folderQueue,
		parse_pkg_hash,
		pkg_hash_full,
		pkg_hash_name
	} from '#lib/server-data.js';
	import { cranLink, kindBadge, submissionKind } from '#lib/kind.js';
	import { folderInfo } from '#lib/progress.js';
	import { snapshots } from '#lib/stores.svelte.js';
	import KindBadge from '#lib/components/kind-badge.svelte';
	import LoadError from '#lib/components/load-error.svelte';
	import PretestLinks from '#lib/components/pretest-links.svelte';
	import SubmissionProgress from '#lib/components/submission-progress.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Link from '@lucide/svelte/icons/link';
	import X from '@lucide/svelte/icons/x';
	import { toast } from 'svelte-sonner';

	// `/pkg#name` or `/pkg#name_filetime`; follows hash changes (e.g. back/forward).
	const hash = useLocationHash();
	let pkgRef = $derived(parse_pkg_hash(hash.current));

	let pkg = $derived(snapshots.repo?.find_pkg(pkgRef.name, pkgRef.file_time));

	let kind = $derived(pkg ? kindBadge(pkg[0], true) : null);
	let cran = $derived(pkg ? cranLink(pkg[0]) : null);
	let place = $derived(pkg ? folderInfo(pkg[0].folder) : null);
	/** The package's own folder: team member and other folders share one merged queue. */
	let here = $derived(pkg ? folderQueue(pkg[1], pkg[0].folder) : []);

	/** Newest submission of each other version of this package in the queue (resubmissions). */
	let otherVersions = $derived(pkg && snapshots.repo ? snapshots.repo.other_versions(pkg[0]) : []);

	/** Shown in the copy menu; the copied value keeps the scheme. */
	const siteLabel = SITE_URL.replace(/^https?:\/\//, '');

	let showQueueInfo = $state(false);
	let copiedField: 'full' | 'name' | null = $state(null);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;

	/** Set when the clipboard API fails: the link is shown pre-selected, to copy by hand. */
	let manualCopy: { target: string; url: string } | null = $state(null);
	let manualInput: HTMLInputElement | null = $state(null);
	let copyTrigger: HTMLButtonElement | null = $state(null);
	let heading: HTMLHeadingElement | null = $state(null);

	/** The copy started from the menu, while the menu closes. */
	let pendingCopy: Promise<boolean> | null = null;

	async function handleCopy(text: string, field: 'full' | 'name') {
		const copy = copyToClipboard(text);
		pendingCopy = copy;
		const ok = await copy;
		if (ok) {
			manualCopy = null;
			copiedField = field;
			toast.success('Copied to clipboard');
			clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => (copiedField = null), 2000);
		} else {
			const target = field === 'full' ? 'this submission' : 'the newest submission with this name';
			manualCopy = { target, url: text };
		}
	}

	function closeManualCopy() {
		manualCopy = null;
		copyTrigger?.focus();
	}

	/**
	 * The menu closes as soon as an item is picked, before the clipboard answers. Hold focus until
	 * it does: on failure, focus and select the fallback field; otherwise return to the trigger.
	 */
	function onMenuCloseAutoFocus(e: Event) {
		const copy = pendingCopy;
		pendingCopy = null;
		if (!copy) return;
		e.preventDefault();
		copy.then(async () => {
			await tick();
			if (manualCopy && manualInput) {
				manualInput.focus();
				manualInput.select();
			} else {
				copyTrigger?.focus();
			}
		});
	}

	// In-page navigation (e.g. to another version) replaces the focused element: move focus to the
	// new heading. Not on the initial load.
	let previousHash: string | null = null;
	$effect(() => {
		const current = hash.current;
		if (previousHash !== null && current !== previousHash) {
			untrack(() => (manualCopy = null));
			tick().then(() => heading?.focus());
		}
		previousHash = current;
	});

	const labelClass = 'text-muted-foreground text-xs font-medium';
	/** Primary links: quiet outline pills. */
	const pillClass = cn(
		buttonVariants({ variant: 'outline', size: 'sm' }),
		'text-foreground/80 hover:text-foreground h-8 gap-1.5 font-normal'
	);
	/** Links in the "other versions" rows. */
	const quietLinkClass =
		'text-muted-foreground hover:text-foreground inline-flex items-center gap-1 rounded-sm text-xs underline-offset-2 transition-colors hover:underline';
</script>

<svelte:head>
	<title>{pkgRef.name ? `${pkgRef.name} - CRAN Submissions` : 'CRAN Submissions'}</title>
</svelte:head>

{#snippet backLink()}
	<a
		href={resolve('/')}
		class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 rounded-sm text-sm transition-colors"
	>
		<ArrowLeft class="size-3.5" aria-hidden="true" />
		All submissions
	</a>
{/snippet}

{#if !pkg}
	<h1 class="sr-only">{pkgRef.name || 'Package details'}</h1>
{/if}

{#if !snapshots.repo}
	{#if snapshots.error}
		<LoadError />
	{:else}
		<div class="animate-fade-in space-y-8" aria-hidden="true">
			<div class="space-y-4">
				<Skeleton class="h-4 w-32" />
				<Skeleton class="h-9 w-56" />
				<Skeleton class="h-3 w-40" />
			</div>
			<Skeleton class="h-36 w-full rounded-lg" />
			<div class="flex flex-wrap gap-2">
				<Skeleton class="h-8 w-40" />
				<Skeleton class="h-8 w-32" />
				<Skeleton class="h-8 w-32" />
			</div>
		</div>
	{/if}
{:else if pkg}
	{@const [sub, queue] = pkg}
	<div class="animate-fade-in space-y-8">
		<!-- 1. What: name, version, kind; quiet metadata; share -->
		<header class="space-y-4">
			<div class="flex items-center justify-between gap-4">
				{@render backLink()}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger
						bind:ref={copyTrigger}
						class={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-8 font-normal')}
					>
						{#if copiedField}
							<Check class="text-green-600 dark:text-green-500" aria-hidden="true" />
						{:else}
							<Link aria-hidden="true" />
						{/if}
						Copy link
						<ChevronDown class="opacity-60" aria-hidden="true" />
					</DropdownMenu.Trigger>
					<DropdownMenu.Content
						onCloseAutoFocus={onMenuCloseAutoFocus}
						align="end"
						collisionPadding={16}
						class="w-80 max-w-[calc(100vw-2rem)]"
					>
						<DropdownMenu.Item
							class="flex-col items-start gap-0.5"
							onSelect={() => handleCopy(SITE_URL + '/pkg' + pkg_hash_full(sub), 'full')}
						>
							<span>Track this submission</span>
							<span class="text-muted-foreground font-mono text-xs break-all">
								{siteLabel + '/pkg' + pkg_hash_full(sub)}
							</span>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex-col items-start gap-0.5"
							onSelect={() => handleCopy(SITE_URL + '/pkg' + pkg_hash_name(sub), 'name')}
						>
							<span>Track newest submission with this name</span>
							<span class="text-muted-foreground font-mono text-xs break-all">
								{siteLabel + '/pkg' + pkg_hash_name(sub)}
							</span>
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
			{#if manualCopy}
				<div class="bg-muted/40 animate-fade-in space-y-2 rounded-lg border p-3">
					<div class="flex items-start justify-between gap-2">
						<label for="manual-copy" class="text-muted-foreground pt-1.5 text-xs">
							Couldn't copy automatically. Press Ctrl+C (⌘C on Mac) to copy the link to
							{manualCopy.target}:
						</label>
						<Button
							variant="ghost"
							size="icon-sm"
							class="text-muted-foreground shrink-0"
							aria-label="Close"
							onclick={closeManualCopy}
						>
							<X aria-hidden="true" />
						</Button>
					</div>
					<Input
						id="manual-copy"
						bind:ref={manualInput}
						type="text"
						readonly
						value={manualCopy.url}
						class="bg-background font-mono text-xs"
						onfocus={(e) => e.currentTarget.select()}
						onkeydown={(e) => {
							if (e.key === 'Escape') closeManualCopy();
						}}
					/>
				</div>
			{/if}
			<div class="min-w-0 space-y-1.5">
				<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
					<h1
						bind:this={heading}
						tabindex="-1"
						class="text-3xl font-semibold tracking-tight wrap-anywhere outline-none sm:text-4xl"
					>
						{sub.pkg_name}
					</h1>
					<span class="text-muted-foreground text-lg sm:text-xl">v{sub.pkg_version}</span>
					{#if kind}
						<KindBadge {kind} focusable class="self-center" />
					{/if}
				</div>
				<p class="text-muted-foreground text-xs">
					{humanReadableMemoryUnits(sub.file_bytes)} .tar.gz
				</p>
			</div>
		</header>

		<!-- 2. Where and since when -->
		<section aria-labelledby="status-heading" class="rounded-lg border">
			<h2 id="status-heading" class="sr-only">Queue status</h2>
			<div class="border-b px-4 py-5 sm:px-5">
				<SubmissionProgress folder={sub.folder} kind={submissionKind(sub)} />
			</div>
			<dl
				class="grid grid-cols-2 gap-x-6 gap-y-5 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] sm:p-5"
			>
				<div class="col-span-2 sm:col-span-1">
					<dt class={labelClass}>Status</dt>
					<dd class="mt-1">
						<span class="block text-2xl font-semibold tracking-tight">{place?.name}</span>
						<span class="text-muted-foreground mt-0.5 block text-sm">
							{place?.description}
						</span>
					</dd>
				</div>
				<div>
					<dt class={labelClass}>Position</dt>
					<dd class="mt-1">
						<span class="block text-lg font-medium tabular-nums">
							#{here.indexOf(sub) + 1}
							<span class="text-muted-foreground text-sm font-normal">
								of {here.length} in queue
							</span>
						</span>
						<span class="text-muted-foreground mt-0.5 block text-xs">
							Oldest in queue: {iso2ago(here[0].file_time, clock.now)}
						</span>
					</dd>
				</div>
				<div>
					<dt class={labelClass}>Submitted</dt>
					<dd class="mt-1">
						<span class="block text-lg font-medium">{iso2ago(sub.file_time, clock.now)}</span>
						<time
							datetime={sub.file_time}
							title={iso2locale(sub.file_time)}
							class="text-muted-foreground mt-0.5 block text-xs"
						>
							{format(parseISO(sub.file_time), 'd MMM yyyy, HH:mm')}
						</time>
					</dd>
				</div>
			</dl>

			<div class="border-t">
				<button
					type="button"
					class="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex w-full cursor-pointer items-center gap-1.5 px-4 py-2.5 text-left text-xs transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-inset sm:px-5"
					aria-expanded={showQueueInfo}
					aria-controls="queue-info"
					onclick={() => (showQueueInfo = !showQueueInfo)}
				>
					<ChevronRight
						class={cn(
							'size-3.5 transition-transform motion-reduce:transition-none',
							showQueueInfo && 'rotate-90'
						)}
						aria-hidden="true"
					/>
					About {queue.info === CRAN_QUEUES.other ? 'this folder' : `the ${queue.info.name} queue`}
				</button>
				<div
					id="queue-info"
					class="animate-fade-in space-y-2 px-4 pb-4 sm:px-5"
					hidden={!showQueueInfo}
				>
					<p class="text-foreground/80 max-w-prose text-sm leading-relaxed">
						{queue.info.longdescription}
					</p>
					<p class="max-w-prose text-xs">
						<a
							href={queue.info.reference}
							class="text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors"
						>
							{queue.info.reference_label}
						</a>
					</p>
				</div>
			</div>
		</section>

		<!-- 3. Links (pretest links are looked up lazily; hidden if unavailable) -->
		<section aria-labelledby="links-heading" class="space-y-3">
			<h2 id="links-heading" class={labelClass}>Links</h2>
			<div class="flex flex-wrap items-center gap-2">
				{#if cran}
					<a href={cran.href} class={pillClass}>
						{cran.label}
						<ExternalLink class="size-3 opacity-60" aria-hidden="true" />
					</a>
				{/if}
				<a href={'https://cran.r-project.org/incoming/' + sub.folder} class={pillClass}>
					CRAN incoming
					<ExternalLink class="size-3 opacity-60" aria-hidden="true" />
				</a>
				<PretestLinks {sub} linkClass={pillClass} />
			</div>
		</section>

		<!-- Other versions of this package that are also in the queue -->
		{#if otherVersions.length > 0}
			<section aria-labelledby="versions-heading" class="space-y-3">
				<h2 id="versions-heading" class={labelClass}>Other versions in the queue</h2>
				<ul class="divide-y rounded-lg border">
					{#each otherVersions as [other, otherQueue] (other.pkg_version)}
						<li class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
							<a
								href={resolve('pkg') + pkg_hash_full(other)}
								class="rounded-sm text-sm font-medium underline-offset-2 hover:underline"
							>
								v{other.pkg_version}
							</a>
							<span class="text-muted-foreground text-xs">{otherQueue.info.name}</span>
							<span class="text-muted-foreground text-xs">
								{iso2ago(other.file_time, clock.now)}
							</span>
							<PretestLinks sub={other} linkClass={quietLinkClass} class="gap-x-3 sm:ml-auto" />
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>
{:else}
	<div class="animate-fade-in space-y-4">
		{@render backLink()}
		<p class="text-muted-foreground">This package does not exist (anymore?).</p>
	</div>
{/if}
