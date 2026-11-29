// The run engine: decides when the run starts, which controls are punched,
// when the finish is reached and when time-limit alerts sound.
//
// It is pure TypeScript with a plain-JSON state, so it can be unit tested,
// saved to disk after every fix and restored if the phone kills the app.
// The server re-detects punches from the track; the phone's punches are
// only for the beeps and the participant's feedback.

import { distanceM } from './geo';
import type { CoursePackage, EndReason, Fix, Point, Punch, StartFinishMode } from './types';

export type Phase = 'waiting' | 'running' | 'ended';

export interface RunState {
  version: 1;
  submissionId: string;
  eventId: string;
  packageHash: string;
  simulated: boolean;
  phase: Phase;
  startMethod: StartFinishMode | null;
  /** Start-anywhere courses: where the run started ("S" = the start site). */
  startControl?: string | null;
  startedAt: number | null;
  endedAt: number | null;
  endReason: EndReason | null;
  punches: Punch[];
  /** Ordered courses: index of the next control to punch. */
  nextIndex: number;
  /** Unordered courses: codes punched so far. */
  punched: string[];
  lastPunchAt: Record<string, number>;
  /** The runner has been well clear of the finish since starting. */
  leftFinish: boolean;
  alertsFired: number[];
  lastFix: Fix | null;
  lastGoodFixAt: number | null;
  gpsLost: boolean;
  log: string[];
}

export type EngineEvent =
  | { type: 'start'; t: number }
  | { type: 'control'; code: string; t: number; count: number }
  | { type: 'finish'; t: number; reason: EndReason }
  | { type: 'alert'; minutesLeft: number; sound: string }
  | { type: 'time_up' }
  | { type: 'gps_lost' }
  | { type: 'gps_restored' };

const GPS_LOST_AFTER_MS = 20_000;
const MAX_LOG = 200;

export function newRun(
  pkg: CoursePackage,
  submissionId: string,
  opts: { simulated?: boolean } = {},
): RunState {
  return {
    version: 1,
    submissionId,
    eventId: pkg.event.id,
    packageHash: pkg.package_hash,
    simulated: !!opts.simulated,
    phase: 'waiting',
    startMethod: null,
    startedAt: null,
    endedAt: null,
    endReason: null,
    punches: [],
    nextIndex: 0,
    punched: [],
    lastPunchAt: {},
    leftFinish: false,
    alertsFired: [],
    lastFix: null,
    lastGoodFixAt: null,
    gpsLost: false,
    log: opts.simulated ? ['simulated run'] : [],
  };
}

function hhmmss(t: number): string {
  return new Date(t).toISOString().slice(11, 19) + 'Z';
}

export function addLog(s: RunState, t: number, msg: string) {
  if (s.log.length < MAX_LOG) s.log.push(`${hhmmss(t)} ${msg}`);
}

/**
 * The course as this participant runs it. On a start-anywhere course the
 * control they started at becomes the start and finish, and the start site
 * takes over that control's code.
 */
export function courseFor(pkg: CoursePackage, s: Pick<RunState, 'startControl'>): CoursePackage['course'] {
  const c = pkg.course;
  const code = s.startControl;
  if (!c.start_anywhere || !code || code === 'S') return c;
  const ctrl = c.controls.find((x) => x.code === code);
  if (!ctrl) return c;
  return {
    ...c,
    start: { ...c.start, lat: ctrl.lat, lon: ctrl.lon },
    finish: { ...c.finish, lat: ctrl.lat, lon: ctrl.lon },
    controls: c.controls.map((x) => (x.code === code ? { code, lat: c.start.lat, lon: c.start.lon } : x)),
  };
}

/** Start-anywhere courses: the nearest place to start (a control or "S") within `maxM` of a fix. */
export function nearestStart(pkg: CoursePackage, f: { lat: number; lon: number }, maxM: number): { code: string; d: number } | null {
  const c = pkg.course;
  const candidates: Point[] = [{ code: 'S', lat: c.start.lat, lon: c.start.lon }, ...c.controls];
  let best: { code: string; d: number } | null = null;
  for (const p of candidates) {
    const d = distanceM(f.lat, f.lon, p.lat, p.lon);
    if (d <= maxM && (!best || d < best.d)) best = { code: p.code, d };
  }
  return best;
}

