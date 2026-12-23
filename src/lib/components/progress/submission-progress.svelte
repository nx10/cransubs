<script lang="ts" module>
	/**
	 * TEMPORARY: the timeline variants being compared (`/pkg?progress=a|b|c|d#name`).
	 * Remove the variant switch, and the variants not chosen, before merging.
	 */
	export const PROGRESS_VARIANTS = ['a', 'b', 'c', 'd'] as const;
	export type ProgressVariant = (typeof PROGRESS_VARIANTS)[number];
</script>

<script lang="ts">
	import { submissionStations } from '#lib/progress.js';
	import type { SubmissionKind } from '#lib/types.js';
	import Metro from './metro.svelte';
	import Segments from './segments.svelte';
	import Stepper from './stepper.svelte';
	import Timeline from './timeline.svelte';

	let {
		folder,
		kind,
		variant = 'a'
	}: { folder: string; kind: SubmissionKind | null; variant?: ProgressVariant } = $props();

	let stations = $derived(submissionStations(folder, kind));
</script>

{#if variant === 'b'}
	<Timeline {stations} />
{:else if variant === 'c'}
	<Segments {stations} />
{:else if variant === 'd'}
	<Metro {stations} />
{:else}
	<Stepper {stations} />
{/if}
