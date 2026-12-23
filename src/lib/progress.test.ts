import { describe, expect, it } from 'vitest';
import { folderInfo, isPersonFolder, submissionStations } from './progress.js';
import { CRAN_QUEUES } from './server-data.js';
import type { SubmissionKind } from './types.js';

/** `label:state[:note]` per station, for compact assertions. */
const line = (folder: string, kind: SubmissionKind | null = null) =>
	submissionStations(folder, kind).map((s) => [s.label, s.state, s.note].filter(Boolean).join(':'));

const ACTIVE = ['current', 'attention', 'stopped'];
const KINDS: (SubmissionKind | null)[] = ['new', 'unarchival', 'update', null];

describe('submissionStations, kind unknown', () => {
	it('starts at pretest', () => {
		expect(line('pretest')).toEqual([
			'Pretest:current',
			'Newbies or Inspect:upcoming',
			'Recheck:upcoming',
			'Pending:upcoming',
			'Waiting:upcoming',
			'Publish:upcoming'
		]);
	});

	it.each(['newbies', 'inspect'])('shows %s as one of the alternatives', (folder) => {
		const stations = submissionStations(folder);
		expect(line(folder)).toEqual([
			'Pretest:passed',
			'Newbies or Inspect:current',
			'Recheck:upcoming',
			'Pending:upcoming',
			'Waiting:upcoming',
			'Publish:upcoming'
		]);
		expect(stations[1].options).toEqual([
			{ label: 'Newbies', current: folder === 'newbies' },
			{ label: 'Inspect', current: folder === 'inspect' }
		]);
	});

	it('infers nothing but pretest behind', () => {
		expect(line('pending')).toEqual([
			'Pretest:passed',
			'Newbies or Inspect:maybe',
			'Recheck:maybe',
			'Pending:current',
			'Waiting:upcoming',
			'Publish:upcoming'
		]);
		expect(submissionStations('pending')[1].options?.some((o) => o.current)).toBe(false);
	});
});

describe.each(['new', 'unarchival'] as const)('submissionStations, %s', (kind) => {
	it('routes through Newbies', () => {
		expect(line('pretest', kind)).toEqual([
			'Pretest:current',
			'Newbies:upcoming',
			'Recheck:upcoming',
			'Pending:upcoming',
			'Waiting:upcoming',
			'Publish:upcoming'
		]);
		expect(line('newbies', kind).slice(0, 3)).toEqual([
			'Pretest:passed',
			'Newbies:current',
			'Recheck:upcoming'
		]);
	});

	it('has passed Newbies once in a team member folder', () => {
		expect(line('KL', kind)).toEqual([
			'Pretest:passed',
			'Newbies:passed',
			'CRAN team member KL:current',
			'Recheck:upcoming',
			'Pending:upcoming',
			'Waiting:upcoming',
			'Publish:upcoming'
		]);
		expect(line('toomany', kind).slice(1, 3)).toEqual([
			'Newbies:passed',
			'Other folder: toomany:current'
		]);
	});

	it.each(['recheck', 'pending', 'waiting', 'publish'])(
		'has passed Newbies once in %s, but not the optional stations',
		(folder) => {
			const stations = submissionStations(folder, kind);
			expect(stations[1]).toMatchObject({ id: 'newbies', state: 'passed', optional: false });
			const cur = stations.findIndex((s) => s.id === folder);
			for (const s of stations.slice(2, cur)) expect(s.state).toBe('maybe');
		}
	);

	it('shows Inspect if that is where it actually is', () => {
		expect(line('inspect', kind).slice(1, 2)).toEqual(['Inspect:current']);
	});

	it('never routes through Inspect once past the manual stage', () => {
		for (const folder of ['KL', 'recheck', 'pending', 'waiting', 'publish', 'archive']) {
			expect(submissionStations(folder, kind).map((s) => s.id)).not.toContain('inspect');
		}
	});

	it('infers only that it went through Pretest when archived', () => {
		expect(line('archive', kind)).toEqual([
			'Pretest:visited',
			'Newbies:unknown',
			'Recheck:unknown',
			'Pending:unknown',
			'Waiting:unknown',
			'Publish:not-reached',
			'Archive:stopped:Not accepted'
		]);
	});
});

