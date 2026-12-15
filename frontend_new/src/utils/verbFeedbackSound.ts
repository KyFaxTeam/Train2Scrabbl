const STORAGE_KEY = 'faizers-verb-feedback-sound';
export const SOUND_PREFERENCE_EVENT = 'faizers:sound-preference';
let audio: AudioContext | null = null;
let sessionPreference = true;
const contexts = new Set<AudioContext>();

export function feedbackSoundEnabled(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { return sessionPreference; }
}

export function saveFeedbackSoundPreference(enabled: boolean): void {
  sessionPreference = enabled;
  try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch { /* Keep this session's preference. */ }
  if (!enabled) {
    for (const context of contexts) {
      if (context.state === 'running') void context.suspend().catch(() => undefined);
    }
  }
  window.dispatchEvent(new Event(SOUND_PREFERENCE_EVENT));
}

/** Shared by answer signals, quiz chimes and ceremonies, so mute also stops a current sound. */
export function registerSoundContext(context: AudioContext): void {
  if (contexts.has(context)) return;
  contexts.add(context);
  context.addEventListener('statechange', () => {
    if (context.state === 'closed') contexts.delete(context);
  });
}

/** Called on a user gesture so the later debounced signal also works on mobile. */
export function prepareFeedbackAudio(): void {
  try {
    if (!feedbackSoundEnabled()) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!audio || audio.state === 'closed') { audio = new AudioCtx(); registerSoundContext(audio); }
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  } catch { /* Sound never blocks the exercise. */ }
}

export function playInvalidWordSignal(): void {
  try {
    if (!feedbackSoundEnabled() || !audio || audio.state !== 'running') return;
    const start = audio.currentTime;
    for (const [offset, frequency] of [[0, 330], [0.16, 247]]) {
      const oscillator = audio.createOscillator(), gain = audio.createGain();
      oscillator.type = 'sine'; oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start + offset);
      gain.gain.linearRampToValueAtTime(0.045, start + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + offset + 0.12);
      oscillator.connect(gain); gain.connect(audio.destination);
      oscillator.start(start + offset); oscillator.stop(start + offset + 0.13);
    }
  } catch { /* The visual/text feedback remains available. */ }
}
