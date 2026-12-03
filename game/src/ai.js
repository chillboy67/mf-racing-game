// ai.js — rival drivers and the auto-driver (menu demo + photo mode).
// Each rival has a personality: how hard they brake, how much of the racing
// line they use, and how much they wobble. They chase a point ahead on the
// racing line and brake for the bend they are about to meet, so corners
// reward the player for braking early and the field stays close.

import { racingLinePoint, sampleDistance } from './track.js';

export const RIVALS = [
  {
    name: 'Mara Voss', color: '#e5484d', dark: '#8f1d20', number: 7, shape: 'gt',
    topSpeed: 468, accel: 300, grip: 3.4, skill: 0.94, wobble: 0.05,
    blurb: 'Top speed 168 · Late braker, twitchy in the wet — there is no wet.',
  },
  {
    name: 'Jin Park', color: '#2f9e44', dark: '#14532d', number: 12, shape: 'tourer',
    topSpeed: 452, accel: 330, grip: 3.9, skill: 0.97, wobble: 0.03,
    blurb: 'Top speed 162 · The metronome. Never the fastest, never a mistake.',
  },
  {
    name: 'Ada Kline', color: '#f08c00', dark: '#7c4a00', number: 23, shape: 'openwheel',
    topSpeed: 482, accel: 285, grip: 3.1, skill: 0.9, wobble: 0.09,
    blurb: 'Top speed 173 · Wild on the straights, sideways through every hairpin.',
  },
];

export const PLAYER_CARS = [
  {
    name: 'You — Ash Falcon', color: '#3b82f6', dark: '#1d3a6e', number: 1, shape: 'gt',
    topSpeed: 470, accel: 315, grip: 3.6, skill: 1, wobble: 0,
    blurb: 'Top speed 169 · Balanced GT. Quick everywhere, brilliant nowhere.',
  },
  {
    name: 'You — Ember Dart', color: '#c2255c', dark: '#6b1030', number: 4, shape: 'openwheel',
    topSpeed: 490, accel: 280, grip: 3.2, skill: 1, wobble: 0,
    blurb: 'Top speed 176 · Open-wheeler. Fastest on the straight, loose in the turns.',
  },
  {
    name: 'You — Ridge Mule', color: '#7048e8', dark: '#3a1f7a', number: 9, shape: 'tourer',
    topSpeed: 448, accel: 345, grip: 4.2, skill: 1, wobble: 0,
    blurb: 'Top speed 161 · Grippy tourer. Slowest top end, earliest on the power.',
  },
];

/**
 * Drive a car toward the racing line. `car` is a physics car, `def` its
 * personality, `track` the circuit. Returns a physics input.
 */
export function aiDrive(car, def, track, time) {
  const speed = Math.abs(car.speed);
  // Look further ahead the faster we go.
  const ahead = Math.round(10 + speed * 0.085);
  const [lx, ly] = racingLinePoint(track, car.sample, ahead, def.skill * 0.8);
  // Each driver holds their own lane, so the field fans out instead of all
  // four cars aiming at the same point and shoving each other off the road.
  const lane = ((car.number % 3) - 1) * track.width * 0.16;
  const li = (((car.sample + ahead) % track.count) + track.count) % track.count;
  const ltx = track.tangent[li * 2];
  const lty = track.tangent[li * 2 + 1];
  const tx = lx + -lty * lane;
  const ty = ly + ltx * lane;
  // How sharp is the bend just ahead? Brake for it before we arrive.
  const look = (car.sample + Math.round(18 + speed * 0.12)) % track.count;
  const bend = track.curvature[look];
  const cornerSpeed = 470 - Math.min(1, bend * 2.6) * 300;
  const targetSpeed = cornerSpeed * (0.92 + def.skill * 0.08);

  // Steer toward the target point.
  const dx = tx - car.x;
  const dy = ty - car.y;
  const want = Math.atan2(dy, dx);
  let diff = want - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  // A little wobble keeps the field human: rivals are not on rails.
  const wobble = Math.sin(time * 1.7 + car.number * 2.3) * def.wobble;
  const steer = Math.max(-1, Math.min(1, diff * 2.4 + wobble));

  const throttle = speed < targetSpeed ? 1 : 0;
  const brake = speed > targetSpeed + 12 ? 1 : 0;
  // Drift only when the bend is sharp and we are carrying too much speed.
  const drift = bend > 0.55 && speed > 300 && Math.abs(diff) > 0.25;
  return { throttle, brake, steer, drift };
}
