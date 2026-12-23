<script lang="ts">
	// Variant C: compact segmented progress bar. On small screens only the current segment is
	// labelled (and wider); the other labels stay available to screen readers.
	import { ACTIVE_STATES, STATE_TEXT, statusWord, type Station } from '#lib/progress.js';
	import { cn } from '#lib/utils.js';
	import X from '@lucide/svelte/icons/x';

	let { stations }: { stations: Station[] } = $props();

	let nextIndex = $derived(stations.findIndex((s) => s.state === 'upcoming'));

	/** Diagonal stripes: "may have been skipped", without relying on colour. */
	const STRIPES =
		'bg-[repeating-linear-gradient(135deg,var(--color-muted-foreground)_0_3px,transparent_3px_6px)] opacity-60';
</script>

<ol class="flex items-start gap-1" aria-label="Position in CRAN's queues">
	{#each stations as station, i (station.id)}
		{@const active = ACTIVE_STATES.includes(station.state)}
		<li
			class={cn(
				'min-w-0 flex-1 md:flex-1',
				active && 'flex-[3] md:flex-1',
				station.branch && 'ml-2 md:ml-3'
			)}
			aria-current={active ? 'step' : undefined}
		>
			<span
				aria-hidden="true"
				class={cn(
					'mt-1 block rounded-full',
					active ? 'h-2.5' : 'mt-1.5 h-1.5',
					station.state === 'passed' && 'bg-foreground/70',
					station.state === 'maybe' && STRIPES,
					station.state === 'current' && 'bg-foreground',
					station.state === 'attention' && 'bg-amber-500 dark:bg-amber-400',
					station.state === 'stopped' && 'bg-rose-500 dark:bg-rose-400',
					station.state === 'upcoming' && 'bg-muted dark:bg-muted',
					station.state === 'upcoming' &&
						station.optional &&
						'outline-muted-foreground/30 bg-transparent outline-1 -outline-offset-1 outline-dashed dark:bg-transparent',
					station.state === 'not-reached' && 'bg-muted/50'
				)}
			>
			</span>
			<span class={cn('mt-2 block md:pr-2', !active && 'max-md:sr-only')}>
				<span
					class={cn(
						'flex items-center gap-1 text-xs wrap-anywhere',
						active ? 'text-foreground font-semibold' : 'text-muted-foreground',
						station.state === 'not-reached' && 'line-through decoration-1'
					)}
				>
					{#if station.state === 'stopped'}
						<X class="size-3 shrink-0 text-rose-700 dark:text-rose-300" aria-hidden="true" />
					{/if}
					{station.label}
				</span>
				<span
					class={cn(
						'block text-[11px] leading-tight',
						station.state === 'attention'
							? 'text-amber-700 dark:text-amber-300'
							: station.state === 'stopped'
								? 'text-rose-700 dark:text-rose-300'
								: 'text-muted-foreground'
					)}
				>
					{station.note ?? statusWord(station, i === nextIndex)}
				</span>
				<span class="sr-only">({STATE_TEXT[station.state]})</span>
			</span>
		</li>
	{/each}
</ol>
