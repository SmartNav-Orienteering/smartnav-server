// HTTP calls to a SmartNav server. Uses the global fetch, so it runs the
// same in the app and in the unit tests.

import { gzip } from 'pako';
import type { CoursePackage, EventSummary, ResultDoc, ResultsDoc, Submission } from './types';

export class ApiFailure extends Error {
  constructor(
    message: string,
    public readonly kind: 'retry' | 'fatal',
    public readonly status: number | null,
    public readonly code: string | null = null,
    public readonly retryAfterS: number | null = null,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 30_000;

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch {
    throw new ApiFailure(
      "Couldn't reach the server. Check you have mobile data or Wi-Fi.",
      'retry',
      null,
    );
  } finally {
    clearTimeout(timer);
  }
}

async function failure(res: Response): Promise<ApiFailure> {
  let code: string | null = null;
  let message = `The server replied with an error (${res.status}).`;
  try {
    const body = await res.json();
    if (body?.error?.message) message = String(body.error.message);
    if (body?.error?.code) code = String(body.error.code);
  } catch {
    /* not JSON */
  }
  const retry = res.status === 408 || res.status === 429 || res.status >= 500;
  const ra = Number(res.headers.get('retry-after'));
  return new ApiFailure(message, retry ? 'retry' : 'fatal', res.status, code, Number.isFinite(ra) && ra > 0 ? ra : null);
}

async function getJson<T>(url: string): Promise<T> {
  const res = await request(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

export function packageUrl(server: string, eventId: string) {
  return `${server}/v1/events/${encodeURIComponent(eventId)}/package`;
}

export async function fetchPackage(
  server: string,
  eventId: string,
  etag?: string | null,
): Promise<{ notModified: true } | { notModified: false; pkg: CoursePackage; etag: string | null }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (etag) headers['If-None-Match'] = etag;
  const res = await request(packageUrl(server, eventId), { headers });
  if (res.status === 304) return { notModified: true };
  if (!res.ok) throw await failure(res);
  const pkg = (await res.json()) as CoursePackage;
  if (pkg?.format !== 'smartnav.package') throw new ApiFailure('That link is not a SmartNav event.', 'fatal', res.status);
  if (pkg.format_version !== 1)
    throw new ApiFailure('This event needs a newer version of the SmartNav app.', 'fatal', res.status);
  return { notModified: false, pkg, etag: res.headers.get('etag') };
}

export async function listEvents(server: string): Promise<EventSummary[]> {
  const doc = await getJson<{ events?: EventSummary[] }>(`${server}/v1/events`);
  return doc.events ?? [];
}

/** POST a run. Returns the result document; `created` is false for a repeat upload. */
export async function postSubmission(submitUrl: string, sub: Submission): Promise<{ result: ResultDoc; created: boolean }> {
  const body = gzip(JSON.stringify(sub));
  const res = await request(submitUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', Accept: 'application/json' },
    body,
  });
  if (!res.ok) throw await failure(res);
  return { result: (await res.json()) as ResultDoc, created: res.status === 201 };
}

export function getResult(server: string, submissionId: string) {
  return getJson<ResultDoc>(`${server}/v1/submissions/${encodeURIComponent(submissionId)}/result`);
}

export function getResults(server: string, eventId: string) {
  return getJson<ResultsDoc>(`${server}/v1/events/${encodeURIComponent(eventId)}/results`);
}

/**
 * Where to try uploading a run, in order: the address saved with the run,
 * the address in the latest copy of the event's course, and the server the
 * phone downloaded the event from. Repeats are dropped.
 */
export function uploadTargets(saved: string, latestPackageUrl: string | null | undefined, server: string, eventId: string): string[] {
  const fromServer = `${server.replace(/\/+$/, '')}/v1/events/${encodeURIComponent(eventId)}/submissions`;
  return [saved, latestPackageUrl, fromServer].filter((u, i, all): u is string => !!u && all.indexOf(u) === i);
}

/** Server origin for a package, taken from its submit URL. */
export function serverFromSubmitUrl(submitUrl: string): string {
  const i = submitUrl.indexOf('/v1/');
  return i > 0 ? submitUrl.slice(0, i) : submitUrl.replace(/\/+$/, '');
}
