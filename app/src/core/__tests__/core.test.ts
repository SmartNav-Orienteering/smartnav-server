import { ungzip } from 'pako';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { postSubmission, fetchPackage, serverFromSubmitUrl, ApiFailure, uploadTargets } from '../api';
import { courseFor, EngineEvent, finishArmed, nearestStart, newRun, onFix, remaining, resume, start, tick } from '../engine';
import { visitedText } from '../format';
import { distanceM } from '../geo';
import { normaliseServer, parseEventLink, parseServerLink } from '../links';
import { checkServer } from '../servers';
import { cleanProfile, profileProblems, profileValid } from '../profile';
import { simulatedFixes, simulatedRoute } from '../simulate';
import { buildSubmission, retryDelayMs } from '../submission';
import type { CoursePackage, Fix } from '../types';
import { linePkg, scorePkg } from './fixtures';

const T0 = Date.parse('2026-11-28T00:00:00.000Z');

function play(pkg: CoursePackage, fixes: Fix[], tapStartAt?: number) {
  const s = newRun(pkg, 'b7e3c0a2-6f1d-4c55-9a8e-2d41f0c9e7b3');
  const events: EngineEvent[] = [];
  const track: Fix[] = [];
  if (tapStartAt != null) events.push(...start(s, tapStartAt, 'tap'));
  for (const f of fixes) {
    const r = onFix(s, pkg, f);
    events.push(...r.events, ...tick(s, pkg, f.t));
    if (r.record) track.push(f);
  }
  return { s, events, track };
}

describe('links', () => {
  it('parses the QR join link', () => {
    expect(parseEventLink('smartnav://join?server=https://smartnav-test.synology.me:8443&event=hawthorn-east')).toEqual({
      server: 'https://smartnav-test.synology.me:8443',
      eventId: 'hawthorn-east',
    });
  });
  it('parses an encoded join link', () => {
    expect(parseEventLink('smartnav://join?server=https%3A%2F%2Fclub.org%2F&event=a%20b')).toEqual({
      server: 'https://club.org',
      eventId: 'a b',
    });
  });
  it('parses a results-page URL', () => {
    expect(parseEventLink('https://club.org:8443/events/e1/results')).toEqual({ server: 'https://club.org:8443', eventId: 'e1' });
  });
  it('rejects rubbish', () => {
    expect(parseEventLink('hello')).toBeNull();
    expect(parseEventLink('smartnav://join?event=x')).toBeNull();
  });
  it('normalises typed servers', () => {
    expect(normaliseServer('club.org:8443/')).toBe('https://club.org:8443');
  });
});

describe('engine: line course', () => {
  const fixes = simulatedFixes(linePkg, T0);
  const { s, events, track } = play(linePkg, fixes);

  it('starts on reaching the start circle', () => {
    expect(events[0].type).toBe('start');
    expect(s.startMethod).toBe('punch');
    expect(s.punches[0].code).toBe('S');
  });
  it('punches every control in order and then the finish', () => {
    expect(s.punches.map((p) => p.code)).toEqual(['S', '31', '32', '33', 'F']);
    expect(s.phase).toBe('ended');
    expect(s.endReason).toBe('finish_punch');
    expect(events.filter((e) => e.type === 'control')).toHaveLength(3);
  });
  it('records only from the start', () => {
    expect(track[0].t).toBe(s.startedAt);
    expect(track[track.length - 1].t).toBe(s.endedAt);
  });
  it('punch distances are inside the radius', () => {
    for (const p of s.punches) expect(p.distance_m).toBeLessThanOrEqual(15);
  });
});

describe('engine: ordered course with a missed control', () => {
  it('skips one missed control and still beeps for the rest', () => {
    const pkg: CoursePackage = {
      ...linePkg,
      course: { ...linePkg.course, controls: [...linePkg.course.controls, { code: '34', lat: -35.2305, lon: 149.0784 }] },
    };
    // Route that never goes near 32.
    const noisy = { ...pkg, course: { ...pkg.course, controls: pkg.course.controls.filter((c) => c.code !== '32') } };
    const fixes = simulatedFixes(noisy, T0);
    const { s } = play(pkg, fixes);
    expect(s.punches.map((p) => p.code)).toEqual(['S', '31', '33', '34', 'F']);
    expect(s.log.some((l) => l.includes('skipped_32'))).toBe(true);
  });
});

