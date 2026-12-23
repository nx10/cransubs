import { CRAN_QUEUES, find_key } from './server-data.js';
import type { SubmissionKind } from './types.js';

/**
 * A parcel-tracking style line of CRAN's incoming queues ("stations"), in process order:
 *
 *     Pretest → Newbies | Inspect → [other folder] → Recheck → Pending → Waiting → Publish
 *
 * plus Archive as a terminal side branch. We only know the current folder, not the history, so
 * what lies behind is inferred from the submission's kind. Assumptions:
 *
 * - Every submission starts in Pretest: anywhere past it, Pretest is `passed`.
 * - `new` and `unarchival` submissions are routed to Newbies (CRAN's queue for first-time and
 *   unarchival submissions). Once past it (team member or other folder, Recheck, Pending,
 *   Waiting, Publish), Newbies is `passed`.
 * - `update` submissions may go to Inspect, but clean updates skip manual inspection, so past it
 *   Inspect is only `maybe`, never `passed`.
 * - Unknown kind: a neutral "Newbies or Inspect" station, nothing inferred (`maybe` once past).
 * - Recheck and Pending are optional: never inferred as `passed`. Waiting needs the maintainer.
 * - Archive can follow any station, including Pretest (automatic rejection), so an archived
 *   package infers nothing beyond Pretest; Publish is then `not-reached`.
 * - If the package is in the other manual queue than its kind suggests (a new package in
 *   Inspect), the real folder wins.
 *
 * Folders this client does not know are shown between manual inspection and Recheck, and only
 * while the package is there: reviewer initials (`KL`) as "CRAN team member KL", anything else
 * (`toomany`) as "Other folder: toomany".
 */

/**
 * - `passed`: behind, and the package must have gone through it.
 * - `maybe`: behind, but optional: the package may have skipped it.
 * - `current`: the package is here.
 * - `attention`: here, and the maintainer needs to act (Waiting).
 * - `stopped`: here, and it ends here (Archive).
 * - `upcoming`: ahead.
 * - `not-reached`: will not be reached (Publish, after Archive).
 */
export type StationState =
	'passed' | 'maybe' | 'current' | 'attention' | 'stopped' | 'upcoming' | 'not-reached';

export const ACTIVE_STATES: readonly StationState[] = ['current', 'attention', 'stopped'];

/** For screen readers: the state is never conveyed by colour or shape alone. */
export const STATE_TEXT: Record<StationState, string> = {
	passed: 'passed',
	maybe: 'behind, may have been skipped',
	current: 'current station',
	attention: 'current station, the maintainer needs to act',
	stopped: 'ended here',
	upcoming: 'ahead',
	'not-reached': 'not reached'
};

/** A short visible status word, as in a parcel tracker. `next`: the first upcoming station. */
export function statusWord(station: Station, next = false): string {
	switch (station.state) {
		case 'passed':
			return 'Done';
		case 'maybe':
			// A mandatory station is only `maybe` after Archive, which can follow Pretest directly.
			return station.optional ? 'Possibly skipped' : 'Maybe reached';
		case 'current':
			return station.id === 'publish' ? 'Here now, almost there' : 'Here now';
		case 'attention':
			return 'Action needed';
		case 'stopped':
			return 'Ended here';
		case 'not-reached':
			return 'Not reached';
		case 'upcoming':
			if (station.id === 'publish') return 'Goal';
			if (next) return station.optional ? 'Next, if needed' : 'Next';
			return station.optional ? 'If needed' : 'Ahead';
	}
}

export interface Station {
	/**
	 * A `CRAN_QUEUES` key, `manual` (Newbies or Inspect, kind unknown) or `folder` (any other
	 * folder).
	 */
	id: string;
	label: string;
	/** A shorter label for tight layouts, e.g. `KL` for "CRAN team member KL". */
	short: string;
	/** For the neutral manual station (kind unknown): the alternatives, and which one is current. */
	options?: { label: string; current: boolean }[];
	/** Short note under the label, e.g. "Maintainer needs to act". */
	note: string | null;
	/** One-line description of what happens here (from `CRAN_QUEUES`). */
	description: string;
	state: StationState;
	/** Not every submission goes through it. */
	optional: boolean;
	/** A side branch (Archive), not part of the main line. */
	branch?: boolean;
}

/** Folders named like reviewer initials (`KL`, `LH`, `UL`) belong to a CRAN team member. */
export function isPersonFolder(folder: string) {
	return /^[A-Z]{2,3}$/.test(folder);
}

/** Display name and one-line description of the folder a package is in. */
export function folderInfo(folder: string): { name: string; description: string } {
	const key = find_key(folder);
	if (key !== 'other') {
		return { name: CRAN_QUEUES[key].name, description: CRAN_QUEUES[key].description };
	}
	return isPersonFolder(folder)
		? { name: `CRAN team member ${folder}`, description: 'Assigned to a CRAN team member.' }
		: { name: `Other folder: ${folder}`, description: 'Other inspection.' };
}

interface Def {
	id: string;
	label: string;
	short?: string;
	description: string;
	optional: boolean;
	/** Once behind the package, it must have been passed. */
	inferred?: boolean;
	options?: string[];
	note?: string;
	/** Note shown only while the package is at this station. */
	currentNote?: string;
}

const ROUTES: Record<SubmissionKind, 'newbies' | 'inspect'> = {
	new: 'newbies',
	unarchival: 'newbies',
	update: 'inspect'
};

/** The stations for a package of `kind` currently in `folder` (a CRAN incoming folder name). */
export function submissionStations(folder: string, kind: SubmissionKind | null = null): Station[] {
	const key = find_key(folder);
	const q = CRAN_QUEUES;
	const def = (id: string, extra: Partial<Def> = {}): Def => ({
		id,
		label: q[id].name,
		description: q[id].description,
		optional: true,
		...extra
	});

	// The manual station: by kind, unless the package is in the other one.
	const route = !kind ? null : key === 'newbies' || key === 'inspect' ? key : ROUTES[kind];
	const defs: Def[] = [def('pretest', { optional: false, inferred: true })];
	if (route === 'newbies') {
		defs.push(def('newbies', { optional: kind === 'update', inferred: key !== 'archive' }));
	} else if (route === 'inspect') {
		defs.push(def('inspect'));
	} else {
		defs.push({
			id: 'manual',
			label: `${q.newbies.name} or ${q.inspect.name}`,
			description: q.inspect.description,
			optional: true,
			options: [q.newbies.name, q.inspect.name]
		});
	}
	if (key === 'other') {
		const info = folderInfo(folder);
		defs.push({
			id: 'folder',
			label: info.name,
			short: folder,
			description: info.description,
			optional: true
		});
	}
	defs.push(
		def('recheck'),
		def('pending'),
		def('waiting', { currentNote: 'Maintainer needs to act' }),
		def('publish', { optional: false })
	);
	if (key === 'archive') {
		defs.push(def('archive', { optional: false, note: 'Not accepted' }));
	}

	const currentId = key === 'other' ? 'folder' : defs.some((d) => d.id === key) ? key : 'manual';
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
			state = d.inferred ? 'passed' : 'maybe';
		}
		const station: Station = {
			id: d.id,
			label: d.label,
			short: d.short ?? d.label,
			note: d.note ?? (i === cur ? (d.currentNote ?? null) : null),
			description: d.description,
			state,
			optional: d.optional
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
