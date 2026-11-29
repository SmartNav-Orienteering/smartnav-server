// A pretend run for practising at home: walks from just outside the start,
// through the controls, to the finish. Ordered courses go in course order;
// score and scatter courses take the nearest unvisited control each time.

import { courseFor } from './engine';
import { distanceM, lerp } from './geo';
import type { CoursePackage, Fix, Point } from './types';

export function simulatedRoute(pkg: CoursePackage): Point[] {
  // On a start-anywhere course the pretend runner starts at the first control.
  const startControl = pkg.course.start_anywhere && pkg.course.controls.length ? pkg.course.controls[0].code : null;
  const course = courseFor(pkg, { startControl });
  const { start, finish, ordered, controls } = course;
  let order: Point[];
  if (ordered) {
    order = controls;
  } else {
    order = [];
    const left = [...controls];
    let here: Point = start;
    while (left.length) {
      left.sort((a, b) => distanceM(here.lat, here.lon, a.lat, a.lon) - distanceM(here.lat, here.lon, b.lat, b.lon));
      here = left.shift()!;
      order.push(here);
    }
  }
  // Lead-in 40 m south of the start so a punch start is crossed properly.
  const lead = { code: 'lead', lat: start.lat - 40 / 111_320, lon: start.lon };
  return [lead, start, ...order, finish];
}

/** Fixes every `intervalS` seconds at `speed` m/s, with a small wobble. */
export function simulatedFixes(pkg: CoursePackage, t0: number, speed = 3.5, intervalS = 1): Fix[] {
  const route = simulatedRoute(pkg);
  const fixes: Fix[] = [];
  let t = t0;
  let seed = 1;
  const wobble = () => {
    seed = (seed * 16807) % 2147483647;
    return ((seed / 2147483647) - 0.5) * 4e-5; // about ±2 m
  };
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const steps = Math.max(1, Math.ceil(distanceM(a.lat, a.lon, b.lat, b.lon) / (speed * intervalS)));
    for (let k = 0; k < steps; k++) {
      const p = lerp(a, b, k / steps);
      fixes.push({ t, lat: p.lat + wobble(), lon: p.lon + wobble(), acc: 4, alt: null });
      t += intervalS * 1000;
    }
  }
  // Linger at the finish for a few seconds.
  const end = route[route.length - 1];
  for (let k = 0; k < 5; k++) {
    fixes.push({ t, lat: end.lat, lon: end.lon, acc: 4, alt: null });
    t += intervalS * 1000;
  }
  return fixes;
}
