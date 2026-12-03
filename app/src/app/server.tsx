// Test the connection to one club server, then save it or browse its events.
// Opened from Club servers, or by a club's link smartnav://server?url=...

import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { Banner, Button, C, Card, H1, P, Screen, useLive } from '../components/ui';
import { normaliseServer } from '../core/links';
import { checkServer, type CheckStatus, type ServerCheck } from '../core/servers';
import { getServer, hostOf, removeServer, saveServer } from '../services/store';

const ICON: Record<CheckStatus, { mark: string; color: string }> = {
  pass: { mark: '✓', color: C.ok },
  warn: { mark: '!', color: C.warn },
  fail: { mark: '✗', color: C.bad },
};

export default function ServerScreen() {
  useLive();
  const params = useLocalSearchParams<{ url?: string }>();
  const url = normaliseServer(String(params.url ?? ''));
  const nav = useNavigation();
  const saved = url ? getServer(url) : null;
  const [result, setResult] = useState<ServerCheck | null>(null);
  const [round, setRound] = useState(0);
  const testing = !!url && (result === null || result.url !== url);

  useEffect(() => {
    nav.setOptions({ title: saved?.name ?? 'Club server' });
  }, [nav, saved?.name]);

  useEffect(() => {
    if (!url) return;
    let live = true;
    checkServer(url).then((r) => {
      if (!live) return;
      setResult(r);
      // Keep a saved server's name and last result up to date.
      const existing = getServer(url);
      if (existing) {
        saveServer({
          url,
          name: r.name ?? existing.name,
          lastCheck: { at: new Date().toISOString(), ok: r.ok, warnings: r.checks.filter((c) => c.status === 'warn').length },
        });
      }
    });
    return () => {
      live = false;
    };
  }, [url, round]);

  if (!url) {
    return (
      <Screen>
        <Banner kind="bad">That isn’t a server address. Ask the club for its SmartNav address, e.g. nav.myclub.org.au</Banner>
        <Button title="Back" kind="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  function save() {
    if (!result) return;
    saveServer({
      url: url!,
      name: result.name ?? hostOf(url!),
      lastCheck: { at: new Date().toISOString(), ok: result.ok, warnings: result.checks.filter((c) => c.status === 'warn').length },
    });
  }

  const warnings = result?.checks.filter((c) => c.status === 'warn').length ?? 0;

  return (
    <Screen>
      <H1>{result?.name ?? saved?.name ?? hostOf(url)}</H1>
      <P muted>{url}</P>

      {testing ? (
        <Card>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <ActivityIndicator color={C.accent} />
            <P>Testing the connection…</P>
          </View>
        </Card>
      ) : result ? (
        <>
          {result.ok ? (
            <Banner kind={warnings ? 'warn' : 'ok'}>
              {warnings ? 'Connected, with warnings below.' : 'Connected. Everything looks good.'}
            </Banner>
          ) : (
            <Banner kind="bad">This server can’t be used. See below.</Banner>
          )}
          <Card>
            {result.checks.map((c, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 12, paddingVertical: 6 }}>
                <Text style={{ color: ICON[c.status].color, fontSize: 20, fontWeight: '800', width: 22, textAlign: 'center' }}>
                  {ICON[c.status].mark}
                </Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{c.label}</Text>
                  <Text style={{ color: C.muted, fontSize: 15, lineHeight: 21 }}>{c.detail}</Text>
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {result?.ok && !saved ? <Button title="Save this club" onPress={save} /> : null}
      {result?.ok ? (
        <Button
          title="Show events"
          kind={saved ? 'primary' : 'secondary'}
          onPress={() => router.push({ pathname: '/add', params: { server: url } })}
        />
      ) : null}
      {result?.ok && result.info?.results_url ? (
        <Button title="Results website" kind="secondary" onPress={() => WebBrowser.openBrowserAsync(result.info!.results_url!)} />
      ) : null}
      <Button title="Test again" kind="secondary" onPress={() => { setResult(null); setRound((r) => r + 1); }} disabled={testing} />
      {saved ? (
        <Button
          title="Remove this club"
          kind="danger"
          hint="Your saved events and runs stay on the phone"
          onPress={() =>
            Alert.alert('Remove club?', `Remove ${saved.name} from your club servers?`, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Remove', style: 'destructive', onPress: () => { removeServer(url); router.back(); } },
            ])
          }
        />
      ) : null}
    </Screen>
  );
}
