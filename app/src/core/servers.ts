// Testing a connection to a club's SmartNav server.
//
// Each club runs its own server at its own address. The app checks a server
// before saving it: can it be reached, is it a SmartNav server this app can
// talk to, and has the club set it up so phones away from the club's own
// network can upload runs.

export interface ServerInfo {
  format: 'smartnav.server';
  format_version: number;
  name: string;
  base_url: string;
  base_url_problems?: string[];
  server_version?: string;
  api_versions?: number[];
  time?: string;
  open_events?: number;
  results_url?: string;
}

export type CheckStatus = 'pass' | 'warn' | 'fail';

export interface Check {
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface ServerCheck {
  url: string;
  /** True when nothing failed (warnings allowed). */
  ok: boolean;
  /** The club's name, if the server said. */
  name: string | null;
  info: ServerInfo | null;
  checks: Check[];
}

const TIMEOUT_MS = 15_000;
const CLOCK_SLACK_MS = 2 * 60_000;
const APP_API_VERSION = 1;

async function getJson(url: string): Promise<{ status: number; body: any }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

const sameAddress = (a: string, b: string) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

/** Run every check against a server address (already normalised). */
export async function checkServer(url: string, now: () => number = Date.now): Promise<ServerCheck> {
  const checks: Check[] = [];
  const done = (info: ServerInfo | null): ServerCheck => ({
    url,
    ok: !checks.some((c) => c.status === 'fail'),
    name: info?.name ?? null,
    info,
    checks,
  });

  if (url.startsWith('https://')) {
    checks.push({ label: 'Secure connection', status: 'pass', detail: 'The address uses https.' });
  } else {
    checks.push({
      label: 'Secure connection',
      status: 'warn',
      detail: 'The address uses http, not https. It may only work on the club’s own network.',
    });
  }

  // 1. Reach the server.
  let first: { status: number; body: any };
  try {
    first = await getJson(`${url}/v1/server`);
  } catch {
    checks.push({
      label: 'Reach the server',
      status: 'fail',
      detail: 'No answer from this address. Check it is typed correctly and that you have mobile data or Wi-Fi.',
    });
    return done(null);
  }

  // Servers from before this check existed have no /v1/server: fall back to the event list.
  if (first.status === 404 || first.body?.format !== 'smartnav.server') {
    let events: { status: number; body: any } | null = null;
    try {
      events = await getJson(`${url}/v1/events`);
    } catch {
      events = null;
    }
    if (events && events.status === 200 && events.body?.format === 'smartnav.events') {
      checks.push({ label: 'Reach the server', status: 'pass', detail: 'The server answered.' });
      checks.push({
        label: 'SmartNav server',
        status: 'warn',
        detail: 'This is an older SmartNav server, so the full set of checks isn’t available. Events can still be loaded.',
      });
      const n = Array.isArray(events.body.events) ? events.body.events.length : 0;
      checks.push({ label: 'Events', status: 'pass', detail: n === 1 ? '1 open event.' : `${n} open events.` });
      return done(null);
    }
    checks.push({ label: 'Reach the server', status: 'pass', detail: `The address answered (${first.status}).` });
    checks.push({
      label: 'SmartNav server',
      status: 'fail',
      detail: 'Something answered at this address, but it isn’t a SmartNav server. Check the address with the club.',
    });
    return done(null);
  }

  const info = first.body as ServerInfo;
  checks.push({ label: 'Reach the server', status: 'pass', detail: `Connected to ${info.name || 'the server'}.` });

  // 2. Can this app talk to it?
  const versions = info.api_versions ?? [1];
  if (versions.includes(APP_API_VERSION)) {
    checks.push({
      label: 'SmartNav server',
      status: 'pass',
      detail: info.server_version ? `Server version ${info.server_version}.` : 'Compatible with this app.',
    });
  } else {
    checks.push({
      label: 'SmartNav server',
      status: 'fail',
      detail: 'This server needs a newer version of the SmartNav app. Update the app and try again.',
    });
    return done(info);
  }

  // 3. Will phones be able to upload? The server hands out its own address.
  const problems = info.base_url_problems ?? [];
  if (!sameAddress(info.base_url, url)) {
    checks.push({
      label: 'Upload address',
      status: 'warn',
      detail: `The server tells phones to upload to ${info.base_url}, not the address you entered. Runs may not upload; please tell the club.`,
    });
  } else if (problems.length) {
    checks.push({ label: 'Upload address', status: 'warn', detail: `${problems.join(' ')} Please tell the club.` });
  } else {
    checks.push({ label: 'Upload address', status: 'pass', detail: 'Runs will upload to this address.' });
  }

  // 4. Clocks: start times and the event window depend on them.
  const serverTime = info.time ? Date.parse(info.time) : NaN;
  if (Number.isFinite(serverTime)) {
    const diff = Math.abs(serverTime - now());
    if (diff > CLOCK_SLACK_MS) {
      checks.push({
        label: 'Clock',
        status: 'warn',
        detail: `This phone’s clock is ${Math.round(diff / 60_000)} minutes different from the server’s. Turn on automatic date and time in the phone’s settings.`,
      });
    } else {
      checks.push({ label: 'Clock', status: 'pass', detail: 'The phone’s clock matches the server.' });
    }
  }

  // 5. Events.
  const n = info.open_events ?? 0;
  checks.push({
    label: 'Events',
    status: 'pass',
    detail: n === 0 ? 'No open events right now.' : n === 1 ? '1 open event.' : `${n} open events.`,
  });
  return done(info);
}
