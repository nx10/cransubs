import { browser } from '$app/environment';

type Theme = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'cransubs-theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function getStoredTheme(): Theme {
	if (!browser) return 'system';
	try {
		const stored = localStorage.getItem(STORAGE_KEY);
		return stored === 'light' || stored === 'dark' ? stored : 'system';
	} catch {
		return 'system';
	}
}

const mql = browser ? window.matchMedia(DARK_QUERY) : null;

let theme = $state<Theme>(getStoredTheme());
// Kept in sync with the OS setting by the `change` listener below.
let systemPrefersDark = $state(mql?.matches ?? false);
let isDark = $derived(theme === 'dark' || (theme === 'system' && systemPrefersDark));

if (mql) {
	$effect.root(() => {
		$effect(() => {
			document.documentElement.classList.toggle('dark', isDark);
		});

		const handler = (e: MediaQueryListEvent) => (systemPrefersDark = e.matches);
		mql.addEventListener('change', handler);
		return () => mql.removeEventListener('change', handler);
	});
}

export function getTheme() {
	return theme;
}

export function getIsDark() {
	return isDark;
}

export function toggleTheme() {
	theme = isDark ? 'light' : 'dark';
	if (browser) {
		try {
			localStorage.setItem(STORAGE_KEY, theme);
		} catch {
			// Storage unavailable (e.g. privacy mode): the choice just won't persist.
		}
	}
}
