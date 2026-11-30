/**
 * Lightweight, zero-dependency Web Audio API sound synthesizer.
 *
 * Produces crisp, pleasant UI feedback tones without external .mp3/.wav files:
 * - playAddToCartSound(): Subtle tactile pop/bubble when items are added to cart.
 * - playSuccessChime(): Warm harmonic chord for successful order / booking.
 * - playNotificationSound(): Gentle double alert for notifications/toasts.
 *
 * Defensive: Gracefully no-ops in Node.js/jsdom test environments and handles
 * browser autoplay restrictions without throwing exceptions.
 */

const STORAGE_KEY = "pb_sound_enabled";

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/** Check if UI sounds are enabled (defaults to true). */
export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val !== "false";
  } catch {
    return true;
  }
}

/** Toggle UI sounds on or off. */
export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // localStorage might be unavailable in private mode
  }
}

/**
 * Tactile "pop" sound for cart interactions (e.g. Add to Cart).
 * Short pitch drop (600Hz -> 280Hz) over 70ms with fast exponential decay.
 */
export function playAddToCartSound(): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(650, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.07);

    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.08);
  } catch {
    // Audio errors must never interrupt application execution
  }
}

/**
 * Celebratory 3-note ascending chime for successful order or booking.
 * Notes: C5 (523Hz) -> E5 (659Hz) -> G5 (784Hz) with soft acoustic decay.
 */
export function playSuccessChime(): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const notes = [
      { freq: 523.25, time: 0.0 }, // C5
      { freq: 659.25, time: 0.1 }, // E5
      { freq: 783.99, time: 0.2 }, // G5
    ];

    const baseTime = ctx.currentTime;

    notes.forEach(({ freq, time }) => {
      const start = baseTime + time;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle"; // Warm, bell-like tone
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.5);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + 0.55);
    });
  } catch {
    // Silently ignore audio playback errors
  }
}

/**
 * Subtle double-pulse alert chime for notifications or admin actions.
 */
export function playNotificationSound(): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const pulses = [
      { start: now, freq: 880, dur: 0.08 },
      { start: now + 0.12, freq: 1174.66, dur: 0.1 },
    ];

    pulses.forEach(({ start, freq, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.15, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  } catch {
    // Silently ignore
  }
}
