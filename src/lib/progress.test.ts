import { describe, expect, it } from 'vitest';
import { isPersonFolder, submissionStations } from './progress.js';
import { CRAN_QUEUES } from './server-data.js';

/** `label:state[:note]` per station, for compact assertions. */
const line = (folder: string) =>
	submissionStations(folder).map((s) => [s.label, s.state, s.note].filter(Boolean).join(':'));

const ACTIVE = ['current', 'attention', 'stopped'];

describe('submissionStations', () => {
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

	it('does not claim optional stations behind were passed', () => {
		expect(line('pending')).toEqual([
			'Pretest:passed',
			'Newbies or Inspect:maybe',
			'Recheck:maybe',
			'Pending:current',
			'Waiting:upcoming',
			'Publish:upcoming'
		]);
		expect(submissionStations('pending')[1].options?.some((o) => o.current)).toBe(false);
		expect(line('recheck')[2]).toBe('Recheck:current');
	});

	it('marks waiting as needing the maintainer', () => {
		expect(line('waiting').slice(4)).toEqual([
			'Waiting:attention:Maintainer needs to act',
			'Publish:upcoming'
		]);
	});

	it('shows publish as the current station', () => {
		expect(line('publish').at(-1)).toBe('Publish:current');
	});

	it('ends archived packages on a side branch; publish is not reached', () => {
		const stations = submissionStations('archive');
		expect(line('archive')).toEqual([
			'Pretest:passed',
			'Newbies or Inspect:maybe',
			'Recheck:maybe',
			'Pending:maybe',
			'Waiting:maybe',
			'Publish:not-reached',
			'Archive:stopped:Not accepted'
		]);
		expect(stations.at(-1)?.branch).toBe(true);
	});

	it('shows a team member folder by its real name, only while the package is there', () => {
		expect(line('KL')).toEqual([
			'Pretest:passed',
			'Newbies or Inspect:maybe',
			'KL:current:CRAN team member',
			'Recheck:upcoming',
			'Pending:upcoming',
			'Waiting:upcoming',
			'Publish:upcoming'
		]);
		expect(line('Tyagi')[2]).toBe('Tyagi:current:CRAN team member');
		expect(line('waiting').join()).not.toContain('team member');
	});

	it('shows other unknown folders by their real name', () => {
		expect(line('toomany')[2]).toBe('toomany:current:Other folder');
		expect(line('special')[2]).toBe('special:current:Other folder');
		expect(isPersonFolder('LH')).toBe(true);
		expect(isPersonFolder('toomany')).toBe(false);
	});

	it('has exactly one active station for every known queue', () => {
		for (const folder of Object.keys(CRAN_QUEUES)) {
			const states = submissionStations(folder).map((s) => s.state);
			expect(states.filter((s) => ACTIVE.includes(s))).toHaveLength(1);
		}
	});
});
