// The live run: GPS recording, punch detection, beeps and saving.
//
// GPS fixes arrive through a background location task, which on Android runs
// as a foreground service with a "SmartNav is recording" notification. That
// keeps recording and beeping while the phone is locked in a pocket.
// The run state and track are saved after every batch of fixes, so a run
// survives the app being closed or the phone killing it.

import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { end, nearestStart, newRun, onFix, resume, start, tick, type EngineEvent, type RunState } from '../core/engine';
import { simulatedFixes } from '../core/simulate';
import { buildSubmission } from '../core/submission';
import type { CoursePackage, Fix, JoinedEvent } from '../core/types';
import { deviceInfo } from './device';
import { alertSound, initSounds, play } from './sounds';
import { appendLines, readJson, readLines, remove, writeJson } from './storage';
import { saveRun } from './store';

export const LOCATION_TASK = 'smartnav-location';
const FINALIZE_DELAY_MS = 30_000;

export interface ActiveRun {
  state: RunState;
  pkg: CoursePackage;
  server: string;
  eventKey: string;
  participant: Record<string, string>;
  consentAt: string | null;
  /** After the finish: when the run will be saved and uploaded unless resumed. */
  finalizeAt: number | null;
  lastEvent: { event: EngineEvent; at: number } | null;
}

let active: ActiveRun | null = null;
let loaded = false;
let ticker: ReturnType<typeof setInterval> | null = null;
let simTimer: ReturnType<typeof setInterval> | null = null;

// ---------- listeners ----------
type Listener = (finalizedId?: string) => void;
const listeners = new Set<Listener>();
export function subscribeRun(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
function notify(finalizedId?: string) {
  listeners.forEach((l) => l(finalizedId));
}

// ---------- persistence ----------
const trackName = (id: string) => `track-${id}.ndjson`;

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  active = readJson<ActiveRun | null>('active.json', null);
}

function persist() {
  if (active) writeJson('active.json', active);
}

export function getActive(): ActiveRun | null {
  ensureLoaded();
  return active;
}

/** "Now" for the run: the simulated clock during a practice run. */
export function runNow(): number {
  if (active?.state.simulated && active.state.lastFix) return active.state.lastFix.t;
  return Date.now();
}

// ---------- engine glue ----------
function handle(events: EngineEvent[]) {
  if (!active) return;
  for (const e of events) {
    active.lastEvent = { event: e, at: Date.now() };
    switch (e.type) {
      case 'start':
        play('start');
        break;
      case 'control':
        play('control');
        break;
      case 'finish':
        play('finish');
        active.finalizeAt = Date.now() + FINALIZE_DELAY_MS;
        break;
      case 'alert':
        play(alertSound(e.sound));
        break;
      case 'time_up':
        play('long');
        break;
      case 'gps_lost':
        play('warning');
        break;
      case 'gps_restored':
        break;
    }
  }
}

function feed(fixes: Fix[]) {
  ensureLoaded();
  if (!active) return;
  const lines: string[] = [];
  const events: EngineEvent[] = [];
  for (const f of fixes) {
    const r = onFix(active.state, active.pkg, f);
    events.push(...r.events);
    if (r.record) lines.push(JSON.stringify([f.t, f.lat, f.lon, f.acc, f.alt]));
    events.push(...tick(active.state, active.pkg, active.state.simulated ? f.t : Date.now()));
  }
  appendLines(trackName(active.state.submissionId), lines);
  handle(events);
  persist();
  notify();
}

// Defined at module load so Android can deliver fixes even after a restart.
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations) return;
  ensureLoaded();
  if (!active || active.state.simulated) {
    if (!active) await stopGps();
    return;
  }
  await initSounds();
  feed(
    data.locations.map((l) => ({
      t: l.timestamp,
      lat: l.coords.latitude,
      lon: l.coords.longitude,
      acc: l.coords.accuracy ?? null,
      alt: l.coords.altitude ?? null,
    })),
  );
});

async function startGps(pkg: CoursePackage) {
  const already = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
  if (already) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: Math.max(1, pkg.recording.interval_s || 1) * 1000,
    distanceInterval: 0,
    mayShowUserSettingsDialog: true,
    activityType: Location.ActivityType.Fitness,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'SmartNav is recording your run',
      notificationBody: pkg.event.name,
      notificationColor: '#E8590C',
      killServiceOnDestroy: false,
    },
  });
}

async function stopGps() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    }
  } catch {
    /* not running */
  }
}

function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => {
    ensureLoaded();
    if (!active) return;
    if (!active.state.simulated) handle(tick(active.state, active.pkg, Date.now()));
    if (active.finalizeAt && Date.now() >= active.finalizeAt) {
      void finalize();
      return;
    }
    persist();
    notify();
  }, 1000);
}

function stopTimers() {
  if (ticker) clearInterval(ticker);
  if (simTimer) clearInterval(simTimer);
  ticker = simTimer = null;
}

