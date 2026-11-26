import {
  FIELD, FEET_PER_METRE, KNOTS_PER_METRE_SECOND, PLANE, TAU,
  angleDelta, clamp, headingDegrees, lerp,
} from './config.js';
import { drawPopups } from './popups.js';
import {
  coastX, riverX, riverWidth, roadX, terrainChunk, wavePosition, obstaclePosition,
} from './world.js';

const INK = '#0a1c28';
const WHITE = '#f1f6ed';
const SOFT = '#a6c2c7';
const MINT = '#83f1d0';
const AMBER = '#ffb474';
const MONO = '"IBM Plex Mono", "DejaVu Sans Mono", monospace';
const SANS = '"Inter", "DejaVu Sans", sans-serif';

function polygon(ctx, points, fill, stroke, width = 1) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function line(ctx, points, color, width = 1) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function circle(ctx, x, y, radius, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function text(ctx, value, x, y, size, {
  color = WHITE, weight = 600, face = SANS, align = 'left', tracking = 0, italic = false,
} = {}) {
  ctx.font = (italic ? 'italic ' : '') + weight + ' ' + size + 'px ' + face;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = tracking + 'px';
  ctx.fillText(String(value), x, y);
  ctx.letterSpacing = '0px';
}

function label(ctx, value, x, y, color = SOFT, align = 'left', size = 11) {
  text(ctx, value, x, y, size, { face: MONO, tracking: 1.7, color, align, weight: 600 });
}

function gradient(ctx, x0, y0, x1, y1, stops) {
  const fill = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) fill.addColorStop(offset, color);
  return fill;
}

function chamfer(ctx, x, y, w, h, cut, fill, stroke) {
  polygon(ctx, [[x, y], [x + w - cut, y], [x + w, y + cut], [x + w, y + h],
    [x + cut, y + h], [x, y + h - cut]], fill, stroke);
}

function makeCamera(width, height, plane, title) {
  const heading = plane.heading;
  const back = title ? 95 : 114;
  const side = title ? -43 : 0;
  const x = plane.x - Math.sin(heading) * back + Math.cos(heading) * side;
  const z = plane.z - Math.cos(heading) * back - Math.sin(heading) * side;
  const alt = plane.y + (title ? 29 : 35);
  const yaw = heading + (title ? 0.016 : 0);
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const horizon = height * (title ? 0.363 : 0.346) + plane.pitch * 28;
  const focal = height * (title ? 0.91 : 1.14);
  const centre = width * 0.5;

  function local(wx, wz) {
    const dx = wx - x;
    const dz = wz - z;
    return { u: dx * cos - dz * sin, d: dz * cos + dx * sin };
  }
  function project(wx, wy, wz) {
    const { u, d } = local(wx, wz);
    if (d < FIELD.near) return null;
    const s = focal / d;
    return { x: centre + u * s, y: horizon + (alt - wy) * s, d, s };
  }
  return {
    x, z, alt, sin, cos, yaw, centre, horizon, focal, local, project,
    roll: title ? 0.024 - plane.bank * 0.12 : -plane.bank * 0.22,
    width, height,
  };
}

function visible(camera, x, z, radius = 0, far = FIELD.far) {
  const { u, d } = camera.local(x, z);
  return d > FIELD.near - radius && d < far + radius
    && Math.abs(u) < Math.max(0, d) * (camera.centre + 170) / camera.focal + radius * 1.65;
}

function drawAurora(ctx, w, horizon, time, yaw) {
  const drift = Math.sin(time * 0.13) * 22 - Math.sin(yaw) * 63;
  for (let i = 0; i < 3; i++) {
    const y = horizon * (0.31 + i * 0.077);
    const fill = gradient(ctx, 0, y - 62, w, y + 33, [
      [0, 'rgba(56,178,196,0)'], [0.27, 'rgba(87,240,210,.13)'],
      [0.54, 'rgba(135,243,182,.26)'], [0.78, 'rgba(109,205,195,.15)'], [1, 'rgba(69,162,197,0)'],
    ]);
    ctx.beginPath();
    ctx.moveTo(-140 + drift, y + 43);
    ctx.bezierCurveTo(w * 0.19, y + 91, w * 0.32 + drift, y - 38, w * 0.59 + drift, y - 12);
    ctx.bezierCurveTo(w * 0.83 + drift, y + 16, w * 0.83, y + 58, w + 150, y - 3);
    ctx.bezierCurveTo(w * 0.88, y + 56, w * 0.77 + drift, y - 3, w * 0.58 + drift, y - 27);
    ctx.bezierCurveTo(w * 0.32 + drift, y - 65, w * 0.18, y + 62, -140 + drift, y + 43);
    ctx.fillStyle = fill;
    ctx.fill();
  }
}

function drawPeaks(ctx, world, camera) {
  const { centre, horizon, focal, yaw } = camera;
  const bases = ['#5b8595', '#628e96', '#759c9b'];
  const shade = ['#416578', '#517b87', '#648d91'];
  const lit = ['#acc5c2', '#a7c1b7', '#a9c5b8'];
  for (let layer = 0; layer < world.mountains.length; layer++) {
    const baseline = horizon + 5 + layer * 2;
    for (const peak of world.mountains[layer]) {
      const bearing = angleDelta(peak.bearing, yaw);
      if (Math.abs(bearing) > 1.61) continue;
      const x = centre + Math.tan(bearing * 0.92) * focal;
      const w = peak.width * focal * (1 + Math.abs(bearing) * 0.42);
      if (x + w < -95 || x - w > camera.width + 95) continue;
      const y = baseline - horizon * peak.height;
      const h = baseline - y;
      const crest = x + w * peak.peak;
      const leftRidge = [x - w * 0.53, y + h * (0.50 + peak.rag)];
      const rightRidge = [x + w * 0.63, y + h * (0.57 - peak.rag)];
      polygon(ctx, [[x - w, baseline], leftRidge, [crest - w * 0.12, y + h * 0.19],
        [crest, y], [crest + w * 0.18, y + h * 0.22], rightRidge, [x + w, baseline]], bases[layer]);
      polygon(ctx, [[crest, y], [crest + w * 0.18, y + h * 0.22], rightRidge,
        [x + w, baseline], [crest + w * 0.21, baseline], [crest + w * 0.12, y + h * 0.52]], shade[layer]);
      if (layer === 0 || (layer === 1 && peak.height > 0.25 && peak.tone !== 1)) {
        polygon(ctx, [leftRidge, [crest - w * 0.12, y + h * 0.19], [crest, y],
          [crest + w * 0.18, y + h * 0.22], [x + w * 0.46, y + h * 0.48],
          [crest + w * 0.14, y + h * 0.38], [crest + w * 0.10, y + h * 0.53],
          [crest - w * 0.07, y + h * 0.32], [crest - w * 0.27, y + h * 0.50],
          [crest - w * 0.32, y + h * 0.43]], lit[layer]);
        polygon(ctx, [[crest, y], [crest + w * 0.18, y + h * 0.22], [x + w * 0.46, y + h * 0.48],
          [crest + w * 0.14, y + h * 0.38], [crest + w * 0.10, y + h * 0.53]], '#8babb0');
        line(ctx, [[crest - w * 0.09, y + h * 0.24], [crest - w * 0.30, y + h * 0.64],
          [crest - w * 0.53, baseline]], 'rgba(174,205,191,.23)', 1.3);
      }
    }
  }
}

function drawSky(ctx, world, camera, time) {
  const { width: w, horizon: hy, yaw } = camera;
  ctx.fillStyle = gradient(ctx, 0, -80, 0, hy + 15, [
    [0, '#142941'], [0.30, '#22526c'], [0.61, '#43858f'],
    [0.83, '#8db4ad'], [1, '#dfc9a2'],
  ]);
  ctx.fillRect(-220, -220, w + 440, hy + 245);
  drawAurora(ctx, w, hy, time, yaw);
  for (const star of world.sky) {
    const x = (star.x * w * 1.13 - yaw * 56 + w * 6) % (w * 1.13) - 30;
    circle(ctx, x, 25 + star.y * hy * 0.55, star.size, 'rgba(217,246,226,' + star.alpha * 0.57 + ')');
  }
  const sunX = w * 0.754 - Math.sin(yaw * 0.7) * w * 0.24;
  const sunY = hy * 0.65;
  const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, hy * 0.49);
  halo.addColorStop(0, 'rgba(255,218,159,.42)');
  halo.addColorStop(1, 'rgba(250,202,147,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - hy * 0.5, sunY - hy * 0.5, hy, hy);
  circle(ctx, sunX, sunY, 17, '#f5ddb0');
  for (let i = 0; i < 6; i++) {
    const x = ((i * w * 0.193 + 90 - yaw * 120 + w * 8) % (w * 1.22)) - w * 0.12;
    const y = hy * (0.61 + (i % 4) * 0.069);
    const span = w * (0.10 + (i % 3) * 0.052);
    ctx.beginPath();
    ctx.ellipse(x, y, span, 1.8 + i % 3, -0.021, 0, TAU);
    ctx.fillStyle = gradient(ctx, x - span, y, x + span, y, [
      [0, 'rgba(243,226,181,0)'], [0.42, 'rgba(248,232,191,.27)'], [1, 'rgba(243,226,181,0)'],
    ]);
    ctx.fill();
  }
  drawPeaks(ctx, world, camera);
}

