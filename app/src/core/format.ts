/** 1:02:05 or 29:44 */
export function clock(ms: number): string {
  const neg = ms < 0;
  let s = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return (neg ? '-' : '') + (h ? `${h}:` : '') + `${mm}:${String(s).padStart(2, '0')}`;
}

export function dateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hh = d.getHours();
  const h12 = hh % 12 || 12;
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${h12}:${String(d.getMinutes()).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
}

/** "31 → 35 → 32", or "From 32: 31 → 32 → 33" for a start-anywhere run. */
export function visitedText(codes: string[] | undefined | null, startControl?: string | null): string {
  const text = (codes ?? []).join(' → ');
  return startControl && startControl !== 'S' && text ? `From ${startControl}: ${text}` : text;
}

export function eventTypeLabel(t: string): string {
  return ({ line: 'Line course', score: 'Score course', scatter: 'Scatter course' } as Record<string, string>)[t] ?? t;
}
