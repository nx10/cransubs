import adapter from '@sveltejs/adapter-static';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ command, isPreview }) => ({
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter(),
			// GitHub Pages serves the site under /cransubs; the dev server uses the root.
			paths: { base: command === 'serve' && !isPreview ? '' : '/cransubs' }
		})
	],
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
}));