// Clip ground faces in camera space before division by depth.
function groundPath(ctx, camera, points, fill, stroke, width = 1) {
  const vertices = points.map(([x, z]) => camera.local(x, z));
  let from = vertices.at(-1);
  let started = false;
  ctx.beginPath();
  for (const to of vertices) {
    if ((from.d >= FIELD.near) !== (to.d >= FIELD.near)) {
      const t = (FIELD.near - from.d) / (to.d - from.d);
      const x = camera.centre + lerp(from.u, to.u, t) * camera.focal / FIELD.near;
      const y = camera.horizon + camera.alt * camera.focal / FIELD.near;
      if (started) ctx.lineTo(x, y);
      else { ctx.moveTo(x, y); started = true; }
    }
    if (to.d >= FIELD.near) {
      const x = camera.centre + to.u * camera.focal / to.d;
      const y = camera.horizon + camera.alt * camera.focal / to.d;
      if (started) ctx.lineTo(x, y);
      else { ctx.moveTo(x, y); started = true; }
    }
    from = to;
  }
  if (!started) return;
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function groundLine(ctx, camera, a, b, colour, width) {
  const p = camera.project(a[0], 0, a[1]);
  const q = camera.project(b[0], 0, b[1]);
  if (p && q) line(ctx, [[p.x, p.y], [q.x, q.y]], colour, width);
}

function drawField(ctx, camera, patch) {
  if (!visible(camera, patch.x, patch.z, 188)) return;
  groundPath(ctx, camera, patch.points, patch.color, patch.color, 0.8);
  const depth = camera.local(patch.x, patch.z).d;
  if (!patch.rows || depth > 2750) return;
  const [a, b, c, d] = patch.points;
  const sideA = patch.across ? b : d;
  const sideB = patch.across ? d : b;
  for (let i = 1; i <= patch.rows; i++) {
    const t = i / (patch.rows + 1);
    const x0 = lerp(a[0], sideA[0], t);
    const z0 = lerp(a[1], sideA[1], t);
    const x1 = lerp(sideB[0], c[0], t);
    const z1 = lerp(sideB[1], c[1], t);
    groundLine(ctx, camera, [lerp(x0, x1, 0.05), lerp(z0, z1, 0.05)],
      [lerp(x0, x1, 0.95), lerp(z0, z1, 0.95)], 'rgba(19,43,34,.18)', depth < 1050 ? 1.3 : 0.8);
  }
  groundLine(ctx, camera, a, b, 'rgba(199,194,121,.29)', 1.35);
}

function drawBand(ctx, camera, nearZ, farZ, centerAt, halfWidth, fill, strip = 94) {
  for (let z = Math.floor(nearZ / strip) * strip; z < farZ; z += strip) {
    const a = centerAt(z);
    const b = centerAt(z + strip);
    const wa = typeof halfWidth === 'number' ? halfWidth : halfWidth(z);
    const wb = typeof halfWidth === 'number' ? halfWidth : halfWidth(z + strip);
    if (!visible(camera, (a + b) / 2, z + strip / 2, strip + Math.max(wa, wb))) continue;
    groundPath(ctx, camera, [[a - wa, z], [a + wa, z], [b + wb, z + strip], [b - wb, z + strip]],
      fill, fill, 0.8);
  }
}

function drawWaterDetail(ctx, world, camera, minX, maxX, minZ, maxZ) {
  for (let row = Math.floor(minZ / 146); row < Math.ceil(maxZ / 146); row++) {
    const z = row * 146;
    const colStart = Math.floor(Math.max(minX, coastX(world, z) - 80) / 142);
    for (let col = colStart; col < Math.ceil(maxX / 142); col++) {
      if (!visible(camera, col * 142 + 71, z + 70, 110, 2950)) continue;
      const wave = wavePosition(world, col, row);
      if (wave.x < coastX(world, wave.z) + 20) continue;
      groundLine(ctx, camera, [wave.x, wave.z], [wave.x + wave.width, wave.z + 12],
        'rgba(174,222,197,' + wave.alpha * 0.21 + ')', 1.15);
    }
  }
}

function drawRunway(ctx, camera) {
  const { x, south, north, width } = FIELD.runway;
  const rect = (x0, z0, x1, z1, color) =>
    groundPath(ctx, camera, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], color);
  rect(x - 66, south - 21, x + 66, north + 21, '#62795a');
  rect(x - width / 2 - 5, south - 6, x + width / 2 + 5, north + 6, '#929286');
  rect(x - width / 2, south, x + width / 2, north, '#414b50');
  for (const side of [-1, 1]) {
    const edge = x + (width / 2 - 5) * side;
    rect(edge - 0.7, south + 11, edge + 0.7, north - 11, '#e0d9b2');
    for (let z = south + 9; z < north; z += 35) {
      const p = camera.project(edge + side * 6.5, 1, z);
      if (p && p.y < camera.height + 30) circle(ctx, p.x, p.y, clamp(p.s * 0.45, 0.8, 3.1), '#b7f5d8');
    }
  }
  for (let z = south + 66; z < north - 53; z += 52) rect(x - 1.4, z, x + 1.4, z + 27, '#e4e5cb');
  for (let i = -3; i <= 3; i++) {
    if (!i) continue;
    rect(i * 6.4 - 1.65, south + 12, i * 6.4 + 1.65, south + 36, '#e8dfc1');
    rect(i * 6.4 - 1.65, north - 36, i * 6.4 + 1.65, north - 12, '#e8dfc1');
  }
  for (const z of [south + 47, north - 49]) {
    rect(x - 20, z, x - 10, z + 14, '#d8dec5');
    rect(x - 17, z + 3, x - 13, z + 11, '#414b50');
    rect(x + 10, z, x + 15, z + 14, '#d8dec5');
  }
  rect(x + 35, 158, x + 164, 181, '#6c7570');
  rect(x + 142, 142, x + 219, 218, '#727e72');
}

function drawGround(ctx, world, camera) {
  const { width: w, height: h, horizon: hy } = camera;
  const minX = camera.x - FIELD.far;
  const maxX = camera.x + FIELD.far;
  const minZ = camera.z - FIELD.far;
  const maxZ = camera.z + FIELD.far;
  const river = z => riverX(world, z);
  const coast = z => coastX(world, z);
  const road = z => roadX(world, z);
  const props = [];

  ctx.fillStyle = gradient(ctx, 0, hy, 0, h + 100, [
    [0, '#729f9c'], [0.18, '#417e83'], [0.52, '#2e646d'], [1, '#1d4759'],
  ]);
  ctx.fillRect(-220, hy + 4, w + 440, h - hy + 260);
  const cw = FIELD.cellX * FIELD.chunkCells;
  const ch = FIELD.cellZ * FIELD.chunkCells;
  for (let row = Math.floor(minZ / ch); row <= Math.floor(maxZ / ch); row++) {
    const rightEdge = Math.min(maxX, 1695);
    for (let col = Math.floor(minX / cw); col <= Math.floor(rightEdge / cw); col++) {
      if (!visible(camera, (col + 0.5) * cw, (row + 0.5) * ch, Math.hypot(cw, ch) * 0.57)) continue;
      const chunk = terrainChunk(world, col, row);
      for (const patch of chunk.fields) drawField(ctx, camera, patch);
      for (const prop of chunk.props) {
        if (visible(camera, prop.x, prop.z, 34, 3150)) props.push(prop);
      }
    }
  }

  drawBand(ctx, camera, minZ, maxZ, z => coast(z) + 9, 31, '#6baca2');
  drawBand(ctx, camera, minZ, maxZ, z => coast(z) + 8, 11, '#a8c7ad');
  drawBand(ctx, camera, minZ, maxZ, z => coast(z) - 11, 19, '#b8a76d');
  drawWaterDetail(ctx, world, camera, minX, maxX, minZ, maxZ);
  drawBand(ctx, camera, minZ, maxZ, river, z => riverWidth(z) / 2 + 7, '#a39b67');
  drawBand(ctx, camera, minZ, maxZ, river, z => riverWidth(z) / 2 + 2, '#6e9d89');
  drawBand(ctx, camera, minZ, maxZ, river, z => riverWidth(z) / 2 - 2, '#327478');
  drawBand(ctx, camera, minZ, maxZ, z => river(z) + riverWidth(z) * 0.27, 2.9, 'rgba(154,206,188,.30)');
  drawBand(ctx, camera, minZ, maxZ, road, 7, '#676b53');
  drawBand(ctx, camera, minZ, maxZ, road, 3.8, '#b5a978');
  for (const z of [-144, 228, 762, 1628, 2359, 3192, 4020]) {
    const a = river(z) - 300;
    const b = Math.min(coast(z) - 65, road(z) + 540);
    if (!visible(camera, (a + b) / 2, z, (b - a) / 2)) continue;
    groundPath(ctx, camera, [[a, z - 5], [a, z + 5], [b, z + 5], [b, z - 5]], '#b5a47b');
    const half = riverWidth(z) * 0.5 + 7;
    groundPath(ctx, camera, [[river(z) - half, z - 7], [river(z) - half, z + 7],
      [river(z) + half, z + 7], [river(z) + half, z - 7]], '#505d5e', '#c4bc91');
  }
  if (visible(camera, 0, 145, 385)) drawRunway(ctx, camera);

  ctx.fillStyle = gradient(ctx, 0, hy - 8, 0, hy + 141, [
    [0, 'rgba(180,211,189,.74)'], [0.28, 'rgba(164,202,183,.38)'], [1, 'rgba(160,203,183,0)'],
  ]);
  ctx.fillRect(-220, hy - 8, w + 440, 149);
  return props;
}

