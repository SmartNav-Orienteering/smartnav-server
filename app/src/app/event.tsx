import * as Location from 'expo-location';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert, Linking } from 'react-native';
import { Banner, Button, Card, Check, Choice, Field, H1, H2, P, Row, Screen, useLive, useNow } from '../components/ui';
import { ApiFailure, fetchPackage } from '../core/api';
import { dateTime, eventTypeLabel } from '../core/format';
import { getEvent, getProfile, saveEvent, saveProfile } from '../services/store';
import { beginRun, getActive } from '../services/tracker';

export default function EventScreen() {
  useLive();
  const { key } = useLocalSearchParams<{ key: string }>();
  const nav = useNavigation();
  const joined = getEvent(String(key));
  const profile = getProfile();
  const [values, setValues] = useState<Record<string, string>>(profile.values);
  const [consent, setConsent] = useState(!!profile.consentAt);
  const [busy, setBusy] = useState<'run' | 'practice' | 'refresh' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const title = joined?.package.event.name;
  const now = useNow(60_000);
  useEffect(() => {
    if (title) nav.setOptions({ title });
  }, [nav, title]);

  if (!joined) {
    return (
      <Screen>
        <Banner kind="bad">This event is no longer on the phone.</Banner>
        <Button title="Home" onPress={() => router.replace('/')} />
      </Screen>
    );
  }
  const pkg = joined.package;
  const { course } = pkg;
  const opens = Date.parse(pkg.event.opens_at);
  const closes = Date.parse(pkg.event.closes_at);
  const notOpen = now < opens;
  const closed = now > closes;

  const missing = pkg.participant_fields.filter((f) => f.required && !(values[f.key] ?? '').trim());

  function participant(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const f of pkg.participant_fields) {
      const v = (values[f.key] ?? '').trim();
      if (v) out[f.key] = v;
    }
    return out;
  }

  async function go(simulated: boolean) {
    setErr(null);
    if (missing.length) {
      setErr(`Please fill in: ${missing.map((f) => f.label).join(', ')}.`);
      return;
    }
    if (!consent) {
      setErr('Please tick the box to agree that your name, result and track will be public.');
      return;
    }
    if (getActive()) {
      router.push('/run');
      return;
    }
    const consentAt = profile.consentAt ?? new Date().toISOString();
    saveProfile({ values: { ...profile.values, ...participant() }, consentAt });

    setBusy(simulated ? 'practice' : 'run');
    try {
      if (!simulated) {
        if (!(await Location.hasServicesEnabledAsync())) {
          setErr('Location is turned off on this phone. Turn it on in Settings, then try again.');
          return;
        }
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted) {
          setErr('SmartNav needs your location to record your run. Allow location access for SmartNav in Settings.');
          if (!perm.canAskAgain) Linking.openSettings();
          return;
        }
      }
      await beginRun({ joined: joined!, eventKey: String(key), participant: participant(), consentAt, simulated });
      router.push('/run');
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  }

  async function refresh() {
    setBusy('refresh');
    setErr(null);
    try {
      const r = await fetchPackage(joined!.server, joined!.event_id, joined!.etag);
      if (!r.notModified) saveEvent({ ...joined!, package: r.pkg, etag: r.etag, fetched_at: new Date().toISOString() });
      else Alert.alert('Up to date', 'You already have the latest version of this course.');
    } catch (e) {
      setErr(e instanceof ApiFailure ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const startText =
    course.start.mode === 'punch'
      ? 'Recording starts automatically when you reach the start.'
      : 'Tap the big START button when you start (for a mass start, on the start signal).';
  const finishText =
    course.finish.mode === 'punch'
      ? 'The run ends automatically when you reach the finish.'
      : 'Tap FINISH when you finish.';

  return (
    <Screen>
      <H1>{pkg.event.name}</H1>
      <P muted>{pkg.event.club}</P>

      <Card>
        <Row label="Type" value={eventTypeLabel(course.event_type)} />
        <Row label="Controls" value={`${course.controls.length}${course.ordered ? ', in order' : ', any order'}`} />
        {course.time_limit_min ? <Row label="Time limit" value={`${course.time_limit_min} min`} /> : null}
        <Row label="Opens" value={dateTime(pkg.event.opens_at)} />
        <Row label="Closes" value={dateTime(pkg.event.closes_at)} />
      </Card>

      {notOpen ? <Banner kind="warn">This event opens {dateTime(pkg.event.opens_at)}. Runs before then go to the organiser for review.</Banner> : null}
      {closed ? <Banner kind="bad">This event has closed. You can still run it, but the organiser decides whether it counts.</Banner> : null}

      <Banner kind="info">
        Take the paper map — the phone shows no map. {startText} {finishText} Keep the phone in your pocket: it beeps and vibrates at each control.
      </Banner>

      <H2>Your details</H2>
      {pkg.participant_fields.map((f) =>
        f.options?.length ? (
          <Choice
            key={f.key}
            label={f.label}
            required={f.required}
            options={f.options}
            value={values[f.key] ?? ''}
            onChange={(v) => setValues({ ...values, [f.key]: v })}
          />
        ) : (
          <Field
            key={f.key}
            label={f.label}
            required={f.required}
            value={values[f.key] ?? ''}
            onChangeText={(v) => setValues({ ...values, [f.key]: v })}
            keyboardType={/year|yob|age|number|_no|_id/i.test(f.key) ? 'number-pad' : 'default'}
            autoCapitalize={f.key === 'name' ? 'words' : 'sentences'}
            maxLength={/year|yob/i.test(f.key) ? 4 : 80}
          />
        ),
      )}
      {pkg.participant_fields.some((f) => /year/i.test(f.key)) ? (
        <P muted>Year of birth is only used to work out your age class. It is never published.</P>
      ) : null}

      <Check checked={consent} onToggle={() => setConsent(!consent)}>
        I agree that my name, result and GPS track will be public in the SmartNav app and on the club’s results website, and kept indefinitely.
      </Check>

      {err ? <Banner kind="bad">{err}</Banner> : null}

      <Button title="Get ready to run" onPress={() => go(false)} busy={busy === 'run'} />
      <Button
        title="Practice run (pretend GPS)"
        kind="secondary"
        hint="Plays a pretend run at 20× speed so you can hear the beeps"
        onPress={() => go(true)}
        busy={busy === 'practice'}
      />
      <Button title="Results" kind="secondary" onPress={() => router.push({ pathname: '/results', params: { key: String(key) } })} />
      {pkg.event.info_url ? (
        <Button title="Event information" kind="secondary" onPress={() => WebBrowser.openBrowserAsync(pkg.event.info_url!)} />
      ) : null}
      <Button title="Check for course updates" kind="secondary" onPress={refresh} busy={busy === 'refresh'} />
    </Screen>
  );
}
