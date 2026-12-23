<script lang="ts">
	import type { Station } from '#lib/progress.js';
	import { cn } from '#lib/utils.js';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';

	/**
	 * A station marker in a 24px box. Shape carries the meaning: check (passed), filled dot
	 * (went through, outcome unknown), dashed ring (optional), ring with a dot (here), cross (ended), plain ring (ahead or unknown).
	 * Decorative: the list text says the state.
	 */
	let { station, class: className = '' }: { station: Station; class?: string } = $props();
</script>

<span
	aria-hidden="true"
	class={cn('relative flex size-6 shrink-0 items-center justify-center', className)}
>
	{#if station.state === 'passed'}
		<span
			class="bg-foreground/75 text-background flex size-4 items-center justify-center rounded-full"
		>
			<Check class="size-2.5" strokeWidth={3.5} />
		</span>
	{:else if station.state === 'visited'}
		<span class="bg-muted-foreground size-3 rounded-full"></span>
	{:else if station.state === 'maybe'}
		<span
			class="border-muted-foreground/80 bg-background size-3.5 rounded-full border-[1.5px] border-dashed"
		></span>
	{:else if station.state === 'current' || station.state === 'attention'}
		{@const attention = station.state === 'attention'}
		{@const tone = attention ? 'border-amber-600 dark:border-amber-400' : 'border-foreground'}
		<span
			class={cn('absolute inset-0 rounded-full border-2 opacity-40 motion-safe:animate-ping', tone)}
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
		<span
			class={cn(
				'bg-background size-3 rounded-full border-[1.5px]',
				station.state === 'not-reached'
					? 'border-muted-foreground/25'
					: 'border-muted-foreground/40',
				station.state === 'upcoming' && station.optional && 'border-dashed'
			)}
		></span>
	{/if}
</span>