function drawPine(ctx, camera, p, tree) {
  if (p.y > camera.height + 120 || p.x < -80 || p.x > camera.width + 80) return;
  const h = tree.size * p.s;
  if (h < 1.6) return;
  const shade = tree.shade;
  const dark = shade < 0.5 ? '#23483d' : '#31574a';
  const light = shade < 0.5 ? '#3d6751' : '#527259';
  const { x, y } = p;
  if (h < 9) {
    polygon(ctx, [[x - h * 0.27, y], [x, y - h], [x + h * 0.27, y]], dark);
    return;
  }
  if (p.d < 1250) {
    groundPath(ctx, camera, [[tree.x - 3, tree.z - 1], [tree.x + 4, tree.z - 1],
      [tree.x - tree.size * 1.18, tree.z - tree.size * 0.62],
      [tree.x - tree.size * 1.6, tree.z - tree.size * 0.54]], 'rgba(29,52,38,.23)');
  }
  ctx.fillStyle = '#574f37';
  ctx.fillRect(x - h * 0.04, y - h * 0.27, h * 0.08, h * 0.27);
  for (let j = 2; j >= 0; j--) {
    const top = y - h + j * h * 0.21;
    const bottom = top + h * 0.44;
    const spread = h * (0.18 + j * 0.061);
    polygon(ctx, [[x - spread, bottom - h * 0.03], [x - h * 0.034, top],
      [x + spread, bottom], [x + h * 0.01, bottom + h * 0.045]], dark);
    polygon(ctx, [[x - h * 0.034, top], [x + spread, bottom], [x + h * 0.01, bottom + h * 0.045]], light);
  }
}

function projectFaces(ctx, camera, faces) {
  const projected = [];
  for (const { points, fill, stroke, depthBias = 0 } of faces) {
    const p = points.map(([x, y, z]) => camera.project(x, y, z));
    if (p.some(point => !point)) continue;
    const depth = p.reduce((sum, point) => sum + point.d, 0) / p.length + depthBias;
    projected.push({ points: p.map(point => [point.x, point.y]), depth, fill, stroke });
  }
  projected.sort((a, b) => b.depth - a.depth);
  for (const face of projected) polygon(ctx, face.points, face.fill, face.stroke, 0.8);
}

function drawFarm(ctx, camera, p, farm) {
  if (p.y > camera.height + 130 || p.x < -110 || p.x > camera.width + 110) return;
  const s = farm.size;
  const { x, z } = farm;
  groundPath(ctx, camera, [[x - s * 1.9, z - s * 0.82], [x + s * 0.9, z - s * 0.63],
    [x + s * 0.9, z + s * 0.55], [x - s * 1.3, z + s * 0.78]], 'rgba(42,53,40,.30)');
  const model = [
    [[-1, 0, -0.58], [-1, 0.53, -0.58], [-1, 0.81, 0], [-1, 0.53, 0.58], [-1, 0, 0.58]],
    [[1, 0, -0.58], [1, 0.53, -0.58], [1, 0.81, 0], [1, 0.53, 0.58], [1, 0, 0.58]],
    [[-1, 0, -0.58], [1, 0, -0.58], [1, 0.53, -0.58], [-1, 0.53, -0.58]],
    [[-1, 0, 0.58], [1, 0, 0.58], [1, 0.53, 0.58], [-1, 0.53, 0.58]],
    [[-1.12, 0.49, -0.69], [1.12, 0.49, -0.69], [1.12, 0.83, 0], [-1.12, 0.83, 0]],
    [[-1.12, 0.83, 0], [1.12, 0.83, 0], [1.12, 0.49, 0.69], [-1.12, 0.49, 0.69]],
  ];
  const red = farm.shade < 0.7;
  const colours = ['#a7a47e', '#e1ca99', '#c5b48a', '#b2aa89',
    red ? '#9f533c' : '#52717a', red ? '#be7853' : '#749294'];
  const worldPoint = ([a, b, c]) => [x + a * s, b * s, z + c * s];
  const faces = model.map((points, i) => ({ points: points.map(worldPoint), fill: colours[i] }));
  projectFaces(ctx, camera, faces);
  if (p.d > 1150) return;
  const near = camera.cos > 0 ? -1 : 1;
  for (const centre of [-0.63, 0, 0.63]) {
    const zSide = near * 0.583;
    const y = centre ? 0.21 : 0.015;
    const window = [[centre - 0.10, y, zSide], [centre + 0.10, y, zSide],
      [centre + 0.10, y + 0.19, zSide], [centre - 0.10, y + 0.19, zSide]];
    projectFaces(ctx, camera, [{ points: window.map(worldPoint), fill: centre ? '#4b6662' : '#6e6550' }]);
  }
}

function ringPath(ctx, points) {
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath();
}

function drawRing(ctx, camera, gate, active, time, plane) {
  const p = camera.project(gate.x, gate.y, gate.z);
  if (!p) return;
  const nominal = gate.radius * p.s;
  if (p.x + nominal * 1.8 < 0 || p.x - nominal * 1.8 > camera.width) return;
  const count = 64;
  const points = [];
  for (let i = 0; i < count; i++) {
    const t = i / count * TAU;
    const side = Math.cos(t) * gate.radius;
    const point = camera.project(gate.x + side * gate.cos, gate.y + Math.sin(t) * gate.radius, gate.z - side * gate.sin);
    if (!point) return;
    points.push(point);
  }
  const thick = clamp(nominal * 0.074, 1.25, 10);
  ringPath(ctx, points);
  if (active) {
    for (const [stretch, color] of [[4.1, 'rgba(85,255,193,.08)'],
      [2.9, 'rgba(94,255,202,.16)'], [1.6, 'rgba(62,210,174,.43)']]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = thick * stretch;
      ctx.stroke();
    }
  }
  ctx.strokeStyle = active ? '#b7ffdb' : 'rgba(177,225,199,.53)';
  ctx.lineWidth = active ? thick : thick * 0.53;
  ctx.stroke();
  if (!active || nominal < 15) return;

  for (let i = 0; i < count; i += 4) {
    const a = points[i];
    const b = points[(i + 1) % count];
    const c = points[(i + 2) % count];
    const phase = (i / count + time * 0.23) % 1;
    line(ctx, [[a.x, a.y], [b.x, b.y], [c.x, c.y]], phase < 0.32 ? '#fff2c4' : '#69d6bc', thick * 0.82);
  }
  for (let i = 0; i < count; i += 16) {
    const a = points[i];
    const bx = lerp(a.x, p.x, 0.105);
    const by = lerp(a.y, p.y, 0.105);
    line(ctx, [[a.x, a.y], [bx, by]], '#fff0c5', Math.max(1.5, thick * 0.49));
  }
  const top = points[16];
  if (top.y < 130 || top.y > camera.height - 25) return;
  const range = Math.round(Math.hypot(gate.x - plane.x, gate.z - plane.z));
  const title = 'GATE ' + String(gate.index + 1).padStart(2, '0') + '  /  ' + range + ' M';
  const badgeWidth = 143 + (range >= 1000 ? 8 : 0);
  chamfer(ctx, top.x - badgeWidth / 2, top.y - 47, badgeWidth, 25, 5, 'rgba(8,30,37,.92)', 'rgba(166,247,205,.51)');
  label(ctx, title, top.x, top.y - 30, MINT, 'center', 10);
  line(ctx, [[top.x, top.y - 22], [top.x, top.y - 11]], '#9ae7cb');
}

function starPath(ctx, points, radius, phase) {
  const shape = [];
  for (let i = 0; i < points * 2; i++) {
    const angle = i / (points * 2) * TAU + phase - Math.PI / 2;
    const r = i % 2 ? radius * 0.46 : radius;
    shape.push([Math.cos(angle) * r, Math.sin(angle) * r]);
  }
  return shape;
}

function drawStar(ctx, p, star, time) {
  const size = clamp(p.s * 8.2, 2, 43);
  ctx.save();
  ctx.translate(p.x, p.y + Math.sin(star.id + time * 3) * size * 0.12);
  const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, size * 2.25);
  glow.addColorStop(0, 'rgba(255,187,65,.64)');
  glow.addColorStop(1, 'rgba(255,170,49,0)');
  circle(ctx, 0, 0, size * 2.25, glow);
  const spin = Math.sin(time * 2.4 + star.id) * 0.28;
  const shape = starPath(ctx, 5, size, spin);
  polygon(ctx, shape, '#ffbd59', '#ffdfa0', Math.max(0.7, size * 0.072));
  for (let i = 0; i < shape.length; i += 2) {
    polygon(ctx, [[0, 0], shape[i], shape[(i + 1) % shape.length]], i < 6 ? '#ffe69a' : '#e99445');
  }
  if (size > 9) {
    for (let i = 0; i < 3; i++) {
      const t = time * 1.2 + star.id * 2 + i * TAU / 3;
      circle(ctx, Math.cos(t) * size * 1.57, Math.sin(t) * size * 1.39,
        Math.max(1, size * 0.056), '#ffe3a0');
    }
  }
  ctx.restore();
}

