import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Banner, Button, C } from '../components/ui';
import { ApiFailure, getResults } from '../core/api';
import { visitedText } from '../core/format';
import type { ResultsDoc, ResultsRow } from '../core/types';
import { getEvent } from '../services/store';

function Line({ r, repeat, server }: { r: ResultsRow; repeat?: boolean; server: string }) {
  return (
    <Pressable
      onPress={() => WebBrowser.openBrowserAsync(`${server}/runs/${encodeURIComponent(r.submission_id)}`)}
      style={{
        flexDirection: 'row',
        gap: 10,
        paddingVertical: 10,
        paddingLeft: repeat ? 34 : 0,
        borderBottomWidth: 1,
        borderBottomColor: C.line,
      }}
    >
      <Text style={{ color: C.muted, width: 30, textAlign: 'right', fontSize: 16 }}>{repeat ? '' : r.position ?? '–'}</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ color: repeat ? C.muted : C.text, fontSize: 16, fontWeight: repeat ? '400' : '600' }}>
          {r.name}
          {repeat ? ` (run ${r.run_number ?? ''})` : ''}
        </Text>
        <Text style={{ color: C.muted, fontSize: 13 }}>
          {[r.age_class, r.club].filter(Boolean).join(' · ')}
          {r.provisional ? '  provisional' : ''}
        </Text>
        {r.visited?.length ? (
          <Text style={{ color: C.muted, fontSize: 13 }}>{visitedText(r.visited, r.start_control)}</Text>
        ) : null}
      </View>
      <Text style={{ color: repeat ? C.muted : C.text, fontSize: 16, fontVariant: ['tabular-nums'] }}>{r.display ?? r.status ?? ''}</Text>
    </Pressable>
  );
}

export default function Results() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const ev = getEvent(String(key));
  const server = ev?.server;
  const eventId = ev?.event_id;
  const [doc, setDoc] = useState<ResultsDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!server || !eventId) return;
    let live = true;
    getResults(server, eventId)
      .then((d) => {
        if (live) {
          setDoc(d);
          setErr(null);
        }
      })
      .catch((e) => live && setErr(e instanceof ApiFailure ? e.message : String(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [server, eventId, round]);

  const load = () => {
    setLoading(true);
    setRound((r) => r + 1);
  };

  if (!ev) {
    return (
      <View style={{ flex: 1, padding: 16 }}>
        <Banner kind="bad">This event is no longer on the phone.</Banner>
        <Button title="Home" onPress={() => router.replace('/')} />
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 12 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={C.accent} />}
    >
      <Text style={{ color: C.text, fontSize: 22, fontWeight: '800' }}>{ev.package.event.name}</Text>
      {err ? <Banner kind="bad">{err}</Banner> : null}
      {!doc && loading ? <ActivityIndicator color={C.accent} /> : null}
      {doc && doc.results.length === 0 ? <Text style={{ color: C.muted }}>No results yet.</Text> : null}
      {doc ? (
        <View>
          {doc.results.map((r) => (
            <View key={r.submission_id}>
              <Line r={r} server={ev.server} />
              {(r.repeats ?? []).map((x) => (
                <Line key={x.submission_id} r={x} repeat server={ev.server} />
              ))}
            </View>
          ))}
        </View>
      ) : null}
      {doc?.results.length ? <Text style={{ color: C.muted }}>Tap a name to see their track. Only first runs are ranked.</Text> : null}
      <Button
        title="Compare tracks on a map"
        kind="secondary"
        onPress={() => WebBrowser.openBrowserAsync(`${ev.server}/events/${encodeURIComponent(ev.event_id)}/tracks`)}
      />
    </ScrollView>
  );
}
