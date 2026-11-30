// Uploads finished runs with automatic retry, then fetches the scored result.
// A run's file is kept until the server has accepted it.

import { ApiFailure, getResult, postSubmission, uploadTargets } from '../core/api';
import { retryDelayMs } from '../core/submission';
import type { ResultDoc, Submission } from '../core/types';
import { readJson, remove } from './storage';
import { getEvent, getRun, getRuns, removeRun, updateRun, type RunRecord } from './store';

let busy = false;

function resultPatch(result: ResultDoc): Partial<RunRecord> {
  const queued = result.status === 'queued';
  return {
    upload: 'uploaded',
    message: null,
    result,
    pollAt: queued ? Date.now() + Math.max(5, result.retry_after_s ?? 10) * 1000 : null,
  };
}

async function uploadOne(rec: RunRecord) {
  const sub = readJson<Submission | null>(`sub-${rec.submissionId}.json`, null);
  if (!sub) {
    updateRun(rec.submissionId, { upload: 'failed', message: 'The saved run could not be found on this phone.' });
    return;
  }
  updateRun(rec.submissionId, { upload: 'uploading' });
  // If the address saved with the run can't be reached (e.g. the club has
  // since changed its server address), try the newer addresses too.
  const targets = uploadTargets(rec.submitUrl, getEvent(rec.eventKey)?.package.server.submit_url, rec.server, rec.eventId);
  let f: ApiFailure | null = null;
  for (const url of targets) {
    try {
      const { result } = await postSubmission(url, sub);
      updateRun(rec.submissionId, { ...resultPatch(result), submitUrl: url, server: serverOf(url, rec.server) });
      remove(`sub-${rec.submissionId}.json`);
      return;
    } catch (e) {
      f = e instanceof ApiFailure ? e : new ApiFailure(String(e), 'retry', null);
      // Only an unreachable address is worth trying elsewhere; a server that
      // answered has given its verdict.
      if (f.status != null) break;
    }
  }
  if (!f) return;
  if (f.kind === 'retry') {
    const wait = f.retryAfterS ? f.retryAfterS * 1000 : retryDelayMs(rec.attempts);
    updateRun(rec.submissionId, {
      upload: 'pending',
      attempts: rec.attempts + 1,
      nextAttemptAt: Date.now() + wait,
      message: f.message,
    });
  } else {
    // Keep the file so it can be retried or discarded.
    updateRun(rec.submissionId, { upload: 'failed', message: f.message });
  }
}

async function pollOne(rec: RunRecord) {
  try {
    const result = await getResult(rec.server, rec.submissionId);
    updateRun(rec.submissionId, resultPatch(result));
  } catch {
    updateRun(rec.submissionId, { pollAt: Date.now() + 60_000 });
  }
}

/** Upload anything due and refresh queued results. Safe to call often. */
export async function processQueue(opts: { force?: boolean } = {}) {
  if (busy) return;
  busy = true;
  try {
    const now = Date.now();
    for (const rec of getRuns()) {
      if (rec.upload === 'pending' && (opts.force || rec.nextAttemptAt <= now)) await uploadOne(rec);
      else if (rec.upload === 'uploading' && opts.force) await uploadOne(rec);
      else if (rec.upload === 'uploaded' && rec.pollAt && rec.pollAt <= now) await pollOne(rec);
    }
  } finally {
    busy = false;
  }
}

function serverOf(submitUrl: string, fallback: string): string {
  const i = submitUrl.indexOf('/v1/');
  return i > 0 ? submitUrl.slice(0, i) : fallback;
}

/** Throw away a run that hasn't been uploaded: its saved file and its entry. */
export function discardRun(id: string) {
  remove(`sub-${id}.json`);
  removeRun(id);
}

/** Upload one run now, including a practice run or one that failed. */
export async function uploadNow(id: string) {
  const rec = getRun(id);
  if (!rec) return;
  updateRun(id, { upload: 'pending', nextAttemptAt: 0, message: null });
  await uploadOne({ ...rec, upload: 'pending' });
}

/** Ask the server for the latest result of an uploaded run. */
export async function refreshResult(id: string) {
  const rec = getRun(id);
  if (rec && rec.upload === 'uploaded') await pollOne(rec);
}

export function hasSavedFile(id: string): boolean {
  return readJson<Submission | null>(`sub-${id}.json`, null) != null;
}
