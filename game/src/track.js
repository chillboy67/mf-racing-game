// track.js — the three original circuits of Ember Ridge GP.
// A track is a closed loop of control points. We sample a Catmull-Rom spline
// into a dense centreline, then answer "how far is this point from the road?"
// and "how far along the lap is it?" for physics, AI and the minimap.

export const TRACKS = [
  {
    id: 'ember',
    name: 'Ember Ridge Loop',
    blurb: 'Twisty mountain loop. Brake early for the hairpin, carry speed through the esses.',
    width: 96,
    laps: 3,
    // A lopsided loop: fast kink, long sweeper, tight hairpin, esses.
    points: [
      [0, -620], [420, -600], [760, -430], [820, -120], [640, 90],
      [700, 380], [420, 560], [60, 520], [-260, 640], [-620, 520],
      [-780, 220], [-620, -40], [-760, -330], [-420, -560],
    ],
  },
  {
    id: 'harbor',
    name: 'Harbor Hairpins',
    blurb: 'Tight dockside hairpins. Slow in, fast out — the car that brakes latest wins.',
    width: 88,
    laps: 3,
    points: [
      [0, -480], [360, -470], [560, -260], [330, -120], [560, 60],
      [560, 330], [180, 420], [-120, 300], [-420, 430], [-640, 220],
      [-420, 40], [-620, -220], [-300, -380],
    ],
  },
  {
    id: 'dune',
    name: 'Dune Sweepers',
    blurb: 'Fast open sweepers around the dunes. Flat out, but the kink bites.',
    width: 104,
    laps: 3,
    points: [
      [0, -560], [520, -520], [820, -260], [700, 120], [840, 420],
      [420, 560], [-80, 470], [-420, 600], [-780, 420], [-720, 40],
      [-820, -300], [-420, -520],
    ],
  },
];

const SAMPLES_PER_SEGMENT = 48;
const SECTORS = 8;

/** Sample a closed Catmull-Rom spline through `points` into a dense centreline. */
export function buildCentreline(points) {
  const n = points.length;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      const t = s / SAMPLES_PER_SEGMENT;
      const t2 = t * t;
      const t3 = t2 * t;
      pts.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  return pts;
}

/** Build everything the game needs from a track definition. */
export function buildTrack(def) {
  const line = buildCentreline(def.points);
  const count = line.length;
  const dist = new Float32Array(count + 1); // cumulative distance at each sample
  for (let i = 0; i < count; i++) {
    const a = line[i];
    const b = line[(i + 1) % count];
    dist[i + 1] = dist[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const length = dist[count];
  // Unit tangent at each sample, for the racing line and car headings.
  const tangent = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const a = line[(i - 1 + count) % count];
    const b = line[(i + 1) % count];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const m = Math.hypot(dx, dy) || 1;
    tangent[i * 2] = dx / m;
    tangent[i * 2 + 1] = dy / m;
  }
  // Curvature ahead: how sharply the road bends, used by the AI's braking.
  const curvature = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = Math.atan2(tangent[((i + 6) % count) * 2 + 1], tangent[((i + 6) % count) * 2]);
    const b = Math.atan2(tangent[((i - 6 + count) % count) * 2 + 1], tangent[((i - 6 + count) % count) * 2]);
    let d = a - b;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    curvature[i] = Math.abs(d);
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of line) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return {
    ...def,
    line, count, dist, length, tangent, curvature,
    bounds: { minX: minX - 160, minY: minY - 160, maxX: maxX + 160, maxY: maxY + 160 },
  };
}

/** Nearest centreline sample to (x, y); `hint` starts the search near last time. */
export function nearestSample(track, x, y, hint = 0) {
  const { line, count } = track;
  let best = hint;
  let bestD = Infinity;
  // Search a window around the hint first (cars move a little per tick),
  // then fall back to a full scan if nothing close was found.
  for (let k = -40; k <= 40; k++) {
    const i = (((hint + k) % count) + count) % count;
    const dx = line[i][0] - x;
    const dy = line[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  if (bestD > 120 * 120) {
    for (let i = 0; i < count; i++) {
      const dx = line[i][0] - x;
      const dy = line[i][1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

/** Distance along the lap (0..length) for a sample index. */
export function sampleDistance(track, index) {
  return track.dist[((index % track.count) + track.count) % track.count];
}

/** Which of the 8 sectors a sample index falls in — lap validation uses these. */
export function sectorOf(track, index) {
  return Math.floor((index / track.count) * SECTORS) % SECTORS;
}

/** Racing-line point a little ahead of a sample, pulled to the inside of the bend. */
export function racingLinePoint(track, index, ahead, pull = 0.32) {
  const i = (((index + ahead) % track.count) + track.count) % track.count;
  const [x, y] = track.line[i];
  const tx = track.tangent[i * 2];
  const ty = track.tangent[i * 2 + 1];
  // Inside of the bend: look at how the tangent turns a little further on.
  const j = (i + 14) % track.count;
  const jx = track.tangent[j * 2];
  const jy = track.tangent[j * 2 + 1];
  const turn = tx * jy - ty * jx; // >0 turning left
  const nx = -ty;
  const ny = tx;
  const off = (turn >= 0 ? 1 : -1) * pull * track.width * 0.42;
  return [x + nx * off, y + ny * off];
}

/** Start/finish pose: sample 0, cars staggered on the grid behind the line. */
export function gridPose(track, slot) {
  const [x, y] = track.line[0];
  const tx = track.tangent[0];
  const ty = track.tangent[1];
  const nx = -ty;
  const ny = tx;
  const row = Math.floor(slot / 2);
  const side = slot % 2 === 0 ? -1 : 1;
  return {
    x: x - tx * (26 + row * 46) + nx * side * track.width * 0.22,
    y: y - ty * (26 + row * 46) + ny * side * track.width * 0.22,
    angle: Math.atan2(ty, tx),
  };
}
