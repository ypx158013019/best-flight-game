import { PLANE, RULES, angleDelta, clamp, lerp } from './config.js';
import { addScorePopup, createPopups, updatePopups } from './popups.js';
import { obstaclePosition } from './world.js';

export function createFlight() {
  return {
    plane: {
      x: PLANE.startX, z: PLANE.startZ, y: PLANE.startAlt,
      heading: 0, bank: 0, pitch: 0, verticalSpeed: 0, speed: PLANE.cruise,
      throttle: 0.55, propeller: 0,
    },
    elapsed: 0, remaining: RULES.seconds, hull: PLANE.hull, invulnerable: 0,
    points: 0, distance: 0, ringsPassed: 0, nextGate: 0, stars: new Set(),
    nearMissFlags: [], popups: createPopups(),
    stalled: false, notice: null, events: [], finishReason: null,
  };
}

function steerPlane(plane, controls, dt) {
  const { turn, climb, boost, brake } = controls;
  plane.bank = lerp(plane.bank, turn, 1 - Math.exp(-5.1 * dt));
  plane.pitch = lerp(plane.pitch, climb, 1 - Math.exp(-3.9 * dt));
  const thrust = boost ? PLANE.boost : 0;
  const drag = brake ? PLANE.brake : 0;
  const target = clamp(PLANE.cruise + thrust - drag - plane.pitch * 20, PLANE.minSpeed, PLANE.maxSpeed);
  plane.speed = lerp(plane.speed, target, 1 - Math.exp(-(brake ? 1.55 : 0.92) * dt));
  plane.throttle = lerp(plane.throttle, brake ? 0.15 : boost ? 1 : 0.58, 1 - Math.exp(-4 * dt));
  const authority = clamp((plane.speed - 20) / 60, 0.22, 1.25);
  plane.heading = angleDelta(plane.heading + plane.bank * (0.63 + 0.12 * authority) * authority * dt, 0);
  const stalled = plane.speed < PLANE.stallSpeed && plane.pitch > 0.22;
  const climbRate = stalled ? -10 : plane.pitch * plane.speed * 0.50;
  plane.verticalSpeed = lerp(plane.verticalSpeed, climbRate, 1 - Math.exp(-3.2 * dt));
  plane.y = clamp(plane.y + plane.verticalSpeed * dt, PLANE.minAlt, PLANE.maxAlt);
  if (plane.y === PLANE.minAlt || plane.y === PLANE.maxAlt) plane.verticalSpeed = 0;
  plane.x += Math.sin(plane.heading) * plane.speed * dt;
  plane.z += Math.cos(plane.heading) * plane.speed * dt;
  plane.propeller += (20 + plane.speed * 0.32) * dt;
  return stalled;
}

function announce(flight, type, title, detail) {
  flight.notice = { type, title, detail, until: flight.elapsed + 2.25 };
  flight.events.push(type);
}

function checkGate(flight, world, from) {
  const gate = world.rings[flight.nextGate];
  const plane = flight.plane;
  const before = (from.x - gate.x) * gate.sin + (from.z - gate.z) * gate.cos;
  const after = (plane.x - gate.x) * gate.sin + (plane.z - gate.z) * gate.cos;
  if (before >= 0 || after < 0) return;
  const fraction = -before / (after - before);
  const side = (lerp(from.x, plane.x, fraction) - gate.x) * gate.cos
    - (lerp(from.z, plane.z, fraction) - gate.z) * gate.sin;
  const height = lerp(from.y, plane.y, fraction) - gate.y;
  const offset = Math.hypot(side, height);
  if (offset > 410) return;

  flight.nextGate = (gate.index + 1) % world.rings.length;
  if (offset <= gate.radius - 3) {
    flight.ringsPassed++;
    flight.points += RULES.ringPoints;
    flight.remaining += RULES.ringSeconds;
    addScorePopup(flight.popups, 'ring', RULES.ringPoints);
    announce(flight, 'ring', 'GATE CLEARED', '+' + RULES.ringPoints + ' PTS  /  +' + RULES.ringSeconds + ' SEC');
  } else {
    announce(flight, 'miss', 'GATE MISSED', 'FOLLOW THE NEXT MARKER');
  }
}

function relativeTo(point, centre) {
  return { x: point.x - centre.x, y: point.y - centre.y, z: point.z - centre.z };
}

