import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { C } from '../components/ui';
// Importing the tracker also registers the background GPS task at start-up.
import { backfillServers } from '../services/store';
import { recover } from '../services/tracker';
import { processQueue } from '../services/uploader';

export default function RootLayout() {
  useEffect(() => {
    backfillServers();
    void recover();
    void processQueue();
    const timer = setInterval(() => void processQueue(), 20_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void processQueue();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.card },
          headerTintColor: C.text,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: C.bg },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'SmartNav' }} />
        <Stack.Screen name="profile" options={{ title: 'Your profile' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan QR code' }} />
        <Stack.Screen name="servers" options={{ title: 'Club servers' }} />
        <Stack.Screen name="server" options={{ title: 'Club server' }} />
        <Stack.Screen name="add" options={{ title: 'Find an event' }} />
        <Stack.Screen name="join" options={{ title: 'Joining event' }} />
        <Stack.Screen name="event" options={{ title: 'Event' }} />
        <Stack.Screen name="run" options={{ title: 'Run', headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="result" options={{ title: 'Your result' }} />
        <Stack.Screen name="results" options={{ title: 'Results' }} />
      </Stack>
    </SafeAreaProvider>
  );
}
