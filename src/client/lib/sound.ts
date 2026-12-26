let audioCtx: AudioContext | undefined;

export function playQuotaChime(tone: 'warning' | 'reset'): void {
  try {
    const ctx = (audioCtx ??= new AudioContext());
    void ctx.resume().catch(() => {});
    const notes = tone === 'reset' ? [523.25, 659.25] : [523.25, 392.0];
    notes.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.12;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  } catch {
    // No audio output available
  }
}