function startSimulation() {
  if (!active) return;
  const pkg = active.pkg;
  const preview = simulatedFixes(pkg, 0);
  const durationMs = preview.length ? preview[preview.length - 1].t : 0;
  // Put the pretend run in the recent past so its times are realistic.
  const fixes = simulatedFixes(pkg, Date.now() - durationMs - 60_000);
  let i = 0;
  if (pkg.course.start.mode === 'tap' && !pkg.course.start_anywhere) handle(start(active.state, fixes[0].t, 'tap'));
  simTimer = setInterval(() => {
    if (!active || active.state.phase === 'ended' || i >= fixes.length) {
      if (simTimer) clearInterval(simTimer);
      simTimer = null;
      if (active && active.state.phase === 'running') handle(end(active.state, runNow(), 'finish_tap'));
      return;
    }
    feed(fixes.slice(i, i + 2)); // 2 fixes every 100 ms: 20 times real speed
    i += 2;
  }, 100);
}

// ---------- public API ----------

/** Resume ticking after the app restarts mid-run. */
export async function recover() {
  ensureLoaded();
  if (!active) return;
  await initSounds();
  if (active.state.simulated) {
    // A practice run cannot carry on after a restart: just save what there is.
    if (active.state.phase !== 'waiting') await finalize();
    else await cancel();
    return;
  }
  if (active.state.phase !== 'ended') await startGps(active.pkg).catch(() => {});
  startTicker();
}

export async function beginRun(args: {
  joined: JoinedEvent;
  eventKey: string;
  participant: Record<string, string>;
  consentAt: string | null;
  simulated: boolean;
}) {
  ensureLoaded();
  if (active) throw new Error('A run is already in progress.');
  await initSounds();
  const pkg = args.joined.package;
  active = {
    state: newRun(pkg, randomUUID(), { simulated: args.simulated }),
    pkg,
    server: args.joined.server,
    eventKey: args.eventKey,
    participant: args.participant,
    consentAt: args.consentAt,
    finalizeAt: null,
    lastEvent: null,
  };
  persist();
  if (args.simulated) startSimulation();
  else await startGps(pkg);
  startTicker();
  notify();
}

/**
 * Start by hand. On a start-anywhere course the run starts at the control
 * the phone is next to; returns false if it isn't near one.
 */
export function tapStart(): boolean {
  if (!active || active.state.phase !== 'waiting') return false;
  let code: string | undefined;
  if (active.pkg.course.start_anywhere) {
    const fix = active.state.lastFix;
    const near = fix ? nearestStart(active.pkg, fix, active.pkg.course.punch_radius_m * 2 + 10) : null;
    if (!near) return false;
    code = near.code;
  }
  handle(start(active.state, runNow(), 'tap', undefined, 0, code));
  persist();
  notify();
  return true;
}

/** Finish by hand: the finish is a tap finish, or the GPS missed the finish. */
export function finishNow() {
  if (!active) return;
  handle(end(active.state, runNow(), 'finish_tap'));
  persist();
  notify();
}

export function abandon() {
  if (!active) return;
  handle(end(active.state, runNow(), 'abandoned'));
  persist();
  notify();
}

export function resumeRun() {
  if (!active) return;
  if (resume(active.state, runNow())) {
    active.finalizeAt = null;
    persist();
    notify();
  }
}

/** Leave before the start: nothing is saved. */
export async function cancel() {
  ensureLoaded();
  stopTimers();
  await stopGps();
  if (active) remove(trackName(active.state.submissionId));
  remove('active.json');
  active = null;
  notify();
}

/** Save the finished run, queue it for upload and clear the live run. */
export async function finalize(): Promise<string | null> {
  ensureLoaded();
  if (!active) return null;
  const run = active;
  if (run.state.phase === 'waiting') {
    await cancel();
    return null;
  }
  if (run.state.phase === 'running') end(run.state, runNow(), 'abandoned');
  stopTimers();
  await stopGps();

  const track: Fix[] = readLines(trackName(run.state.submissionId)).flatMap((l) => {
    try {
      const [t, lat, lon, acc, alt] = JSON.parse(l);
      return [{ t, lat, lon, acc, alt }];
    } catch {
      return [];
    }
  });
  const sub = buildSubmission({
    pkg: run.pkg,
    run: run.state,
    track,
    participant: run.participant,
    consentAt: run.consentAt,
    device: deviceInfo(),
  });
  const id = run.state.submissionId;
  writeJson(`sub-${id}.json`, sub);
  saveRun({
    submissionId: id,
    eventKey: run.eventKey,
    server: run.server,
    eventId: run.pkg.event.id,
    eventName: run.pkg.event.name,
    submitUrl: run.pkg.server.submit_url,
    startedAt: sub.activity.started_at,
    endedAt: sub.activity.ended_at,
    simulated: run.state.simulated,
    upload: run.state.simulated ? 'not_uploaded' : 'pending',
    attempts: 0,
    nextAttemptAt: 0,
    message: null,
    result: null,
    pollAt: null,
  });
  remove(trackName(id));
  remove('active.json');
  active = null;
  notify(id);
  const { processQueue } = await import('./uploader');
  void processQueue();
  return id;
}
