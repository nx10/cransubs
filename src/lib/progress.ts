import { CRAN_QUEUES, find_key } from './server-data.js';

/**
 * A parcel-tracking style line of CRAN's incoming queues ("stations"), in process order:
 *
 *     Pretest → Newbies | Inspect → [other folder] → Recheck → Pending → Waiting → Publish
 *
 * plus Archive as a terminal side branch. We only know the current folder, not the history, so
 * earlier stations are "behind", not "completed": only Pretest (every submission starts there)
 * counts as passed; the optional ones may have been skipped.
 *
 * Folders this client does not know (reviewer folders like `KL`, or e.g. `toomany`) are shown
 * by their real name between manual inspection and Recheck, and only while the package is there.
 */

/**
 * - `passed`: behind, and every submission goes through it.
 * - `maybe`: behind, but optional: the package may have skipped it.
 * - `current`: the package is here.
 * - `attention`: here, and the maintainer needs to act (Waiting).
 * - `stopped`: here, and it ends here (Archive).
 * - `upcoming`: ahead.
 * - `not-reached`: will not be reached (Publish, after Archive).
 */
export type StationState =
	'passed' | 'maybe' | 'current' | 'attention' | 'stopped' | 'upcoming' | 'not-reached';

export interface Station {
	/** A `CRAN_QUEUES` key, `manual` (Newbies | Inspect) or `folder` (any other folder). */
	id: string;
	label: string;
	/** For a station with alternatives (Newbies | Inspect): which one, if any, the package is in. */
	options?: { label: string; current: boolean }[];
	/** Short note under the label, e.g. "CRAN team member". */
	note: string | null;
	state: StationState;
	/** A side branch (Archive), not part of the main line. */
	branch?: boolean;
}

/** Unknown folders starting with a capital letter (`KL`, `Tyagi`) belong to a CRAN team member. */
export function isPersonFolder(folder: string) {
	return /^[A-Z]/.test(folder);
}

interface Def {
	id: string;
	label: string;
	optional: boolean;
	options?: string[];
	note?: string;
	/** Note shown only while the package is at this station. */
	currentNote?: string;
}

/** The stations for a package currently in `folder` (a CRAN incoming folder name). */
export function submissionStations(folder: string): Station[] {
	const key = find_key(folder);
	const q = CRAN_QUEUES;
	const defs: Def[] = [
		{ id: 'pretest', label: q.pretest.name, optional: false },
		{
			id: 'manual',
			label: `${q.newbies.name} or ${q.inspect.name}`,
			optional: true,
			options: [q.newbies.name, q.inspect.name]
		}
	];
	if (key === 'other') {
		defs.push({
			id: 'folder',
			label: folder,
			optional: true,
			note: isPersonFolder(folder) ? 'CRAN team member' : 'Other folder'
		});
	}
	defs.push(
		{ id: 'recheck', label: q.recheck.name, optional: true },
		{ id: 'pending', label: q.pending.name, optional: true },
		{
			id: 'waiting',
			label: q.waiting.name,
			optional: true,
			currentNote: 'Maintainer needs to act'
		},
		{ id: 'publish', label: q.publish.name, optional: false }
	);
	if (key === 'archive') {
		defs.push({ id: 'archive', label: q.archive.name, optional: false, note: 'Not accepted' });
	}

	const currentId =
		key === 'newbies' || key === 'inspect' ? 'manual' : key === 'other' ? 'folder' : key;
	const cur = defs.findIndex((d) => d.id === currentId);

	return defs.map((d, i): Station => {
		let state: StationState;
		if (i === cur) {
			state = key === 'waiting' ? 'attention' : key === 'archive' ? 'stopped' : 'current';
		} else if (i > cur) {
			state = 'upcoming';
		} else if (key === 'archive' && d.id === 'publish') {
			state = 'not-reached';
		} else {
			state = d.optional ? 'maybe' : 'passed';
		}
		const station: Station = {
			id: d.id,
			label: d.label,
			note: d.note ?? (i === cur ? (d.currentNote ?? null) : null),
			state
		};
		if (d.options) {
			station.options = d.options.map((label) => ({
				label,
				current: i === cur && label === CRAN_QUEUES[key].name
			}));
		}
		if (d.id === 'archive') station.branch = true;
		return station;
	});
}
