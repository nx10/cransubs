import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	API_BASE_URL,
	folderQueue,
	getSnap,
	latestPublicationTile,
	NotReadyError,
	parse_pkg_hash,
	parseRetryAfter,
	pkg_hash_full,
	SubmissionRepo
} from './server-data.js';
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

	it('finds all submissions of a package, newest first', () => {
		expect(repo.find_all('ggplot2').map(([s, q]) => [s.file_time, q.info.name])).toEqual([
			['2026-01-07T10:00:00Z', 'Newbies'],
			['2026-01-05T10:00:00Z', 'Archive']
		]);
		expect(repo.find_all('nope')).toEqual([]);
	});

	it('lists the newest submission of each other version, newest first', () => {
		const v = (pkg_version: string, folder: string, file_time: string) => ({
			...sub('pkg', folder, file_time),
			pkg_version
		});
		const versions = new SubmissionRepo({
			...snap,
			snapshot: {
				...snap.snapshot,
				submissions: [
					v('1.0', 'archive', '2026-01-01T10:00:00Z'),
					v('1.1', 'archive', '2026-01-02T10:00:00Z'),
					v('1.1', 'pretest', '2026-01-03T10:00:00Z'),
					v('1.2', 'waiting', '2026-01-04T10:00:00Z'),
					v('1.2', 'archive', '2026-01-05T10:00:00Z')
				]
			}
		});
		const shown = versions.find_pkg('pkg', '2026-01-04T10:00:00Z')![0];
		expect(
			versions.other_versions(shown).map(([s, q]) => [s.pkg_version, s.file_time, q.info.name])
		).toEqual([
			['1.1', '2026-01-03T10:00:00Z', 'Pretest'],
			['1.0', '2026-01-01T10:00:00Z', 'Archive']
		]);
		expect(versions.other_versions({ pkg_name: 'nope', pkg_version: '1' })).toEqual([]);
	});
});

describe('folderQueue', () => {
	const repo = new SubmissionRepo({
		...snap,
		snapshot: {
			...snap.snapshot,
			submissions: [
				sub('a', 'KH', '2026-01-03T10:00:00Z'),
				sub('b', 'toomany', '2026-01-01T10:00:00Z'),
				sub('c', 'KH', '2026-01-02T10:00:00Z'),
				sub('d', 'pretest', '2026-01-02T10:00:00Z')
			]
		}
	});

	it('splits the merged "Other" queue by folder, oldest first', () => {
		const other = repo.queues.find((q) => q.info.name === 'Other')!;
		expect(other.queue).toHaveLength(3);
		expect(folderQueue(other, 'KH').map((s) => s.pkg_name)).toEqual(['c', 'a']);
		expect(folderQueue(other, 'toomany').map((s) => s.pkg_name)).toEqual(['b']);
	});

	it('is the whole queue for a known folder', () => {
		const pretest = repo.queues.find((q) => q.info.name === 'Pretest')!;
		expect(folderQueue(pretest, 'pretest')).toEqual(pretest.queue);
	});
});

