import { FIELD, TAU, clamp, lerp } from './config.js';
import { hashSeed, seededRandom } from './random.js';

const COURSE = [
  [0, 455, 118], [66, 880, 132], [170, 1320, 149], [100, 1760, 158],
  [-94, 2180, 142], [-284, 2590, 125], [-334, 3020, 116], [-228, 3430, 124],
  [71, 3696, 143], [472, 3675, 158], [758, 3360, 152], [827, 2930, 136],
  [749, 2500, 119], [610, 2070, 110], [472, 1650, 126], [496, 1220, 145],
  [641, 808, 157], [732, 387, 140], [697, -46, 121], [539, -439, 112],
  [189, -693, 103], [-218, -650, 102], [-442, -361, 102], [-309, 6, 104],
];

const FIELD_COLOURS = [
  '#546c46', '#61794e', '#7b8752', '#a09960', '#8e8051',
  '#4b7657', '#365f50', '#696e48', '#829367', '#a68d55', '#446b55',
];

const SETTLEMENTS = [
  [-186, 198, 19], [-221, 227, 13], [-203, 259, 12], [119, 463, 17],
  [171, 492, 13], [-694, 1043, 19], [-654, 1026, 12], [335, 1402, 18],
  [358, 1430, 10], [-597, 2038, 18], [-571, 2081, 14], [511, 2580, 20],
  [593, 2607, 12], [10, 3220, 18], [-40, 3244, 15], [333, -591, 18],
];

export function coastX(world, z) {
  return 1070 + 185 * Math.sin(z / 720 + world.phase)
    + 145 * Math.cos(z / 1330 + 0.4) + 68 * Math.sin(z / 330);
}

export function riverX(world, z) {
  return -423 + 224 * Math.sin(z / 865 + world.phase * 0.35)
    + 114 * Math.sin(z / 420 - 0.68);
}

export function riverWidth(z) {
  return 49 + 15 * Math.sin(z / 460 + 0.7) + 9 * Math.cos(z / 206);
}

export function roadX(world, z) {
  return 222 + 101 * Math.sin(z / 455 + world.phase) + 72 * Math.sin(z / 1040);
}

function makeCourse(random) {
  const rings = COURSE.map(([x, z, y], index) => ({
    index, x: x + (index ? random.between(-9, 9) : 0), z,
    y: y + random.between(-3, 3), radius: random.between(42, 46),
  }));
  for (const ring of rings) {
    const before = rings.at(ring.index - 1);
    const after = rings[(ring.index + 1) % rings.length];
    const heading = Math.atan2(after.x - before.x, after.z - before.z);
    ring.sin = Math.sin(heading);
    ring.cos = Math.cos(heading);
  }
  return rings;
}

function alongside(ring, lateral, forward, vertical) {
  return {
    x: ring.x + lateral * ring.cos + forward * ring.sin,
    z: ring.z - lateral * ring.sin + forward * ring.cos,
    y: ring.y + vertical,
  };
}

function makeStars(rings) {
  const stars = [];
  for (const ring of rings) {
    const offsets = ring.index % 3 === 1
      ? [[-32, -16, -8], [2, 20, 6], [33, -6, -10]]
      : [[ring.index % 2 ? -25 : 25, 16, 3]];
    for (const [lateral, forward, vertical] of offsets) {
      stars.push({ ...alongside(ring, lateral, forward, vertical), id: stars.length, radius: 15 });
    }
  }
  return stars;
}

function makeObstacles(rings, random) {
  const sites = [
    [0, 'balloon', 193, 45, 23], [1, 'birds', -86, -75, -1],
    [2, 'storm', -132, 12, 0], [3, 'balloon', 186, -68, 39],
    [4, 'storm', -195, 224, 0], [4, 'birds', 91, -59, -12],
    [5, 'balloon', 144, -111, 36], [6, 'storm', 108, 68, 0],
    [8, 'birds', 98, 69, 15], [9, 'balloon', 116, -13, 31],
    [10, 'storm', -138, 48, 0], [12, 'birds', -83, -110, -5],
    [13, 'balloon', 132, 61, 27], [15, 'storm', 120, -84, 0],
    [16, 'birds', -99, 63, -3], [17, 'balloon', 164, -70, 35],
    [19, 'storm', -132, 56, 0], [20, 'birds', 84, -77, 9],
    [21, 'balloon', 116, 62, 21], [22, 'storm', -129, -36, 0],
  ];
  return sites.flatMap(([index, kind, side, forward, lift]) => {
    const site = alongside(rings[index], side + random.between(-8, 8), forward, lift);
    const count = kind === 'birds' ? 5 : 1;
    return Array.from({ length: count }, (_, bird) => ({
      ...site, kind, phase: random.between(0, TAU), variant: index % 3,
      x: site.x + bird * 9, z: site.z + (bird % 2) * 14 + bird * 5,
      y: kind === 'storm' ? 145 : site.y + bird * 2,
      radius: { storm: 43, balloon: 23, birds: 10 }[kind],
      vertical: { storm: 142, balloon: 25, birds: 8 }[kind],
    }));
  });
}

