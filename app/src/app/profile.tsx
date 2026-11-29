// The participant's profile: name, club, year of birth and permission to
// publish. Needed before any event can be loaded.

import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Banner, Button, Check, Field, P, Screen } from '../components/ui';
import { cleanProfile, profileProblems } from '../core/profile';
import { getProfile, saveProfile } from '../services/store';

export default function ProfileScreen() {
  const params = useLocalSearchParams<{ next?: string; server?: string; event?: string }>();
  const saved = getProfile();
  const [values, setValues] = useState<Record<string, string>>(saved.values);
  const [consent, setConsent] = useState(!!saved.consentAt);
  const [problems, setProblems] = useState<string[]>([]);
  const firstTime = !saved.values.name;

  function save() {
    const next = {
      values: { ...saved.values, ...cleanProfile(values) },
      consentAt: consent ? (saved.consentAt ?? new Date().toISOString()) : null,
    };
    // Clearing the club is allowed.
    if (!(values.club ?? '').trim()) delete next.values.club;
    const p = profileProblems(next);
    setProblems(p);
    if (p.length) return;
    saveProfile(next);
    if (params.next === 'join' && params.server && params.event) {
      router.replace({ pathname: '/join', params: { server: params.server, event: params.event } });
    } else if (params.next === 'scan') {
      router.replace('/scan');
    } else if (params.next === 'add') {
      router.replace('/add');
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }

  const set = (k: string) => (v: string) => setValues({ ...values, [k]: v });

  return (
    <Screen>
      {firstTime || params.next ? (
        <Banner kind="info">
          Set up your profile once. It goes with every run you upload, so your results are listed under your name.
        </Banner>
      ) : null}
      <Field
        label="Name"
        required
        value={values.name ?? ''}
        onChangeText={set('name')}
        autoCapitalize="words"
        autoComplete="name"
        placeholder="First and last name"
        maxLength={80}
      />
      <P muted>Use the same spelling every time: results and series points are matched by name.</P>
      <Field label="Club" value={values.club ?? ''} onChangeText={set('club')} autoCapitalize="words" placeholder="Leave blank if none" maxLength={80} />
      <Field
        label="Year of birth"
        required
        value={values.year_of_birth ?? ''}
        onChangeText={set('year_of_birth')}
        keyboardType="number-pad"
        maxLength={4}
        placeholder="e.g. 1985"
      />
      <P muted>Only used to work out your age class. It is never published.</P>
      <Check checked={consent} onToggle={() => setConsent(!consent)}>
        I agree that my name, club, results and GPS tracks will be public in the SmartNav app and on the club’s results websites, and kept indefinitely.
      </Check>
      {problems.length ? <Banner kind="bad">{problems.join('\n')}</Banner> : null}
      <Button title={params.next ? 'Save and continue' : 'Save profile'} onPress={save} />
    </Screen>
  );
}
