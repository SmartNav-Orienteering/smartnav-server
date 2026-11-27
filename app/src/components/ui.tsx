import { useEffect, useReducer, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { subscribeStore } from '../services/store';
import { subscribeRun } from '../services/tracker';

export const C = {
  bg: '#141618',
  card: '#1f2326',
  line: '#2e3338',
  text: '#f1f3f5',
  muted: '#9aa3ab',
  accent: '#f76707',
  accentDark: '#c2410c',
  ok: '#40c057',
  warn: '#fab005',
  bad: '#fa5252',
};

/** Re-render when saved data or the live run changes. */
export function useLive() {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    const a = subscribeStore(force);
    const b = subscribeRun(() => force());
    return () => {
      a();
      b();
    };
  }, []);
}

/** The current time, refreshed every `ms` milliseconds, for live clocks. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['bottom', 'left', 'right']}>
      {scroll ? (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, padding: 16, gap: 14 }}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function H1({ children }: { children: ReactNode }) {
  return <Text style={s.h1}>{children}</Text>;
}
export function H2({ children }: { children: ReactNode }) {
  return <Text style={s.h2}>{children}</Text>;
}
export function P({ children, muted, center, style }: { children: ReactNode; muted?: boolean; center?: boolean; style?: any }) {
  return <Text style={[s.p, muted && { color: C.muted }, center && { textAlign: 'center' }, style]}>{children}</Text>;
}

export function Button(props: {
  title: string;
  onPress?: () => void;
  onLongPress?: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'big';
  disabled?: boolean;
  busy?: boolean;
  hint?: string;
}) {
  const kind = props.kind ?? 'primary';
  const bg =
    kind === 'secondary' ? C.card : kind === 'danger' ? '#3b1d1d' : C.accent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled || props.busy}
      onPress={props.onPress}
      onLongPress={props.onLongPress}
      delayLongPress={900}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, opacity: props.disabled ? 0.45 : pressed ? 0.8 : 1 },
        kind === 'secondary' && { borderWidth: 1, borderColor: C.line },
        kind === 'danger' && { borderWidth: 1, borderColor: C.bad },
        kind === 'big' && { paddingVertical: 28 },
      ]}
    >
      {props.busy ? (
        <ActivityIndicator color={C.text} />
      ) : (
        <>
          <Text style={[s.btnText, kind === 'big' && { fontSize: 30 }, kind === 'danger' && { color: '#ffc9c9' }]}>
            {props.title}
          </Text>
          {props.hint ? <Text style={s.btnHint}>{props.hint}</Text> : null}
        </>
      )}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string; required?: boolean }) {
  const { label, required, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>
        {label}
        {required ? <Text style={{ color: C.accent }}> *</Text> : null}
      </Text>
      <TextInput placeholderTextColor="#6c757d" style={s.input} {...rest} />
    </View>
  );
}

export function Choice(props: { label: string; required?: boolean; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>
        {props.label}
        {props.required ? <Text style={{ color: C.accent }}> *</Text> : null}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {props.options.map((o) => (
          <Pressable
            key={o}
            onPress={() => props.onChange(o)}
            style={[s.chip, props.value === o && { backgroundColor: C.accent, borderColor: C.accent }]}
          >
            <Text style={{ color: C.text, fontSize: 16 }}>{o}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function Check({ checked, onToggle, children }: { checked: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <Pressable onPress={onToggle} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }} accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <View style={[s.box, checked && { backgroundColor: C.accent, borderColor: C.accent }]}>
        {checked ? <Text style={{ color: '#fff', fontWeight: '800' }}>✓</Text> : null}
      </View>
      <Text style={[s.p, { flex: 1 }]}>{children}</Text>
    </Pressable>
  );
}

export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={s.row}>
      <Text style={{ color: C.muted, fontSize: 15 }}>{label}</Text>
      <Text style={{ color: C.text, fontSize: 15, flexShrink: 1, textAlign: 'right' }}>{value}</Text>
    </View>
  );
}

export function Banner({ kind, children }: { kind: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode }) {
  const color = { info: C.muted, warn: C.warn, bad: C.bad, ok: C.ok }[kind];
  return (
    <View style={[s.banner, { borderColor: color }]}>
      <Text style={{ color: C.text, fontSize: 15, lineHeight: 21 }}>{children}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 14, padding: 16, gap: 10, borderWidth: 1, borderColor: C.line },
  h1: { color: C.text, fontSize: 26, fontWeight: '800' },
  h2: { color: C.text, fontSize: 19, fontWeight: '700' },
  p: { color: C.text, fontSize: 16, lineHeight: 23 },
  btn: { borderRadius: 14, paddingVertical: 16, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  btnHint: { color: '#ffe8cc', fontSize: 13, marginTop: 3 },
  label: { color: C.muted, fontSize: 14, fontWeight: '600' },
  input: {
    backgroundColor: '#111315',
    color: C.text,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
  },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 9 },
  box: { width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: C.muted, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  banner: { borderLeftWidth: 4, backgroundColor: C.card, padding: 12, borderRadius: 8 },
});