describe('submissionStations, update', () => {
	it('routes through Inspect, which is optional', () => {
		expect(line('pretest', 'update').slice(0, 2)).toEqual(['Pretest:current', 'Inspect:upcoming']);
		expect(submissionStations('pretest', 'update')[1].optional).toBe(true);
		expect(line('inspect', 'update').slice(0, 2)).toEqual(['Pretest:passed', 'Inspect:current']);
	});

	it.each(['LH', 'special', 'recheck', 'pending', 'waiting', 'publish'])(
		'never infers Inspect as passed (%s)',
		(folder) => {
			expect(line(folder, 'update').slice(0, 2)).toEqual(['Pretest:passed', 'Inspect:maybe']);
		}
	);

	it('knows nothing about Inspect once archived', () => {
		expect(line('archive', 'update').slice(0, 2)).toEqual(['Pretest:visited', 'Inspect:unknown']);
	});

	it('shows a team member folder', () => {
		expect(line('UL', 'update')).toEqual([
			'Pretest:passed',
			'Inspect:maybe',
			'CRAN team member UL:current',
			'Recheck:upcoming',
			'Pending:upcoming',
			'Waiting:upcoming',
			'Publish:upcoming'
		]);
	});

	it('marks waiting as needing the maintainer', () => {
		expect(line('waiting', 'update')).toEqual([
			'Pretest:passed',
			'Inspect:maybe',
			'Recheck:maybe',
			'Pending:maybe',
			'Waiting:attention:Maintainer needs to act',
			'Publish:upcoming'
		]);
	});

	it('shows Newbies if that is where it actually is', () => {
		expect(line('newbies', 'update').slice(1, 2)).toEqual(['Newbies:current']);
	});
});

describe('submissionStations, any kind', () => {
	it.each(KINDS)('ends archived packages on a side branch (%s)', (kind) => {
		const stations = submissionStations('archive', kind);
		expect(stations.at(-1)).toMatchObject({ id: 'archive', branch: true, state: 'stopped' });
		expect(stations.at(-2)).toMatchObject({ id: 'publish', state: 'not-reached' });
		expect(stations[0].state).toBe('visited');
		for (const s of stations.slice(1, -2)) expect(s.state).toBe('unknown');
	});

	it.each(KINDS)('shows other folders only while the package is there (%s)', (kind) => {
		expect(line('SU', kind)[2]).toBe('CRAN team member SU:current');
		expect(line('Tyagi', kind)[2]).toBe('Other folder: Tyagi:current');
		expect(line('waiting', kind).join()).not.toMatch(/team member|Other folder/);
		expect(submissionStations('KL', kind)[2].short).toBe('KL');
	});

	it.each(KINDS)('has exactly one active station for every known queue (%s)', (kind) => {
		for (const folder of Object.keys(CRAN_QUEUES)) {
			const states = submissionStations(folder, kind).map((s) => s.state);
			expect(states.filter((s) => ACTIVE.includes(s))).toHaveLength(1);
		}
	});

	it.each(KINDS)('never infers Recheck or Pending as passed (%s)', (kind) => {
		for (const folder of ['waiting', 'publish', 'archive']) {
			for (const s of submissionStations(folder, kind)) {
				if (s.id === 'recheck' || s.id === 'pending') expect(s.state).not.toBe('passed');
			}
		}
	});
});

describe('folders', () => {
	it('recognises reviewer initials', () => {
		expect(['KL', 'LH', 'UL', 'SU'].every(isPersonFolder)).toBe(true);
		expect(['toomany', 'special', 'Tyagi', 'newbies'].some(isPersonFolder)).toBe(false);
	});

	it('names folders for the status card', () => {
		expect(folderInfo('KL').name).toBe('CRAN team member KL');
		expect(folderInfo('toomany').name).toBe('Other folder: toomany');
		expect(folderInfo('waiting')).toEqual({
			name: 'Waiting',
			description: CRAN_QUEUES.waiting.description
		});
	});
});
