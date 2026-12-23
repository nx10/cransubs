<script lang="ts">
	// Variant A: horizontal dots-and-line stepper (vertical on small screens).
	import { ACTIVE_STATES, STATE_TEXT, type Station, type StationState } from '#lib/progress.js';
	import { cn } from '#lib/utils.js';
	import Marker from './marker.svelte';

	let { stations }: { stations: Station[] } = $props();

	const REACHED: StationState[] = ['passed', 'current', 'attention'];
</script>

<ol class="flex flex-col md:flex-row" aria-label="Position in CRAN's queues">
	{#each stations as station, i (station.id)}
		{@const next = stations[i + 1]}
		{@const active = ACTIVE_STATES.includes(station.state)}
		<li
			class={cn(
				'relative flex gap-3 pb-4 last:pb-0 md:flex-1 md:flex-col md:gap-2 md:pb-0',
				station.branch &&
					'mt-1 border-t border-dashed pt-4 md:mt-0 md:ml-2 md:border-t-0 md:border-l md:pt-0 md:pl-5'
			)}
			aria-current={active ? 'step' : undefined}
		>
			{#if next && !next.branch}
				<!-- Connector to the next station: solid if reached, dashed if it may have been skipped. -->
				<span
					aria-hidden="true"
					class={cn(
						'absolute top-7 bottom-1 left-[11.25px] w-0 border-l-[1.5px] md:top-[11.25px] md:right-1.5 md:bottom-auto md:left-8 md:h-0 md:w-auto md:border-t-[1.5px] md:border-l-0',
						REACHED.includes(next.state)
							? 'border-muted-foreground/70'
							: next.state === 'maybe'
								? 'border-muted-foreground/60 border-dashed'
								: 'border-border'
					)}
				></span>
			{/if}

			<Marker {station} />

			<div class="min-w-0 pt-0.5 md:pt-0 md:pr-3">
				<span
					class={cn(
						'block text-sm wrap-anywhere',
						active ? 'text-foreground font-semibold' : 'text-muted-foreground',
						station.state === 'not-reached' && 'line-through decoration-1'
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
				{:else if station.state === 'maybe'}
					<span class="text-muted-foreground block text-xs" aria-hidden="true">
						{station.optional ? 'Optional' : 'Maybe reached'}
					</span>
				{:else if station.state === 'not-reached'}
					<span class="text-muted-foreground block text-xs" aria-hidden="true">Not reached</span>
				{/if}
				<span class="sr-only">({STATE_TEXT[station.state]})</span>
			</div>
		</li>
	{/each}
</ol>
