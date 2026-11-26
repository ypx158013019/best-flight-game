import { PLANE, clamp } from './config.js';

export function createAudio() {
  let context;
  let master;
  let engine;
  let muted = false;

  function oscillator(type, frequency) {
    const voice = context.createOscillator();
    voice.type = type;
    voice.frequency.value = frequency;
    return voice;
  }

  function makeEngine() {
    const volume = context.createGain();
    volume.gain.value = 0;
    volume.connect(master);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    filter.Q.value = 0.6;
    filter.connect(volume);

    const prop = oscillator('sawtooth', 48);
    prop.connect(filter);
    prop.start();
    const motor = oscillator('triangle', 74);
    const motorVolume = context.createGain();
    motorVolume.gain.value = 0.47;
    motor.connect(motorVolume).connect(volume);
    motor.start();
    return { filter, volume, prop, motor };
  }

  function unlock() {
    if (muted) return;
    if (!context) {
      const AudioContext = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioContext) return;
      context = new AudioContext();
      master = context.createGain();
      master.gain.value = 0.46;
      master.connect(context.destination);
      engine = makeEngine();
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
  }

  function tone(type, hz, endHz, delay, duration, gain) {
    const at = context.currentTime + delay;
    const voice = oscillator(type, hz);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.exponentialRampToValueAtTime(gain, at + 0.014);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    voice.frequency.setValueAtTime(hz, at);
    voice.frequency.exponentialRampToValueAtTime(endHz, at + duration);
    voice.connect(envelope).connect(master);
    voice.start(at);
    voice.stop(at + duration + 0.015);
  }

  function play(event) {
    if (!context || muted) return;
    switch (event) {
      case 'ring':
        [392, 523.25, 659.25, 783.99].forEach((hz, i) => tone('triangle', hz, hz * 1.002, i * 0.065, 0.40, 0.13));
        break;
      case 'star':
        [987.77, 1318.51, 1760].forEach((hz, i) => tone('sine', hz, hz * 0.995, i * 0.043, 0.23, 0.095));
        break;
      case 'hit':
        tone('sawtooth', 95, 32, 0, 0.21, 0.22);
        tone('sine', 68, 28, 0, 0.26, 0.45);
        break;
      case 'end':
        [440, 349.23, 293.66, 220].forEach((hz, i) => tone('triangle', hz, hz * 0.98, i * 0.16, 0.55, 0.15));
        break;
    }
  }

  return {
    unlock, play,
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (!muted) unlock();
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.46, context.currentTime, 0.035);
    },
    update(plane, playing) {
      if (!engine) return;
      const now = context.currentTime;
      const speed = clamp(plane.speed / PLANE.maxSpeed, 0, 1);
      engine.volume.gain.setTargetAtTime(playing && !muted ? 0.046 + plane.throttle * 0.041 : 0, now, 0.12);
      engine.prop.frequency.setTargetAtTime(26 + speed * 50, now, 0.15);
      engine.motor.frequency.setTargetAtTime(44 + speed * 65, now, 0.15);
      engine.filter.frequency.setTargetAtTime(95 + speed * 188, now, 0.18);
    },
  };
}
