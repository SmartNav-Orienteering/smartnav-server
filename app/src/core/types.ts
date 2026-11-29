// Types for the SmartNav app–server contract v1 (docs/contract-v1.md).
// The app ignores unknown fields, so these list only what it reads.

export type StartFinishMode = 'punch' | 'tap';

export interface Point {
  code: string;
  lat: number;
  lon: number;
}

export interface StartFinish extends Point {
  mode: StartFinishMode;
}

export interface ParticipantField {
  key: string;
  label: string;
  required: boolean;
  options?: string[];
}

export interface Alert {
  before_limit_min: number;
  sound?: string;
}

export interface CoursePackage {
  format: 'smartnav.package';
  format_version: number;
  package_hash: string;
  event: {
    id: string;
    name: string;
    club: string;
    opens_at: string;
    closes_at: string;
    timezone: string;
    info_url?: string | null;
  };
  server: { submit_url: string };
  course: {
    event_type: string;
    ordered: boolean;
    time_limit_min?: number | null;
    punch_radius_m: number;
    start: StartFinish;
    finish: StartFinish;
    controls: Point[];
    /** Start at any control; it becomes the start and finish, and the start site takes its code. */
    start_anywhere?: boolean;
  };
  punching: { max_accuracy_m: number; repunch_cooldown_s: number };
  recording: { interval_s: number; max_duration_s: number };
  alerts?: Alert[];
  participant_fields: ParticipantField[];
}

/** One GPS fix as the app records it. `t` is milliseconds since the Unix epoch. */
export interface Fix {
  t: number;
  lat: number;
  lon: number;
  acc: number | null;
  alt: number | null;
}

export interface Punch {
  code: string;
  t: number;
  lat: number;
  lon: number;
  accuracy_m: number | null;
  distance_m: number;
}

export type EndReason = 'finish_punch' | 'finish_tap' | 'max_duration' | 'abandoned';

export interface Submission {
  format: 'smartnav.submission';
  format_version: 1;
  submission_id: string;
  event_id: string;
  package_hash: string;
  participant: Record<string, string>;
  consent?: { public: boolean; accepted_at: string };
  device: {
    install_id: string;
    platform: string;
    os_version: string;
    app_version: string;
    model: string;
  };
  activity: {
    started_at: string;
    ended_at: string;
    start_method: StartFinishMode;
    end_reason: EndReason;
    /** Start-anywhere courses: the control the run started at ("S" for the start site). */
    start_control?: string;
  };
  punches: {
    code: string;
    t: string;
    lat: number;
    lon: number;
    accuracy_m: number | null;
    distance_m: number;
  }[];
  track: {
    epoch: string;
    fields: ['dt_ms', 'lat', 'lon', 'acc_m', 'alt_m'];
    points: (number | null)[][];
  };
  app_log: string[];
}

export type ResultStatus = 'queued' | 'scored' | 'needs_review' | 'rejected';

export interface ResultDoc {
  format: 'smartnav.result';
  submission_id: string;
  status: ResultStatus;
  provisional?: boolean;
  event_type?: string;
  retry_after_s?: number;
  summary?: {
    headline?: string;
    lines?: string[];
    elapsed_s?: number | null;
    position?: number | null;
    of?: number | null;
    score?: number | null;
    start_control?: string | null;
  };
  controls?: { code: string; status: string; t?: string | null; split_s?: number | null }[];
  /** Controls credited, in the order visited. */
  visited?: string[];
  messages?: string[];
  results_url?: string;
}

export interface ResultsRow {
  submission_id: string;
  position: number | null;
  name: string;
  club?: string | null;
  age_class?: string | null;
  status?: string | null;
  display?: string | null;
  elapsed_s?: number | null;
  score?: number | null;
  provisional?: boolean;
  run_number?: number;
  visited?: string[];
  start_control?: string | null;
  repeats?: ResultsRow[];
}

export interface ResultsDoc {
  format: 'smartnav.results';
  event: { id: string; name: string; event_type: string };
  ranked: number;
  results: ResultsRow[];
}

export interface EventSummary {
  id: string;
  name: string;
  club: string;
  event_type: string;
  opens_at: string;
  closes_at: string;
  package_url: string;
}

/** A joined event as the app stores it: where it came from plus its package. */
export interface JoinedEvent {
  server: string;
  event_id: string;
  package: CoursePackage;
  etag?: string | null;
  fetched_at: string;
}
