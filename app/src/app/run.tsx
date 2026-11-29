import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { Alert, BackHandler, Text, View } from 'react-native';
import { Banner, Button, C, Card, P, Screen, useLive, useNow } from '../components/ui';
import { nearestStart, remaining } from '../core/engine';
import { clock } from '../core/format';
import { distanceM } from '../core/geo';
import {
  abandon,
  cancel,
  finalize,
  finishNow,
  getActive,
  resumeRun,
  runNow,
  subscribeRun,
  tapStart,
} from '../services/tracker';

function Big({ children, color = C.text }: { children: string; color?: string }) {
  return (
    <Text style={{ color, fontSize: 64, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] }}>{children}</Text>
  );
}

export default function Run() {
  useLive();
  const wall = useNow(500);

  // Go to the result once the run is saved.
  useEffect(
    () =>
      subscribeRun((id) => {
        if (id) router.replace({ pathname: '/result', params: { id } });
      }),
    [],
  );

  // The Android back button must not abandon a run by accident.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => !!getActive());
      return () => sub.remove();
    }, []),
  );

  const a = getActive();
  if (!a) {
    return (
      <Screen>
        <P>No run in progress.</P>
        <Button title="Home" onPress={() => router.replace('/')} />
      </Screen>
    );
  }

  const { state: s, pkg } = a;
  const { course } = pkg;
  const now = s.simulated ? runNow() : wall;
  const fix = s.lastFix;
  const fixAge = fix ? (s.simulated ? 0 : wall - fix.t) : Infinity;
  const gpsOk = fix != null && fixAge < 15_000 && (fix.acc == null || fix.acc <= pkg.punching.max_accuracy_m);
  const gpsText = !fix
    ? 'Waiting for GPS…'
    : fixAge >= 15_000
      ? 'GPS signal lost'
      : `GPS ±${Math.round(fix.acc ?? 0)} m${gpsOk ? '' : ' — too weak to punch'}`;
  const recent = a.lastEvent && wall - a.lastEvent.at < 6000 ? a.lastEvent.event : null;

  const gpsLine = (
    <Text style={{ color: gpsOk ? C.ok : C.warn, textAlign: 'center', fontSize: 16 }}>
      {s.simulated ? 'Practice run — pretend GPS at 20× speed' : gpsText}
    </Text>
  );

  // ---------- before the start ----------
  if (s.phase === 'waiting') {
    const dStart = fix ? distanceM(fix.lat, fix.lon, course.start.lat, course.start.lon) : null;
    const nearest = course.start_anywhere && fix ? nearestStart(pkg, fix, Infinity) : null;
    return (
      <Screen>
        <Text style={{ color: C.text, fontSize: 22, fontWeight: '800', textAlign: 'center' }}>{pkg.event.name}</Text>
        {gpsLine}
        {course.start_anywhere ? (
          <>
            <Card>
              <P center>
                Start anywhere: go to any control. Recording starts there with a rising beep, and that control becomes your start and finish.
              </P>
              {nearest ? (
                <Text style={{ color: C.text, fontSize: 24, fontWeight: '700', textAlign: 'center' }}>
                  Nearest: {nearest.code === 'S' ? 'the start' : `control ${nearest.code}`}, {nearest.d < 1000 ? `${Math.round(nearest.d)} m` : `${(nearest.d / 1000).toFixed(1)} km`}
                </Text>
              ) : null}
            </Card>
            <Button
              title="Start now by hand"
              kind="secondary"
              hint="Only if you are at a control and it didn't beep"
              onPress={() => {
                if (!tapStart()) Alert.alert('Not at a control', 'Go to a control first: the run starts where you are.');
              }}
            />
          </>
        ) : course.start.mode === 'tap' ? (
          <>
            <P center>Tap START when you start{course.time_limit_min ? ' — your time limit begins then' : ''}.</P>
            <Button title="START" kind="big" onPress={tapStart} disabled={!gpsOk && !s.simulated} />
            {!gpsOk && !s.simulated ? <P center muted>START unlocks once the GPS has a good signal. Stand in the open.</P> : null}
          </>
        ) : (
          <>
            <Card>
              <P center>Walk to the start. Recording starts by itself when you reach it, with a rising beep.</P>
              {dStart != null ? (
                <Text style={{ color: C.text, fontSize: 28, fontWeight: '700', textAlign: 'center' }}>
                  {dStart < 1000 ? `${Math.round(dStart)} m` : `${(dStart / 1000).toFixed(1)} km`} to the start
                </Text>
              ) : null}
            </Card>
            <Button
              title="Start now by hand"
              kind="secondary"
              hint="Only if the GPS doesn't pick up the start"
              onPress={() =>
                Alert.alert('Start now?', 'Start timing from this moment?', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Start', onPress: tapStart },
                ])
              }
            />
          </>
        )}
        <Button
          title="Cancel"
          kind="secondary"
          onPress={async () => {
            await cancel();
            router.replace('/');
          }}
        />
      </Screen>
    );
  }

  const elapsed = now - (s.startedAt ?? now);

  // ---------- finished, about to save ----------
  if (s.phase === 'ended') {
    const secs = a.finalizeAt ? Math.max(0, Math.ceil((a.finalizeAt - wall) / 1000)) : 0;
    const label =
      s.endReason === 'abandoned' ? 'Run abandoned' : s.endReason === 'max_duration' ? 'Recording stopped' : 'Finished!';
    return (
      <Screen>
        <Text style={{ color: C.ok, fontSize: 30, fontWeight: '800', textAlign: 'center' }}>{label}</Text>
        <Big>{clock((s.endedAt ?? now) - (s.startedAt ?? now))}</Big>
        <P center>
          {s.punched.length} of {course.controls.length} controls beeped.
        </P>
        <P center muted>Saving and uploading in {secs} s.</P>
        <Button title="Save and upload now" onPress={() => void finalize()} />
        {s.endReason === 'finish_punch' ? (
          <Button title="Not finished? Resume run" kind="secondary" onPress={resumeRun} hint="If you only passed close to the finish" />
        ) : null}
      </Screen>
    );
  }

  // ---------- running ----------
  const startedAt = course.start_anywhere && s.startControl && s.startControl !== 'S' ? s.startControl : null;
  const limitMs = course.time_limit_min ? course.time_limit_min * 60_000 : null;
  const left = limitMs != null ? limitMs - elapsed : null;
  const todo = remaining(s, pkg);
  const flash =
    recent?.type === 'control'
      ? `Control ${recent.code} ✓`
      : recent?.type === 'alert'
        ? `${recent.minutesLeft} minutes left`
        : recent?.type === 'time_up'
          ? 'Time limit reached'
          : recent?.type === 'start'
            ? 'Started — go!'
            : null;

  return (
    <Screen>
      {gpsLine}
      <Big>{clock(elapsed)}</Big>
      {left != null ? (
        <Text style={{ color: left < 0 ? C.bad : left < 5 * 60_000 ? C.warn : C.muted, fontSize: 22, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
          {left >= 0 ? `${clock(left)} left` : `${clock(-left)} over the limit`}
        </Text>
      ) : null}

      {flash ? (
        <View style={{ backgroundColor: C.ok, borderRadius: 12, padding: 14 }}>
          <Text style={{ color: '#06210f', fontSize: 24, fontWeight: '800', textAlign: 'center' }}>{flash}</Text>
        </View>
      ) : null}
      {s.gpsLost && !s.simulated ? <Banner kind="warn">GPS signal lost. Keep going — it will pick up again.</Banner> : null}
      {startedAt ? <P center muted>Started at control {startedAt}: finish back there. The start triangle counts as {startedAt}.</P> : null}

      <Card>
        {course.ordered ? (
          <P center>
            {todo.length ? `Next: control ${todo[0]}` : 'All controls done — go to the finish'}
            {'\n'}
            <Text style={{ color: C.muted }}>
              {s.punched.length} of {course.controls.length} done
            </Text>
          </P>
        ) : (
          <P center>
            {s.punched.length} of {course.controls.length} controls visited
            {s.punched.length ? `\n${s.punched.join('  ')}` : ''}
          </P>
        )}
      </Card>

      {course.finish.mode === 'tap' ? (
        <Button title="FINISH" kind="big" onPress={finishNow} />
      ) : (
        <Button title="Finish by hand" kind="secondary" hint="Press and hold — if the GPS misses the finish" onLongPress={finishNow} />
      )}
      <Button title="Abandon run" kind="danger" hint="Press and hold" onLongPress={abandon} />
    </Screen>
  );
}
