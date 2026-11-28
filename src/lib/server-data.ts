import { compareAsc, parseISO } from 'date-fns';
import type {
	CranQueue,
	CranQueueInfo,
	Submission,
	SnapshotContainer,
	SummaryStats
} from './types.js';

/** Base URL of the cransubs-server API. Override with `VITE_API_URL` at build/dev time. */
export const API_BASE_URL: string = (
	import.meta.env.VITE_API_URL || 'https://cransubs.fly.dev'
).replace(/\/+$/, '');

/** Public URL of the deployed site, used for shareable tracking links. */
export const SITE_URL = 'https://nx10.github.io/cransubs';

/** A cold-started server can take ~25 s to capture its first snapshot. */
export const FETCH_TIMEOUT_MS = 60_000;

// https://journal.r-project.org/archive/2018-1/cran.pdf
// https://stat.ethz.ch/pipermail/r-package-devel/2019q1/003631.html
export const CRAN_QUEUES: { [qid: string]: CranQueueInfo } = {
	newbies: {
		order: 0,
		name: 'Newbies',
		description: 'First-time and unarchival submissions.',
		longdescription:
			'This is either a new package or a package to be unarchived. ' +
			'Such packages are queued for manual inspection.',
		reference: 'https://journal.r-project.org/archive/2018-1/cran.pdf',
		reference_label:
			'Learn more: Hornik, K., Ligges, U., & Zeileis, A. (2018). Changes on CRAN. 2018-07-01 to 2018-12-31. The R Journal, 10(2), 1-3.'
	},
	inspect: {
		order: 1,
		name: 'Inspect',
		description: 'Manual inspection.',
		longdescription:
			'"Manual inspection of the package, this always happens for first time ' +
			'submissions and also for packages that show possible problems that are likely to be ' +
			'false positives. In both cases some human action is required."',
		reference: 'https://journal.r-project.org/archive/2018-1/cran.pdf',
		reference_label:
			'Hornik, K., Ligges, U., & Zeileis, A. (2018). Changes on CRAN. 2018-07-01 to 2018-12-31. The R Journal, 10(2), 1-3.'
	},
	pretest: {
		order: 2,
		name: 'Pretest',
		description: 'Automated checking.',
		longdescription:
			'"During a manual inspection, a human may trigger a new auto-check of ' +
			'the package for various reasons, e.g., after problems in the initial check or after updates of ' +
			'dependencies."',
		reference: 'https://journal.r-project.org/archive/2018-1/cran.pdf',
		reference_label:
			'Hornik, K., Ligges, U., & Zeileis, A. (2018). Changes on CRAN. 2018-07-01 to 2018-12-31. The R Journal, 10(2), 1-3.'
	},
	recheck: {
		order: 3,
		name: 'Recheck',
		description: 'Reverse dependency checking.',
		longdescription:
			'"If the package cleanly passes the checks and has at least one reverse dependency, ' +
			"this action moves the package into a queue for auto-checking the package's reverse " +
			"dependencies. If the check status of at least one of the package's reverse dependencies " +
			'changes to a worse state, the maintainer is asked whether this is expected and the ' +
			'other maintainers of affected packages have been informed and hence action pending ' +
			'is triggered. If no change to a worse state is discovered, the next action is publish."',
		reference: 'https://journal.r-project.org/archive/2018-1/cran.pdf',
		reference_label:
			'Hornik, K., Ligges, U., & Zeileis, A. (2018). Changes on CRAN. 2018-07-01 to 2018-12-31. The R Journal, 10(2), 1-3.'
	},
	pending: {
		order: 4,
		name: 'Pending',
		description: 'Closer manual inspection.',
		longdescription: '"A CRAN team member has to do a closer inspection and needs more time."',
		reference: 'https://stat.ethz.ch/pipermail/r-package-devel/2019q1/003631.html',
		reference_label:
			'[R-pkg-devel] Meaning and consequences of action pending in the submission pipeline'
	},
	waiting: {
		order: 5,
		name: 'Waiting',
		description: 'Waiting for maintainer response.',
		longdescription:
			'"CRAN\'s decision is waiting for a response from the package maintainer, e.g. when issues are present that CRAN cannot check for in the incoming checks."',
		reference: 'https://journal.r-project.org/archive/2018-1/cran.pdf',
		reference_label:
			'Hornik, K., Ligges, U., & Zeileis, A. (2018). Changes on CRAN. 2018-07-01 to 2018-12-31. The R Journal, 10(2), 1-3.'
	},
	publish: {
		order: 6,
		name: 'Publish',
		description: 'Awaiting publication.',
		longdescription:
			'"Publish the package, if the package is already well established on CRAN, passes ' +
			'the checks cleanly, and does not have any reverse dependencies."',
		reference: 'https://journal.r-project.org/archive/2018-1/cran.pdf',
		reference_label:
			'Hornik, K., Ligges, U., & Zeileis, A. (2018). Changes on CRAN. 2018-07-01 to 2018-12-31. The R Journal, 10(2), 1-3.'
	},
	archive: {
		order: 7,
		name: 'Archive',
		description: 'Rejected packages.',
		longdescription:
			'"This package was rejected. The package does not ' +
			'pass the checks cleanly and the problem are not likely to be false positives."',
		reference: 'https://journal.r-project.org/archive/2018-1/cran.pdf',
		reference_label:
			'Hornik, K., Ligges, U., & Zeileis, A. (2018). Changes on CRAN. 2018-07-01 to 2018-12-31. The R Journal, 10(2), 1-3.'
	},
	other: {
		order: 999,
		name: 'Other',
		description: 'Other inspection.',
		longdescription:
			'Your package has been assigned to a specific CRAN member for further inspection.',
		reference: 'https://journal.r-project.org/archive/2018-1/cran.pdf',
		reference_label:
			'Learn more: Hornik, K., Ligges, U., & Zeileis, A. (2018). Changes on CRAN. 2018-07-01 to 2018-12-31. The R Journal, 10(2), 1-3.'
	}
};