function drawBalloon(ctx, p, obstacle, time) {
  const s = p.s;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(s, s);
  ctx.rotate(Math.sin(obstacle.phase + time * 0.7) * 0.067);
  const panels = [
    ['#8d594c', '#ec986c', '#f9c887'],
    ['#3e7281', '#63bdb6', '#aee4ce'],
    ['#826879', '#e29b88', '#f5c194'],
  ][obstacle.variant];
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.bezierCurveTo(25, -30, 32, -10, 25, 4);
  ctx.bezierCurveTo(21, 15, 12, 19, 7, 26);
  ctx.lineTo(-7, 26);
  ctx.bezierCurveTo(-12, 19, -21, 15, -25, 4);
  ctx.bezierCurveTo(-32, -10, -25, -30, 0, -30);
  ctx.fillStyle = gradient(ctx, -29, -15, 27, 10, [[0, panels[0]], [0.64, panels[1]], [1, panels[2]]]);
  ctx.fill();
  for (const direction of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, -30);
    ctx.bezierCurveTo(direction * 16, -27, direction * 21, -6, direction * 18, 6);
    ctx.bezierCurveTo(direction * 13, 17, direction * 11, 19, direction * 5, 26);
    ctx.strokeStyle = 'rgba(76,53,62,.32)';
    ctx.lineWidth = 0.66;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-1, -29);
  ctx.bezierCurveTo(10, -26, 13, 1, 6, 14);
  ctx.lineTo(3, 25);
  ctx.lineTo(-3, 25);
  ctx.bezierCurveTo(-8, 10, -10, -17, -1, -29);
  ctx.fillStyle = 'rgba(255,239,194,.57)';
  ctx.fill();
  line(ctx, [[-6, 25], [-5, 35], [6, 35], [7, 24]], '#544c41', 0.82);
  polygon(ctx, [[-7, 34], [7, 34], [5.5, 41], [-5, 41]], '#85583b', '#ddb382', 0.6);
  ctx.restore();
}

function drawStorm(ctx, p, obstacle, time) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(p.s, p.s);
  const glow = ctx.createRadialGradient(0, -52, 5, 0, -52, 102);
  glow.addColorStop(0, 'rgba(194,142,174,.29)');
  glow.addColorStop(1, 'rgba(185,127,162,0)');
  circle(ctx, 0, -52, 102, glow);
  for (let i = 0; i < 11; i++) {
    const y = 123 - i * 23;
    const phase = time * 2 + obstacle.phase + i * 0.45;
    const x = Math.sin(phase * 0.65) * (i * 0.73 + 3);
    const width = 10 + i * 3.35;
    const fill = gradient(ctx, x - width, y + 9, x + width, y - 14, [
      [0, i < 4 ? '#414b61' : '#4c5269'], [0.56, '#74768c'], [1, i < 7 ? '#919bac' : '#b4a1ad'],
    ]);
    polygon(ctx, [[x - width, y + 1], [x - width * 0.67, y - 15], [x + width * 0.11, y - 23],
      [x + width * 0.69, y - 15], [x + width, y - 3], [x + width * 0.79, y + 9],
      [x + width * 0.13, y + 19], [x - width * 0.58, y + 13]], fill);
    line(ctx, [[x - width * 0.94, y + 4], [x - width * 0.30, y + 12],
      [x + width * 0.34, y + 10], [x + width * 0.88, y + 2]], 'rgba(196,189,210,.29)', 1.1);
    if (i > 2) {
      const tail = x + Math.cos(phase) * width * 0.72;
      polygon(ctx, [[x - width * 0.46, y - 8], [tail, y - 11],
        [tail + width * 0.55, y - 18], [tail + width * 0.28, y - 9], [x - width * 0.25, y - 4]],
      'rgba(214,193,209,.15)');
    }
  }
  const spark = [[-14, -86], [4, -58], [-5, -59], [14, -37], [7, -35], [17, -5]];
  const flicker = 0.46 + Math.max(0, Math.sin(time * 7 + obstacle.phase * 8)) * 0.54;
  ctx.globalAlpha = flicker;
  line(ctx, spark, 'rgba(255,140,156,.42)', 5.7);
  line(ctx, spark, '#ffe0b6', 1.9);
  line(ctx, [[4, -57], [15, -63], [24, -54]], 'rgba(255,210,194,.68)', 0.9);
  ctx.restore();
}

function drawBird(ctx, p, bird, time) {
  const s = p.s;
  const beat = Math.sin(time * 11 + bird.phase) * 2.2;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(s, s);
  polygon(ctx, [[-5.8, beat - 1.5], [-3.2, beat * 0.49 - 1.6], [-0.55, 0],
    [0, -1.1], [0.55, 0], [3.2, beat * 0.49 - 1.6], [5.8, beat - 1.5],
    [2.9, beat * 0.45 + 0.24], [0, 1.6], [-2.9, beat * 0.45 + 0.24]], '#263d4c');
  ctx.restore();
}

function aircraftMesh() {
  const model = [];
  function face(points, fill, stroke, depthBias) { model.push({ points, fill, stroke, depthBias }); }
  for (const side of [-1, 1]) {
    const wing = (points, fill, edge, depthBias) => face(points.map(([x, y, z]) => [x * side, y, z]), fill, edge, depthBias);
    wing([[2, -1.6, 7], [11, -1.2, 8], [24, -0.1, 3], [27, -0.3, 1], [26.4, -1, -5],
      [16, -1.3, -8], [3, -1.5, -11]], '#285d66', '#224b54', 3.5);
    wing([[2, -0.45, 7], [11, -0.15, 8.7], [20, 0.19, 5], [20, -0.03, -6.5],
      [9, -0.45, -9.2], [2, -0.51, -10.6]], side < 0 ? '#4eb1a3' : '#65ccba', '#407b77');
    wing([[2, -0.44, 6.8], [11, -0.12, 8.8], [20, 0.21, 5], [20, 0.27, 2.5], [10, 0.01, 5.35]],
      side < 0 ? '#95d9bf' : '#b8e9cf');
    wing([[20, 0.19, 5], [21.1, 0.26, 4.6], [21.1, 0.02, -6.2], [20, -0.03, -6.5]], '#f3efcb');
    wing([[21.1, 0.26, 4.6], [25.9, 0.44, 2.7], [27, 0.3, 0.65], [26.4, 0.04, -4.9],
      [21.1, 0.02, -6.2]], side < 0 ? '#e98a61' : '#ffac72', '#cc775b');
    wing([[6.2, -0.41, -8.14], [18.7, 0.01, -5.05], [18.7, 0.04, -5.86], [6.2, -0.37, -9.18]],
      side < 0 ? '#368883' : '#4d9e96');
    wing([[7.6, -0.26, -1.5], [11.35, -0.1, 0.6], [15.1, 0.04, -1.5], [15.1, 0.02, -2.7],
      [11.35, -0.15, -0.72], [7.6, -0.26, -2.7]], '#dbedc8');
    wing([[0.55, 0.43, -15], [5.3, 0.76, -15.5], [10, 0.87, -18.5],
      [9.2, 0.76, -21], [1, 0.43, -22]], side < 0 ? '#4ca297' : '#7ccab5', '#427b75');
    wing([[6.5, 0.77, -16.3], [10, 0.88, -18.5], [9.2, 0.77, -21], [6.5, 0.72, -21.3]], '#ed9a6c');
  }

  const sections = [[-22, 0.65, 0.85], [-13, 1.84, 1.32], [-4, 3.55, 2.17],
    [8, 3.95, 2.63], [16, 3.20, 2.25], [21, 1.85, 1.66]];
  const profile = [[-1, 0], [-0.64, -0.85], [0.64, -0.85], [1, 0], [0.65, 0.94], [-0.65, 0.94]];
  const panels = sections.map(([z, wide, high]) => profile.map(([x, y]) => [x * wide, y * high, z]));
  const shell = ['#47858a', '#244957', '#7ea7a1', '#e3e2bd', '#96cbba', '#62aeb0'];
  const nose = ['#bc6f56', '#a95c50', '#d47c57', '#eea172', '#ffc990', '#ee9c6b'];
  for (let j = 0; j < panels.length - 1; j++) {
    const a = panels[j];
    const b = panels[j + 1];
    for (let i = 0; i < a.length; i++) {
      const k = (i + 1) % a.length;
      face([a[i], a[k], b[k], b[i]], j === 4 ? nose[i] : shell[i]);
    }
  }
  face(panels.at(-1), '#dba47a');
  face([[-2.1, 2.4, -6.5], [-2.4, 4.8, 2], [2.4, 4.8, 2], [2.1, 2.4, -6.5]], '#234857', '#78b8ad');
  face([[-2.4, 4.8, 2], [-1.83, 2.8, 11.2], [1.83, 2.8, 11.2], [2.4, 4.8, 2]], '#375e72', '#6b9d9c');
  face([[-2.1, 2.4, -6.5], [-3.1, 1.76, 2.6], [-2.25, 2, 10], [-1.83, 2.8, 11.2],
    [-2.4, 4.8, 2]], '#345a6a', '#6b9d9c');
  face([[2.1, 2.4, -6.5], [3.1, 1.76, 2.6], [2.25, 2, 10], [1.83, 2.8, 11.2],
    [2.4, 4.8, 2]], '#547e87', '#8fbcb5');
  face([[-1.97, 4.72, 2.28], [-1.6, 2.94, 10.5], [-0.7, 2.94, 10.5], [-0.45, 4.72, 2.28]],
    '#78a2a7');
  face([[0, 0.5, -10.8], [-0.38, 7.8, -18], [-0.2, 7.6, -22], [-0.55, 0.85, -22.4]],
    '#db805c', '#884e47');
  face([[0, 0.5, -10.8], [0.38, 7.8, -18], [0.2, 7.6, -22], [0.55, 0.85, -22.4]],
    '#ffad74', '#ae6550');
  face([[-0.2, 6.3, -16.5], [-0.2, 5.05, -15.3], [-0.6, 4.96, -22.2], [-0.35, 6.12, -22.1]],
    '#f5e3ad');
  return model;
}

