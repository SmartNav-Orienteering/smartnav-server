// End-to-end check against a running SmartNav server:
//   SMARTNAV_TEST_SERVER=http://127.0.0.1:8000 npx vitest run --config scripts/e2e.config.mts
// Downloads each open event, plays a simulated run through the app's own
// engine, uploads it and checks the server scores it.
const randomUUID = () => globalThis.crypto.randomUUID();
import { describe, expect, it } from 'vitest';
import { fetchPackage, getResult, getResults, listEvents, postSubmission } from '../src/core/api';
import { newRun, onFix, start, tick } from '../src/core/engine';
import { checkServer } from '../src/core/servers';
import { simulatedFixes } from '../src/core/simulate';
import { buildSubmission } from '../src/core/submission';
import type { Fix } from '../src/core/types';

const server = process.env.SMARTNAV_TEST_SERVER!;

describe.skipIf(!server)('app ↔ server', async () => {
  const events = server ? await listEvents(server) : [];
  it('lists open events', () => expect(events.length).toBeGreaterThan(0));

  it('passes the connection test', async () => {
    const r = await checkServer(server);
    console.log(r.checks.map((c) => `${c.status} ${c.label}: ${c.detail}`).join('\n'));
    expect(r.ok).toBe(true);
    expect(r.checks.find((c) => c.label === 'Events')?.detail).toContain(`${events.length} open event`);
  });

  for (const ev of events) {
    it(`runs ${ev.id} (${ev.event_type}) end to end`, async () => {
      const r = await fetchPackage(server, ev.id);
      if (r.notModified) throw new Error('unexpected 304');
      const pkg = r.pkg;
      const again = await fetchPackage(server, ev.id, r.etag);
      expect(again.notModified).toBe(true);

      const fixes = simulatedFixes(pkg, Date.now() - 3_600_000);
      const s = newRun(pkg, randomUUID());
      if (pkg.course.start.mode === 'tap') start(s, fixes[0].t, 'tap');
      const track: Fix[] = [];
      for (const f of fixes) {
        const o = onFix(s, pkg, f);
        tick(s, pkg, f.t);
        if (o.record) track.push(f);
      }
      expect(s.phase).toBe('ended');
      expect(s.punched.length).toBe(pkg.course.controls.length);

      const sub = buildSubmission({
        pkg, run: s, track,
        participant: { name: `App Test ${ev.event_type}`, club: 'Test', year_of_birth: '1970' },
        consentAt: new Date().toISOString(),
        device: { install_id: randomUUID(), platform: 'test', os_version: '0', app_version: '1.0.0', model: 'vitest' },
      });
      const up = await postSubmission(pkg.server.submit_url, sub);
      expect(up.created).toBe(true);
      const repeat = await postSubmission(pkg.server.submit_url, sub);
      expect(repeat.created).toBe(false);

      const res = await getResult(server, sub.submission_id);
      console.log(ev.id, res.status, res.summary?.headline, res.summary?.lines, res.visited);
      expect(res.status).toBe('scored');
      for (const c of res.controls ?? []) expect(['ok', 'accepted']).toContain(c.status);
      expect(new Set(res.visited)).toEqual(new Set(pkg.course.controls.map((c) => c.code)));
      if (pkg.course.start_anywhere) {
        expect(sub.activity.start_control).toBe(pkg.course.controls[0].code);
        expect(res.summary?.start_control).toBe(pkg.course.controls[0].code);
      }

      const list = await getResults(server, ev.id);
      expect(JSON.stringify(list)).toContain(sub.submission_id);
    });
  }
});
