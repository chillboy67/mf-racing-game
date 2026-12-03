// physics.js — one arcade car: throttle, brake, steering, drift and the road.
// Speeds are in world units per second; 1 unit ≈ 1/3 metre, so speed * 0.36
// reads as km/h on the HUD. The model is deliberately forgiving: steering
// bites harder at low speed, the rear steps out only when you ask for it.

import { nearestSample, sampleDistance, sectorOf } from './track.js';

export const DT = 1 / 60;

export function makeCar(def, pose) {
  return {
    name: def.name,
    color: def.color,
    dark: def.dark,
    number: def.number,
    shape: def.shape,
    topSpeed: def.topSpeed,     // world units / s
    accel: def.accel,
    grip: def.grip,             // 1 = planted, lower = slidey
    x: pose.x,
    y: pose.y,
    angle: pose.angle,
    vx: 0,
    vy: 0,
    speed: 0,                   // forward speed along the car's nose
    drift: false,
    offTrack: false,
    scraping: false,
    sample: 0,
    lap: 1,
    sector: 0,
    nextSector: 1,
    sectorsSeen: 0,             // sectors passed since the last line crossing
    progress: 0,                // distance along lap, for ranking
    totalProgress: 0,           // signed distance travelled from the start line (monotonic)
    raceDistance: 0,            // = totalProgress, for ranking
    finished: false,
    finishTime: 0,
    lapStart: 0,
    lapTimes: [],
    bestLap: 0,
    wrongWay: false,
  };
}

/**
 * Step one car for dt seconds.
 * input: { throttle 0..1, brake 0..1, steer -1..1, drift bool }
 * Returns events the game loop turns into particles / sound / HUD.
 */
export function stepCar(car, input, track, dt) {
  const events = [];
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const rx = -fy;
  const ry = fx;
  // Decompose velocity into forward and sideways parts.
  let forward = car.vx * fx + car.vy * fy;
  let lateral = car.vx * rx + car.vy * ry;

  const onRoad = car.sample !== undefined;
  const grip = car.offTrack ? car.grip * 0.55 : car.grip;
  const driftGrip = input.drift ? grip * 0.35 : grip;

  // Engine and brakes.
  if (input.throttle > 0) {
    const pull = car.accel * input.throttle * (1 - Math.max(0, forward) / car.topSpeed);
    forward += Math.max(0, pull) * dt;
  }
  if (input.brake > 0) {
    if (forward > 4) forward -= car.accel * 1.9 * input.brake * dt;
    else forward -= car.accel * 0.55 * input.brake * dt; // reverse
    if (forward < -car.topSpeed * 0.28) forward = -car.topSpeed * 0.28;
  }
  // Rolling drag + grass drag.
  forward -= forward * (car.offTrack ? 0.9 : 0.22) * dt;
  if (Math.abs(forward) < 0.6 && input.throttle === 0) forward = 0;

  // Steering: sharper when slow, lazier when flat out; drift loosens the rear.
  const steerAuthority = 2.5 * (1 - Math.min(1, Math.abs(forward) / car.topSpeed) * 0.55);
  const turn = input.steer * steerAuthority * Math.min(1, Math.abs(forward) / 60) * (input.drift ? 1.45 : 1);
  car.angle += turn * dt * (forward >= 0 ? 1 : -1);

  // Recompose velocity; the lateral part decays by grip (drift keeps it alive).
  const nx = Math.cos(car.angle);
  const ny = Math.sin(car.angle);
  const nrx = -ny;
  const nry = nx;
  lateral *= Math.exp(-driftGrip * 6.5 * dt);
  if (Math.abs(lateral) > 130 && input.drift) {
    events.push('drift');
  }
  car.vx = nx * forward + nrx * lateral;
  car.vy = ny * forward + nry * lateral;
  car.speed = forward;

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.drift = input.drift && Math.abs(lateral) > 40;

  // Where are we relative to the road?
  const near = nearestSample(track, car.x, car.y, car.sample);
  car.sample = near.index;
  const half = track.width / 2;
  car.offTrack = near.dist > half;
  car.scraping = false;
  if (near.dist > half + 26) {
    // Soft wall: push back onto the verge and scrub speed, with a scrape.
    const [cx, cy] = track.line[near.index];
    const dx = car.x - cx;
    const dy = car.y - cy;
    const m = Math.hypot(dx, dy) || 1;
    const push = (half + 24) / m;
    car.x = cx + dx * push;
    car.y = cy + dy * push;
    const outDot = (car.vx * dx + car.vy * dy) / m;
    if (outDot > 0) {
      car.vx -= (dx / m) * outDot * 1.4;
      car.vy -= (dy / m) * outDot * 1.4;
      car.speed *= 0.82;
      car.scraping = true;
      events.push('scrape');
    }
  }

  // Lap / sector bookkeeping, so cutting a corner cannot skip a lap.
  // A crossing only counts once the car has passed all 8 sectors since the
  // last one — so the grid start (just behind the line) never counts as a lap.
  const sector = sectorOf(track, car.sample);
  if (sector === car.nextSector) {
    car.sector = sector;
    car.nextSector = (car.nextSector + 1) % 8;
    car.sectorsSeen++;
  }
  const prog = sampleDistance(track, car.sample);
  const prev = car.progress;
  car.progress = prog;
  // Signed progress along the lap, wrapped so crossing the line (or the car
  // sitting just behind it on the grid) moves the total smoothly.
  let delta = prog - prev;
  if (delta > track.length / 2) delta -= track.length;
  if (delta < -track.length / 2) delta += track.length;
  car.totalProgress += delta;
  car.raceDistance = car.totalProgress;
  // Crossed the line: progress wrapped from near the end to near the start.
  if (prev > track.length * 0.8 && prog < track.length * 0.2 && car.sectorsSeen >= 8) {
    car.lap += 1;
    car.sectorsSeen = 0;
    events.push('lap');
  }
  // Wrong-way hint: moving against the centreline direction.
  const tx = track.tangent[car.sample * 2];
  const ty = track.tangent[car.sample * 2 + 1];
  car.wrongWay = forward > 30 && (car.vx * tx + car.vy * ty) < -20;
  return events;
}

/** Rank cars: finished first (by time), then by race distance. */
export function rankCars(cars) {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.raceDistance - a.raceDistance;
  });
}

export function kmh(car) {
  return Math.max(0, Math.round(car.speed * 0.36));
}