export function obstaclePosition(obstacle, seconds) {
  if (obstacle.kind === 'storm') return obstacle;
  const balloon = obstacle.kind === 'balloon';
  const phase = obstacle.phase + seconds * (balloon ? 0.24 : 0.85);
  return {
    x: obstacle.x + Math.sin(phase) * (balloon ? 15 : 23),
    z: obstacle.z + Math.cos(phase * 0.8) * (balloon ? 8 : 14),
    y: obstacle.y + Math.sin(phase * 1.6) * (balloon ? 6 : 4),
  };
}

function mountainRanges(random) {
  const bands = [[], [], []];
  for (let layer = 0; layer < bands.length; layer++) {
    const count = 30 - layer * 7;
    for (let i = 0; i < count; i++) {
      bands[layer].push({
        bearing: (i + random.between(-0.28, 0.28)) * TAU / count,
        width: TAU / count * random.between(0.79, 1.35),
        height: random.between(0.18, 0.47) * (1 - layer * 0.22),
        peak: random.between(-0.26, 0.25), rag: random.between(0, 0.09),
        tone: i % 3,
      });
    }
  }
  bands[0].push({ bearing: 0.37, width: 0.34, height: 0.49, peak: -0.08, rag: 0.028, tone: 0 });
  return bands;
}

export function createWorld(seed) {
  const random = seededRandom(seed);
  const rings = makeCourse(random);
  return {
    seed, phase: random.between(-0.45, 0.45), rings, stars: makeStars(rings),
    obstacles: makeObstacles(rings, random), mountains: mountainRanges(random),
    sky: Array.from({ length: 74 }, () => ({
      x: random.next(), y: random.next(), size: random.between(0.4, 1.6),
      alpha: random.between(0.15, 0.70),
    })),
    chunks: new Map(),
  };
}

function fieldCorner(world, column, row) {
  const z = row * FIELD.cellZ;
  const jitter = hashSeed(world.seed + 880, column, row) / 4294967296 - 0.5;
  return [Math.min(column * FIELD.cellX + jitter * 73, coastX(world, z) - 15), z];
}

function makeField(world, column, row, random) {
  const nearLeft = fieldCorner(world, column, row);
  const nearRight = fieldCorner(world, column + 1, row);
  const farRight = fieldCorner(world, column + 1, row + 1);
  const farLeft = fieldCorner(world, column, row + 1);
  if (nearLeft[0] === nearRight[0] && farLeft[0] === farRight[0]) return null;
  return {
    points: [nearLeft, nearRight, farRight, farLeft], x: (nearLeft[0] + farRight[0]) / 2,
    z: (nearLeft[1] + farRight[1]) / 2, color: random.pick(FIELD_COLOURS),
    rows: random.next() < 0.81 ? Math.round(random.between(5, 11)) : 0,
    across: random.next() < 0.49,
  };
}

function addPineGrove(world, trees, x, z, random) {
  const count = Math.round(random.between(7, 17));
  for (let i = 0; i < count; i++) {
    const treeX = x + random.between(-64, 64);
    const treeZ = z + random.between(-79, 79);
    const runway = FIELD.runway;
    if (Math.abs(treeX) < 91 && treeZ > runway.south - 45 && treeZ < runway.north + 40) continue;
    if (treeX > coastX(world, treeZ) - 28 || Math.abs(treeX - riverX(world, treeZ)) < riverWidth(treeZ)) continue;
    if (Math.abs(treeX - roadX(world, treeZ)) < 13) continue;
    trees.push({ kind: 'pine', x: treeX, z: treeZ, size: random.between(9, 23), shade: random.next() });
  }
}

function makeChunk(world, column, row) {
  const random = seededRandom(hashSeed(world.seed, column, row));
  const fields = [];
  const props = [];
  const firstColumn = column * FIELD.chunkCells;
  const firstRow = row * FIELD.chunkCells;
  for (let j = firstRow; j < firstRow + FIELD.chunkCells; j++) {
    for (let i = firstColumn; i < firstColumn + FIELD.chunkCells; i++) {
      const patch = makeField(world, i, j, random);
      if (!patch) continue;
      fields.push(patch);
      const grove = random.next() < (patch.rows ? 0.29 : 0.75);
      if (grove) addPineGrove(world, props, patch.x + random.between(-50, 50), patch.z, random);
      if (random.next() < 0.2 && Math.abs(patch.x - roadX(world, patch.z)) < 210 && patch.z > 640) {
        props.push({ kind: 'farm', x: patch.x + 28, z: patch.z + 27, size: random.between(11, 17), shade: random.next() });
      }
    }
  }
  for (const [x, z, size] of SETTLEMENTS) {
    if (Math.floor(x / (FIELD.cellX * FIELD.chunkCells)) === column
      && Math.floor(z / (FIELD.cellZ * FIELD.chunkCells)) === row) {
      props.push({ kind: 'farm', x, z, size, shade: random.next() });
    }
  }
  return { fields, props };
}

export function terrainChunk(world, column, row) {
  const key = column + ',' + row;
  if (!world.chunks.has(key)) {
    if (world.chunks.size >= 144) world.chunks.delete(world.chunks.keys().next().value);
    world.chunks.set(key, makeChunk(world, column, row));
  }
  return world.chunks.get(key);
}

export function wavePosition(world, column, row) {
  const rng = seededRandom(hashSeed(world.seed + 5274, column, row));
  return {
    x: (column + rng.next()) * 142, z: (row + rng.next()) * 146,
    width: lerp(21, 87, rng.next()), alpha: clamp(rng.next(), 0.19, 0.69),
  };
}
