// The clubs this phone knows about. Each club runs its own SmartNav server.

import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Banner, Button, C, Card, Field, H2, P, Screen, useLive } from '../components/ui';
import { dateTime } from '../core/format';
import { normaliseServer, parseEventLink, parseServerLink } from '../core/links';
import { getServers } from '../services/store';

export default function Servers() {
  useLive();
  const servers = getServers();
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);

  function test() {
    setErr(null);
    const fromLink = parseServerLink(text) ?? parseEventLink(text)?.server ?? null;
    const url = fromLink ?? normaliseServer(text);
    if (!url) {
      setErr('Enter the club’s SmartNav address, for example nav.myclub.org.au');
      return;
    }
    setText('');
    router.push({ pathname: '/server', params: { url } });
  }

  return (
    <Screen>
      <P>
        Each club runs its own SmartNav server. Add a club here to browse its events, or just scan an event’s QR code: its club is added for you.
      </P>

      <H2>Add a club</H2>
      <Field
        label="Club’s SmartNav address"
        value={text}
        onChangeText={setText}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        placeholder="nav.myclub.org.au"
        onSubmitEditing={test}
      />
      <Button title="Test connection" onPress={test} />
      <Button title="Scan the club’s QR code" kind="secondary" hint="From the club’s results website" onPress={() => router.push('/scan')} />
      {err ? <Banner kind="bad">{err}</Banner> : null}

      <H2>Your clubs</H2>
      {servers.length === 0 ? <P muted>No clubs yet.</P> : null}
      {servers.map((s) => {
        const c = s.lastCheck;
        const status = !c
          ? { text: 'Not tested yet', color: C.muted }
          : !c.ok
            ? { text: 'Last test failed', color: C.bad }
            : c.warnings
              ? { text: `Connected, ${c.warnings} warning${c.warnings > 1 ? 's' : ''}`, color: C.warn }
              : { text: 'Connected', color: C.ok };
        return (
          <Pressable key={s.url} onPress={() => router.push({ pathname: '/server', params: { url: s.url } })}>
            <Card>
              <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{s.name}</Text>
              <P muted>{s.url}</P>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ color: status.color, fontSize: 15 }}>{status.text}</Text>
                {c ? <Text style={{ color: C.muted, fontSize: 13 }}>{dateTime(c.at)}</Text> : null}
              </View>
            </Card>
          </Pressable>
        );
      })}
    </Screen>
  );
}
