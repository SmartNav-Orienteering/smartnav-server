import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { Banner, Button, C, Card, H1, P, Row, Screen, useLive } from '../components/ui';
import { clock, dateTime, visitedText } from '../core/format';
import { getRun } from '../services/store';
import { discardRun, hasSavedFile, processQueue, refreshResult, uploadNow } from '../services/uploader';

const controlStatus: Record<string, string> = {
  ok: '✓',
  missed: 'missed',
  out_of_order: 'out of order',
  late: 'late',
  phone_only: 'phone only',
  accepted: 'accepted',
  denied: 'denied',
};

export default function Result() {
  useLive();
  const { id } = useLocalSearchParams<{ id: string }>();
  const rec = getRun(String(id));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setInterval(() => void processQueue(), 5000);
    return () => clearInterval(t);
  }, []);

  if (!rec) {
    return (
      <Screen>
        <P>This run isn’t on the phone.</P>
        <Button title="Home" onPress={() => router.replace('/')} />
      </Screen>
    );
  }
  const res = rec.result;
  const scored = res && (res.status === 'scored' || res.status === 'needs_review');
  // Missed controls are not shown; the summary says what is missing.
  const shownControls = (res?.controls ?? []).filter((c) => c.status !== 'missed');
  const order = visitedText(res?.visited, res?.summary?.start_control);

  async function upload(confirmPractice: boolean) {
    const go = async () => {
      setBusy(true);
      try {
        await uploadNow(rec!.submissionId);
      } finally {
        setBusy(false);
      }
    };
    if (confirmPractice) {
      Alert.alert(
        'Upload practice run?',
        "A practice run uses pretend GPS. If it's your first run of this event it will be ranked, so only upload it for testing.",
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Upload', onPress: go },
        ],
      );
    } else await go();
  }

  return (
    <Screen>
      <H1>{rec.eventName}</H1>
      <P muted>{dateTime(rec.startedAt)}</P>

      {rec.upload === 'not_uploaded' ? (
        <>
          <Banner kind="info">This was a practice run with pretend GPS, so it hasn’t been uploaded.</Banner>
          <Button title="Upload it anyway (for testing)" kind="secondary" onPress={() => upload(true)} busy={busy} />
        </>
      ) : null}

      {rec.upload === 'pending' || rec.upload === 'uploading' ? (
        <Card>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <ActivityIndicator color={C.accent} />
            <P>{rec.upload === 'uploading' ? 'Uploading…' : 'Waiting for upload'}</P>
          </View>
          {rec.message ? <P muted>{rec.message}</P> : null}
          <P muted>Your run is saved on this phone. SmartNav keeps trying whenever the app is open.</P>
          <Button title="Try now" kind="secondary" onPress={() => upload(false)} busy={busy} />
        </Card>
      ) : null}

      {rec.upload === 'failed' ? (
        <>
          <Banner kind="bad">{rec.message ?? 'The server did not accept this run.'}</Banner>
          {hasSavedFile(rec.submissionId) ? (
            <P muted>The run is still saved on this phone. Contact the organiser if this keeps happening.</P>
          ) : null}
          <Button title="Try again" onPress={() => upload(false)} busy={busy} />
        </>
      ) : null}

      {rec.upload === 'uploaded' && (!res || res.status === 'queued') ? (
        <Card>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <ActivityIndicator color={C.accent} />
            <P>Uploaded. Waiting for the result…</P>
          </View>
        </Card>
      ) : null}

      {res?.status === 'rejected' ? (
        <Banner kind="bad">{(res.messages ?? []).join('\n') || 'The run was not accepted.'}</Banner>
      ) : null}

      {scored ? (
        <Card>
          <Text style={{ color: C.text, fontSize: 24, fontWeight: '800' }}>{res!.summary?.headline ?? 'Scored'}</Text>
          {(res!.summary?.lines ?? []).map((l, i) => (
            <P key={i}>{l}</P>
          ))}
          {res!.status === 'needs_review' || res!.provisional ? (
            <P muted>Provisional — the organiser will review this run.</P>
          ) : null}
          {order ? <P>Order visited: {order}</P> : null}
          {(res!.messages ?? []).map((m, i) => (
            <P key={'m' + i} muted>
              {m}
            </P>
          ))}
        </Card>
      ) : null}

      {scored && shownControls.length ? (
        <Card>
          {shownControls.map((c, i) => (
            <Row
              key={i}
              label={c.code}
              value={
                <Text style={{ color: c.status === 'ok' || c.status === 'accepted' ? C.text : C.warn }}>
                  {c.split_s != null ? clock(c.split_s * 1000) + '  ' : ''}
                  {controlStatus[c.status] ?? c.status}
                </Text>
              }
            />
          ))}
        </Card>
      ) : null}

      {rec.upload === 'uploaded' ? (
        <>
          <Button title="Event results" onPress={() => router.push({ pathname: '/results', params: { key: rec.eventKey } })} />
          <Button
            title="View my track"
            kind="secondary"
            onPress={() => WebBrowser.openBrowserAsync(`${rec.server}/runs/${encodeURIComponent(rec.submissionId)}`)}
          />
          <Button title="Refresh result" kind="secondary" onPress={() => refreshResult(rec.submissionId)} />
        </>
      ) : null}
      {rec.upload !== 'uploaded' ? (
        <Button
          title="Discard this run"
          kind="danger"
          hint="Deletes it from this phone without uploading"
          onPress={() =>
            Alert.alert('Discard this run?', 'It will be deleted from this phone and never uploaded. This can’t be undone.', [
              { text: 'Keep it', style: 'cancel' },
              {
                text: 'Discard',
                style: 'destructive',
                onPress: () => {
                  discardRun(rec.submissionId);
                  router.replace('/');
                },
              },
            ])
          }
        />
      ) : null}
      <Button title="Home" kind="secondary" onPress={() => router.replace('/')} />
    </Screen>
  );
}
