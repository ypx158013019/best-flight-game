export const TAU = Math.PI * 2;
export const FEET_PER_METRE = 3.28084;
export const KNOTS_PER_METRE_SECOND = 1.94384;
export const STEP = 1 / 60;

export const FIELD = Object.freeze({
  cellX: 235,
  cellZ: 280,
  chunkCells: 5,
  far: 6600,
  near: 14,
  runway: { x: 0, south: -185, north: 510, width: 64 },
});

// Positions are in metres, speed is in metres per second and angles are in radians.
export const PLANE = Object.freeze({
  startX: 0,
  startZ: -5,
  startAlt: 114,
  cruise: 80,
  boost: 46,
  brake: 49,
  minSpeed: 22,
  maxSpeed: 140,
  stallSpeed: 42,
  minAlt: 28,
  maxAlt: 465,
  hull: 100,
  damage: 20,
  invulnerableTime: 1.65,
});

export const RULES = Object.freeze({
  seconds: 90,
  ringSeconds: 4,
  ringPoints: 100,
  starPoints: 50,
  nearMissPoints: 25,
  nearMissMargin: 12,
  distanceFactor: 0.11,
});

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const lerp = (a, b, fraction) => a + (b - a) * fraction;
export const angleDelta = (target, current) => Math.atan2(Math.sin(target - current), Math.cos(target - current));
export const headingDegrees = angle => (Math.round(angle * 180 / Math.PI) % 360 + 360) % 360;
