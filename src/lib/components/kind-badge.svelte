<script lang="ts" module>
	import type { SubmissionKind } from '$lib/types.js';

	const KIND_CLASSES: Record<SubmissionKind, string> = {
		new: 'border-emerald-600/30 text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-400',
		unarchival: 'border-sky-600/30 text-sky-700 dark:border-sky-400/30 dark:text-sky-400',
		update: 'text-muted-foreground border-transparent bg-muted'
	};
</script>

<script lang="ts">
	import { KIND_INFO } from '$lib/kind.js';
	import { cn } from '$lib/utils.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';

	let {
		kind,
		count,
		focusable = false,
		class: className = ''
	}: {
		kind: SubmissionKind;
		/** Show "<count> <label>" (queue headers). */
		count?: number;
		/** Make the badge keyboard-focusable; off inside links (queue rows). */
		focusable?: boolean;
		class?: string;
	} = $props();

	let info = $derived(KIND_INFO[kind]);
	let text = $derived(count === undefined ? info.label : `${count} ${info.label}`);
</script>

<Tooltip.Root>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			<Badge
				{...props}
				variant="outline"
				tabindex={focusable ? 0 : undefined}
				class={cn(
					'cursor-default px-1.5 py-0 text-[0.6875rem] leading-4 font-normal',
					KIND_CLASSES[kind],
					className
				)}
			>
				{text}
			</Badge>
		{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Portal>
		<Tooltip.Content>
			<p class="max-w-xs text-sm">{info.description}</p>
		</Tooltip.Content>
	</Tooltip.Portal>
</Tooltip.Root>
