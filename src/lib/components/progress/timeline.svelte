<script lang="ts">
	// Variant B: parcel-tracking style vertical timeline, one line of text per station.
	import { ACTIVE_STATES, STATE_TEXT, statusWord, type Station } from '#lib/progress.js';
	import { cn } from '#lib/utils.js';
	import Marker from './marker.svelte';

	let { stations }: { stations: Station[] } = $props();

	let nextIndex = $derived(stations.findIndex((s) => s.state === 'upcoming'));
</script>

<ol class="space-y-0.5" aria-label="Position in CRAN's queues">
	{#each stations as station, i (station.id)}
		{@const next = stations[i + 1]}
		{@const active = ACTIVE_STATES.includes(station.state)}
		{@const ahead = station.state === 'upcoming' || station.state === 'not-reached'}
		<li
			class={cn(
				'relative grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3 rounded-md px-2 py-2',
				'md:grid-cols-[1.5rem_11rem_minmax(0,1fr)_auto] md:items-center',
				active && 'bg-muted/70 dark:bg-muted/50',
				station.branch && 'mt-2'
			)}
			aria-current={active ? 'step' : undefined}
		>
			{#if next}
				<!-- Line to the next station; a gap before a side branch (Archive). -->
				<span
					aria-hidden="true"
					class={cn(
						'absolute top-[2.15rem] -bottom-1 left-[1.2rem] w-0 border-l-[1.5px] md:top-[1.9rem]',
						next.branch
							? 'border-dotted border-rose-400/60 dark:border-rose-300/40'
							: next.state === 'passed' || next.state === 'current' || next.state === 'attention'
								? 'border-muted-foreground/60'
								: next.state === 'maybe'
									? 'border-muted-foreground/50 border-dashed'
									: 'border-border'
					)}
				></span>
			{/if}

			<Marker {station} class="row-span-2 md:row-span-1" />

			<span
				class={cn(
					'pt-0.5 text-sm wrap-anywhere md:pt-0',
					active ? 'font-semibold' : ahead ? 'text-muted-foreground' : 'text-foreground/85',
					station.state === 'not-reached' && 'line-through decoration-1'
				)}
			>
				{station.label}
			</span>

			<span
				class={cn(
					'col-start-2 row-start-2 text-xs md:col-start-3 md:row-start-1',
					station.state === 'attention'
						? 'text-amber-700 dark:text-amber-300'
						: station.state === 'stopped'
							? 'text-rose-700 dark:text-rose-300'
							: 'text-muted-foreground'
				)}
			>
				{station.note ?? station.description}
			</span>

			<span
				class={cn(
					'col-start-3 row-start-1 pt-0.5 text-right text-xs whitespace-nowrap md:col-start-4 md:pt-0',
					station.state === 'attention'
						? 'font-medium text-amber-700 dark:text-amber-300'
						: station.state === 'stopped'
							? 'font-medium text-rose-700 dark:text-rose-300'
							: active
								? 'text-foreground font-medium'
								: 'text-muted-foreground'
				)}
			>
				{statusWord(station, i === nextIndex)}
				<span class="sr-only">({STATE_TEXT[station.state]})</span>
			</span>
		</li>
	{/each}
</ol>