describe('engine: score course', () => {
  const fixes = simulatedFixes(scorePkg, T0 + 1000);
  const { s, events } = play(scorePkg, fixes, T0);

  it('starts on tap and does not finish straight away at the shared start/finish', () => {
    expect(s.startMethod).toBe('tap');
    expect(s.punches[0].code).not.toBe('F');
  });
  it('visits every control in any order, then finishes', () => {
    expect(new Set(s.punches.slice(0, 3).map((p) => p.code))).toEqual(new Set(['41', '52', '63']));
    expect(s.punches[s.punches.length - 1].code).toBe('F');
    expect(remaining(s, scorePkg)).toEqual([]);
    expect(events.at(-1)?.type).toBe('finish');
  });
  it('can undo an accidental finish', () => {
    const n = s.punches.length;
    expect(resume(s, s.endedAt! + 1000)).toBe(true);
    expect(s.phase).toBe('running');
    expect(s.punches.length).toBe(n - 1);
    expect(finishArmed(s, scorePkg)).toBe(false); // must leave the circle again
  });
});

describe('engine: alerts, accuracy and hard stop', () => {
  it('sounds alerts before the time limit, once each', () => {
    const s = newRun(scorePkg, 'id-12345678');
    start(s, T0, 'tap');
    const ev: EngineEvent[] = [];
    for (let m = 0; m <= 61; m++) ev.push(...tick(s, scorePkg, T0 + m * 60_000));
    const alerts = ev.filter((e) => e.type === 'alert');
    expect(alerts.map((a) => (a as any).minutesLeft)).toEqual([10, 2]);
    expect(ev.filter((e) => e.type === 'time_up')).toHaveLength(1);
    expect(s.phase).toBe('running'); // keeps recording past the limit
  });
  it('ignores inaccurate fixes for punching', () => {
    const s = newRun(linePkg, 'id-12345678');
    const c = linePkg.course.start;
    onFix(s, linePkg, { t: T0, lat: c.lat, lon: c.lon, acc: 60, alt: null });
    expect(s.phase).toBe('waiting');
    onFix(s, linePkg, { t: T0 + 1000, lat: c.lat, lon: c.lon, acc: 5, alt: null });
    expect(s.phase).toBe('running');
  });
  it('stops at max duration', () => {
    const s = newRun(linePkg, 'id-12345678');
    start(s, T0, 'tap');
    tick(s, linePkg, T0 + 14400 * 1000);
    expect(s.phase).toBe('ended');
    expect(s.endReason).toBe('max_duration');
  });
  it('flags lost GPS', () => {
    const s = newRun(linePkg, 'id-12345678');
    start(s, T0, 'tap');
    expect(tick(s, linePkg, T0 + 25_000).map((e) => e.type)).toContain('gps_lost');
  });
});

describe('submission', () => {
  const fixes = simulatedFixes(linePkg, T0);
  const { s, track } = play(linePkg, fixes);
  const sub = buildSubmission({
    pkg: linePkg,
    run: s,
    track,
    participant: { name: 'Alex Citizen', club: 'EOC', year_of_birth: '1970' },
    consentAt: '2026-11-27T05:00:00.000Z',
    device: { install_id: 'x', platform: 'android', os_version: '15', app_version: '1.0.0', model: 'Pixel' },
  });

  it('matches the contract shape', () => {
    expect(sub.format).toBe('smartnav.submission');
    expect(sub.activity.start_method).toBe('punch');
    expect(sub.activity.end_reason).toBe('finish_punch');
    expect(sub.track.points[0][0]).toBe(0);
    expect(sub.track.points.length).toBe(track.length);
    const dts = sub.track.points.map((p) => p[0] as number);
    expect(dts.every((d, i) => i === 0 || d > dts[i - 1])).toBe(true);
    expect(sub.punches[0].t).toBe(new Date(s.startedAt!).toISOString());
  });

  it('retry delays follow the contract', () => {
    expect([0, 1, 2, 3, 9].map(retryDelayMs)).toEqual([30_000, 120_000, 600_000, 3_600_000, 3_600_000]);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('posts gzipped JSON and reads the result', async () => {
    const fetchMock = vi.fn(async (_url: string, init: any) => {
      const body = JSON.parse(ungzip(init.body, { to: 'string' }));
      expect(body.submission_id).toBe(sub.submission_id);
      expect(init.headers['Content-Encoding']).toBe('gzip');
      return new Response(JSON.stringify({ format: 'smartnav.result', submission_id: sub.submission_id, status: 'scored' }), {
        status: 201,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await postSubmission(linePkg.server.submit_url, sub);
    expect(r.created).toBe(true);
    expect(r.result.status).toBe('scored');
  });

  it('classifies server errors for retry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'event_closed', message: 'Closed.' } }), { status: 410 })));
    await expect(postSubmission(linePkg.server.submit_url, sub)).rejects.toMatchObject({ kind: 'fatal', message: 'Closed.' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 503 })));
    await expect(postSubmission(linePkg.server.submit_url, sub)).rejects.toMatchObject({ kind: 'retry' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    await expect(postSubmission(linePkg.server.submit_url, sub)).rejects.toBeInstanceOf(ApiFailure);
  });

  it('handles 304 for an unchanged package', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 304 })));
    expect(await fetchPackage('https://x', 'e', '"abc"')).toEqual({ notModified: true });
  });

  it('derives the server from the submit URL', () => {
    expect(serverFromSubmitUrl(linePkg.server.submit_url)).toBe('https://club.example.org:8443');
  });
});

