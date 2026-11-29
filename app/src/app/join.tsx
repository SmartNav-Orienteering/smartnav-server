// Opened by the QR code (smartnav://join?server=...&event=...), the scanner
// or the event finder. Downloads the course and saves it on the phone.

import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Banner, Button, C, P, Screen } from '../components/ui';
import { ApiFailure, fetchPackage } from '../core/api';
import { normaliseServer } from '../core/links';
import { eventKey, getEvent, hasValidProfile, saveEvent } from '../services/store';

export default function Join() {
  const params = useLocalSearchParams<{ server?: string; event?: string }>();
  const server = normaliseServer(String(params.server ?? ''));
  const eventId = String(params.event ?? '').trim();
  const [err, setErr] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const invalid = !server || !eventId;

  useEffect(() => {
    if (!server || !eventId) return;
    if (!hasValidProfile()) {
      // An event can only be loaded once the participant has a profile.
      router.replace({ pathname: '/profile', params: { next: 'join', server, event: eventId } });
      return;
    }
    let live = true;
    const key = eventKey(server, eventId);
    (async () => {
      try {
        const old = getEvent(key);
        const r = await fetchPackage(server, eventId, old?.etag);
        if (!live) return;
        if (r.notModified && old) saveEvent({ ...old, fetched_at: new Date().toISOString() });
        else if (!r.notModified) saveEvent({ server, event_id: eventId, package: r.pkg, etag: r.etag, fetched_at: new Date().toISOString() });
        router.replace({ pathname: '/event', params: { key } });
      } catch (e) {
        if (!live) return;
        const saved = getEvent(key);
        if (saved && e instanceof ApiFailure && e.kind === 'retry') {
          // No signal: use the copy already on the phone.
          router.replace({ pathname: '/event', params: { key } });
          return;
        }
        setErr(e instanceof ApiFailure ? e.message : 'Something went wrong downloading the event.');
      }
    })();
    return () => {
      live = false;
    };
  }, [server, eventId, attempt]);

  return (
    <Screen>
      {invalid ? (
        <>
          <Banner kind="bad">This link doesn’t contain a SmartNav event.</Banner>
          <Button title="Back" kind="secondary" onPress={() => router.back()} />
        </>
      ) : err ? (
        <>
          <Banner kind="bad">{err}</Banner>
          <Button title="Try again" onPress={() => { setErr(null); setAttempt((a) => a + 1); }} />
          <Button title="Back" kind="secondary" onPress={() => router.back()} />
        </>
      ) : (
        <>
          <ActivityIndicator color={C.accent} size="large" />
          <P center muted>Downloading the course…</P>
        </>
      )}
    </Screen>
  );
}
