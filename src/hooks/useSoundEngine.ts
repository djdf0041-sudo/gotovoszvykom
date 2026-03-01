import { useEffect, useRef, useCallback } from 'react';

// Chromatic scale starting from C3 — 36 notes to cover full keyboard
// We'll map any key to a note by cycling through this array
const SCALE_FREQS = [
  130.81, 138.59, 146.83, 155.56, 164.81, 174.61,
  185.00, 196.00, 207.65, 220.00, 233.08, 246.94,
  261.63, 277.18, 293.66, 311.13, 329.63, 349.23,
  369.99, 392.00, 415.30, 440.00, 466.16, 493.88,
  523.25, 554.37, 587.33, 622.25, 659.25, 698.46,
  739.99, 783.99, 830.61, 880.00, 932.33, 987.77,
];

// Map a key string to a frequency deterministically
function keyToFreq(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) & 0xffff;
  }
  return SCALE_FREQS[hash % SCALE_FREQS.length];
}

// Keys that should NOT trigger sound (modifiers, navigation, system)
const SKIP_KEYS = new Set([
  'Control', 'Alt', 'Meta', 'Shift',
  'CapsLock', 'Tab', 'Escape',
  'F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12',
  // Arrow keys still navigate — we let them scroll but also play a note
  // If you want arrows silent, add them here:
  // 'ArrowLeft','ArrowRight','ArrowUp','ArrowDown',
]);

export function useSoundEngine() {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const enabledRef = useRef<boolean>(false);
  const initDoneRef = useRef(false);

  const getCtx = useCallback((): AudioContext => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      )();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const playNote = useCallback((freq: number) => {
    if (!enabledRef.current) return;
    try {
      const ctx = getCtx();
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      // Soft sine-like tone
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      // Gentle lowpass to round off harshness
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, now);
      filter.Q.setValueAtTime(0.5, now);

      // Short attack, natural decay — like a soft piano key
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.10, now + 0.012); // attack
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);  // decay

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.95);
    } catch {
      // Silently fail — audio API may not be available
    }
  }, [getCtx]);

  const playKeySound = useCallback((key: string) => {
    playNote(keyToFreq(key));
  }, [playNote]);

  const setEnabled = useCallback((val: boolean) => {
    enabledRef.current = val;
  }, []);

  const getEnabled = useCallback(() => enabledRef.current, []);

  useEffect(() => {
    if (initDoneRef.current) return;
    initDoneRef.current = true;

    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const stored = localStorage.getItem('katgroup-sound');
    // Default: OFF always; user must explicitly toggle ON
    enabledRef.current = isMobile ? false : stored === 'true';

    // Unlock AudioContext on first user gesture (browser policy)
    const unlock = () => {
      getCtx(); // creates + resumes context
    };
    document.addEventListener('click', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });

    // Global keydown → play note for ANY meaningful key
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (SKIP_KEYS.has(e.key)) return;

      // Use the key string as seed so same key → same note (musical memory)
      playKeySound(e.key);
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('click', unlock);
      document.removeEventListener('keydown', unlock);
    };
  }, [getCtx, playKeySound]);

  return { playNote, playKeySound, setEnabled, getEnabled };
}
