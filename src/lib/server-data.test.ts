import { describe, expect, it, vi } from 'vitest';
import { getSnap, parse_pkg_hash, pkg_hash_full, SubmissionRepo } from './server-data.js';
import type { ApiSubmission, SnapshotContainer } from './types.js';

function sub(pkg_name: string, folder: string, file_time: string): ApiSubmission {
	return {
		request_time: '2026-01-10T12:00:00Z',
		folder,
		file_time,
		file_bytes: 1000,
		pkg_name,
		pkg_version: '1.0.0'
	};
}

const snap: SnapshotContainer = {
	update_interval: 300,
	snapshot: {
		capture_time: '2026-01-10T12:00:00Z',
		capture_duration: 1234,
		submissions: [
			sub('data.table', 'pretest', '2026-01-09T10:00:00Z'),
			sub('datatable2', 'pretest', '2026-01-09T09:00:00Z'),
			sub('dataXtable', 'inspect', '2026-01-08T10:00:00Z'),
			sub('ggplot2', 'newbies', '2026-01-07T10:00:00Z'),
			sub('foo', 'KH', '2026-01-06T10:00:00Z'),
			sub('ggplot2', 'archive', '2026-01-05T10:00:00Z')
		]
	}
};

const names = (repo: SubmissionRepo) => repo.queues.flatMap((q) => q.queue.map((s) => s.pkg_name));

describe('SubmissionRepo.filter', () => {
	const repo = new SubmissionRepo(snap);

	it('treats the query as a literal substring, not a regex', () => {
		expect(() => repo.filter('(')).not.toThrow();
		expect(names(repo.filter('('))).toEqual([]);
		expect(names(repo.filter('['))).toEqual([]);
		// '.' must not match any character
		expect(names(repo.filter('.')).sort()).toEqual(['data.table']);
		expect(names(repo.filter('data.table'))).toEqual(['data.table']);
	});

	it('is case-insensitive and keeps original queue positions', () => {
		const filtered = repo.filter('DATA');
		const pretest = filtered.queues.find((q) => q.info.name === 'Pretest')!;
		// pretest is sorted by file_time: datatable2 (#1), data.table (#2)
		expect(pretest.queue.map((s) => [s.pkg_name, s.original_position])).toEqual([
			['datatable2', 1],
			['data.table', 2]
		]);
		expect(names(repo.filter(''))).toHaveLength(6);
	});
});

describe('SubmissionRepo', () => {
	const repo = new SubmissionRepo(snap);

	it('groups unknown folders into "Other" and sorts queues', () => {
		expect(repo.queues.map((q) => q.info.name)).toEqual([
			'Newbies',
			'Inspect',
			'Pretest',
			'Archive',
			'Other'
		]);
		expect(repo.total_packages).toBe(6);
	});

	it('computes summary stats ignoring archive/other for the oldest time', () => {
		expect(repo.summary_stats()).toEqual({
			totalPackages: 6,
			newestTime: '2026-01-09T10:00:00Z',
			oldestTime: '2026-01-07T10:00:00Z'
		});
		expect(
			new SubmissionRepo({
				...snap,
				snapshot: { ...snap.snapshot, submissions: [] }
			}).summary_stats()
		).toBeNull();
	});

	it('round-trips package hashes', () => {
		const s = repo.queues[0].queue[0];
		const ref = parse_pkg_hash(pkg_hash_full(s));
		expect(ref).toEqual({ name: 'ggplot2', file_time: '2026-01-07T10:00:00Z' });
		expect(repo.find_pkg(ref.name, ref.file_time)?.[0].folder).toBe('newbies');
		// newest submission with that name
		expect(repo.find_pkg('ggplot2')?.[0].folder).toBe('newbies');
		expect(parse_pkg_hash('#data.table')).toEqual({ name: 'data.table' });
		expect(parse_pkg_hash('#%E0%A4%A')).toEqual({ name: '%E0%A4%A' });
	});
});

describe('getSnap', () => {
	it('rejects non-OK responses', async () => {
		const fetchFn = vi.fn(async () => new Response('oops', { status: 503, statusText: 'Busy' }));
		await expect(getSnap(fetchFn)).rejects.toThrow('HTTP 503 Busy');
	});

	it('rejects on timeout with a clear message', async () => {
		const fetchFn = vi.fn(
			(_url: string | URL | Request, init?: RequestInit) =>
				new Promise<Response>((_, reject) => {
					init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
				})
		);
		await expect(getSnap(fetchFn, 10)).rejects.toThrow('did not respond within');
	});

	it('returns parsed JSON for OK responses', async () => {
		const fetchFn = vi.fn(async () => Response.json(snap));
		await expect(getSnap(fetchFn)).resolves.toEqual(snap);
		expect(fetchFn).toHaveBeenCalledWith('https://cransubs.fly.dev/snap', expect.anything());
	});
});
