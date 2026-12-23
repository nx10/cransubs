<script lang="ts">
	// Variant D: "metro map". The main line runs Pretest → Publish; the manual queue is a fork
	// (Newbies for new and unarchived packages, Inspect for updates) and Archive is a second
	// terminus. Horizontal from md, vertical below. Lines are drawn in an aria-hidden SVG; the
	// ordered list carries the stations.
	import { ACTIVE_STATES, STATE_TEXT, type Station, type StationState } from '#lib/progress.js';
	import { CRAN_QUEUES } from '#lib/server-data.js';
	import { cn } from '#lib/utils.js';
	import X from '@lucide/svelte/icons/x';
	import Marker from './marker.svelte';

	let { stations }: { stations: Station[] } = $props();

	/** Horizontal layout: label band above lane 0, lane 1 below. */
	const H = 150;
	const L0 = 64;
	const L1 = 100;
	/** Vertical layout: row height and lane x positions. */
	const R = 52;
	const X0 = 12;
	const X1 = 40;

	let main = $derived(stations.filter((s) => !s.branch));
	let archive = $derived(stations.find((s) => s.branch) ?? null);
	let fork = $derived(main.findIndex((s) => ['newbies', 'inspect', 'manual'].includes(s.id)));

	/** The manual queue this package's route does not take (or, kind unknown, the other one). */
	let alt = $derived.by(() => {
		const s = main[fork];
		if (!s) return null;
		if (s.id === 'newbies') return { label: CRAN_QUEUES.inspect.name, why: 'for updates' };
		if (s.id === 'inspect') return { label: CRAN_QUEUES.newbies.name, why: 'for new packages' };
		const other = s.options?.find((o) => !o.current && s.options?.some((p) => p.current));
		return { label: other?.label ?? CRAN_QUEUES.inspect.name, why: 'kind unknown' };
	});
	/** Kind unknown: lane 0 shows the current alternative, or Newbies. */
	function forkLabel(s: Station) {
		return s.options ? (s.options.find((o) => o.current)?.label ?? s.options[0].label) : s.label;
	}

	let width = $state(0);
	const x = (i: number) => ((i + 0.5) / main.length) * width;
	const vy = (i: number) => i * R + R / 2;

	type Tone = 'reached' | 'maybe' | 'ahead' | 'off' | 'stopped';
	function tone(state: StationState): Tone {
		if (state === 'passed' || state === 'current' || state === 'attention') return 'reached';
		if (state === 'maybe') return 'maybe';
		if (state === 'stopped') return 'stopped';
		return state === 'not-reached' ? 'off' : 'ahead';
	}
	const STROKE: Record<Tone, string> = {
		reached: 'stroke-foreground/70',
		maybe: 'stroke-muted-foreground/60 [stroke-dasharray:6_5]',
		ahead: 'stroke-border',
		off: 'stroke-muted-foreground/30 [stroke-dasharray:1_6] [stroke-width:2]',
		stopped: 'stroke-rose-500 dark:stroke-rose-400'
	};

	interface Seg {
		d: string;
		tone: Tone;
	}

	/** S-curve from (x1, y1) to (x2, y2), horizontal tangents. */
	const sh = (x1: number, y1: number, x2: number, y2: number) => {
		const m = (x1 + x2) / 2;
		return `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`;
	};
	/** S-curve with vertical tangents. */
	const sv = (x1: number, y1: number, x2: number, y2: number) => {
		const m = (y1 + y2) / 2;
		return `M${x1},${y1} C${x1},${m} ${x2},${m} ${x2},${y2}`;
	};

	// Kind unknown, and past the fork: either branch may have been taken. Otherwise the branch
	// not taken is off the route.
	let altTone = $derived<Tone>(
		main[fork]?.options && main[fork].state === 'maybe' ? 'maybe' : 'off'
	);
	let archiveTone = $derived<Tone>(archive ? 'stopped' : 'off');

	let hSegs = $derived.by((): Seg[] => {
		if (!width) return [];
		const segs: Seg[] = [];
		for (let i = 0; i + 1 < main.length; i++) {
			segs.push({ d: `M${x(i)},${L0} L${x(i + 1)},${L0}`, tone: tone(main[i + 1].state) });
		}
		if (fork > 0 && fork + 1 < main.length) {
			segs.push({ d: sh(x(fork - 1), L0, x(fork), L1), tone: altTone });
			segs.push({ d: sh(x(fork), L1, x(fork + 1), L0), tone: altTone });
		}
		const last = main.length - 1;
		segs.push({ d: sh(x(last - 1), L0, x(last), L1), tone: archiveTone });
		return segs;
	});

	let vSegs = $derived.by((): Seg[] => {
		const segs: Seg[] = [];
		for (let i = 0; i + 1 < main.length; i++) {
			segs.push({ d: `M${X0},${vy(i)} L${X0},${vy(i + 1)}`, tone: tone(main[i + 1].state) });
		}
		if (fork > 0 && fork + 1 < main.length) {
			segs.push({ d: sv(X0, vy(fork - 1), X1, vy(fork)), tone: altTone });
			segs.push({ d: sv(X1, vy(fork), X0, vy(fork + 1)), tone: altTone });
		}
		const last = main.length - 1;
		segs.push({
			d: `${sv(X0, vy(last - 1), X1, vy(last))} L${X1},${vy(last + 1)}`,
			tone: archiveTone
		});
		return segs;
	});

	/** Draw the lines that matter last, on top. */
	const ORDER: Tone[] = ['off', 'ahead', 'maybe', 'reached', 'stopped'];
	const sorted = (segs: Seg[]) =>
		segs.toSorted((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone));

	const labelTone = (s: Station) =>
		ACTIVE_STATES.includes(s.state)
			? 'text-foreground font-semibold'
			: s.state === 'passed' || s.state === 'maybe'
				? 'text-foreground/80'
				: 'text-muted-foreground';
	const noteTone = (s: Station) =>
		s.state === 'attention'
			? 'text-amber-700 dark:text-amber-300'
			: s.state === 'stopped'
				? 'text-rose-700 dark:text-rose-300'
				: 'text-muted-foreground';
	const OFF_STOP = 'border-muted-foreground/35 bg-background size-3 rounded-full border-[1.5px]';