function radius(pkg: CoursePackage) {
  return pkg.course.punch_radius_m || 15;
}

function accurateEnough(pkg: CoursePackage, f: Fix) {
  const max = pkg.punching.max_accuracy_m || 25;
  return f.acc == null || f.acc <= max;
}

function punch(s: RunState, code: string, f: Fix, d: number) {
  s.punches.push({
    code,
    t: f.t,
    lat: f.lat,
    lon: f.lon,
    accuracy_m: f.acc,
    distance_m: Math.round(d * 10) / 10,
  });
  s.lastPunchAt[code] = f.t;
}

/** Number of course controls punched so far (excluding start and finish). */
export function controlsDone(s: RunState): number {
  return s.punched.length;
}

/** The finish is armed once the runner has been clear of it and has done enough of the course. */
export function finishArmed(s: RunState, pkg: CoursePackage): boolean {
  if (s.phase !== 'running' || !s.leftFinish) return false;
  const n = pkg.course.controls.length;
  if (n === 0) return true;
  if (pkg.course.ordered) {
    // All controls, or most of them so a control the GPS missed does not
    // stop the finish from working.
    return s.nextIndex >= n || controlsDone(s) >= Math.ceil(n * 0.75);
  }
  return controlsDone(s) >= 1;
}

export function start(
  s: RunState,
  t: number,
  method: StartFinishMode,
  f?: Fix,
  d = 0,
  startControl?: string | null,
): EngineEvent[] {
  if (s.phase !== 'waiting') return [];
  s.phase = 'running';
  s.startMethod = method;
  s.startedAt = t;
  if (startControl !== undefined) s.startControl = startControl;
  if (f && method === 'punch') punch(s, 'S', f, d);
  addLog(s, t, `start_${method}${s.startControl ? `_at_${s.startControl}` : ''}`);
  return [{ type: 'start', t }];
}

export function end(s: RunState, t: number, reason: EndReason, f?: Fix, d = 0, finishCode = 'F'): EngineEvent[] {
  if (s.phase !== 'running') return [];
  s.phase = 'ended';
  s.endedAt = t;
  s.endReason = reason;
  if (f && reason === 'finish_punch') punch(s, finishCode, f, d);
  addLog(s, t, `end_${reason}`);
  return [{ type: 'finish', t, reason }];
}

/** Undo an accidental finish punch and carry on recording. */
export function resume(s: RunState, t: number): boolean {
  if (s.phase !== 'ended' || s.endReason !== 'finish_punch') return false;
  const last = s.punches[s.punches.length - 1];
  if (last && s.endedAt === last.t) s.punches.pop();
  s.phase = 'running';
  s.endedAt = null;
  s.endReason = null;
  s.leftFinish = false; // must leave the finish circle again before it re-arms
  addLog(s, t, 'resumed');
  return true;
}

/**
 * Feed one GPS fix. Returns the events to announce and whether the fix
 * belongs in the recorded track (only fixes from the start onwards do).
 */