// The segment is relative to the obstacle at each end, including its drift.
function touches(from, to, radius, vertical) {
  const scaleY = radius / vertical;
  const dx = to.x - from.x;
  const dy = (to.y - from.y) * scaleY;
  const dz = to.z - from.z;
  const y = from.y * scaleY;
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  const t = lengthSquared ? clamp(-(from.x * dx + y * dy + from.z * dz) / lengthSquared, 0, 1) : 0;
  return (from.x + t * dx) ** 2 + (y + t * dy) ** 2 + (from.z + t * dz) ** 2 <= radius ** 2;
}

function collectStars(flight, world, from) {
  for (const star of world.stars) {
    if (flight.stars.has(star.id) || Math.abs(star.z - from.z) > 30 || Math.abs(star.x - from.x) > 30) continue;
    if (!touches(relativeTo(from, star), relativeTo(flight.plane, star), star.radius, star.radius)) continue;
    flight.stars.add(star.id);
    flight.points += RULES.starPoints;
    addScorePopup(flight.popups, 'star', RULES.starPoints);
    const celebratingGate = flight.notice?.type === 'ring' && flight.notice.until - flight.elapsed > 1.25;
    if (celebratingGate) flight.events.push('star');
    else announce(flight, 'star', 'STAR COLLECTED', '+' + RULES.starPoints + ' PTS');
  }
}

function checkNearMiss(flight, index, from, to, radius, vertical, hit) {
  const flag = flight.nearMissFlags[index];
  if (flag === 'awarded') return;

  const outerRadius = radius + RULES.nearMissMargin;
  const outerHeight = vertical + RULES.nearMissMargin;
  const contacted = hit || flag === 'hit';
  // Wait until the aircraft leaves the outer shell before scoring the pass.
  if (touches(to, to, outerRadius, outerHeight)) {
    flight.nearMissFlags[index] = contacted ? 'hit' : 'near';
  } else if (!contacted && (flag === 'near' || touches(from, to, outerRadius, outerHeight))) {
    flight.nearMissFlags[index] = 'awarded';
    flight.points += RULES.nearMissPoints;
    addScorePopup(flight.popups, 'nearMiss', RULES.nearMissPoints);
  } else if (flag) {
    flight.nearMissFlags[index] = undefined;
  }
}

function checkObstacles(flight, world, from, dt) {
  const { plane } = flight;
  const minX = Math.min(from.x, plane.x);
  const maxX = Math.max(from.x, plane.x);
  const minZ = Math.min(from.z, plane.z);
  const maxZ = Math.max(from.z, plane.z);
  for (const [index, obstacle] of world.obstacles.entries()) {
    const radius = obstacle.radius + 4;
    const vertical = obstacle.vertical + 3;
    // Pad the swept bounds for the outer shell and up to 23 metres of drift.
    const reach = radius + RULES.nearMissMargin + 23;
    if (obstacle.x < minX - reach || obstacle.x > maxX + reach
      || obstacle.z < minZ - reach || obstacle.z > maxZ + reach) continue;
    const start = relativeTo(from, obstaclePosition(obstacle, flight.elapsed - dt));
    const end = relativeTo(plane, obstaclePosition(obstacle, flight.elapsed));
    const hit = touches(start, end, radius, vertical);
    if (hit && flight.invulnerable <= 0) {
      flight.hull = Math.max(0, flight.hull - PLANE.damage);
      flight.invulnerable = PLANE.invulnerableTime;
      announce(flight, 'hit', 'IMPACT', '−' + PLANE.damage + ' HULL');
    }
    if (obstacle.kind === 'storm' || obstacle.kind === 'balloon') {
      checkNearMiss(flight, index, start, end, radius, vertical, hit);
    }
  }
}

export function stepFlight(flight, world, controls, dt) {
  if (flight.finishReason) return;
  const { plane } = flight;
  const from = { x: plane.x, z: plane.z, y: plane.y };
  updatePopups(flight.popups, dt);
  flight.events.length = 0;
  flight.elapsed += dt;
  flight.remaining -= dt;
  flight.invulnerable = Math.max(0, flight.invulnerable - dt);
  flight.stalled = steerPlane(plane, controls, dt);
  flight.distance += plane.speed * dt;
  flight.points += plane.speed * dt * (RULES.distanceFactor + plane.speed / 710);

  checkGate(flight, world, from);
  collectStars(flight, world, from);
  checkObstacles(flight, world, from, dt);
  if (flight.hull === 0 || flight.remaining <= 1e-9) {
    flight.remaining = flight.remaining <= 1e-9 ? 0 : flight.remaining;
    flight.finishReason = flight.hull === 0 ? 'hull' : 'time';
    flight.events.push('end');
  }
}
