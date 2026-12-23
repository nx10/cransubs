<script lang="ts">
	// A "metro map" of CRAN's queues. The main line runs Pretest → Publish; the manual queue is a
	// fork (Newbies for new and unarchived packages, Inspect for updates) and Archive is a second
	// terminus on its own lane. The exit to Archive leaves the line after the last station the
	// package is known to have reached (archived) or where it is now (otherwise), never earlier.
	//
	// Horizontal from md, vertical below. Below sm the map folds into a one-line summary of the
	// current station and expands on demand. Lines are drawn in an aria-hidden SVG; the ordered
	// list carries the stations.
	import {
		ACTIVE_STATES,
		STATE_TEXT,
		submissionStations,
		type Station,
		type StationState
	} from '#lib/progress.js';
	import { CRAN_QUEUES } from '#lib/server-data.js';
	import type { SubmissionKind } from '#lib/types.js';
	import { cn } from '#lib/utils.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';
	import StationMarker from './station-marker.svelte';

	let { folder, kind }: { folder: string; kind: SubmissionKind | null } = $props();

	const routeId = $props.id();
	let expanded = $state(false);

	let stations = $derived(submissionStations(folder, kind));
	let main = $derived(stations.filter((s) => !s.branch));
	let archive = $derived(stations.find((s) => s.branch) ?? null);
	let fork = $derived(main.findIndex((s) => ['newbies', 'inspect', 'manual'].includes(s.id)));
	let current = $derived(stations.find((s) => ACTIVE_STATES.includes(s.state)));

	/** Where the exit to Archive leaves the main line. */
	let exitFrom = $derived(
		Math.max(
			0,
			archive
				? main.findLastIndex((s) => s.state === 'passed' || s.state === 'visited')
				: main.findIndex((s) => ACTIVE_STATES.includes(s.state))
		)
	);

	/** The manual queue this package's route does not take (or, kind unknown, the other one). */
	let alt = $derived.by(() => {
		const s = main[fork];
		if (!s) return null;
		if (s.id === 'newbies') return { label: CRAN_QUEUES.inspect.name, why: 'for updates' };
		if (s.id === 'inspect') return { label: CRAN_QUEUES.newbies.name, why: 'for new packages' };
		// Kind unknown: lane 0 is "Newbies or Inspect", or the one the package is in now.
		const other = s.options?.some((o) => o.current) && s.options.find((o) => !o.current);
		return other ? { label: other.label, why: 'kind unknown' } : null;
	});
	/** Kind unknown: the alternative the package is in now, if any, else "Newbies or Inspect". */
	function stationLabel(s: Station) {
		return s.options?.find((o) => o.current)?.label ?? s.label;
	}

	/** Horizontal layout (md+): label band, then lanes for the main line, the fork and Archive. */
	const H = 200;
	const L0 = 60;
	const L1 = 92;
	const L2 = 152;
	/** Vertical layout: row height and lane x positions. */
	const R = 52;
	const X0 = 12;
	const X1 = 40;
	const X2 = 68;

	let width = $state(0);
	const x = (i: number) => ((i + 0.5) / main.length) * width;
	const vy = (i: number) => i * R + R / 2;

	type Tone = 'reached' | 'maybe' | 'unknown' | 'ahead' | 'off' | 'stopped';
	const REACHED: StationState[] = ['passed', 'visited', 'current', 'attention'];
	/** A segment is solid only between two stations the package certainly went through. */
	function tone(from: StationState, to: StationState): Tone {
		if (to === 'not-reached') return 'off';
		if (to === 'stopped') return 'stopped';
		if (from === 'maybe' || to === 'maybe') return 'maybe';
		if (from === 'unknown' || to === 'unknown') return 'unknown';
		return REACHED.includes(to) ? 'reached' : 'ahead';
	}
	const STROKE: Record<Tone, string> = {
		reached: 'stroke-foreground/70',
		maybe: 'stroke-muted-foreground/60 [stroke-dasharray:6_5]',
		unknown: 'stroke-border [stroke-dasharray:6_5]',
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
	let exitTone = $derived<Tone>(archive ? 'stopped' : 'off');

	let hSegs = $derived.by((): Seg[] => {
		if (!width) return [];
		const segs: Seg[] = [];
		const last = main.length - 1;
		for (let i = 0; i < last; i++) {
			segs.push({
				d: `M${x(i)},${L0} L${x(i + 1)},${L0}`,
				tone: tone(main[i].state, main[i + 1].state)
			});
		}
		if (fork > 0 && fork < last) {
			segs.push({ d: sh(x(fork - 1), L0, x(fork), L1), tone: altTone });
			segs.push({ d: sh(x(fork), L1, x(fork + 1), L0), tone: altTone });
		}
		const s = exitFrom;
		segs.push({
			d:
				s < last
					? `${sh(x(s), L0, x(s + 1), L2)} L${x(last)},${L2}`
					: `M${x(last)},${L0} L${x(last)},${L2}`,
			tone: exitTone
		});
		return segs;
	});

	let vSegs = $derived.by((): Seg[] => {
		const segs: Seg[] = [];
		const last = main.length - 1;
		for (let i = 0; i < last; i++) {
			segs.push({
				d: `M${X0},${vy(i)} L${X0},${vy(i + 1)}`,
				tone: tone(main[i].state, main[i + 1].state)
			});
		}
		if (fork > 0 && fork < last) {
			segs.push({ d: sv(X0, vy(fork - 1), X1, vy(fork)), tone: altTone });
			segs.push({ d: sv(X1, vy(fork), X0, vy(fork + 1)), tone: altTone });
		}
		// Archive is the row after the last main station.
		segs.push({
			d: `${sv(X0, vy(exitFrom), X2, vy(exitFrom + 1))} L${X2},${vy(last + 1)}`,
			tone: exitTone
		});
		return segs;
	});

	/** Draw the lines that matter last, on top. */
	const ORDER: Tone[] = ['off', 'ahead', 'unknown', 'maybe', 'reached', 'stopped'];
	const sorted = (segs: Seg[]) =>
		segs.toSorted((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone));

	const labelTone = (s: Station) =>
		ACTIVE_STATES.includes(s.state)
			? 'text-foreground font-semibold'
			: s.state === 'passed' || s.state === 'visited' || s.state === 'maybe'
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

<!-- Small screens: the current station, and a toggle for the whole route. -->
{#if current}
	<div class="flex items-center gap-3 sm:hidden">
		<StationMarker station={current} />
		<p class="min-w-0 flex-1 text-sm leading-snug wrap-anywhere">
			<span class="font-semibold">{stationLabel(current)}</span>{#if current.note}<span
					class={noteTone(current)}
				>
					: {current.note}
				</span>{/if}
		</p>
		<button
			type="button"
			class="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 -mr-1 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm p-1 text-xs transition-colors outline-none focus-visible:ring-[3px]"
			aria-expanded={expanded}
			aria-controls={routeId}
			onclick={() => (expanded = !expanded)}
		>
			{expanded ? 'Hide route' : 'Show route'}
			<ChevronDown
				class={cn(
					'size-3.5 transition-transform motion-reduce:transition-none',
					expanded && 'rotate-180'
				)}
				aria-hidden="true"
			/>
		</button>
	</div>
{/if}

<!-- Collapsible below sm only; the height animates via grid rows, unless motion is reduced. -->
<div
	id={routeId}
	class={cn(
		'grid motion-safe:transition-[grid-template-rows,visibility] motion-safe:duration-300 motion-safe:ease-out',
		expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] max-sm:invisible sm:grid-rows-[1fr]'
	)}
>
	<div class="min-h-0 overflow-hidden sm:overflow-visible">
		<ol
			class="relative mt-4 sm:mt-0 md:grid md:h-[200px] md:grid-cols-[repeat(var(--n),minmax(0,1fr))]"
			style:--n={main.length}
			aria-label="Position in CRAN's queues"
			bind:clientWidth={width}
		>
			<svg
				aria-hidden="true"
				class="pointer-events-none absolute top-0 left-0 md:hidden"
				width={X2 + 12}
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
					class="relative h-13 md:[grid-column-start:var(--col)] md:row-start-1 md:h-[200px]"
					style:--col={i + 1}
					aria-current={active ? 'step' : undefined}
				>
					<StationMarker
						{station}
						class="absolute top-3.5 left-0 md:top-12 md:left-1/2 md:-translate-x-1/2"
					/>
					<div
						class="flex h-full flex-col justify-center pl-[92px] md:absolute md:inset-x-1 md:top-0 md:h-11 md:items-center md:justify-end md:pl-0 md:text-center"
					>
						<span
							class={cn(
								'text-sm leading-snug wrap-anywhere',
								labelTone(station),
								station.state === 'not-reached' && 'line-through decoration-1'
							)}
						>
							{stationLabel(station)}
						</span>
						{#if station.note}
							<span class={cn('text-xs leading-snug', noteTone(station))}>{station.note}</span>
						{:else if i === fork && alt}
							<span class="text-muted-foreground text-xs md:hidden">
								or {alt.label}, {alt.why}
							</span>
						{/if}
						<span class="sr-only">({STATE_TEXT[station.state]})</span>
					</div>

					{#if i === fork}
						<!-- The other branch: off this route, or either one if the kind is unknown. -->
						<span
							aria-hidden="true"
							class="absolute top-3.5 left-7 flex size-6 items-center justify-center md:top-20 md:left-1/2 md:-translate-x-1/2"
						>
							<span class={OFF_STOP}></span>
						</span>
						{#if alt}
							<span
								class="text-muted-foreground absolute inset-x-1 top-[106px] hidden text-center text-xs leading-tight md:block"
							>
								<span class="sr-only">or</span>
								{alt.label}<br />{alt.why}
							</span>
						{/if}
					{/if}
				</li>
			{/each}

			<!-- Archive: the other terminus. Only part of the route (and of the list) if archived. -->
			<li
				class="relative h-13 md:[grid-column-start:var(--col)] md:row-start-1 md:h-[200px]"
				style:--col={main.length}
				aria-hidden={archive ? undefined : 'true'}
				aria-current={archive ? 'step' : undefined}
			>
				<span
					class="absolute top-3.5 left-14 flex size-6 items-center justify-center md:top-[140px] md:left-1/2 md:-translate-x-1/2"
					aria-hidden="true"
				>
					{#if archive}
						<span
							class="flex size-6 items-center justify-center rounded-full border border-rose-400/70 bg-rose-50 text-rose-700 dark:border-rose-300/50 dark:bg-rose-950 dark:text-rose-300"
						>
							<X class="size-3.5" strokeWidth={3} />
						</span>
					{:else}
						<span class={OFF_STOP}></span>
					{/if}
				</span>
				<div
					class="flex h-full flex-col justify-center pl-[92px] md:absolute md:inset-x-1 md:top-[166px] md:h-auto md:items-center md:pl-0 md:text-center"
				>
					<span
						class={cn(
							'leading-snug',
							archive ? 'text-sm font-semibold' : 'text-muted-foreground text-xs'
						)}
					>
						{CRAN_QUEUES.archive.name}
					</span>
					<span
						class={cn(
							'text-xs leading-tight',
							archive ? noteTone(archive) : 'text-muted-foreground'
						)}
					>
						{archive ? archive.note : 'if not accepted'}
					</span>
					{#if archive}<span class="sr-only">({STATE_TEXT[archive.state]})</span>{/if}
				</div>
			</li>
		</ol>
	</div>
</div>