export function onFix(s: RunState, pkg: CoursePackage, f: Fix): { events: EngineEvent[]; record: boolean } {
  const events: EngineEvent[] = [];
  if (s.lastFix && f.t <= s.lastFix.t) return { events, record: false }; // duplicate or out of order
  s.lastFix = f;
  if (s.phase === 'ended') return { events, record: false };

  const good = accurateEnough(pkg, f);
  if (good) {
    s.lastGoodFixAt = f.t;
    if (s.gpsLost) {
      s.gpsLost = false;
      addLog(s, f.t, 'gps_restored');
      events.push({ type: 'gps_restored' });
    }
  }
  const r = radius(pkg);

  if (s.phase === 'waiting') {
    if (pkg.course.start_anywhere && good) {
      const at = nearestStart(pkg, f, r);
      if (at) events.push(...start(s, f.t, 'punch', f, at.d, at.code));
    } else if (pkg.course.start.mode === 'punch' && good) {
      const d = distanceM(f.lat, f.lon, pkg.course.start.lat, pkg.course.start.lon);
      if (d <= r) events.push(...start(s, f.t, 'punch', f, d));
    }
    if (s.phase === 'waiting') return { events, record: false };
  }

  // Running from here on.
  const course = courseFor(pkg, s);
  const dFinish = distanceM(f.lat, f.lon, course.finish.lat, course.finish.lon);
  if (good && dFinish > Math.max(2 * r, r + 10)) s.leftFinish = true;

  if (good) {
    const cooldown = (pkg.punching.repunch_cooldown_s || 30) * 1000;
    const recent = (code: string) => s.lastPunchAt[code] != null && f.t - s.lastPunchAt[code] < cooldown;

    if (course.ordered) {
      // The next control, or the one after it, so a single control the GPS
      // missed does not silence the rest of the course.
      for (const i of [s.nextIndex, s.nextIndex + 1]) {
        const c = course.controls[i];
        if (!c) continue;
        const d = distanceM(f.lat, f.lon, c.lat, c.lon);
        if (d <= r && !recent(c.code)) {
          if (i > s.nextIndex) addLog(s, f.t, `skipped_${course.controls[s.nextIndex].code}`);
          punch(s, c.code, f, d);
          s.nextIndex = i + 1;
          s.punched.push(c.code);
          events.push({ type: 'control', code: c.code, t: f.t, count: s.punched.length });
          break;
        }
      }
    } else {
      // Closest unpunched control within the radius, so two nearby controls
      // are not both taken by one fix.
      let best: { code: string; d: number } | null = null;
      for (const c of course.controls) {
        if (s.punched.includes(c.code)) continue;
        const d = distanceM(f.lat, f.lon, c.lat, c.lon);
        if (d <= r && (!best || d < best.d)) best = { code: c.code, d };
      }
      if (best && !recent(best.code)) {
        punch(s, best.code, f, best.d);
        s.punched.push(best.code);
        events.push({ type: 'control', code: best.code, t: f.t, count: s.punched.length });
      }
    }

    if (pkg.course.finish.mode === 'punch' && dFinish <= r && finishArmed(s, pkg)) {
      events.push(...end(s, f.t, 'finish_punch', f, dFinish, course.finish.code));
    }
  }
  return { events, record: true };
}

/** Called about once a second: time-limit alerts, GPS-lost warnings and the hard stop. */
export function tick(s: RunState, pkg: CoursePackage, now: number): EngineEvent[] {
  const events: EngineEvent[] = [];
  if (s.phase !== 'running' || s.startedAt == null) return events;

  const limitMin = pkg.course.time_limit_min;
  if (limitMin) {
    const leftMs = s.startedAt + limitMin * 60_000 - now;
    for (const a of pkg.alerts || []) {
      if (!s.alertsFired.includes(a.before_limit_min) && leftMs <= a.before_limit_min * 60_000 && leftMs > 0) {
        s.alertsFired.push(a.before_limit_min);
        events.push({ type: 'alert', minutesLeft: a.before_limit_min, sound: a.sound || 'double' });
      }
    }
    if (!s.alertsFired.includes(0) && leftMs <= 0) {
      s.alertsFired.push(0);
      addLog(s, now, 'time_limit_reached');
      events.push({ type: 'time_up' });
    }
  }

  const lastGood = s.lastGoodFixAt ?? s.startedAt;
  if (!s.gpsLost && now - lastGood > GPS_LOST_AFTER_MS) {
    s.gpsLost = true;
    addLog(s, now, 'gps_lost');
    events.push({ type: 'gps_lost' });
  }

  const maxS = pkg.recording.max_duration_s || 4 * 3600;
  if (now - s.startedAt >= maxS * 1000) events.push(...end(s, now, 'max_duration'));
  return events;
}

/** Codes still to visit, in display order (for the run screen). */
export function remaining(s: RunState, pkg: CoursePackage): string[] {
  const course = courseFor(pkg, s);
  if (course.ordered) return course.controls.slice(s.nextIndex).map((c) => c.code);
  return course.controls.map((c) => c.code).filter((c) => !s.punched.includes(c));
}
