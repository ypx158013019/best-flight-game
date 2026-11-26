import { STEP, angleDelta, clamp } from './config.js';
import { createFlight, stepFlight } from './flight.js';

const SHOTS = new Set(['start', 'play', 'rings', 'end']);

function followGate(world, flight, boost) {
  const gate = world.rings[flight.nextGate];
  const { plane } = flight;
  const dx = gate.x - plane.x;
  const dz = gate.z - plane.z;
  const distance = Math.hypot(dx, dz);
  const trim = gate.index % 3 === 1 ? 0 : (gate.index % 2 ? -17 : 17);
  const course = Math.atan2(dx + gate.cos * trim, dz - gate.sin * trim);
  return {
    turn: clamp(angleDelta(course, plane.heading) * 2.4, -1, 1),
    climb: clamp((gate.y - plane.y - plane.verticalSpeed * 0.38) / Math.max(21, distance * 0.18), -0.65, 0.65),
    boost, brake: false,
  };
}

function holdOverValley(flight) {
  const { plane } = flight;
  const cx = -630;
  const cz = 2970;
  const radial = Math.atan2(plane.x - cx, plane.z - cz);
  const radius = Math.hypot(plane.x - cx, plane.z - cz);
  const course = radial - Math.PI / 2 + clamp((radius - 820) / 360, -1.0, 1.0);
  return {
    turn: clamp(angleDelta(course, plane.heading) * 2.0, -0.85, 0.85),
    climb: clamp((142 - plane.y - plane.verticalSpeed * 0.3) / 65, -0.45, 0.45),
    boost: false, brake: false,
  };
}

export function stageShot(query, world) {
  if (!query.has('shot')) return null;
  const name = query.get('shot');
  const shot = SHOTS.has(name) ? name : 'start';
  const flight = createFlight();
  let holding = false;
  for (let step = 0; step < 15000 && !flight.finishReason; step++) {
    const { plane } = flight;
    const gate = world.rings[flight.nextGate];
    const range = Math.hypot(gate.x - plane.x, gate.z - plane.z);
    if (shot === 'start' && flight.elapsed >= 0.22) break;
    if (shot === 'play' && gate.index === 3 && range < 411) break;
    if (shot === 'rings' && gate.index === 4 && range < 123) break;
    if (gate.index === 8) holding = true;
    const boost = shot === 'play' && gate.index === 3;
    stepFlight(flight, world, holding ? holdOverValley(flight) : followGate(world, flight, boost), STEP);
  }
  return {
    flight, screen: shot === 'start' ? 'start' : shot === 'end' ? 'end' : 'play',
    visualTime: flight.elapsed + 0.42,
  };
}