const AIRCRAFT = aircraftMesh();

function drawPlaneShadow(ctx, camera, plane) {
  const p = camera.project(plane.x - plane.y * 0.61, 0, plane.z - plane.y * 0.23);
  if (!p || p.y > camera.height + 30) return;
  ctx.save();
  ctx.translate(p.x, p.y);
  const r = clamp(p.s * 18, 5, 100);
  ctx.scale(1, 0.37);
  circle(ctx, 0, 0, r, 'rgba(16,39,39,.27)');
  ctx.restore();
}

function drawAircraft(ctx, camera, flight, time, title) {
  const { plane } = flight;
  const a = plane.bank * 0.69 + (title ? -0.115 : 0);
  const b = plane.pitch * 0.23;
  const s = Math.sin(plane.heading);
  const c = Math.cos(plane.heading);
  const sa = Math.sin(a);
  const ca = Math.cos(a);
  const sb = Math.sin(b);
  const cb = Math.cos(b);
  function vertex([x, y, z]) {
    const dx = ca * x + sa * y;
    const sideY = ca * y - sa * x;
    const dz = cb * z - sb * sideY;
    const dy = cb * sideY + sb * z;
    return [plane.x + dx * c + dz * s, plane.y + dy, plane.z + dz * c - dx * s];
  }
  const phase = plane.propeller + (title ? time * 33 : 0);
  const faces = [];
  for (let i = 0; i < 3; i++) {
    const t = phase + i * TAU / 3;
    const blade = [[0, 0, 22.9], [5.6 * Math.cos(t), 5.6 * Math.sin(t), 22.9],
      [5.45 * Math.cos(t + 0.22), 5.45 * Math.sin(t + 0.22), 22.9],
      [1.2 * Math.cos(t + 0.46), 1.2 * Math.sin(t + 0.46), 22.9]];
    faces.push({ points: blade, fill: 'rgba(225,241,217,.64)' });
  }
  faces.push({ points: [[-1.05, 0, 22.7], [0, -0.93, 22.7], [1.05, 0, 22.7], [0, 0.93, 22.7]], fill: '#f5d5a4' });
  const flashing = flight.invulnerable > 0 && Math.floor(flight.elapsed * 12) % 2;
  ctx.save();
  if (flashing) ctx.globalAlpha = 0.48;
  projectFaces(ctx, camera, [...AIRCRAFT, ...faces].map(face => ({ ...face, points: face.points.map(vertex) })));
  for (const side of [-1, 1]) {
    const p = camera.project(...vertex([26.8 * side, 0.24, -1.55]));
    if (!p) continue;
    const color = side < 0 ? '#ff7457' : '#b4fff0';
    circle(ctx, p.x, p.y, Math.max(2, p.s * 0.35), color);
    if (plane.throttle > 0.82) {
      const q = camera.project(...vertex([26.8 * side, 0.24, -43 - plane.throttle * 21]));
      if (q) line(ctx, [[p.x, p.y], [q.x, q.y]],
        gradient(ctx, p.x, p.y, q.x, q.y, [[0, color], [1, 'rgba(155,228,210,0)']]), 2.2);
    }
  }
  ctx.restore();
}

function drawWindStreaks(ctx, camera, flight) {
  const strength = clamp((flight.plane.throttle - 0.59) / 0.41, 0, 1);
  if (strength <= 0) return;
  const { width, height, centre, horizon } = camera;
  ctx.save();
  for (let i = 0; i < 16; i++) {
    const phase = (flight.distance / 110 + i * 0.618034) % 1;
    const angle = i * 2.399963;
    const dx = Math.cos(angle) * width * 0.67;
    const dy = Math.sin(angle) * height * 0.89;
    const from = lerp(0.43, 0.98, phase);
    const to = from + lerp(0.035, 0.125, phase);
    ctx.globalAlpha = strength * 0.22 * Math.sin(phase * Math.PI);
    line(ctx, [[centre + dx * from, horizon + dy * from],
      [centre + dx * to, horizon + dy * to]], '#dcfff1', 1.2);
  }
  ctx.restore();
}

function drawScene(ctx, world, flight, camera, time, title) {
  const { plane } = flight;
  const objects = [];
  ctx.save();
  ctx.translate(camera.centre, camera.horizon);
  ctx.rotate(camera.roll);
  ctx.translate(-camera.centre, -camera.horizon);
  drawSky(ctx, world, camera, time);
  const props = drawGround(ctx, world, camera);
  drawPlaneShadow(ctx, camera, plane);
  const add = (x, y, z, radius, kind, data) => {
    if (!visible(camera, x, z, radius, 3400)) return;
    const p = camera.project(x, y, z);
    if (p) objects.push({ p, kind, data });
  };
  for (const prop of props) add(prop.x, 0, prop.z, 35, prop.kind, prop);
  for (const obstacle of world.obstacles) {
    const p = obstaclePosition(obstacle, flight.elapsed);
    add(p.x, p.y, p.z, obstacle.radius, obstacle.kind, obstacle);
  }
  for (let i = 0; i < 5; i++) {
    const gate = world.rings[(flight.nextGate + i) % world.rings.length];
    add(gate.x, gate.y, gate.z, gate.radius, 'gate', gate);
  }
  for (const star of world.stars) {
    if (!flight.stars.has(star.id) && Math.hypot(star.x - plane.x, star.z - plane.z) < 1070) {
      add(star.x, star.y, star.z, star.radius, 'star', star);
    }
  }
  add(plane.x, plane.y, plane.z, 32, 'plane', plane);
  objects.sort((a, b) => b.p.d - a.p.d);
  for (const { p, kind, data } of objects) {
    switch (kind) {
      case 'pine': drawPine(ctx, camera, p, data); break;
      case 'farm': drawFarm(ctx, camera, p, data); break;
      case 'gate': drawRing(ctx, camera, data, data.index === flight.nextGate, time, plane); break;
      case 'star': drawStar(ctx, p, data, time); break;
      case 'balloon': drawBalloon(ctx, p, data, time); break;
      case 'storm': drawStorm(ctx, p, data, time); break;
      case 'birds': drawBird(ctx, p, data, time); break;
      case 'plane': drawAircraft(ctx, camera, flight, time, title); break;
    }
  }
  ctx.restore();
}

const whole = n => Math.floor(n).toLocaleString('en-US');
const two = n => String(n).padStart(2, '0');
const degreeText = heading => String(headingDegrees(heading)).padStart(3, '0') + '°';

function clockText(seconds) {
  const value = Math.ceil(seconds);
  return two(Math.floor(value / 60)) + ':' + two(value % 60);
}

function logo(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
  polygon(ctx, [[0, 17], [18, 0], [36, 17], [18, 33]], '#183745', '#365c66');
  polygon(ctx, [[5, 22], [17.8, 8], [30.4, 22], [23, 22], [17.8, 16], [12.5, 22]], MINT);
  polygon(ctx, [[15, 25], [18, 22], [21, 25], [18, 28]], AMBER);
  ctx.restore();
}

function keyCap(ctx, value, x, y, w, color = SOFT, shade = 'rgba(117,175,177,.075)') {
  chamfer(ctx, x, y, w, 25, 4, shade, 'rgba(169,211,206,.30)');
  text(ctx, value, x + w / 2, y + 17, 11, {
    face: MONO, tracking: 0.4, align: 'center', color, weight: 600,
  });
}

function drawButton(ctx, ui, action, x, y, w, title, key) {
  const h = 58;
  const hover = ui.button(action, x, y, w, h);
  const fill = gradient(ctx, x, y, x + w, y + h, [
    [0, hover ? '#ffcd93' : '#ffb674'], [1, hover ? '#ffa36c' : '#f18a60'],
  ]);
  chamfer(ctx, x, y + 4, w, h, 9, '#643d39');
  chamfer(ctx, x, y, w, h, 9, fill, '#f9c096');
  polygon(ctx, [[x + 23, y + 23], [x + 23, y + 35], [x + 33, y + 29]], INK);
  text(ctx, title, x + 47, y + 35, 15, { weight: 800, tracking: 1.05, color: '#19313a' });
  const keyWidth = key.length > 1 ? 60 : 28;
  chamfer(ctx, x + w - keyWidth - 15, y + 16, keyWidth, 25, 4, 'rgba(23,43,47,.09)', 'rgba(41,58,58,.34)');
  text(ctx, key, x + w - keyWidth / 2 - 15, y + 33, 11,
    { face: MONO, weight: 600, align: 'center', color: '#213a3f' });
}

function speaker(ctx, x, y, muted, color) {
  polygon(ctx, [[x, y + 5], [x + 4, y + 5], [x + 9, y + 1], [x + 9, y + 15],
    [x + 4, y + 11], [x, y + 11]], color);
  if (muted) {
    line(ctx, [[x + 12, y + 5], [x + 17, y + 11]], color, 1.3);
    line(ctx, [[x + 17, y + 5], [x + 12, y + 11]], color, 1.3);
  } else {
    line(ctx, [[x + 12, y + 4], [x + 15, y + 8], [x + 12, y + 12]], color, 1.3);
    line(ctx, [[x + 15, y + 1], [x + 19, y + 8], [x + 15, y + 15]], color, 1.3);
  }
}

