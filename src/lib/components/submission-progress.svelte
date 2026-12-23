<script lang="ts" module>
	import type { StationState } from '#lib/progress.js';

	/** For screen readers: the state is never conveyed by colour or shape alone. */
	const STATE_TEXT: Record<StationState, string> = {
		passed: 'passed',
		maybe: 'behind, may have been skipped',
		current: 'current station',
		attention: 'current station, the maintainer needs to act',
		stopped: 'ended here',
		upcoming: 'ahead',
		'not-reached': 'not reached'
	};

	const ACTIVE: StationState[] = ['current', 'attention', 'stopped'];
	const BEHIND: StationState[] = ['passed', 'maybe', 'current', 'attention'];
</script>

<script lang="ts">
	import { submissionStations } from '#lib/progress.js';
	import { cn } from '#lib/utils.js';
	import X from '@lucide/svelte/icons/x';

	let { folder, class: className = '' }: { folder: string; class?: string } = $props();

	let stations = $derived(submissionStations(folder));
</script>

<ol class={cn('flex flex-col md:flex-row', className)} aria-label="Position in CRAN's queues">
	{#each stations as station, i (station.id)}
		{@const next = stations[i + 1]}
		{@const active = ACTIVE.includes(station.state)}
		<li
			class={cn(
				'relative flex gap-3 pb-4 last:pb-0 md:flex-1 md:flex-col md:gap-2 md:pb-0',
				station.branch &&
					'mt-1 border-t border-dashed pt-4 md:mt-0 md:ml-2 md:border-t-0 md:border-l md:pt-0 md:pl-5'
			)}
			aria-current={active ? 'step' : undefined}
		>
			{#if next && !next.branch}
				<!-- Connector to the next station: vertical on small screens, horizontal from md. -->
				<span
					aria-hidden="true"
					class={cn(
						'absolute top-7 bottom-1 left-[11.5px] w-px md:top-[11.5px] md:right-1.5 md:bottom-auto md:left-8 md:h-px md:w-auto',
						BEHIND.includes(next.state) ? 'bg-muted-foreground/60' : 'bg-border'
					)}
				></span>
			{/if}

			<!-- Marker -->
			<span aria-hidden="true" class="relative flex size-6 shrink-0 items-center justify-center">
				{#if station.state === 'passed'}
					<span class="bg-muted-foreground size-2.5 rounded-full"></span>
				{:else if station.state === 'maybe'}
					<span
						class="border-muted-foreground/70 bg-background size-3 rounded-full border-[1.5px] border-dashed"
					></span>
				{:else if station.state === 'current' || station.state === 'attention'}
					{@const attention = station.state === 'attention'}
					{@const tone = attention ? 'border-amber-600 dark:border-amber-400' : 'border-foreground'}
					<span
						class={cn(
							'absolute inset-0 rounded-full border-2 opacity-40 motion-safe:animate-ping',
							tone
						)}
					></span>
					<span
						class={cn(
							'bg-background relative flex size-6 items-center justify-center rounded-full border-2',
							tone
						)}
					>
						<span
							class={cn(
								'size-2 rounded-full',
								attention ? 'bg-amber-600 dark:bg-amber-400' : 'bg-foreground'
							)}
						></span>
					</span>
				{:else if station.state === 'stopped'}
					<span
						class="flex size-6 items-center justify-center rounded-full border border-rose-400/70 bg-rose-50 text-rose-700 dark:border-rose-300/50 dark:bg-rose-300/10 dark:text-rose-300"
					>
						<X class="size-3.5" strokeWidth={3} />
					</span>
				{:else}
					<span class="border-muted-foreground/40 bg-background size-3 rounded-full border-[1.5px]"
					></span>
				{/if}
			</span>

			<!-- Label -->
			<div class="min-w-0 pt-0.5 md:pt-0 md:pr-3">
				<span
					class={cn(
						'block text-sm wrap-anywhere',
						active ? 'text-foreground font-semibold' : 'text-muted-foreground'
					)}
				>
					{#if station.options}
						{@const chosen = station.options.find((o) => o.current)}
						<span aria-hidden="true">
							{#each station.options as option, j (option.label)}
								{#if j > 0}<span class="text-muted-foreground px-1 font-normal">/</span>{/if}
								<span class={cn(active && !option.current && 'text-muted-foreground font-normal')}>
									{option.label}
								</span>
							{/each}
						</span>
						<span class="sr-only">{chosen ? chosen.label : station.label}</span>
					{:else}
						{station.label}
					{/if}
				</span>
				{#if station.note}
					<span
						class={cn(
							'block text-xs',
							station.state === 'attention'
								? 'text-amber-700 dark:text-amber-300'
								: station.state === 'stopped'
									? 'text-rose-700 dark:text-rose-300'
									: 'text-muted-foreground'
						)}
					>
						{station.note}
					</span>
				{:else if station.state === 'not-reached'}
					<span class="text-muted-foreground block text-xs" aria-hidden="true">Not reached</span>
				{/if}
				<span class="sr-only">({STATE_TEXT[station.state]})</span>
			</div>
		</li>
	{/each}
</ol>
