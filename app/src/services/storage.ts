// Small JSON store in the app's private documents folder.

import { Directory, File, Paths } from 'expo-file-system';

const dir = new Directory(Paths.document, 'smartnav');

function ensureDir() {
  if (!dir.exists) dir.create({ intermediates: true });
}

export function file(name: string): File {
  ensureDir();
  return new File(dir, name);
}

export function readJson<T>(name: string, fallback: T): T {
  try {
    const f = file(name);
    if (!f.exists) return fallback;
    return JSON.parse(f.textSync()) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(name: string, value: unknown) {
  // Write to a temporary file first so a crash mid-write cannot corrupt the store.
  const tmp = file(name + '.tmp');
  tmp.writeSync(JSON.stringify(value));
  tmp.moveSync(file(name), { overwrite: true });
}

export function appendLines(name: string, lines: string[]) {
  if (!lines.length) return;
  const f = file(name);
  if (!f.exists) f.create();
  f.writeSync(lines.join('\n') + '\n', { append: true });
}

export function readLines(name: string): string[] {
  const f = file(name);
  if (!f.exists) return [];
  return f
    .textSync()
    .split('\n')
    .filter((l) => l.trim().length > 0);
}

export function remove(name: string) {
  const f = file(name);
  if (f.exists) f.delete();
}

export function exists(name: string): boolean {
  return file(name).exists;
}
