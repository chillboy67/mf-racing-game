// render.js — everything the player sees, drawn on one 2D canvas.
// The camera follows the player's car (north-up, so the track's shape stays
// readable at a glance), the HUD lives in the DOM, and the world is painted
// in layers: grass, asphalt, curbs, finish line, skid marks, cars, effects.

const VIEW_W = 1280;
const VIEW_H = 800;

// Deterministic decoration: seeded so the track looks the same every run.
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let decor = null; // per-track trees, rocks and grass patches

  function buildDecor(track) {
    const rand = mulberry32(track.id.length * 7919 + track.points.length * 131);
    const items = [];
    const { minX, minY, maxX, maxY } = track.bounds;
    for (let i = 0; i < 260; i++) {
      const x = minX + rand() * (maxX - minX);
      const y = minY + rand() * (maxY - minY);
      // Keep decoration off the road.
      let onRoad = false;
      for (let s = 0; s < track.count; s += 6) {
        const dx = track.line[s][0] - x;
        const dy = track.line[s][1] - y;
        if (dx * dx + dy * dy < (track.width / 2 + 34) ** 2) { onRoad = true; break; }
      }
      if (onRoad) continue;
      const r = rand();
      items.push({
        x, y,
        kind: r < 0.55 ? 'tree' : r < 0.75 ? 'bush' : r < 0.9 ? 'rock' : 'flowers',
        s: 0.7 + rand() * 0.9,
        hue: rand(),
      });
    }
    decor = items;
  }

  function drawTrack(ctx, track, cam) {
    const { line, count, width } = track;
    // Grass base with a subtle mow pattern (screen space: the whole view).
    ctx.fillStyle = '#3d7a35';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    const stripe = 90;
    const off = ((-cam.y % (stripe * 2)) + stripe * 2) % (stripe * 2);
    for (let y = -stripe + off; y < VIEW_H + stripe; y += stripe * 2) {
      ctx.fillRect(0, y, VIEW_W, stripe);
    }
    // Decoration under the road.
    if (decor) {
      for (const d of decor) {
        const sx = d.x - cam.x;
        const sy = d.y - cam.y;
        if (sx < -60 || sx > VIEW_W + 60 || sy < -60 || sy > VIEW_H + 60) continue;
        if (d.kind === 'tree') {
          ctx.fillStyle = '#1d4d1a';
          ctx.beginPath(); ctx.arc(sx, sy, 15 * d.s, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = d.hue > 0.5 ? '#2f7d29' : '#2a6b24';
          ctx.beginPath(); ctx.arc(sx - 3, sy - 3, 11 * d.s, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#5a3a1e';
          ctx.fillRect(sx - 2, sy + 6, 4, 8);
        } else if (d.kind === 'bush') {
          ctx.fillStyle = '#2a6b24';
          ctx.beginPath(); ctx.arc(sx, sy, 8 * d.s, 0, Math.PI * 2); ctx.fill();
        } else if (d.kind === 'rock') {
          ctx.fillStyle = '#8d9299';
          ctx.beginPath(); ctx.arc(sx, sy, 6 * d.s, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = d.hue > 0.5 ? '#e86a92' : '#f2c94c';
          for (let k = 0; k < 4; k++) {
            ctx.fillRect(sx + Math.cos(k * 1.7) * 5, sy + Math.sin(k * 1.7) * 5, 3, 3);
          }
        }
      }
    }
    // Asphalt: wide dark stroke, then a lighter inner stroke.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(line[0][0] - cam.x, line[0][1] - cam.y);
    for (let i = 1; i <= count; i++) {
      const p = line[i % count];
      ctx.lineTo(p[0] - cam.x, p[1] - cam.y);
    }
    ctx.closePath();
    ctx.strokeStyle = '#2e2f33';
    ctx.lineWidth = width + 14;
    ctx.stroke();
    ctx.strokeStyle = '#3a3b40';
    ctx.lineWidth = width;
    ctx.stroke();
    // Centre dashes.
    ctx.setLineDash([26, 34]);
    ctx.strokeStyle = 'rgba(240,240,230,0.55)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.setLineDash([]);
    // Edge lines.
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= count; i++) {
      const p = line[i % count];
      const tx = track.tangent[(i % count) * 2];
      const ty = track.tangent[(i % count) * 2 + 1];
      const x = p[0] + -ty * (width / 2 - 3) - cam.x;
      const y = p[1] + tx * (width / 2 - 3) - cam.y;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    // Red/white curbs on the corners: where the road bends, paint the edge.
    for (let i = 0; i < count; i += 2) {
      if (track.curvature[i] < 0.22) continue;
      const p = line[i];
      const tx = track.tangent[i * 2];
      const ty = track.tangent[i * 2 + 1];
      const turn = track.tangent[((i + 14) % count) * 2] * ty - track.tangent[((i + 14) % count) * 2 + 1] * tx;
      const side = turn >= 0 ? -1 : 1;
      const cx = p[0] + -ty * side * (width / 2 + 2) - cam.x;
      const cy = p[1] + tx * side * (width / 2 + 2) - cam.y;
      ctx.fillStyle = (Math.floor(i / 2) % 2 === 0) ? '#d33' : '#f2f2f2';
      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    drawFinishLine(ctx, track, cam);
  }

  function drawFinishLine(ctx, track, cam) {
    // Checkered line across the road at sample 0, plus a gantry banner.
    const [x, y] = track.line[0];
    const tx = track.tangent[0];
    const ty = track.tangent[1];
    const nx = -ty;
    const ny = tx;
    const w = track.width;
    const cell = w / 8;
    for (let k = 0; k < 8; k++) {
      for (let r = 0; r < 2; r++) {
        ctx.fillStyle = (k + r) % 2 === 0 ? '#111' : '#f5f5f5';
        const px = x + nx * (-w / 2 + k * cell) + tx * r * 7 - cam.x;
        const py = y + ny * (-w / 2 + k * cell) + ty * r * 7 - cam.y;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.atan2(ty, tx));
        ctx.fillRect(0, 0, 7, cell + 1);
        ctx.restore();
      }
    }
    // Gantry posts + banner so the line reads from a distance.
    ctx.fillStyle = '#222';
    ctx.fillRect(x + nx * (-w / 2 - 8) - cam.x - 3, y + ny * (-w / 2 - 8) - cam.y - 26, 6, 30);
    ctx.fillRect(x + nx * (w / 2 + 8) - cam.x - 3, y + ny * (w / 2 + 8) - cam.y - 26, 6, 30);
    ctx.save();
    ctx.translate(x - cam.x, y - cam.y);
    ctx.rotate(Math.atan2(ty, tx));
    ctx.fillStyle = '#ffb340';
    ctx.fillRect(-w / 2 - 8, -34, w + 16, 16);
    ctx.fillStyle = '#231303';
    ctx.font = 'bold 11px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★ FINISH ★', 0, -26);
    ctx.restore();
  }

  function drawCar(ctx, car, cam, isPlayer) {
    const sx = car.x - cam.x;
    const sy = car.y - cam.y;
    if (sx < -80 || sx > VIEW_W + 80 || sy < -80 || sy > VIEW_H + 80) return;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(car.angle);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(2, 4, 24, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    // Body: silhouette differs by shape — GT coupe, open-wheeler, tourer.
    ctx.fillStyle = car.dark;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.5;
    if (car.shape === 'openwheel') {
      // Long nose, exposed wheels, big rear wing.
      ctx.fillRect(-26, -5, 52, 10);
      ctx.fillStyle = '#151515';
      ctx.fillRect(-24, -13, 9, 6); ctx.fillRect(-24, 7, 9, 6);
      ctx.fillRect(14, -13, 9, 6); ctx.fillRect(14, 7, 9, 6);
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.moveTo(26, -4); ctx.lineTo(10, -4); ctx.lineTo(10, 4); ctx.lineTo(26, 4); ctx.closePath();
      ctx.fill();
      ctx.fillRect(-27, -11, 4, 22); // rear wing
    } else if (car.shape === 'tourer') {
      ctx.beginPath();
      ctx.roundRect(-25, -11, 50, 22, 6);
      ctx.fill();
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.roundRect(-23, -9, 46, 18, 5);
      ctx.fill();
      ctx.fillStyle = '#151515';
      ctx.fillRect(-22, -12, 8, 4); ctx.fillRect(-22, 8, 8, 4);
      ctx.fillRect(13, -12, 8, 4); ctx.fillRect(13, 8, 8, 4);
      ctx.fillStyle = car.color;
      ctx.fillRect(-27, -12, 4, 24); // roof rails / spoiler lip
    } else {
      // GT coupe: sleek nose, cabin, rear spoiler.
      ctx.beginPath();
      ctx.moveTo(27, 0);
      ctx.lineTo(18, -9); ctx.lineTo(-8, -11); ctx.lineTo(-22, -8);
      ctx.lineTo(-25, 0); ctx.lineTo(-22, 8); ctx.lineTo(-8, 11);
      ctx.lineTo(18, 9); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.moveTo(25, 0);
      ctx.lineTo(17, -7); ctx.lineTo(-8, -9); ctx.lineTo(-20, -6);
      ctx.lineTo(-23, 0); ctx.lineTo(-20, 6); ctx.lineTo(-8, 9);
      ctx.lineTo(17, 7); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1b2a3a'; // cabin glass
      ctx.beginPath();
      ctx.roundRect(-6, -6, 14, 12, 3);
      ctx.fill();
      ctx.fillStyle = car.dark;
      ctx.fillRect(-26, -10, 5, 20); // rear spoiler
    }
    // Number roundel on the roof.
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(2, 0, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 9px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.number), 2, 0.5);
    ctx.restore();
    // Player marker: a small chevron above the car.
    if (isPlayer) {
      ctx.fillStyle = '#ffd94d';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 30);
      ctx.lineTo(sx - 7, sy - 40);
      ctx.lineTo(sx + 7, sy - 40);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawSkids(ctx, skids, cam) {
    ctx.strokeStyle = 'rgba(20,20,20,0.4)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const s of skids) {
      ctx.globalAlpha = Math.max(0, s.life);
      ctx.beginPath();
      ctx.moveTo(s.x1 - cam.x, s.y1 - cam.y);
      ctx.lineTo(s.x2 - cam.x, s.y2 - cam.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawParticles(ctx, particles, cam) {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x - cam.x, p.y - cam.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawSpeedLines(ctx, car) {
    // Streaks at the screen edge when flat out — speed you can see.
    const s = Math.abs(car.speed);
    if (s < 330) return;
    const n = Math.min(10, Math.floor((s - 330) / 14));
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + car.angle;
      const r0 = 300 + ((i * 67) % 120);
      const x0 = VIEW_W / 2 + Math.cos(a) * r0;
      const y0 = VIEW_H / 2 + Math.sin(a) * r0;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + Math.cos(a) * 46, y0 + Math.sin(a) * 46);
      ctx.stroke();
    }
  }

  function drawMinimap(ctx, track, cars, player) {
    const w = 190;
    const h = 130;
    const x0 = VIEW_W - w - 16;
    const y0 = VIEW_H - h - 16;
    const bw = track.bounds.maxX - track.bounds.minX;
    const bh = track.bounds.maxY - track.bounds.minY;
    const scale = Math.min(w / bw, h / bh);
    const ox = x0 + (w - bw * scale) / 2;
    const oy = y0 + (h - bh * scale) / 2;
    const px = (x) => ox + (x - track.bounds.minX) * scale;
    const py = (y) => oy + (y - track.bounds.minY) * scale;
    ctx.fillStyle = 'rgba(8,10,14,0.72)';
    ctx.beginPath();
    ctx.roundRect(x0, y0, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(px(track.line[0][0]), py(track.line[0][1]));
    for (let i = 1; i <= track.count; i++) {
      ctx.lineTo(px(track.line[i % track.count][0]), py(track.line[i % track.count][1]));
    }
    ctx.closePath();
    ctx.strokeStyle = '#9aa7b4';
    ctx.lineWidth = 5;
    ctx.stroke();
    for (const car of cars) {
      ctx.fillStyle = car === player ? '#ffd94d' : car.color;
      ctx.beginPath();
      ctx.arc(px(car.x), py(car.y), car === player ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = '#c8d0da';
    ctx.font = 'bold 10px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(track.name.toUpperCase(), x0 + 8, y0 + 14);
  }

  return {
    buildDecor,
    render(state) {
      const { track, cars, player, skids, particles, cam } = state;
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);
      drawTrack(ctx, track, cam);
      drawSkids(ctx, skids, cam);
      drawParticles(ctx, particles, cam);
      // Cars furthest back first so the leader overlaps cleanly.
      const ordered = [...cars].sort((a, b) => a.y - b.y);
      for (const car of ordered) drawCar(ctx, car, cam, car === player);
      drawSpeedLines(ctx, player);
      if (state.showMinimap) drawMinimap(ctx, track, cars, player);
    },
  };
}
