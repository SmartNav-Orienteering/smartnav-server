// Beeps and vibration. The phone is in a pocket on course, so every event
// gets both a sound and a vibration pattern.

import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Vibration } from 'react-native';

export type SoundName = 'control' | 'start' | 'finish' | 'double' | 'long' | 'warning';

const sources: Record<SoundName, number> = {
  control: require('../../assets/sounds/control.wav'),
  start: require('../../assets/sounds/start.wav'),
  finish: require('../../assets/sounds/finish.wav'),
  double: require('../../assets/sounds/double.wav'),
  long: require('../../assets/sounds/long.wav'),
  warning: require('../../assets/sounds/warning.wav'),
};

const vibrations: Record<SoundName, number[]> = {
  control: [0, 400],
  start: [0, 200, 100, 400],
  finish: [0, 300, 120, 300, 120, 700],
  double: [0, 300, 200, 300],
  long: [0, 1300],
  warning: [0, 150, 150, 150],
};

let players: Partial<Record<SoundName, AudioPlayer>> = {};
let ready = false;

export async function initSounds() {
  if (ready) return;
  ready = true;
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'mixWithOthers',
    });
  } catch {
    /* keep going: vibration still works */
  }
  for (const name of Object.keys(sources) as SoundName[]) {
    try {
      players[name] = createAudioPlayer(sources[name]);
    } catch {
      /* missing player: vibration only */
    }
  }
}

export function play(name: SoundName) {
  Vibration.vibrate(vibrations[name]);
  const p = players[name];
  if (!p) return;
  try {
    p.seekTo(0).catch(() => {});
    p.play();
  } catch {
    /* ignore */
  }
}

/** Map an alert's sound name from the package to one of ours. */
export function alertSound(name: string | undefined): SoundName {
  return name === 'long' ? 'long' : 'double';
}
