// The participant's profile, kept on the phone and sent with every run.
// An event can't be loaded until the profile is complete.

export interface ProfileData {
  values: Record<string, string>;
  /** When the participant agreed that their name, result and track are public. */
  consentAt: string | null;
}

/** Fields the profile covers. Events may ask for others as well. */
export const PROFILE_KEYS = ['name', 'club', 'year_of_birth'] as const;

/** What is missing or wrong, in plain words. Empty means the profile is valid. */
export function profileProblems(p: ProfileData, now: Date = new Date()): string[] {
  const out: string[] = [];
  const name = (p.values.name ?? '').trim();
  if (name.length < 2) out.push('Enter your name.');
  const yob = (p.values.year_of_birth ?? '').trim();
  const thisYear = now.getFullYear();
  if (!/^\d{4}$/.test(yob)) out.push('Enter your year of birth as four digits, e.g. 1985.');
  else if (+yob < 1900 || +yob > thisYear) out.push(`Year of birth must be between 1900 and ${thisYear}.`);
  if (!p.consentAt) out.push('Tick the box to agree that your results and tracks will be public.');
  return out;
}

export function profileValid(p: ProfileData, now?: Date): boolean {
  return profileProblems(p, now).length === 0;
}

/** Tidy what was typed: trim, and collapse runs of spaces in the name. */
export function cleanProfile(values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) {
    const t = (v ?? '').trim().replace(/\s+/g, ' ');
    if (t) out[k] = t;
  }
  return out;
}