function drawHeader(ctx, ui, world, flight, screen, muted) {
  const w = ui.width;
  ctx.fillStyle = gradient(ctx, 0, 0, 0, 72, [
    [0, 'rgba(5,20,32,.98)'], [1, 'rgba(10,29,40,.88)'],
  ]);
  ctx.fillRect(0, 0, w, 70);
  line(ctx, [[0, 70], [w, 70]], 'rgba(176,231,215,.22)');
  logo(ctx, 33, 18);
  text(ctx, 'AURORA RUN', 81, 33, 16, { weight: 800, tracking: 1.6 });
  label(ctx, 'RING RUNNER', 82, 51, SOFT, 'left', 9);

  const muteX = w - 165;
  const hover = ui.button('mute', muteX, 17, 130, 36);
  chamfer(ctx, muteX, 17, 130, 36, 6, hover ? '#284e58' : '#193543', '#38606a');
  speaker(ctx, muteX + 11, 26, muted, muted ? AMBER : MINT);
  label(ctx, muted ? 'MUTED' : 'SOUND', muteX + 38, 39, WHITE, 'left', 10);
  label(ctx, 'M', muteX + 109, 39, SOFT, 'center', 10);
  if (screen === 'play' || screen === 'paused') {
    const pauseX = muteX - 106;
    const down = ui.button('pause', pauseX, 17, 94, 36);
    chamfer(ctx, pauseX, 17, 94, 36, 6, down ? '#284e58' : '#193543', '#38606a');
    if (screen === 'paused') {
      polygon(ctx, [[pauseX + 12, 29], [pauseX + 12, 41], [pauseX + 21, 35]], MINT);
    } else {
      ctx.fillStyle = MINT;
      ctx.fillRect(pauseX + 12, 29, 2.7, 12);
      ctx.fillRect(pauseX + 17.5, 29, 2.7, 12);
    }
    label(ctx, screen === 'paused' ? 'PLAY' : 'PAUSE', pauseX + 29, 39, WHITE, 'left', 10);
    label(ctx, 'P', pauseX + 80, 39, SOFT, 'center', 10);
  }
  if (screen !== 'start') drawCompass(ctx, w / 2, world.rings[flight.nextGate], flight.plane);
}

function drawCompass(ctx, x, gate, plane) {
  const centre = plane.heading * 180 / Math.PI;
  const width = 226;
  const scale = 5.45;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - width, 4, width * 2, 59);
  ctx.clip();
  ctx.fillStyle = gradient(ctx, x - width, 0, x + width, 0, [
    [0, 'rgba(77,124,134,0)'], [0.18, 'rgba(111,171,174,.19)'],
    [0.5, 'rgba(100,158,164,.20)'], [0.82, 'rgba(111,171,174,.19)'], [1, 'rgba(77,124,134,0)'],
  ]);
  ctx.fillRect(x - width, 32, width * 2, 26);
  for (let angle = Math.floor((centre - 42) / 5) * 5; angle <= centre + 43; angle += 5) {
    const screenX = x + (angle - centre) * scale;
    const wrapped = (angle + 360) % 360;
    const major = wrapped % 15 === 0;
    const cardinal = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[wrapped];
    line(ctx, [[screenX, 53], [screenX, major ? 42 : 47]], major ? '#81a7ad' : '#4d747f');
    if (major) label(ctx, cardinal ?? two(wrapped), screenX, 38,
      cardinal ? '#e0eadc' : '#91acb0', 'center', cardinal ? 11 : 9);
  }
  const bearing = Math.atan2(gate.x - plane.x, gate.z - plane.z);
  const target = clamp(angleDelta(bearing, plane.heading) * 180 / Math.PI * scale, -216, 216);
  polygon(ctx, [[x + target, 45], [x + target + 4.4, 49], [x + target, 53],
    [x + target - 4.4, 49]], MINT, '#152f39');
  ctx.restore();
  label(ctx, degreeText(plane.heading), x, 20, AMBER, 'center', 11);
  polygon(ctx, [[x - 5, 60], [x + 5, 60], [x, 54]], AMBER);
}

function metric(ctx, name, value, unit, x, y, color = WHITE) {
  label(ctx, name, x, y);
  text(ctx, value, x, y + 34, 28, { weight: 700, face: MONO, tracking: -1.3, color });
  if (!unit) return;
  const length = ctx.measureText(String(value)).width - String(value).length;
  label(ctx, unit, x + length + 7, y + 34, SOFT, 'left', 9);
}

function drawFlightHud(ctx, ui, flight, world, camera) {
  const x = 35;
  const y = 90;
  const right = ui.width - 297;
  const { plane } = flight;
  const alt = Math.round(plane.y * FEET_PER_METRE);
  const spd = Math.round(plane.speed * KNOTS_PER_METRE_SECOND);
  const card = 'rgba(8,29,40,.87)';
  const trim = 'rgba(158,211,203,.43)';
  chamfer(ctx, x, y, 308, 103, 9, card, trim);
  line(ctx, [[x, y + 19], [x, y], [x + 31, y]], MINT, 1.4);
  metric(ctx, 'ALT', alt, 'FT', x + 17, y + 28);
  metric(ctx, 'SPD', spd, 'KT', x + 119, y + 28);
  metric(ctx, 'HDG', degreeText(plane.heading), '', x + 218, y + 28);
  for (const offset of [102, 201]) line(ctx, [[x + offset, y + 18], [x + offset, y + 68]], '#31515b');
  label(ctx, 'NEXT GATE ' + two(flight.nextGate + 1), x + 17, y + 87, MINT, 'left', 10);
  label(ctx, two(flight.ringsPassed) + ' CLEARED', x + 290, y + 87, SOFT, 'right', 10);

  chamfer(ctx, right, y, 262, 124, 9, card, trim);
  line(ctx, [[right + 230, y], [right + 253, y], [right + 262, y + 9], [right + 262, y + 31]], AMBER, 1.4);
  metric(ctx, 'SCORE', whole(flight.points), '', right + 17, y + 28, MINT);
  metric(ctx, 'TIME LEFT', clockText(flight.remaining), '', right + 142, y + 28,
    flight.remaining <= 15 ? '#ff806b' : AMBER);
  line(ctx, [[right + 17, y + 74], [right + 246, y + 74]], '#31515b');
  label(ctx, 'HULL', right + 17, y + 96, SOFT, 'left', 10);
  label(ctx, flight.hull + '%', right + 245, y + 96, WHITE, 'right', 10);
  for (let i = 0; i < 10; i++) {
    const fill = i < flight.hull / 10 ? (flight.hull <= 40 ? '#ee826f' : '#77d8bd') : '#26434f';
    ctx.fillStyle = fill;
    ctx.fillRect(right + 17 + i * 23.3, y + 103, 20.2, 5);
  }

  const gate = world.rings[flight.nextGate];
  const target = camera.project(gate.x, gate.y, gate.z);
  if (!target || target.x < 60 || target.x > ui.width - 60) {
    const heading = Math.atan2(gate.x - plane.x, gate.z - plane.z);
    const direction = Math.sign(angleDelta(heading, plane.heading)) || 1;
    const atX = direction < 0 ? 54 : ui.width - 54;
    const atY = camera.height * 0.55;
    const path = [[atX - direction * 11, atY - 13], [atX + direction * 2, atY],
      [atX - direction * 11, atY + 13]];
    line(ctx, path, 'rgba(7,26,33,.7)', 7);
    line(ctx, path, MINT, 2.4);
    label(ctx, 'GATE ' + two(gate.index + 1), atX - direction * 22, atY + 4, WHITE,
      direction > 0 ? 'right' : 'left', 11);
  }

  const { notice } = flight;
  if (flight.stalled || (notice && notice.until > flight.elapsed)) {
    const type = flight.stalled ? 'stall' : notice.type;
    const color = type === 'ring' ? MINT : type === 'star' ? '#ffdb88' : AMBER;
    const heading = flight.stalled ? 'STALL WARNING' : notice.title;
    const detail = flight.stalled ? 'LOWER THE NOSE OR BOOST' : notice.detail;
    const cx = ui.width / 2;
    const cy = camera.height - 72;
    chamfer(ctx, cx - 126, cy, 252, 52, 7, card, color);
    label(ctx, heading, cx, cy + 20, color, 'center', 11);
    label(ctx, detail, cx, cy + 39, WHITE, 'center', 10);
  }
}

function screw(ctx, x, y) {
  circle(ctx, x, y, 4.6, '#1d3642', '#48616b', 0.9);
  line(ctx, [[x - 1.8, y - 1.3], [x + 1.8, y + 1.3]], '#76898a', 0.9);
}

function dialFrame(ctx, x, y, r) {
  circle(ctx, x, y + 2, r + 6, '#06141e', '#314c58', 1.4);
  circle(ctx, x, y, r + 3, gradient(ctx, x - r, y - r, x + r, y + r, [
    [0, '#7a9190'], [0.22, '#3c5861'], [0.67, '#17323f'], [1, '#506670'],
  ]));
  circle(ctx, x, y, r - 1, '#0b1d2a', '#0a1820', 1.3);
  circle(ctx, x, y, r - 4, '#102631', '#344f58', 0.75);
}

