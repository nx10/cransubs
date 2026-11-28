// See https://svelte.dev/docs/kit/types#app
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}

	interface ImportMetaEnv {
		/** Base URL of the cransubs-server API (default: https://cransubs.fly.dev). */
		readonly VITE_API_URL?: string;
	}
}

export {};
