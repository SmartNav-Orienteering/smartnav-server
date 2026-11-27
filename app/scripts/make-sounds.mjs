// Generates the beep WAV files in assets/sounds. Run: node scripts/make-sounds.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
const RATE = 22050;
function tone(freq, ms, vol = 0.9) {
  const n = Math.round((RATE * ms) / 1000), out = new Float32Array(n), fade = Math.round(RATE * 0.008);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / fade, (n - i) / fade);
    // square-ish wave (fundamental + odd harmonics) carries well outdoors
    const p = (2 * Math.PI * freq * i) / RATE;
    out[i] = vol * env * (Math.sin(p) + Math.sin(3 * p) / 3 + Math.sin(5 * p) / 5) * 0.8;
  }
  return out;
}
const gap = (ms) => new Float32Array(Math.round((RATE * ms) / 1000));
function wav(parts) {
  const len = parts.reduce((a, p) => a + p.length, 0), buf = Buffer.alloc(44 + len * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + len * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(len * 2, 40);
  let o = 44;
  for (const p of parts) for (const s of p) { buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(s * 32767))), o); o += 2; }
  return buf;
}
mkdirSync('assets/sounds', { recursive: true });
const files = {
  control: [tone(2200, 350)],
  start: [tone(1400, 200), gap(60), tone(2200, 400)],
  finish: [tone(1800, 220), gap(70), tone(2200, 220), gap(70), tone(2600, 600)],
  double: [tone(1600, 250), gap(150), tone(1600, 250)],
  long: [tone(1300, 1300)],
  warning: [tone(600, 300), gap(120), tone(600, 300)],
};
for (const [name, parts] of Object.entries(files)) writeFileSync(`assets/sounds/${name}.wav`, wav(parts));
console.log('wrote', Object.keys(files).join(', '));
