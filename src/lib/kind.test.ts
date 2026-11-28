import { describe, expect, it } from 'vitest';
import { cranLink, kindBadge, kindCounts, submissionKind } from './kind.js';
import type { ApiSubmission } from './types.js';

type Sub = Pick<ApiSubmission, 'kind' | 'folder' | 'pkg_name'>;
const sub = (kind: unknown, folder = 'pretest'): Sub => ({ kind, folder, pkg_name: 'foo' }) as Sub;
const missing = (folder: string): Sub => ({ folder, pkg_name: 'foo' });

describe('kind badges', () => {
	it('badges new and unarchival in lists, but not updates', () => {
		expect(kindBadge(sub('new'))).toBe('new');
		expect(kindBadge(sub('unarchival'))).toBe('unarchival');
		expect(kindBadge(sub('update'))).toBeNull();
	});

	it('also badges updates on the package page', () => {
		expect(kindBadge(sub('update'), true)).toBe('update');
		expect(kindBadge(sub('new'), true)).toBe('new');
	});

	it('shows no badge when kind is null, missing or unknown', () => {
		expect(kindBadge(sub(null), true)).toBeNull();
		expect(kindBadge(missing('newbies'), true)).toBeNull();
		expect(kindBadge(sub('something-else'), true)).toBeNull();
		expect(submissionKind(sub(42))).toBeNull();
	});

	it('counts known kinds only', () => {
		expect(
			kindCounts([
				sub('new'),
				sub('new'),
				sub('update'),
				sub(null),
				missing('x'),
				sub('unarchival')
			])
		).toEqual({ new: 2, update: 1, unarchival: 1 });
	});
});

describe('cranLink', () => {
	const href = 'https://CRAN.R-project.org/package=foo';

	it('uses kind when known, regardless of folder', () => {
		expect(cranLink(sub('new', 'pretest'))).toBeNull();
		expect(cranLink(sub('update', 'newbies'))).toEqual({ href, label: 'CRAN (previous version)' });
		expect(cranLink(sub('unarchival', 'newbies'))).toEqual({ href, label: 'CRAN (archived)' });
	});

	it('falls back to the folder when kind is null, missing or unknown', () => {
		for (const s of [sub(null, 'newbies'), missing('newbies'), sub('bogus', 'newbies')]) {
			expect(cranLink(s)).toBeNull();
		}
		for (const s of [sub(null, 'pretest'), missing('KH')]) {
			expect(cranLink(s)).toEqual({ href, label: 'CRAN (previous version)' });
		}
	});

	it('encodes the package name', () => {
		expect(cranLink({ folder: 'x', pkg_name: 'a&b', kind: 'update' })?.href).toBe(
			'https://CRAN.R-project.org/package=a%26b'
		);
	});
});
