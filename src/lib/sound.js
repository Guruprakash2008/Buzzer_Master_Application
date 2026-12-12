const MUTE_KEY = 'buzzmaster_sound_muted';

let audioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted) {
  try {
    localStorage.setItem(MUTE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

function playTone({ freq, endFreq, duration = 0.15, type = 'sine', gain = 0.18, delay = 0 }) {
  if (isSoundMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
    }

    vol.gain.setValueAtTime(0.001, start);
    vol.gain.linearRampToValueAtTime(gain, start + 0.015);
    vol.gain.exponentialRampToValueAtTime(0.001, start + duration);

    osc.connect(vol);
    vol.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  } catch {
    // Ignore audio errors on blocked autoplay environments
  }
}

export function playBuzzerPress() {
  playTone({ freq: 520, endFreq: 880, duration: 0.14, type: 'sawtooth', gain: 0.14 });
  playTone({ freq: 260, endFreq: 440, duration: 0.18, type: 'triangle', gain: 0.18, delay: 0.02 });
}

export function playWinnerFanfare() {
  playTone({ freq: 523.25, duration: 0.14, type: 'triangle', gain: 0.18, delay: 0 });
  playTone({ freq: 659.25, duration: 0.14, type: 'triangle', gain: 0.18, delay: 0.09 });
  playTone({ freq: 783.99, duration: 0.16, type: 'triangle', gain: 0.18, delay: 0.18 });
  playTone({ freq: 1046.5, duration: 0.34, type: 'sine', gain: 0.22, delay: 0.27 });
}

export function playRoundStart() {
  playTone({ freq: 440, duration: 0.1, type: 'sine', gain: 0.14, delay: 0 });
  playTone({ freq: 880, duration: 0.22, type: 'triangle', gain: 0.18, delay: 0.09 });
}

export function playCountdownTick(isFinal = false) {
  playTone({
    freq: isFinal ? 920 : 620,
    duration: isFinal ? 0.16 : 0.08,
    type: 'sine',
    gain: isFinal ? 0.16 : 0.1,
  });
}

export function playWarningTone() {
  playTone({ freq: 340, duration: 0.11, type: 'square', gain: 0.08, delay: 0 });
  playTone({ freq: 280, duration: 0.14, type: 'square', gain: 0.08, delay: 0.13 });
}
