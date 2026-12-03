// Find an event: pick one of your clubs and choose from its open events.

import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Banner, Button, C, Card, Field, H2, P, Screen } from '../components/ui';
import { ApiFailure, listEvents } from '../core/api';
import { dateTime, eventTypeLabel } from '../core/format';
import { normaliseServer, parseEventLink, parseServerLink } from '../core/links';
import type { EventSummary } from '../core/types';
import { getServer, getServers } from '../services/store';

export default function Add() {
  const params = useLocalSearchParams<{ server?: string }>();
  const servers = getServers();
  const [server, setServer] = useState<string | null>(
    normaliseServer(String(params.server ?? '')) ?? (servers.length === 1 ? servers[0].url : null),
  );
  const [events, setEvents] = useState<{ server: string; list: EventSummary[] } | null>(null);
  const [err, setErr] = useState<{ server: string; message: string } | null>(null);
  const [text, setText] = useState('');
  const [round, setRound] = useState(0);
  const loading = !!server && events?.server !== server && err?.server !== server;

  useEffect(() => {
    if (!server) return;
    let live = true;
    listEvents(server)
      .then((list) => live && setEvents({ server, list }))
      .catch((e) => live && setErr({ server, message: e instanceof ApiFailure ? e.message : 'That club’s server did not answer.' }));
    return () => {
      live = false;
    };
  }, [server, round]);

  function other() {
    const link = parseEventLink(text);
    if (link) {
      router.replace({ pathname: '/join', params: { server: link.server, event: link.eventId } });
      return;
    }
    const url = parseServerLink(text) ?? normaliseServer(text);
    if (!url) return;
    setText('');
    if (getServer(url)) choose(url);
    else router.push({ pathname: '/server', params: { url } }); // test it first
  }

  function choose(url: string) {
    setErr(null);
    setEvents(null);
    setServer(url);
    setRound((r) => r + 1);
  }

  const name = server ? (getServer(server)?.name ?? server) : null;

  return (
    <Screen>
      {servers.length ? (
        <>
          <H2>Your clubs</H2>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {servers.map((s) => (
              <Pressable
                key={s.url}
                onPress={() => choose(s.url)}
                style={{
                  borderWidth: 1,
                  borderColor: s.url === server ? C.accent : C.line,
                  backgroundColor: s.url === server ? C.accent : C.card,
                  borderRadius: 20,
                  paddingHorizontal: 16,
                  paddingVertical: 9,
                }}
              >
                <Text style={{ color: C.text, fontSize: 16 }}>{s.name}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : (
        <P>Add your club first: enter its SmartNav address below, or scan the QR code on an event’s paper map.</P>
      )}

      {server ? (
        <>
          <H2>{name ? `Open events · ${name}` : 'Open events'}</H2>
          {loading ? <ActivityIndicator color={C.accent} /> : null}
          {err?.server === server ? (
            <>
              <Banner kind="bad">{err.message}</Banner>
              <Button title="Test the connection" kind="secondary" onPress={() => router.push({ pathname: '/server', params: { url: server } })} />
            </>
          ) : null}
          {events?.server === server && events.list.length === 0 ? <P muted>This club has no open events right now.</P> : null}
          {events?.server === server
            ? events.list.map((e) => (
                <Pressable key={e.id} onPress={() => router.replace({ pathname: '/join', params: { server, event: e.id } })}>
                  <Card>
                    <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{e.name}</Text>
                    <P muted>
                      {[e.club, eventTypeLabel(e.event_type)].filter(Boolean).join(' · ')}
                    </P>
                    <P muted>Open until {dateTime(e.closes_at)}</P>
                  </Card>
                </Pressable>
              ))
            : null}
        </>
      ) : null}

      <H2>Another club</H2>
      <Field
        label="Club’s SmartNav address or an event link"
        value={text}
        onChangeText={setText}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        placeholder="nav.myclub.org.au"
        onSubmitEditing={other}
      />
      <Button title="Go" kind="secondary" onPress={other} disabled={!text.trim()} />
    </Screen>
  );
}
