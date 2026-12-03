// The app's saved data: joined events, the participant's details and run history.

import { randomUUID } from 'expo-crypto';
import { profileValid, type ProfileData } from '../core/profile';
import type { JoinedEvent, ResultDoc } from '../core/types';
import { readJson, writeJson } from './storage';

// ---------- change notifications for screens ----------
type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribeStore(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
function changed() {
  listeners.forEach((l) => l());
}

// ---------- install id ----------
export function installId(): string {
  const v = readJson<{ id?: string }>('install.json', {});
  if (v.id) return v.id;
  const id = randomUUID();
  writeJson('install.json', { id });
  return id;
}

// ---------- participant profile ----------
export type Profile = ProfileData;
export function getProfile(): Profile {
  return readJson<Profile>('profile.json', { values: {}, consentAt: null });
}
export function saveProfile(p: Profile) {
  writeJson('profile.json', p);
  changed();
}
export function hasValidProfile(): boolean {
  return profileValid(getProfile());
}

// ---------- club servers ----------
export interface SavedServer {
  url: string;
  name: string;
  addedAt: string;
  lastCheck?: { at: string; ok: boolean; warnings: number };
}

export function getServers(): SavedServer[] {
  return readJson<SavedServer[]>('servers.json', []);
}
export function getServer(url: string): SavedServer | null {
  return getServers().find((s) => s.url === url) ?? null;
}
/** Add a server, or update its name and last check if already saved. */
export function saveServer(s: Omit<SavedServer, 'addedAt'> & { addedAt?: string }) {
  const all = getServers();
  const i = all.findIndex((x) => x.url === s.url);
  if (i >= 0) all[i] = { ...all[i], ...s, addedAt: all[i].addedAt };
  else all.push({ ...s, addedAt: s.addedAt ?? new Date().toISOString() });
  all.sort((a, b) => a.name.localeCompare(b.name));
  writeJson('servers.json', all);
  changed();
}
export function removeServer(url: string) {
  writeJson('servers.json', getServers().filter((s) => s.url !== url));
  changed();
}

// ---------- joined events ----------
export const eventKey = (server: string, eventId: string) => `${server}|${eventId}`;

export function getEvents(): Record<string, JoinedEvent> {
  return readJson<Record<string, JoinedEvent>>('events.json', {});
}
export function getEvent(key: string): JoinedEvent | null {
  return getEvents()[key] ?? null;
}
export function saveEvent(ev: JoinedEvent) {
  const all = getEvents();
  all[eventKey(ev.server, ev.event_id)] = ev;
  writeJson('events.json', all);
  // Remember the club's server so its other events can be browsed later.
  if (!getServer(ev.server)) saveServer({ url: ev.server, name: ev.package.event.club || hostOf(ev.server) });
  changed();
}

/** Add the clubs of events already on the phone (from before Club servers existed). */
export function backfillServers() {
  for (const ev of Object.values(getEvents())) {
    if (!getServer(ev.server)) saveServer({ url: ev.server, name: ev.package.event.club || hostOf(ev.server) });
  }
}

export function hostOf(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
}
export function removeEvent(key: string) {
  const all = getEvents();
  delete all[key];
  writeJson('events.json', all);
  changed();
}

// ---------- run history ----------
export type UploadState = 'pending' | 'uploading' | 'uploaded' | 'failed' | 'not_uploaded';

export interface RunRecord {
  submissionId: string;
  eventKey: string;
  server: string;
  eventId: string;
  eventName: string;
  submitUrl: string;
  startedAt: string;
  endedAt: string;
  simulated: boolean;
  upload: UploadState;
  attempts: number;
  nextAttemptAt: number;
  message: string | null;
  result: ResultDoc | null;
  /** When to next ask the server for a queued result. */
  pollAt: number | null;
}

export function getRuns(): RunRecord[] {
  return readJson<RunRecord[]>('runs.json', []);
}
export function getRun(id: string): RunRecord | null {
  return getRuns().find((r) => r.submissionId === id) ?? null;
}
export function saveRun(rec: RunRecord) {
  const all = getRuns().filter((r) => r.submissionId !== rec.submissionId);
  all.unshift(rec);
  writeJson('runs.json', all.slice(0, 200));
  changed();
}
export function removeRun(id: string) {
  writeJson('runs.json', getRuns().filter((r) => r.submissionId !== id));
  changed();
}
export function updateRun(id: string, patch: Partial<RunRecord>) {
  const all = getRuns();
  const i = all.findIndex((r) => r.submissionId === id);
  if (i < 0) return;
  all[i] = { ...all[i], ...patch };
  writeJson('runs.json', all);
  changed();
}
