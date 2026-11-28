<script lang="ts">
	import { snapshots } from '#lib/stores.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';

	let { class: className = '' }: { class?: string } = $props();
</script>

<div
	role="alert"
	class="animate-fade-in flex flex-col items-center gap-3 rounded-lg border px-4 py-10 text-center {className}"
>
	<CloudOff class="text-muted-foreground size-6" aria-hidden="true" />
	<div class="space-y-1">
		<p class="text-foreground text-sm font-medium">Could not load the submission queue.</p>
		<p class="text-muted-foreground text-xs">{snapshots.error?.message}</p>
	</div>
	<Button
		variant="outline"
		size="sm"
		onclick={() => snapshots.refresh()}
		disabled={snapshots.loading}
	>
		<RefreshCw class="size-3.5 {snapshots.loading ? 'animate-spin' : ''}" aria-hidden="true" />
		{snapshots.loading ? 'Retrying…' : 'Retry'}
	</Button>
</div>
