const LIFETIME = 0.8;
const COLUMNS = [0, -150, 150];
const COLOURS = { ring: '#b7ffdb', star: '#ffe198', nearMiss: '#ffb474' };

export function createPopups() {
  return [];
}

export function addScorePopup(popups, kind, points) {
  let lane = 0;
  while (popups.some(popup => popup.lane === lane)) lane++;
  const label = '+' + points + (kind === 'nearMiss' ? ' NEAR MISS' : '');
  popups.push({ kind, label, age: 0, lane });
}

export function updatePopups(popups, dt) {
  for (let i = popups.length - 1; i >= 0; i--) {
    popups[i].age += dt;
    if (popups[i].age >= LIFETIME) popups.splice(i, 1);
  }
}

export function drawPopups(ctx, popups, x, y) {
  if (!popups.length) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#102632';
  for (const { kind, label, age, lane } of popups) {
    const progress = age / LIFETIME;
    const offsetX = COLUMNS[lane % COLUMNS.length];
    const offsetY = -42 * progress - 62 * Math.floor(lane / COLUMNS.length);
    const size = kind === 'nearMiss' ? 18 : 23;
    ctx.font = '700 ' + size + 'px "IBM Plex Mono", "DejaVu Sans Mono", monospace';
    ctx.globalAlpha = 1 - progress ** 2;
    ctx.fillStyle = COLOURS[kind];
    ctx.strokeText(label, x + offsetX, y + offsetY);
    ctx.fillText(label, x + offsetX, y + offsetY);
  }
  ctx.restore();
}