export function find_key(folder: string) {
	if (CRAN_QUEUES[folder] === undefined) {
		return 'other';
	}
	return folder;
}

export function find_queue(folder: string) {
	return CRAN_QUEUES[find_key(folder)];
}

export async function getSnap(
	fetchFn: typeof fetch = fetch,
	timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<SnapshotContainer> {
	let response: Response;
	try {
		response = await fetchFn(`${API_BASE_URL}/snap`, {
			signal: AbortSignal.timeout(timeoutMs)
		});
	} catch (e) {
		if (e instanceof DOMException && e.name === 'TimeoutError') {
			throw new Error(`The server did not respond within ${Math.round(timeoutMs / 1000)} s.`, {
				cause: e
			});
		}
		throw new Error(`Could not reach the server (${e instanceof Error ? e.message : e}).`, {
			cause: e
		});
	}
	if (!response.ok) {
		throw new Error(
			`The server responded with HTTP ${response.status}${response.statusText ? ' ' + response.statusText : ''}.`
		);
	}
	const data = (await response.json()) as SnapshotContainer;
	if (!data?.snapshot || !Array.isArray(data.snapshot.submissions)) {
		throw new Error('The server returned an unexpected response.');
	}
	return data;
}

export class SubmissionRepo {
	public queues: CranQueue[] = [];
	public update_interval: number = 0;
	public capture_duration: number = 0;
	public capture_time: string = '';

	constructor(snapContainer?: SnapshotContainer, subRepo?: SubmissionRepo) {
		if (snapContainer) {
			this.update_interval = snapContainer.update_interval;
			this.capture_duration = snapContainer.snapshot.capture_duration;
			this.capture_time = snapContainer.snapshot.capture_time;

			const dict: { [folder: string]: Submission[] } = {};
			snapContainer.snapshot.submissions.forEach((sub) => {
				const folder_key = find_key(sub.folder);
				if (dict[folder_key] === undefined) {
					dict[folder_key] = [];
				}
				dict[folder_key].push(sub);
			});

			this.queues = Object.keys(dict).map((folder) => ({
				info: find_queue(folder),
				queue: dict[folder]
			}));

			this.sort_queues();
		} else if (subRepo) {
			this.update_interval = subRepo.update_interval;
			this.capture_duration = subRepo.capture_duration;
			this.capture_time = subRepo.capture_time;
		}
	}

	private sort_queues() {
		this.queues.sort((sub_a, sub_b) => {
			const a = sub_a.info.order;
			const b = sub_b.info.order;
			return a < b ? -1 : a > b ? 1 : 0;
		});

		for (const qu of this.queues) {
			qu.queue.sort((sub_a, sub_b) => {
				return compareAsc(parseISO(sub_a.file_time), parseISO(sub_b.file_time));
			});
		}
	}

	public find_pkg(name: string, file_time?: string): [Submission, CranQueue] | undefined {
		if (file_time === undefined) {
			const pot_subs: [Submission, CranQueue][] = [];
			for (const qu of this.queues) {
				for (const sub of qu.queue) {
					if (sub.pkg_name === name) {
						pot_subs.push([sub, qu]);
					}
				}
			}
			return pot_subs
				.sort((sub_a, sub_b) => {
					return compareAsc(parseISO(sub_b[0].file_time), parseISO(sub_a[0].file_time));
				})
				.at(0);
		} else {
			for (const qu of this.queues) {
				for (const sub of qu.queue) {
					if (sub.pkg_name === name && sub.file_time === file_time) {
						return [sub, qu];
					}
				}
			}
		}
		return undefined;
	}

	public get total_packages(): number {
		return this.queues.reduce((sum, q) => sum + q.queue.length, 0);
	}

	public summary_stats(): SummaryStats | null {
		const allSubs = this.queues.flatMap((q) => q.queue);
		if (allSubs.length === 0) return null;
		const activeSubs = this.queues
			.filter((q) => q.info !== CRAN_QUEUES.archive && q.info !== CRAN_QUEUES.other)
			.flatMap((q) => q.queue);
		const byTime = (a: string, b: string) => compareAsc(parseISO(a), parseISO(b));
		const allTimes = allSubs.map((s) => s.file_time).sort(byTime);
		const activeTimes = activeSubs.map((s) => s.file_time).sort(byTime);
		return {
			totalPackages: allSubs.length,
			newestTime: allTimes[allTimes.length - 1],
			oldestTime: activeTimes.length > 0 ? activeTimes[0] : allTimes[0]
		};
	}

	public filter(str: string): SubmissionRepo {
		const re = new SubmissionRepo(undefined, this);
		const str_lower = str.toLowerCase();
		re.queues = this.queues
			.map((qu) => ({
				info: qu.info,
				queue: qu.queue
					.map((sub, idx) => ({
						...sub,
						original_position: sub.original_position ?? idx + 1
					}))
					.filter((sub) => sub.pkg_name.toLowerCase().includes(str_lower))
			}))
			.filter((qu) => qu.queue.length > 0);
		return re;
	}
}

/** Hash fragment identifying one specific submission (name + file time). */
export function pkg_hash_full(sub: Submission) {
	return '#' + encodeURIComponent(sub.pkg_name + '_' + sub.file_time);
}

/** Hash fragment identifying the newest submission with this package name. */
export function pkg_hash_name(sub: Submission) {
	return '#' + encodeURIComponent(sub.pkg_name);
}

/** Parse a `/pkg` hash (`#name` or `#name_filetime`) as produced by the helpers above. */
export function parse_pkg_hash(hash: string): { name: string; file_time?: string } {
	const id = safeDecodeURIComponent(hash.replace(/^#/, ''));
	const sep = id.indexOf('_');
	return sep === -1 ? { name: id } : { name: id.slice(0, sep), file_time: id.slice(sep + 1) };
}

/** `decodeURIComponent` that returns the input unchanged instead of throwing on malformed input. */
export function safeDecodeURIComponent(str: string) {
	try {
		return decodeURIComponent(str);
	} catch {
		return str;
	}
}
