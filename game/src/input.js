import { clamp } from './config.js';

const CONTROL_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS',
  'ShiftLeft', 'ShiftRight', 'Space', 'Enter', 'KeyP', 'KeyM',
]);

function softAxis(value) {
  const magnitude = clamp((Math.abs(value) - 0.14) / 0.86, 0, 1);
  return Math.sign(value) * magnitude ** 1.38;
}

export function connectInput(canvas, onAction, getButton) {
  const keys = new Set();
  let aim = null;
  let cursor = null;

  const pointAt = event => {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  };
  const has = (first, second) => keys.has(first) || keys.has(second);
  const clear = () => {
    keys.clear();
    aim = null;
  };

  window.addEventListener('keydown', event => {
    if (!CONTROL_KEYS.has(event.code) || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    keys.add(event.code);
    if (event.repeat) return;
    if (event.code === 'Enter') onAction('primary');
    if (event.code === 'KeyP') onAction('pause');
    if (event.code === 'KeyM') onAction('mute');
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', clear);
  canvas.addEventListener('pointermove', event => {
    cursor = pointAt(event);
    const button = getButton(cursor);
    aim = button ? null : cursor;
    canvas.style.cursor = button ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerleave', () => { cursor = null; aim = null; });
  canvas.addEventListener('click', event => {
    if (event.button !== 0) return;
    onAction(getButton(pointAt(event)) ?? 'primary');
  });

  return {
    clear,
    cursor: () => cursor,
    read() {
      const left = has('KeyA', 'ArrowLeft');
      const right = has('KeyD', 'ArrowRight');
      const down = has('KeyS', 'ArrowDown');
      const up = has('KeyW', 'ArrowUp');
      return {
        turn: left || right ? Number(right) - Number(left) : softAxis(aim ? (aim.x - 0.5) / 0.37 : 0),
        climb: down || up ? Number(up) - Number(down) : softAxis(aim ? (0.56 - aim.y) / 0.34 : 0),
        boost: has('ShiftLeft', 'ShiftRight'),
        brake: keys.has('Space'),
      };
    },
  };
}