describe('simulation', () => {
  it('route visits every control', () => {
    expect(simulatedRoute(scorePkg).length).toBe(3 + 3);
    const f = simulatedFixes(scorePkg, T0);
    const last = f[f.length - 1];
    expect(distanceM(last.lat, last.lon, scorePkg.course.finish.lat, scorePkg.course.finish.lon)).toBeLessThan(1);
  });
});


describe('engine: start anywhere', () => {
  const saPkg: CoursePackage = {
    ...scorePkg,
    package_hash: 'sha256:sa',
    course: { ...scorePkg.course, start_anywhere: true, start: { ...scorePkg.course.start, mode: 'punch' } },
  };
  const fixes = simulatedFixes(saPkg, T0);
  const { s, track } = play(saPkg, fixes);

  it('starts at the first control reached and finishes back there', () => {
    expect(s.startControl).toBe('41');
    expect(s.punches[0].code).toBe('S');
    expect(s.phase).toBe('ended');
    expect(s.endReason).toBe('finish_punch');
    const last = s.punches[s.punches.length - 1];
    expect(distanceM(last.lat, last.lon, -35.2273, 149.08601)).toBeLessThan(20);
  });
  it('the start site counts as the start control', () => {
    expect(new Set(s.punched)).toEqual(new Set(['41', '52', '63']));
    expect(remaining(s, saPkg)).toEqual([]);
    const c = courseFor(saPkg, s);
    expect(c.controls.find((x) => x.code === '41')).toMatchObject({ lat: scorePkg.course.start.lat });
  });
  it('tells the server where the run started', () => {
    const sub = buildSubmission({
      pkg: saPkg, run: s, track, participant: { name: 'A' }, consentAt: null,
      device: { install_id: 'x', platform: 'android', os_version: '15', app_version: '1.0.0', model: 'P' },
    });
    expect(sub.activity.start_control).toBe('41');
  });
  it('finds the nearest place to start', () => {
    expect(nearestStart(saPkg, { lat: -35.22735, lon: 149.08601 }, 20)?.code).toBe('41');
    expect(nearestStart(saPkg, { lat: -35.0, lon: 149.0 }, 20)).toBeNull();
  });
  it('leaves normal courses alone', () => {
    expect(courseFor(scorePkg, { startControl: '41' })).toBe(scorePkg.course);
  });
});

describe('profile', () => {
  const now = new Date('2026-11-29T00:00:00Z');
  const ok = { values: { name: 'Geoff Hudson', club: '', year_of_birth: '1960' }, consentAt: '2026-11-29T00:00:00Z' };
  it('accepts a complete profile (club is optional)', () => {
    expect(profileValid(ok, now)).toBe(true);
  });
  it('explains what is missing', () => {
    expect(profileProblems({ values: { name: ' ', year_of_birth: '60' }, consentAt: null }, now)).toEqual([
      'Enter your name.',
      'Enter your year of birth as four digits, e.g. 1985.',
      'Tick the box to agree that your results and tracks will be public.',
    ]);
    expect(profileProblems({ ...ok, values: { ...ok.values, year_of_birth: '2030' } }, now)).toEqual([
      'Year of birth must be between 1900 and 2026.',
    ]);
  });
  it('tidies typing', () => {
    expect(cleanProfile({ name: '  Geoff   Hudson ', club: ' ' })).toEqual({ name: 'Geoff Hudson' });
  });
});

describe('visitedText', () => {
  it('lists controls in order, with the start control for start anywhere', () => {
    expect(visitedText(['31', '35'], null)).toBe('31 → 35');
    expect(visitedText(['31', '32'], '32')).toBe('From 32: 31 → 32');
    expect(visitedText(['31'], 'S')).toBe('31');
    expect(visitedText([], '32')).toBe('');
  });
});

