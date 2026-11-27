import type { CoursePackage } from '../types';

export const linePkg: CoursePackage = {
  format: 'smartnav.package',
  format_version: 1,
  package_hash: 'sha256:line',
  event: {
    id: 'harcourt-hill',
    name: 'Harcourt Hill Street-O',
    club: 'Example OC',
    opens_at: '2026-10-03T22:00:00.000Z',
    closes_at: '2027-10-11T07:00:00.000Z',
    timezone: 'Australia/Sydney',
  },
  server: { submit_url: 'https://club.example.org:8443/v1/events/harcourt-hill/submissions' },
  course: {
    event_type: 'line',
    ordered: true,
    time_limit_min: null,
    punch_radius_m: 15,
    start: { code: 'S', lat: -35.23102, lon: 149.08231, mode: 'punch' },
    finish: { code: 'F', lat: -35.23145, lon: 149.08199, mode: 'punch' },
    controls: [
      { code: '31', lat: -35.22881, lon: 149.08512 },
      { code: '32', lat: -35.22647, lon: 149.0834 },
      { code: '33', lat: -35.2299, lon: 149.07987 },
    ],
  },
  punching: { max_accuracy_m: 25, repunch_cooldown_s: 30 },
  recording: { interval_s: 1, max_duration_s: 14400 },
  alerts: [],
  participant_fields: [
    { key: 'name', label: 'Name', required: true },
    { key: 'club', label: 'Club', required: false },
    { key: 'year_of_birth', label: 'Year of birth', required: true },
  ],
};

export const scorePkg: CoursePackage = {
  ...linePkg,
  package_hash: 'sha256:score',
  course: {
    event_type: 'score',
    ordered: false,
    time_limit_min: 60,
    punch_radius_m: 20,
    start: { code: 'S', lat: -35.23102, lon: 149.08231, mode: 'tap' },
    finish: { code: 'F', lat: -35.23102, lon: 149.08231, mode: 'punch' },
    controls: [
      { code: '41', lat: -35.2273, lon: 149.08601 },
      { code: '52', lat: -35.22488, lon: 149.08077 },
      { code: '63', lat: -35.23364, lon: 149.07745 },
    ],
  },
  alerts: [
    { before_limit_min: 10, sound: 'double' },
    { before_limit_min: 2, sound: 'long' },
  ],
};
