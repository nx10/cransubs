// ---------------------------------------------------------------------------
// API types: the JSON returned by `GET <VITE_API_URL>/snap`
// ---------------------------------------------------------------------------

/** One package tarball in a CRAN incoming folder. */
export interface ApiSubmission {
	/** Time the server read this entry from CRAN (ISO 8601). */
	request_time: string;
	/** CRAN incoming folder, e.g. `pretest`, `newbies` or a reviewer's initials. */
	folder: string;
	/** Modification time of the tarball (ISO 8601, UTC). */
	file_time: string;
	file_bytes: number;
	pkg_name: string;
	pkg_version: string;
}

export interface Snapshot {
	/** Time the snapshot was captured (ISO 8601). */
	capture_time: string;
	/** Duration of the capture in milliseconds. */
	capture_duration: number;
	submissions: ApiSubmission[];
}

export interface SnapshotContainer {
	/** Seconds between server-side snapshot captures. */
	update_interval: number;
	snapshot: Snapshot;
}

// ---------------------------------------------------------------------------
// UI types
// ---------------------------------------------------------------------------

/** A submission as shown in the UI. */
export interface Submission extends ApiSubmission {
	/** 1-based position in its queue before search filtering. */
	original_position?: number;
}

export interface CranQueueInfo {
	order: number;
	name: string;
	description: string;
	longdescription: string;
	reference: string;
	reference_label: string;
}

export interface CranQueue {
	info: CranQueueInfo;
	queue: Submission[];
}

export interface SummaryStats {
	totalPackages: number;
	newestTime: string;
	oldestTime: string;
}
