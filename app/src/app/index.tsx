import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Banner, Button, C, Card, H2, P, Screen, useLive, useNow } from '../components/ui';
import { dateTime, eventTypeLabel } from '../core/format';
import { eventKey, getEvents, getProfile, getRuns, hasValidProfile, removeEvent, type RunRecord } from '../services/store';
import { getActive } from '../services/tracker';

function runStatus(r: RunRecord): { text: string; color: string } {
  if (r.upload === 'not_uploaded') return { text: 'Practice run (not uploaded)', color: C.muted };
  if (r.upload === 'pending' || r.upload === 'uploading') return { text: 'Waiting for upload', color: C.warn };
  if (r.upload === 'failed') return { text: 'Upload failed', color: C.bad };
  const res = r.result;
  if (!res || res.status === 'queued') return { text: 'Uploaded, being scored', color: C.muted };
  if (res.status === 'rejected') return { text: 'Not accepted', color: C.bad };
  return { text: (res.summary?.headline ?? 'Scored') + (res.status === 'needs_review' || res.provisional ? ' (provisional)' : ''), color: C.ok };
}

export default function Home() {
  useLive();
  useFocusEffect(
    useCallback(() => {
      if (getActive()) router.push('/run');
    }, []),
  );

  const now = useNow(60_000);
  const profile = getProfile();
  const ready = hasValidProfile();
  const go = (next: 'scan' | 'add') =>
    ready ? router.push(`/${next}`) : router.push({ pathname: '/profile', params: { next } });
  const events = Object.values(getEvents()).sort((a, b) => b.fetched_at.localeCompare(a.fetched_at));
  const runs = getRuns();
  const waiting = runs.filter((r) => r.upload === 'pending' || r.upload === 'uploading').length;

  return (
    <Screen>
      {ready ? (
        <Pressable onPress={() => router.push('/profile')}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <View style={{ flexShrink: 1 }}>
                <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{profile.values.name}</Text>
                <P muted>
                  {[profile.values.club, `born ${profile.values.year_of_birth}`].filter(Boolean).join(' · ')}
                </P>
              </View>
              <Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>Edit</Text>
            </View>
          </Card>
        </Pressable>
      ) : (
        <Banner kind="warn">Set up your profile before loading an event: your name, club, year of birth and permission to publish your results.</Banner>
      )}
      {!ready ? <Button title="Set up your profile" onPress={() => router.push('/profile')} /> : null}
      <Button title="Scan event QR code" hint="The code is on your paper map" onPress={() => go('scan')} disabled={!ready} />
      <Button title="Find an event" kind="secondary" onPress={() => go('add')} disabled={!ready} />
      <Button title="Club servers" kind="secondary" hint="Add a club and test the connection" onPress={() => router.push('/servers')} />

      {waiting ? (
        <Banner kind="warn">
          {waiting === 1 ? '1 run is' : `${waiting} runs are`} waiting for upload. SmartNav keeps trying whenever the app is open. Tap a run to try now or discard it.
        </Banner>
      ) : null}

      <H2>Your events</H2>
      {events.length === 0 ? (
        <P muted>No events yet. Scan the QR code on an event’s paper map to join it.</P>
      ) : (
        events.map((e) => {
          const key = eventKey(e.server, e.event_id);
          const closed = Date.parse(e.package.event.closes_at) < now;
          return (
            <Pressable
              key={key}
              onPress={() => router.push({ pathname: '/event', params: { key } })}
              onLongPress={() =>
                Alert.alert('Remove event?', `Remove ${e.package.event.name} from this phone? Your runs stay saved.`, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: () => removeEvent(key) },
                ])
              }
            >
              <Card>
                <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{e.package.event.name}</Text>
                <P muted>
                  {e.package.event.club} · {eventTypeLabel(e.package.course.event_type)}
                </P>
                <P muted style={{ color: closed ? C.bad : C.muted }}>
                  {closed ? 'Closed ' : 'Open until '}
                  {dateTime(e.package.event.closes_at)}
                </P>
              </Card>
            </Pressable>
          );
        })
      )}

      {runs.length ? <H2>Your runs</H2> : null}
      {runs.slice(0, 30).map((r) => {
        const st = runStatus(r);
        return (
          <Pressable key={r.submissionId} onPress={() => router.push({ pathname: '/result', params: { id: r.submissionId } })}>
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '700', flexShrink: 1 }}>{r.eventName}</Text>
                <Text style={{ color: C.muted }}>{dateTime(r.startedAt)}</Text>
              </View>
              <Text style={{ color: st.color, fontSize: 15 }}>{st.text}</Text>
            </Card>
          </Pressable>
        );
      })}
    </Screen>
  );
}
