import type { RunState } from './engine';
import { round6 } from './geo';
import type { CoursePackage, Fix, Submission } from './types';

export interface DeviceInfo {
  install_id: string;
  platform: string;
  os_version: string;
  app_version: string;
  model: string;
}

const iso = (t: number) => new Date(t).toISOString();
const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);

export function buildSubmission(args: {
  pkg: CoursePackage;
  run: RunState;
  track: Fix[];
  participant: Record<string, string>;
  consentAt: string | null;
  device: DeviceInfo;
}): Submission {
  const { pkg, run, participant, consentAt, device } = args;
  if (run.startedAt == null) throw new Error('The run never started.');
  const ended = run.endedAt ?? run.lastFix?.t ?? run.startedAt;

  // Keep the track inside the run and strictly increasing in time.
  const track: Fix[] = [];
  for (const f of args.track) {
    if (f.t < run.startedAt - 5_000 || f.t > ended + 5_000) continue;
    if (track.length && f.t <= track[track.length - 1].t) continue;
    track.push(f);
  }
  const epoch = track.length ? track[0].t : run.startedAt;

  return {
    format: 'smartnav.submission',
    format_version: 1,
    submission_id: run.submissionId,
    event_id: pkg.event.id,
    package_hash: pkg.package_hash,
    participant,
    ...(consentAt ? { consent: { public: true, accepted_at: consentAt } } : {}),
    device,
    activity: {
      started_at: iso(run.startedAt),
      ended_at: iso(ended),
      start_method: run.startMethod ?? 'tap',
      end_reason: run.endReason ?? 'abandoned',
      ...(pkg.course.start_anywhere ? { start_control: run.startControl ?? 'S' } : {}),
    },
    punches: run.punches.map((p) => ({
      code: p.code,
      t: iso(p.t),
      lat: round6(p.lat),
      lon: round6(p.lon),
      accuracy_m: r1(p.accuracy_m),
      distance_m: p.distance_m,
    })),
    track: {
      epoch: iso(epoch),
      fields: ['dt_ms', 'lat', 'lon', 'acc_m', 'alt_m'],
      points: track.map((f) => [f.t - epoch, round6(f.lat), round6(f.lon), r1(f.acc), r1(f.alt)]),
    },
    app_log: run.log.slice(0, 200),
  };
}

/** Upload retry delays from the contract: 30 s, 2 min, 10 min, then hourly. */
export function retryDelayMs(attempt: number): number {
  const steps = [30_000, 120_000, 600_000];
  return attempt < steps.length ? steps[attempt] : 3_600_000;
}