describe('getSnap', () => {
	it('rejects non-OK responses', async () => {
		const fetchFn = vi.fn(
			async () => new Response('oops', { status: 502, statusText: 'Bad Gateway' })
		);
		await expect(getSnap(fetchFn)).rejects.toThrow('HTTP 502 Bad Gateway');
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
		expect(fetchFn).toHaveBeenCalledWith(`${API_BASE_URL}/snap`, expect.anything());
	});

	it('reports a timeout even when the abort reason is lost (older Safari)', async () => {
		const fetchFn = vi.fn(
			(_url: string | URL | Request, init?: RequestInit) =>
				new Promise<Response>((_, reject) => {
					init?.signal?.addEventListener('abort', () =>
						reject(new DOMException('The operation was aborted.', 'AbortError'))
					);
				})
		);
		await expect(getSnap(fetchFn, 10)).rejects.toThrow('did not respond within');
	});

	it('maps 503 to NotReadyError with Retry-After', async () => {
		const fetchFn = vi.fn(
			async () => new Response('', { status: 503, headers: { 'Retry-After': '7' } })
		);
		const err = await getSnap(fetchFn).catch((e) => e);
		expect(err).toBeInstanceOf(NotReadyError);
		expect(err.retryAfterMs).toBe(7000);

		const noHeader = await getSnap(vi.fn(async () => new Response('', { status: 503 }))).catch(
			(e) => e
		);
		expect(noHeader).toBeInstanceOf(NotReadyError);
		expect(noHeader.retryAfterMs).toBeNull();
	});

	it('treats an empty placeholder snapshot as not ready', async () => {
		const placeholder: SnapshotContainer = {
			update_interval: 300,
			snapshot: { capture_time: '2026-01-10T12:00:00Z', capture_duration: 0, submissions: [] }
		};
		await expect(getSnap(vi.fn(async () => Response.json(placeholder)))).rejects.toBeInstanceOf(
			NotReadyError
		);
		// A real (but empty) capture is fine.
		const empty = { ...placeholder, snapshot: { ...placeholder.snapshot, capture_duration: 900 } };
		await expect(getSnap(vi.fn(async () => Response.json(empty)))).resolves.toEqual(empty);
	});

	it('maps a non-JSON 200 body to a friendly error', async () => {
		const fetchFn = vi.fn(async () => new Response('<html>proxy error</html>', { status: 200 }));
		await expect(getSnap(fetchFn)).rejects.toThrow('The server returned an unexpected response.');
	});

	it('applies the timeout to reading the body', async () => {
		const fetchFn = vi.fn(
			async (_url: string | URL | Request, init?: RequestInit) =>
				new Response(
					new ReadableStream({
						start(controller) {
							controller.enqueue(new TextEncoder().encode('{"snap'));
							init?.signal?.addEventListener('abort', () => controller.error(init.signal!.reason));
						}
					})
				)
		);
		await expect(getSnap(fetchFn, 10)).rejects.toThrow('did not respond within');
	});
});

describe('parseRetryAfter', () => {
	it('parses seconds and HTTP dates', () => {
		const now = Date.parse('2026-01-10T12:00:00Z');
		expect(parseRetryAfter('12', now)).toBe(12_000);
		expect(parseRetryAfter('Sat, 10 Jan 2026 12:00:30 GMT', now)).toBe(30_000);
		expect(parseRetryAfter('Sat, 10 Jan 2026 11:00:00 GMT', now)).toBe(0);
		expect(parseRetryAfter('soon', now)).toBeNull();
		expect(parseRetryAfter(null, now)).toBeNull();
	});
});

describe('latest_publication', () => {
	afterEach(() => vi.useRealTimers());

	it('formats the tile with relative time and CRAN link', () => {
		vi.useFakeTimers();
		vi.setSystemTime(Date.parse('2026-11-28T04:53:00Z'));
		const lp = { time: '2026-11-28T04:30:02Z', pkg_name: 'pulso', pkg_version: '0.2.1' };
		const repo = new SubmissionRepo({
			...snap,
			snapshot: { ...snap.snapshot, latest_publication: lp }
		});
		expect(repo.latest_publication).toEqual(lp);
		// survives filtering (search)
		expect(repo.filter('x').latest_publication).toEqual(lp);
		expect(latestPublicationTile(repo.latest_publication)).toEqual({
			...lp,
			ago: '23 minutes ago',
			href: 'https://CRAN.R-project.org/package=pulso'
		});
	});

	it('hides the tile when missing, null or malformed', () => {
		expect(new SubmissionRepo(snap).latest_publication).toBeNull();
		expect(latestPublicationTile(undefined)).toBeNull();
		expect(latestPublicationTile(null)).toBeNull();
		expect(latestPublicationTile({ time: 'garbage', pkg_name: 'x', pkg_version: '1' })).toBeNull();
		expect(latestPublicationTile({ time: '2026-11-28T04:30:02Z', pkg_version: '1' })).toBeNull();
		expect(latestPublicationTile('2026-11-28T04:30:02Z')).toBeNull();
	});
});
