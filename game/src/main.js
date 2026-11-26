import { STEP } from './config.js';
import { seedFromQuery } from './random.js';
import { connectInput } from './input.js';
import { createWorld } from './world.js';
import { createFlight, stepFlight } from './flight.js';
import { createRenderer } from './render.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

function boot() {
  const canvas = document.querySelector('#flight');
  const announcement = document.querySelector('#announcement');
  const query = new URLSearchParams(window.location.search);
  const world = createWorld(seedFromQuery(query));
  const renderer = createRenderer(canvas);
  const staged = stageShot(query, world);

  if (staged) {
    const drawShot = () => {
      renderer.resize();
      renderer.draw(world, staged.flight, { ...staged, muted: false, cursor: null });
    };
    drawShot();
    window.addEventListener('resize', drawShot);
    return;
  }

  const audio = createAudio();
  let screen = 'start';
  let flight = createFlight();
  let accumulator = 0;
  let lastTime = 0;
  let visualTime = 0.42;

  const input = connectInput(canvas, onAction, renderer.buttonAt);

  function setScreen(next) {
    screen = next;
    accumulator = 0;
    input.clear();
    const text = {
      play: 'In flight.',
      paused: 'Paused. Press P or Enter to resume.',
      end: 'Flight complete. Score ' + Math.floor(flight.points) + '. Press Enter to restart.',
    };
    announcement.textContent = text[next];
  }

  function onAction(action) {
    if (action === 'mute') {
      audio.toggleMute();
    } else if (action === 'pause' && screen === 'play') {
      setScreen('paused');
    } else if (screen === 'paused' && (action === 'primary' || action === 'pause')) {
      audio.unlock();
      setScreen('play');
    } else if (action === 'primary' && (screen === 'start' || screen === 'end')) {
      flight = createFlight();
      audio.unlock();
      setScreen('play');
    }
  }

  function paint() {
    renderer.draw(world, flight, { screen, visualTime, muted: audio.muted, cursor: input.cursor() });
  }

  function frame(now) {
    const delta = lastTime ? Math.min((now - lastTime) / 1000, 0.10) : 0;
    lastTime = now;
    if (screen === 'start') visualTime += delta;
    if (screen === 'play') {
      accumulator += delta;
      const controls = input.read();
      while (accumulator >= STEP && screen === 'play') {
        accumulator -= STEP;
        stepFlight(flight, world, controls, STEP);
        for (const event of flight.events) audio.play(event);
        if (flight.finishReason) setScreen('end');
      }
      visualTime = flight.elapsed;
    }
    audio.update(flight.plane, screen === 'play');
    paint();
    window.requestAnimationFrame(frame);
  }

  window.addEventListener('resize', () => { renderer.resize(); paint(); });
  document.addEventListener('visibilitychange', () => {
    lastTime = 0;
    if (document.hidden && screen === 'play') setScreen('paused');
  });
  renderer.resize();
  paint();
  window.requestAnimationFrame(frame);
}

boot();
