/** Every sound is made here with Web Audio, so there's nothing to download. */
export function createAudio() {
  let context: AudioContext | null = null;
  let out: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let tuneEnds = 0;
  let on = true;

  const ready = () => {
    if (!on) return null;
    if (!context) {
      context = new AudioContext();
      out = context.createGain();
      out.gain.value = 0.5;
      out.connect(context.destination);
      noise = context.createBuffer(1, context.sampleRate * 0.5, context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    if (context.state === "suspended") void context.resume();
    return { c: context, out: out!, noise: noise! };
  };

  const tone = (frequency: number, at: number, length: number, volume: number, type: OscillatorType = "sine") => {
    const a = ready();
    if (!a) return;
    const oscillator = a.c.createOscillator();
    const gain = a.c.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(gain).connect(a.out);
    oscillator.start(at);
    oscillator.stop(at + length + 0.05);
  };

  const hush = (at: number, length: number, volume: number, frequency: number) => {
    const a = ready();
    if (!a) return;
    const source = a.c.createBufferSource();
    const filter = a.c.createBiquadFilter();
    const gain = a.c.createGain();
    source.buffer = a.noise;
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(a.out);
    source.start(at, Math.random() * 0.2, length);
  };

  /** A music box needs a bright overtone and a long ring. */
  const pluck = (note: number, at: number, volume = 0.12) => {
    const frequency = 440 * 2 ** ((note - 69) / 12);
    tone(frequency, at, 1.5, volume);
    tone(frequency * 3.01, at, 0.5, volume * 0.22);
  };

  return {
    setOn(value: boolean) {
      on = value;
      if (out && context) out.gain.setTargetAtTime(value ? 0.5 : 0, context.currentTime, 0.05);
    },
    step() {
      const a = ready();
      if (a) hush(a.c.currentTime, 0.07, 0.16, 1500 + Math.random() * 900);
    },
    whistle() {
      const a = ready();
      if (!a) return;
      for (const [start, length] of [[0, 0.28], [0.36, 0.8]]) {
        for (const f of [622, 740, 932]) tone(f, a.c.currentTime + start, length, 0.045, "triangle");
      }
    },
    gift(found: number) {
      const a = ready();
      if (!a) return;
      [0, 4, 7, 12].forEach((step, i) => pluck(72 + found + step, a.c.currentTime + i * 0.09));
    },
    /** A tower bell: low, slightly out of tune with itself, and slow to fade. */
    bell() {
      const a = ready();
      if (!a) return;
      for (const [ratio, length, volume] of [[0.5, 5, 0.1], [1, 4, 0.16], [1.19, 2.6, 0.08], [1.5, 2, 0.05], [2, 1.6, 0.07], [2.74, 0.7, 0.04]]) {
        tone(196 * ratio, a.c.currentTime, length, volume);
      }
    },
    boom() {
      const a = ready();
      if (a) hush(a.c.currentTime, 0.45, 0.3, 320);
    },
    /** Jingle Bells (1857), once through the chorus. */
    tune() {
      const a = ready();
      if (!a || a.c.currentTime < tuneEnds) return;
      const notes: [number, number][] = [
        [76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
        [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5], [79, 1], [79, 1], [77, 1], [74, 1], [72, 4],
      ];
      let at = a.c.currentTime + 0.1;
      for (const [note, beats] of notes) {
        pluck(note, at);
        if (beats >= 2) pluck(note - 12, at, 0.06);
        at += beats * 0.27;
      }
      tuneEnds = at;
    },
    close() {
      void context?.close();
      context = null;
    },
  };
}
export type Audio = ReturnType<typeof createAudio>;