describe('uploadTargets', () => {
  it('tries the saved address, then the latest course, then the server', () => {
    expect(
      uploadTargets(
        'http://192.168.1.103:8000/v1/events/ainslie/submissions',
        'https://club.org:8443/v1/events/ainslie/submissions',
        'https://club.org:8443/',
        'ainslie',
      ),
    ).toEqual([
      'http://192.168.1.103:8000/v1/events/ainslie/submissions',
      'https://club.org:8443/v1/events/ainslie/submissions',
    ]);
    expect(uploadTargets('a', null, 'https://x', 'e 1')).toEqual(['a', 'https://x/v1/events/e%201/submissions']);
  });
});

describe('club servers', () => {
  afterEach(() => vi.unstubAllGlobals());
  const NOW = Date.parse('2026-12-04T00:00:00Z');
  const info = {
    format: 'smartnav.server', format_version: 1, name: 'Example OC', base_url: 'https://nav.example.org',
    base_url_problems: [], server_version: '0.2.0', api_versions: [1], time: '2026-12-04T00:00:30Z', open_events: 3,
  };
  const serve = (routes: Record<string, { status: number; body?: unknown } | 'down'>) =>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const r = routes[url];
      if (!r || r === 'down') throw new TypeError('network');
      return new Response(r.body === undefined ? 'nope' : JSON.stringify(r.body), { status: r.status });
    }));

  it('parses the add-server link', () => {
    expect(parseServerLink('smartnav://server?url=https%3A%2F%2Fnav.example.org%2F')).toBe('https://nav.example.org');
    expect(parseServerLink('smartnav://join?server=x&event=y')).toBeNull();
  });

  it('passes a well set-up server', async () => {
    serve({ 'https://nav.example.org/v1/server': { status: 200, body: info } });
    const r = await checkServer('https://nav.example.org', () => NOW);
    expect(r.ok).toBe(true);
    expect(r.name).toBe('Example OC');
    expect(r.checks.map((c) => c.status)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'pass']);
    expect(r.checks.at(-1)?.detail).toBe('3 open events.');
  });

  it('warns when the server hands out a different upload address (the 192.168 problem)', async () => {
    serve({ 'https://nav.example.org/v1/server': { status: 200, body: { ...info, base_url: 'http://192.168.1.103:8000', base_url_problems: ['x'] } } });
    const r = await checkServer('https://nav.example.org', () => NOW);
    expect(r.ok).toBe(true);
    const up = r.checks.find((c) => c.label === 'Upload address')!;
    expect(up.status).toBe('warn');
    expect(up.detail).toContain('http://192.168.1.103:8000');
  });

  it('warns about a wrong phone clock', async () => {
    serve({ 'https://nav.example.org/v1/server': { status: 200, body: info } });
    const r = await checkServer('https://nav.example.org', () => NOW + 10 * 60_000);
    expect(r.checks.find((c) => c.label === 'Clock')?.status).toBe('warn');
  });

  it('fails when nothing answers', async () => {
    serve({});
    const r = await checkServer('https://nowhere.example.org', () => NOW);
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.label === 'Reach the server')?.status).toBe('fail');
  });

  it('fails for a website that is not SmartNav', async () => {
    serve({ 'https://shop.example.org/v1/server': { status: 404 }, 'https://shop.example.org/v1/events': { status: 404 } });
    const r = await checkServer('https://shop.example.org', () => NOW);
    expect(r.ok).toBe(false);
    expect(r.checks.find((c) => c.label === 'SmartNav server')?.status).toBe('fail');
  });

  it('accepts an older SmartNav server with a warning', async () => {
    serve({
      'https://old.example.org/v1/server': { status: 404, body: { error: { code: 'not_found' } } },
      'https://old.example.org/v1/events': { status: 200, body: { format: 'smartnav.events', events: [{}, {}] } },
    });
    const r = await checkServer('https://old.example.org', () => NOW);
    expect(r.ok).toBe(true);
    expect(r.checks.find((c) => c.label === 'SmartNav server')?.status).toBe('warn');
  });

  it('refuses a server that needs a newer app', async () => {
    serve({ 'https://nav.example.org/v1/server': { status: 200, body: { ...info, api_versions: [2] } } });
    const r = await checkServer('https://nav.example.org', () => NOW);
    expect(r.ok).toBe(false);
  });
});
