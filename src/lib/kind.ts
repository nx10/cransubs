import { cran_pkg_url } from './server-data.js';
import type { ApiSubmission, SubmissionKind } from './types.js';

export interface KindInfo {
	/** Badge text. */
	label: string;
	/** Tooltip text. */
	description: string;
}

export const KIND_INFO: Record<SubmissionKind, KindInfo> = {
	new: {
		label: 'new',
		description:
			'New package: not on CRAN and never archived. First-time submissions are inspected manually.'
	},
	unarchival: {
		label: 'unarchived',
		description:
			'Unarchival: this package was archived on CRAN and is being resubmitted. These are inspected manually, like new packages.'
	},
	update: {
		label: 'update',
		description: 'Update: a version of this package is currently on CRAN.'
	}
};

/** The submission's kind, or `null` if missing, `null` or a value this client does not know. */
export function submissionKind(sub: Pick<ApiSubmission, 'kind'>): SubmissionKind | null {
	const kind = sub.kind;
	return kind === 'new' || kind === 'update' || kind === 'unarchival' ? kind : null;
}

/**
 * Which kind badge to show, or `null` for none.
 *
 * Updates are the common case, so lists only badge `new` and `unarchival`; the package page
 * (`includeUpdate`) also shows a subdued `update` badge.
 */
export function kindBadge(
	sub: Pick<ApiSubmission, 'kind'>,
	includeUpdate = false
): SubmissionKind | null {
	const kind = submissionKind(sub);
	if (kind === 'update' && !includeUpdate) return null;
	return kind;
}

/** Number of submissions per known kind. */
export function kindCounts(subs: Pick<ApiSubmission, 'kind'>[]): Record<SubmissionKind, number> {
	const counts: Record<SubmissionKind, number> = { new: 0, update: 0, unarchival: 0 };
	for (const sub of subs) {
		const kind = submissionKind(sub);
		if (kind) counts[kind]++;
	}
	return counts;
}

export interface CranLink {
	href: string;
	label: string;
}

/**
 * Link to the package's CRAN page, or `null` if it has none (a new package).
 *
 * Uses `kind` when the server knows it; otherwise falls back to the folder heuristic
 * (everything in `newbies` may be new, so no link there).
 */
export function cranLink(
	sub: Pick<ApiSubmission, 'kind' | 'folder' | 'pkg_name'>
): CranLink | null {
	const href = cran_pkg_url(sub.pkg_name);
	switch (submissionKind(sub)) {
		case 'new':
			return null;
		case 'update':
			return { href, label: 'CRAN (previous version)' };
		case 'unarchival':
			return { href, label: 'CRAN (archived)' };
		default:
			return sub.folder === 'newbies' ? null : { href, label: 'CRAN (previous version)' };
	}
}