</script>

{#snippet lines(segs: Seg[])}
	{#each sorted(segs) as seg, i (i)}
		<path d={seg.d} fill="none" stroke-width="4" stroke-linecap="round" class={STROKE[seg.tone]} />
	{/each}
{/snippet}

<ol
	class="relative md:grid md:h-[150px] md:grid-cols-[repeat(var(--n),minmax(0,1fr))]"
	style:--n={main.length}
	aria-label="Position in CRAN's queues"
	bind:clientWidth={width}
>
	<svg
		aria-hidden="true"
		class="pointer-events-none absolute top-0 left-0 md:hidden"
		width={X1 + 12}
		height={(main.length + 1) * R}
	>
		{@render lines(vSegs)}
	</svg>
	{#if width}
		<svg
			aria-hidden="true"
			class="pointer-events-none absolute inset-x-0 top-0 hidden md:block"
			{width}
			height={H}
		>
			{@render lines(hSegs)}
		</svg>
	{/if}

	{#each main as station, i (station.id)}
		{@const active = ACTIVE_STATES.includes(station.state)}
		<li
			class="relative h-13 md:[grid-column-start:var(--col)] md:row-start-1 md:h-[150px]"
			style:--col={i + 1}
			aria-current={active ? 'step' : undefined}
		>
			<Marker
				{station}
				class="absolute top-3.5 left-0 md:top-[52px] md:left-1/2 md:-translate-x-1/2"
			/>
			<div
				class="flex h-full flex-col justify-center pl-16 md:absolute md:inset-x-1 md:top-0 md:h-12 md:items-center md:justify-end md:pl-0 md:text-center"
			>
				<span
					class={cn(
						'text-sm leading-snug wrap-anywhere',
						labelTone(station),
						station.state === 'not-reached' && 'line-through decoration-1'
					)}
				>
					{i === fork ? forkLabel(station) : station.label}
				</span>
				{#if station.note}
					<span class={cn('text-xs leading-snug', noteTone(station))}>{station.note}</span>
				{:else if i === fork && alt}
					<span class="text-muted-foreground text-xs md:hidden" aria-hidden="true">
						or {alt.label}, {alt.why}
					</span>
				{/if}
				<span class="sr-only">({STATE_TEXT[station.state]})</span>
			</div>

			{#if i === fork && alt}
				<!-- The branch not taken. -->
				<span aria-hidden="true">
					<span
						class="absolute top-3.5 left-7 flex size-6 items-center justify-center md:top-[88px] md:left-1/2 md:-translate-x-1/2"
					>
						<span class={OFF_STOP}></span>
					</span>
					<span
						class="text-muted-foreground absolute inset-x-1 top-[114px] hidden text-center text-xs leading-tight md:block"
					>
						{alt.label}<br />{alt.why}
					</span>
				</span>
			{/if}
		</li>
	{/each}

	<!-- Archive: the other terminus. Only part of the route (and of the list) if archived. -->
	<li
		class="relative h-13 md:[grid-column-start:var(--col)] md:row-start-1 md:h-[150px]"
		style:--col={main.length}
		aria-hidden={archive ? undefined : 'true'}
		aria-current={archive ? 'step' : undefined}
	>
		{#if archive}
			<span
				class="absolute top-3.5 left-7 md:top-[88px] md:left-1/2 md:-translate-x-1/2"
				aria-hidden="true"
			>
				<span
					class="flex size-6 items-center justify-center rounded-full border border-rose-400/70 bg-rose-50 text-rose-700 dark:border-rose-300/50 dark:bg-rose-950 dark:text-rose-300"
				>
					<X class="size-3.5" strokeWidth={3} />
				</span>
			</span>
		{:else}
			<span
				class="absolute top-3.5 left-7 flex size-6 items-center justify-center md:top-[88px] md:left-1/2 md:-translate-x-1/2"
			>
				<span class={OFF_STOP}></span>
			</span>
		{/if}
		<div
			class="flex h-full flex-col justify-center pl-16 md:absolute md:inset-x-1 md:top-[114px] md:h-auto md:items-center md:pl-0 md:text-center"
		>
			<span
				class={cn(
					'leading-snug',
					archive ? 'text-sm font-semibold' : 'text-muted-foreground text-xs md:text-xs'
				)}
			>
				{CRAN_QUEUES.archive.name}
			</span>
			<span
				class={cn('text-xs leading-tight', archive ? noteTone(archive) : 'text-muted-foreground')}
			>
				{archive ? archive.note : 'if not accepted'}
			</span>
			{#if archive}<span class="sr-only">({STATE_TEXT[archive.state]})</span>{/if}
		</div>
	</li>
</ol>