function drawNeedleDial(ctx, x, y, r, title, value, spec) {
  dialFrame(ctx, x, y, r);
  const first = Math.PI * 0.76;
  const travel = Math.PI * 1.48;
  const markers = spec.labels.length - 1;
  const ticks = markers * 5;
  const angleAt = ratio => first + ratio * travel;
  ctx.beginPath();
  ctx.arc(x, y, r - 8.3, angleAt(spec.band[0]), angleAt(spec.band[1]));
  ctx.strokeStyle = spec.color;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  for (let tick = 0; tick <= ticks; tick++) {
    const a = angleAt(tick / ticks);
    const major = tick % 5 === 0;
    const outer = r - 12;
    const inner = outer - (major ? 8 : 4);
    line(ctx, [[x + Math.cos(a) * outer, y + Math.sin(a) * outer],
      [x + Math.cos(a) * inner, y + Math.sin(a) * inner]], major ? '#bfd9d4' : '#557983', major ? 1.25 : 0.85);
    if (major) {
      const at = r - 29;
      text(ctx, spec.labels[tick / 5], x + Math.cos(a) * at, y + Math.sin(a) * at + 3.2, spec.markSize ?? 8.6,
        { face: MONO, align: 'center', color: '#c4d6cf', weight: 500 });
    }
  }
  const a = angleAt(clamp(value / spec.max, 0, 1));
  const reach = r - 13;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  polygon(ctx, [[-12, -1.5], [reach - 4, -1.4], [reach, 0], [reach - 4, 1.4], [-12, 1.5]], AMBER);
  ctx.restore();
  circle(ctx, x, y, 4.3, '#d0dfcf', '#122f39', 1.7);
  text(ctx, Math.round(value), x, y + 28, 13, { face: MONO, align: 'center', color: MINT });
  label(ctx, spec.unit, x, y + 41, '#89a5a9', 'center', 8);
  label(ctx, title, x, y + r + 23, WHITE, 'center', 10);
}

function drawAttitude(ctx, x, y, r, plane) {
  dialFrame(ctx, x, y, r);
  const edge = r - 7;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, edge, 0, TAU);
  ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-plane.bank * 0.82);
  const pitch = plane.pitch * 24;
  ctx.fillStyle = gradient(ctx, 0, -edge, 0, pitch, [[0, '#215470'], [1, '#5293a1']]);
  ctx.fillRect(-r * 2, -r * 2, r * 4, r * 2 + pitch);
  ctx.fillStyle = gradient(ctx, 0, pitch, 0, pitch + r, [[0, '#9d7358'], [1, '#553d3c']]);
  ctx.fillRect(-r * 2, pitch, r * 4, r * 2);
  line(ctx, [[-r, pitch], [r, pitch]], '#f3e5bb', 1.8);
  for (const level of [-2, -1, 1, 2]) {
    const offset = level * 12 + pitch;
    const half = Math.abs(level) === 1 ? 10 : 16;
    line(ctx, [[-half, offset], [half, offset]], 'rgba(225,238,217,.70)', 1);
  }
  ctx.restore();
  for (const a of [-2.3, -2.03, -1.57, -1.11, -0.84]) {
    line(ctx, [[x + Math.cos(a) * (r - 6), y + Math.sin(a) * (r - 6)],
      [x + Math.cos(a) * (r - 12), y + Math.sin(a) * (r - 12)]], '#e4edcf', 1.3);
  }
  line(ctx, [[x - 35, y], [x - 15, y], [x - 10, y + 6]], '#613f35', 4.4);
  line(ctx, [[x + 35, y], [x + 15, y], [x + 10, y + 6]], '#613f35', 4.4);
  line(ctx, [[x - 35, y], [x - 15, y], [x - 10, y + 6]], AMBER, 2.15);
  line(ctx, [[x + 35, y], [x + 15, y], [x + 10, y + 6]], AMBER, 2.15);
  circle(ctx, x, y, 2.8, AMBER, '#754736');
  label(ctx, 'ATTITUDE', x, y + r + 23, WHITE, 'center', 10);
}

function drawRouteMap(ctx, world, flight, x, y, w) {
  const mapX = x + 11;
  const mapY = y + 20;
  const mapW = 153;
  const mapH = 105;
  chamfer(ctx, x, y, w, 139, 8, '#0c202b', '#345662');
  ctx.fillStyle = '#0c2733';
  ctx.fillRect(mapX, mapY, mapW, mapH);
  for (let i = 0; i < 8; i++) {
    line(ctx, [[mapX + mapW * i / 8, mapY], [mapX + mapW * i / 8, mapY + mapH]], '#1c3a46');
  }
  for (let i = 0; i <= 5; i++) {
    line(ctx, [[mapX, mapY + mapH * i / 5], [mapX + mapW, mapY + mapH * i / 5]], '#1c3a46');
  }
  const point = (x, z) => [mapX + 50 + x * 0.053, mapY + mapH - 19 - z * 0.0202];
  const route = world.rings.map(gate => point(gate.x, gate.z));
  polygon(ctx, route, 'rgba(81,155,151,.075)', '#507e85', 1);
  for (let i = 0; i < route.length; i++) {
    const [x, y] = route[i];
    circle(ctx, x, y, i === flight.nextGate ? 3 : 1.1,
      i === flight.nextGate ? AMBER : '#609394');
  }
  const [px, py] = point(flight.plane.x, flight.plane.z);
  ctx.save();
  ctx.beginPath();
  ctx.rect(mapX, mapY, mapW, mapH);
  ctx.clip();
  ctx.translate(clamp(px, mapX + 7, mapX + mapW - 7), clamp(py, mapY + 7, mapY + mapH - 7));
  ctx.rotate(flight.plane.heading);
  polygon(ctx, [[0, -6], [4, 4], [0, 2], [-4, 4]], MINT, '#1d4c50');
  ctx.restore();
  label(ctx, 'N', mapX + mapW - 13, mapY + 14, '#78a0a2', 'center', 8);
  label(ctx, 'COURSE', x + 183, y + 31, SOFT, 'left', 10);
  text(ctx, 'North Coast', x + 182, y + 54, 15, { weight: 700 });
  line(ctx, [[x + 183, y + 68], [x + w - 15, y + 68]], '#284956');
  label(ctx, 'DISTANCE', x + 183, y + 92, SOFT, 'left', 10);
  text(ctx, (flight.distance / 1000).toFixed(2) + ' km', x + 182, y + 115, 16,
    { face: MONO, color: MINT, weight: 600 });
}

function drawEnginePanel(ctx, x, y, w, flight) {
  const { plane } = flight;
  chamfer(ctx, x, y, w, 139, 8, '#0c202b', '#345662');
  const powerLabel = plane.throttle > 0.82 ? 'BOOST' : plane.throttle < 0.33 ? 'AIRBRAKE' : 'CRUISE';
  label(ctx, 'THROTTLE', x + 16, y + 28, SOFT, 'left', 10);
  label(ctx, powerLabel, x + w - 16, y + 28, powerLabel === 'CRUISE' ? MINT : AMBER, 'right', 10);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i / 16 < plane.throttle ? (i < 12 ? '#70c4af' : AMBER) : '#25424e';
    ctx.fillRect(x + 16 + i * ((w - 28) / 16), y + 40, (w - 28) / 16 - 3, 11);
  }
  line(ctx, [[x + 16, y + 67], [x + w - 16, y + 67]], '#284956');
  label(ctx, 'STARS', x + 17, y + 93, SOFT, 'left', 10);
  ctx.save();
  ctx.translate(x + 24, y + 114);
  polygon(ctx, starPath(ctx, 5, 7, 0), AMBER);
  ctx.restore();
  text(ctx, two(flight.stars.size), x + 39, y + 119, 15,
    { face: MONO, weight: 700, color: WHITE });
  keyCap(ctx, 'SHIFT', x + w - 136, y + 101, 53);
  keyCap(ctx, 'SPACE', x + w - 75, y + 101, 58);
}

function drawCockpit(ctx, ui, camera, flight, world) {
  const y = camera.height;
  const w = ui.width;
  const cx = w / 2;
  const panel = gradient(ctx, 0, y, 0, ui.height, [
    [0, '#1d3946'], [0.15, '#172d3b'], [0.54, '#112735'], [1, '#0a1a27'],
  ]);
  ctx.fillStyle = panel;
  ctx.fillRect(0, y, w, ui.height - y);
  ctx.fillStyle = '#0a1d29';
  ctx.fillRect(0, y - 4, w, 7);
  line(ctx, [[0, y + 3], [w, y + 3]], '#6d9194', 1.4);
  line(ctx, [[0, y + 9], [w, y + 9]], '#2e4e5d');
  line(ctx, [[cx - 87, y + 3], [cx + 87, y + 3]], '#c5ac7d', 1.4);
  chamfer(ctx, 30, y + 16, w - 60, 151, 12, '#112633', '#355362');
  screw(ctx, 17, y + 23);
  screw(ctx, w - 17, y + 23);
  screw(ctx, 17, ui.height - 20);
  screw(ctx, w - 17, ui.height - 20);
  drawRouteMap(ctx, world, flight, 41, y + 22, 323);
  drawEnginePanel(ctx, w - 346, y + 22, 305, flight);
  for (const offset of [-250, -85, 85, 250]) {
    line(ctx, [[cx + offset, y + 31], [cx + offset, y + 151]], '#284655');
  }
  const { plane } = flight;
  const cy = y + 82;
  drawNeedleDial(ctx, cx - 166, cy, 56, 'AIRSPEED', plane.speed * KNOTS_PER_METRE_SECOND,
    { labels: [0, 60, 120, 180, 240, 300], max: 300, unit: 'KNOTS', band: [0.29, 0.81], color: '#75bdac' });
  drawAttitude(ctx, cx, cy, 61, plane);
  drawNeedleDial(ctx, cx + 166, cy, 56, 'ALTIMETER', plane.y * FEET_PER_METRE,
    { labels: [0, 300, 600, 900, 1200, 1500], markSize: 7.4, max: 1500, unit: 'FEET', band: [0.10, 0.89], color: '#bc9671' });
}

