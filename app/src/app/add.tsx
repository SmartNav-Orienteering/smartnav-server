import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Banner, Button, C, Card, Field, H2, P, Screen } from '../components/ui';
import { ApiFailure, listEvents } from '../core/api';
import { dateTime, eventTypeLabel } from '../core/format';
import { normaliseServer, parseEventLink } from '../core/links';
import type { EventSummary } from '../core/types';
import { getEvents } from '../services/store';

export default function Add() {
  const known = [...new Set(Object.values(getEvents()).map((e) => e.server))];
  const [text, setText] = useState(known[0] ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [server, setServer] = useState<string | null>(null);
  const [events, setEvents] = useState<EventSummary[] | null>(null);

  async function go() {
    setErr(null);
    const link = parseEventLink(text);
    if (link) {
      router.replace({ pathname: '/join', params: { server: link.server, event: link.eventId } });
      return;
    }
    const srv = normaliseServer(text);
    if (!srv) {
      setErr('Enter a club server address, such as smartnav.myclub.org, or an event link.');
      return;
    }
    setBusy(true);
    try {
      setEvents(await listEvents(srv));
      setServer(srv);
    } catch (e) {
      setErr(e instanceof ApiFailure ? e.message : 'That address did not work.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <P>Enter your club’s SmartNav address to see its open events, or paste an event link.</P>
      <Field
        label="Club server or event link"
        value={text}
        onChangeText={setText}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        placeholder="smartnav.myclub.org"
        onSubmitEditing={go}
      />
      <Button title="Show events" onPress={go} busy={busy} />
      {err ? <Banner kind="bad">{err}</Banner> : null}

      {events && server ? (
        <>
          <H2>Open events</H2>
          {events.length === 0 ? <P muted>This server has no open events right now.</P> : null}
          {events.map((e) => (
            <Pressable key={e.id} onPress={() => router.replace({ pathname: '/join', params: { server, event: e.id } })}>
              <Card>
                <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{e.name}</Text>
                <P muted>
                  {e.club} · {eventTypeLabel(e.event_type)}
                </P>
                <P muted>Open until {dateTime(e.closes_at)}</P>
              </Card>
            </Pressable>
          ))}
        </>
      ) : null}
    </Screen>
  );
}