function drawControlBar(ctx, ui) {
  const y = ui.height - 84;
  const w = ui.width;
  ctx.fillStyle = gradient(ctx, 0, y, 0, ui.height, [[0, '#122b37'], [1, '#0a1c29']]);
  ctx.fillRect(0, y, w, 84);
  line(ctx, [[0, y], [w, y]], '#4a7379');
  const groups = [
    { x: 35, name: 'STEER', keys: [['WASD', 57], ['ARROWS', 72], ['MOUSE', 67]] },
    { x: 365, name: 'BOOST', keys: [['SHIFT', 61]] },
    { x: 564, name: 'AIRBRAKE', keys: [['SPACE', 66]] },
    { x: 802, name: 'PAUSE', keys: [['P', 30]] },
  ];
  for (const { x, name, keys } of groups) {
    label(ctx, name, x, y + 29, MINT, 'left', 10);
    let keyX = x;
    for (const [key, size] of keys) {
      keyCap(ctx, key, keyX, y + 40, size, WHITE);
      keyX += size + 8;
    }
  }
  for (const x of [328, 530, 768]) line(ctx, [[x, y + 19], [x, y + 65]], '#2d505d');
  label(ctx, 'FLIGHT BRIEF', w - 35, y + 30, MINT, 'right', 10);
  label(ctx, '90 SEC   /   100 HULL', w - 35, y + 57, WHITE, 'right', 12);
}

function drawTitle(ctx, ui) {
  const { width: w, height: h } = ui;
  const x = 67;
  const y = h * 0.235;
  ctx.fillStyle = gradient(ctx, 0, 0, w, 0, [
    [0, 'rgba(5,18,31,.97)'], [0.27, 'rgba(7,25,35,.85)'],
    [0.46, 'rgba(9,25,36,.53)'], [0.64, 'rgba(9,27,37,.08)'], [0.79, 'rgba(9,27,37,0)'],
  ]);
  ctx.fillRect(0, 70, w, h - 70);
  ctx.fillStyle = gradient(ctx, 0, h * 0.68, 0, h - 84, [
    [0, 'rgba(8,26,35,0)'], [1, 'rgba(8,27,39,.40)'],
  ]);
  ctx.fillRect(0, h * 0.68, w, h * 0.32);
  line(ctx, [[x + 3, y - 5], [x + 30, y - 5]], AMBER, 2.0);
  label(ctx, 'NORTH COAST CIRCUIT', x + 43, y - 1, AMBER, 'left', 13);
  const silver = gradient(ctx, 0, y + 33, 0, y + 237, [
    [0, '#f8fff1'], [0.53, '#e3f1e2'], [1, '#b9d9cb'],
  ]);
  text(ctx, 'AURORA', x - 3, y + 112, 115, { color: silver, weight: 900, tracking: -7, italic: true });
  text(ctx, 'RUN', x - 2, y + 225, 133, { color: silver, weight: 900, tracking: -7, italic: true });
  label(ctx, 'RING RUNNER', x + 5, y + 268, MINT, 'left', 18);
  text(ctx, 'Chase the rings. Every gate buys four seconds.', x + 3, y + 316, 18,
    { color: '#d3e3dd', weight: 500 });
  drawButton(ctx, ui, 'primary', x + 3, y + 352, 276, 'START FLIGHT', 'ENTER');
  drawControlBar(ctx, ui);
}

function drawOverlay(ctx, ui, flight, paused) {
  const { width: w, height: h } = ui;
  ctx.fillStyle = 'rgba(4,15,25,.59)';
  ctx.fillRect(0, 70, w, h - 70);
  const cx = w / 2;
  const panelWidth = paused ? 492 : 642;
  const x = cx - panelWidth / 2;
  const y = paused ? (h - 184) / 2 - 98 : (h - 184) / 2 - 184;
  const panelHeight = paused ? 244 : 456;
  chamfer(ctx, x + 8, y + 12, panelWidth, panelHeight, 14, 'rgba(3,15,22,.41)');
  chamfer(ctx, x, y, panelWidth, panelHeight, 14, gradient(ctx, x, y, x + panelWidth, y + panelHeight, [
    [0, '#183441'], [0.53, '#102733'], [1, '#0a2230'],
  ]), '#668a8b');
  const edge = paused ? MINT : AMBER;
  line(ctx, [[x, y + 40], [x, y], [x + 80, y]], edge, 2);
  line(ctx, [[x + panelWidth - 72, y + panelHeight], [x + panelWidth, y + panelHeight],
    [x + panelWidth, y + panelHeight - 40]], edge, 2);
  if (paused) {
    text(ctx, 'FLIGHT PAUSED', cx - 2, y + 102, 45, {
      align: 'center', weight: 900, italic: true, tracking: -1.6,
    });
    drawButton(ctx, ui, 'primary', cx - 135, y + 146, 270, 'RESUME FLIGHT', 'P');
    return;
  }

  const reason = flight.finishReason === 'hull' ? 'HULL DEPLETED' : 'TIME EXPIRED';
  label(ctx, reason, cx, y + 46, AMBER, 'center', 12);
  text(ctx, 'FLIGHT COMPLETE', cx - 2, y + 105, 49, {
    align: 'center', weight: 900, italic: true, tracking: -2.2,
  });
  text(ctx, whole(flight.points), cx, y + 193, 67, {
    align: 'center', face: MONO, weight: 700, tracking: -4, color: MINT,
  });
  label(ctx, 'FINAL SCORE', cx, y + 221, SOFT, 'center', 11);
  line(ctx, [[x + 34, y + 249], [x + panelWidth - 34, y + 249]], '#43606a');
  for (const off of [-96, 96]) line(ctx, [[cx + off, y + 270], [cx + off, y + 332]], '#35545f');
  const stats = [
    ['RINGS', two(flight.ringsPassed), cx - 192],
    ['STARS', two(flight.stars.size), cx],
    ['DISTANCE', (flight.distance / 1000).toFixed(2) + ' km', cx + 192],
  ];
  for (const [name, value, pos] of stats) {
    label(ctx, name, pos, y + 282, SOFT, 'center', 11);
    text(ctx, value, pos, y + 320, 24, { align: 'center', face: MONO, weight: 700, tracking: -1 });
  }
  drawButton(ctx, ui, 'primary', cx - 147, y + 362, 294, 'RESTART FLIGHT', 'ENTER');
}

function drawDamage(ctx, ui, flight) {
  if (flight.invulnerable < PLANE.invulnerableTime - 0.32) return;
  const opacity = (flight.invulnerable - PLANE.invulnerableTime + 0.32) / 0.32 * 0.73;
  const { width: w, height: h } = ui;
  const vignette = ctx.createRadialGradient(w / 2, h * 0.42, h * 0.27, w / 2, h * 0.42, w * 0.62);
  vignette.addColorStop(0, 'rgba(206,74,61,0)');
  vignette.addColorStop(1, 'rgba(236,103,72,' + opacity + ')');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let cursor = null;
  const buttons = [];
  const ui = {
    width: 1440, height: 900,
    button(name, x, y, w, h) {
      const area = { name, x, y, w, h };
      buttons.push(area);
      return cursor && overButton(cursor, area);
    },
  };

  function overButton(point, region) {
    const x = point.x * ui.width;
    const y = point.y * ui.height;
    return x >= region.x && x <= region.x + region.w && y >= region.y && y <= region.y + region.h;
  }

  function resize() {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.min(width / 1440, height / 900);
    ui.width = width / scale;
    ui.height = height / scale;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }

  function draw(world, flight, view) {
    const { width: w, height: h } = ui;
    const { screen, muted } = view;
    cursor = view.cursor;
    buttons.length = 0;
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, w, h);
    const title = screen === 'start';
    const camera = makeCamera(w, h - (title ? 84 : 184), flight.plane, title);
    drawScene(ctx, world, flight, camera, view.visualTime, title);
    if (title) {
      drawTitle(ctx, ui);
    } else {
      if (screen === 'play') {
        drawWindStreaks(ctx, camera, flight);
        drawPopups(ctx, flight.popups, camera.centre, camera.height * 0.60);
        drawDamage(ctx, ui, flight);
      }
      drawFlightHud(ctx, ui, flight, world, camera);
      drawCockpit(ctx, ui, camera, flight, world);
      if (screen === 'paused' || screen === 'end') drawOverlay(ctx, ui, flight, screen === 'paused');
    }
    drawHeader(ctx, ui, world, flight, screen, muted);
  }

  return {
    resize, draw,
    buttonAt: point => buttons.findLast(area => overButton(point, area))?.name,
  };
}
