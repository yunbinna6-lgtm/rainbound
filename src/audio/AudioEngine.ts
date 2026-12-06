// All sound is made here, in the browser, from noise and oscillators (Web Audio API): no recorded samples and
// no third-party music, so nothing in it carries anyone else's copyright.
//
//   rain      pink noise, a hiss and a body; drops ticking on nearby surfaces; muffled inside a cloud
//   wind      band-passed noise that rises with speed, with gusts
//   city      a low hum, cars passing, now and then a train and a level-crossing bell far off
//   thunder   distant rumbles in a downpour
//   music     a slow generative piano over a soft pad, brighter above the clouds

export interface AudioScene {
  turn?: number;         // -1..1 (left +)
  /** how close walls are on the left and right (0 far .. 1 brushing past), for the rush of passing buildings */
  wallLeft?: number; wallRight?: number;
  rain: number;          // 0..1 precipitation at the listener (0 above the clouds)
  speed: number;         // m/s
  maxSpeed: number;
  altitude: number;      // above ground (m)
  inCloud: number;       // 0..1
  aboveClouds: number;   // 0..1
  storm: number;         // 0..1
  resting: boolean;      // sitting or lying on a roof
  night: number;         // 0..1
  nearSurface: number;   // 0..1, a roof or a wall close by (drops ticking)
}

const NOTE = (n: number) => 440 * 2 ** ((n - 69) / 12);

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private ambience!: GainNode;
  private nodes: Record<string, AudioNode & { gain?: AudioParam; frequency?: AudioParam }> = {};
  private reverb!: ConvolverNode;
  private noise!: { white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer };
  private musicVolume = 0.6;
  private ambienceVolume = 0.8;
  private nextNote = 0;
  private chord = 0;
  private chordTime = 0;
  private dropTimer = 0;
  private carTimer = 4;
  private trainTimer = 40;
  private thunderTimer = 25;
  muted = false;

  /** Must be called from a user gesture (the Play button). */
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = this.ctx = new AudioContext({ latencyHint: 'playback' });
    this.noise = { white: this.makeNoise('white'), pink: this.makeNoise('pink'), brown: this.makeNoise('brown') };
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.02; comp.release.value = 0.4;
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    this.master.connect(comp).connect(ctx.destination);
    this.music = ctx.createGain(); this.music.gain.value = this.musicVolume; this.music.connect(this.master);
    this.ambience = ctx.createGain(); this.ambience.gain.value = this.ambienceVolume; this.ambience.connect(this.master);
    this.reverb = ctx.createConvolver(); this.reverb.buffer = this.makeImpulse(4.2, 2.4);
    const wet = ctx.createGain(); wet.gain.value = 0.55; this.reverb.connect(wet).connect(this.music);

    // ---- rain: hiss (high) and body (low), both through a muffling filter (clouds)
    const rainMuffle = ctx.createBiquadFilter(); rainMuffle.type = 'lowpass'; rainMuffle.frequency.value = 12000; rainMuffle.connect(this.ambience);
    this.nodes.rainMuffle = rainMuffle;
    this.nodes.rainHiss = this.loop('pink', [['highpass', 1200, 0.5], ['peaking', 5200, 0.7, 4]], rainMuffle);
    this.nodes.rainBody = this.loop('brown', [['lowpass', 900, 0.4], ['highpass', 120, 0.5]], rainMuffle);
    this.nodes.rainRoof = this.loop('white', [['bandpass', 2600, 0.6]], rainMuffle); // the patter on a roof close by
    // ---- wind
    const windBand = ctx.createBiquadFilter(); windBand.type = 'bandpass'; windBand.frequency.value = 400; windBand.Q.value = 0.9;
    this.nodes.windBand = windBand;
    this.nodes.wind = this.loop('pink', [], windBand);
    // the wind is panned by the turn (the air comes round the outside of it)
    const windPan = ctx.createStereoPanner();
    this.windPan = windPan;
    windBand.connect(windPan).connect(this.ambience);
    this.nodes.windLow = this.loop('brown', [['lowpass', 220, 0.7]], this.ambience);
    // ---- city hum
    this.nodes.city = this.loop('brown', [['lowpass', 260, 0.6], ['highpass', 40, 0.5]], this.ambience);
    // ---- above the clouds: a high, airy pad
    this.nodes.air = this.loop('pink', [['bandpass', 3200, 2.5]], this.ambience);
    // ---- music pad (soft, sustained)
    this.nodes.pad = this.makePad();
    for (const k of ['rainHiss', 'rainBody', 'rainRoof', 'wind', 'windLow', 'city', 'air']) (this.nodes[k] as GainNode).gain.value = 0;
    this.nextNote = ctx.currentTime + 2;
  }

  private makeNoise(kind: 'white' | 'pink' | 'brown') {
    const ctx = this.ctx!, len = ctx.sampleRate * 6, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === 'white') d[i] = w * 0.5;
        else if (kind === 'pink') {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
        } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      }
      // a short crossfade at the loop point
      const f = 2048;
      for (let i = 0; i < f; i++) { const t = i / f; d[i] = d[i] * t + d[len - f + i] * (1 - t); }
    }
    return buf;
  }

  private makeImpulse(seconds: number, decay: number) {
    const ctx = this.ctx!, len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay * (i < 200 ? i / 200 : 1);
    }
    return buf;
  }

  /** A looping noise through a chain of filters into a gain (returned) into `out`. */
  private loop(kind: 'white' | 'pink' | 'brown', filters: [BiquadFilterType, number, number, number?][], out: AudioNode) {
    const ctx = this.ctx!, src = ctx.createBufferSource();
    src.buffer = this.noise[kind]; src.loop = true;
    src.playbackRate.value = 0.97 + Math.random() * 0.06;
    let node: AudioNode = src;
    for (const [type, freq, q, gain] of filters) {
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; if (gain != null) f.gain.value = gain;
      node.connect(f); node = f;
    }
    const g = ctx.createGain(); g.gain.value = 0;
    node.connect(g).connect(out);
    src.start(ctx.currentTime + Math.random() * 0.1, Math.random() * 5);
    return g;
  }

  private makePad() {
    const ctx = this.ctx!, g = ctx.createGain(); g.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3;
    g.connect(lp).connect(this.music); lp.connect(this.reverb);
    this.padOscs = [];
    for (let i = 0; i < 4; i++) {
      // two slightly detuned saws per voice, softened by the low-pass: a string pad rather than a test tone
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = -6 + 4 * i;
      const og = ctx.createGain(); og.gain.value = 0.045;
      o.connect(og).connect(g); o.start();
      this.padOscs.push(o);
    }
    this.padFilter = lp;
    return g;
  }
  private padOscs: OscillatorNode[] = [];
  private padFilter!: BiquadFilterNode;
  private windPan!: StereoPannerNode;
  private passTimer = 0;

  setVolumes(music: number, ambience: number) {
    this.musicVolume = music; this.ambienceVolume = ambience;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime(this.muted ? 0 : music, t, 0.2);
    this.ambience.gain.setTargetAtTime(this.muted ? 0 : ambience, t, 0.2);
  }
  setMuted(m: boolean) { this.muted = m; this.setVolumes(this.musicVolume, this.ambienceVolume); }
  suspend() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }

  private set(name: string, value: number, tau = 0.4) {
    const n = this.nodes[name] as GainNode;
    if (n && this.ctx) n.gain.setTargetAtTime(value, this.ctx.currentTime, tau);
  }

  update(dt: number, s: AudioScene) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const below = 1 - s.aboveClouds;
    const rain = s.rain * below;
    // rain: louder near the ground and on roofs, muffled in a cloud
    const nearGround = 1 / (1 + s.altitude / 60);
    this.set('rainHiss', rain * (0.14 + 0.12 * nearGround) * (1 - 0.5 * s.inCloud));
    this.set('rainBody', rain * rain * (0.18 + 0.14 * nearGround));
    this.set('rainRoof', rain * s.nearSurface * 0.05);
    (this.nodes.rainMuffle as BiquadFilterNode).frequency.setTargetAtTime(s.inCloud > 0.5 ? 2200 : 12000 - 6000 * s.inCloud, t, 0.6);
    // wind: with speed, plus a breath of it in a storm and on a roof
    const v = Math.min(1, s.speed / Math.max(8, s.maxSpeed));
    const gust = 0.6 + 0.4 * Math.sin(t * 0.37) * Math.sin(t * 0.11 + 1);
    this.set('wind', (0.02 + 0.5 * v * v + 0.06 * s.storm * gust + 0.04 * s.aboveClouds) * (s.resting ? 0.6 : 1), 0.25);
    (this.nodes.windBand as BiquadFilterNode).frequency.setTargetAtTime(280 + 1400 * v + 200 * gust, t, 0.3);
    this.set('windLow', 0.1 * v + 0.05 * s.storm * gust, 0.3);
    this.windPan.pan.setTargetAtTime(-(s.turn ?? 0) * 0.45, t, 0.3);
    // passing close to a building: a rush of air on that side, rising and falling with the gap
    this.passTimer -= dt;
    const near = Math.max(s.wallLeft ?? 0, s.wallRight ?? 0);
    if (this.passTimer < 0 && near > 0.35 && v > 0.25) {
      this.passTimer = 0.45 + Math.random() * 0.3;
      const side = (s.wallLeft ?? 0) > (s.wallRight ?? 0) ? -0.8 : 0.8, at = t + 0.01, dur = 0.9;
      const b = this.burst('pink', at, dur, 0, ['bandpass', 700 + 900 * v, 1.2], 300, side);
      b.g.gain.linearRampToValueAtTime(0.09 * near * v, at + 0.3); b.g.gain.exponentialRampToValueAtTime(0.0001, at + dur); b.start();
    }
    // the city fades as one rises and is gone above the clouds
    const cityNear = 1 / (1 + s.altitude / 120);
    this.set('city', (0.05 + 0.1 * cityNear) * below * (1 - 0.5 * s.inCloud), 1);
    this.set('air', 0.025 * s.aboveClouds, 1.5);

    this.carTimer -= dt; this.trainTimer -= dt; this.thunderTimer -= dt; this.dropTimer -= dt;
    if (this.carTimer < 0) { this.carTimer = 2 + Math.random() * 6; if (cityNear > 0.25 && below > 0.5) this.car(cityNear * (0.5 + 0.5 * rain)); }
    if (this.trainTimer < 0) { this.trainTimer = 55 + Math.random() * 70; if (below > 0.5) this.train(0.4 * cityNear + 0.15); }
    if (this.thunderTimer < 0) { this.thunderTimer = 18 + Math.random() * 30; if (s.storm > 0.4) this.thunder(s.storm * (0.5 + 0.5 * below)); }
    // drops ticking on surfaces close by
    while (this.dropTimer < 0 && rain > 0.05 && s.nearSurface > 0.05) { this.dropTimer += 0.02 + (1 - rain) * 0.12 + Math.random() * 0.05; this.drop(rain * s.nearSurface); }
    if (this.dropTimer < -1) this.dropTimer = 0;
    this.updateMusic(dt, s);
  }

  // ---------------------------------------------------------------- events
  private burst(kind: 'white' | 'pink' | 'brown', at: number, dur: number, gain: number, filter: [BiquadFilterType, number, number], sweepTo?: number, pan = 0) {
    const ctx = this.ctx!, src = ctx.createBufferSource(); src.buffer = this.noise[kind];
    const f = ctx.createBiquadFilter(); f.type = filter[0]; f.frequency.setValueAtTime(filter[1], at); f.Q.value = filter[2];
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at);
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    src.connect(f).connect(g).connect(p).connect(this.ambience);
    return { src, g, at, dur, gain, start: () => { src.start(at, Math.random() * 4); src.stop(at + dur + 0.1); } };
  }
  private drop(level: number) {
    const ctx = this.ctx!, at = ctx.currentTime + Math.random() * 0.02;
    const b = this.burst('white', at, 0.03, 0, ['bandpass', 2500 + Math.random() * 4000, 4], undefined, Math.random() * 1.6 - 0.8);
    b.g.gain.linearRampToValueAtTime(0.05 * level * (0.4 + Math.random()), at + 0.002);
    b.g.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
    b.start();
  }
  private car(level: number) {
    const ctx = this.ctx!, at = ctx.currentTime, dur = 2.5 + Math.random() * 2;
    const b = this.burst('pink', at, dur, 0, ['bandpass', 500, 0.8], 900 + Math.random() * 600, Math.random() * 2 - 1);
    b.g.gain.linearRampToValueAtTime(0.05 * level, at + dur * 0.45);
    b.g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    b.start();
  }
  private train(level: number) {
    const ctx = this.ctx!, at = ctx.currentTime, dur = 11;
    const pan = Math.random() * 1.4 - 0.7;
    // the rumble of the train passing far off
    const r = this.burst('brown', at, dur, 0, ['lowpass', 180, 0.7], 320, pan);
    r.g.gain.linearRampToValueAtTime(0.18 * level, at + dur * 0.5);
    r.g.gain.linearRampToValueAtTime(0.0001, at + dur);
    r.start();
    // the wheels over the rail joints: pairs of soft knocks
    for (let k = 0; k < 14; k++) {
      const tk = at + 1.5 + k * 0.62;
      for (const d of [0, 0.13]) {
        const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
        o.type = 'sine'; o.frequency.setValueAtTime(95, tk + d); o.frequency.exponentialRampToValueAtTime(55, tk + d + 0.08);
        const env = Math.sin(Math.PI * k / 14) * 0.12 * level;
        g.gain.setValueAtTime(0.0001, tk + d); g.gain.linearRampToValueAtTime(env, tk + d + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, tk + d + 0.12);
        p.pan.value = pan; o.connect(g).connect(p).connect(this.ambience); o.start(tk + d); o.stop(tk + d + 0.15);
      }
    }
    // and, sometimes, a level-crossing bell (two alternating tones, far away)
    if (Math.random() < 0.6) {
      for (let k = 0; k < 16; k++) {
        const tk = at + k * 0.42, o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(), p = ctx.createStereoPanner();
        o.type = 'triangle'; o.frequency.value = k % 2 ? 740 : 880; o2.type = 'sine'; o2.frequency.value = (k % 2 ? 740 : 880) * 2.76;
        f.type = 'lowpass'; f.frequency.value = 2200;
        const env = 0.035 * level * Math.min(1, (16 - k) / 4);
        g.gain.setValueAtTime(0.0001, tk); g.gain.linearRampToValueAtTime(env, tk + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, tk + 0.38);
        p.pan.value = -pan;
        o.connect(g); o2.connect(g); g.connect(f).connect(p).connect(this.ambience); o.start(tk); o2.start(tk); o.stop(tk + 0.4); o2.stop(tk + 0.4);
      }
    }
  }
  private thunder(level: number) {
    const ctx = this.ctx!, at = ctx.currentTime + 0.5, dur = 6 + Math.random() * 4;
    const b = this.burst('brown', at, dur, 0, ['lowpass', 400, 0.5], 60, Math.random() * 1.6 - 0.8);
    b.g.gain.linearRampToValueAtTime(0.35 * level, at + 0.6);
    b.g.gain.setTargetAtTime(0.12 * level, at + 1, 0.8);
    b.g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    b.start();
  }

  // ---------------------------------------------------------------- music
  // A slow progression in D major; chords as MIDI notes. The piano picks from the chord, sparsely.
  private static CHORDS = [
    [50, 57, 62, 64, 66, 69, 73],   // Dmaj9
    [47, 54, 59, 62, 66, 69, 71],   // Bm9
    [43, 50, 55, 59, 62, 66, 69],   // Gmaj7
    [45, 52, 57, 61, 64, 66, 71],   // A6/9
    [42, 49, 54, 57, 61, 64, 69],   // F#m7
    [43, 50, 55, 59, 64, 66, 71],   // Gmaj7(13)
  ];

  private updateMusic(dt: number, s: AudioScene) {
    const ctx = this.ctx!, t = ctx.currentTime;
    this.chordTime += dt;
    if (this.chordTime > 9) { this.chordTime = 0; this.chord = (this.chord + 1) % AudioEngine.CHORDS.length; this.setPadChord(); }
    // more notes and a brighter register above the clouds and while resting; fewer in a storm
    const busy = 0.35 + 0.35 * s.aboveClouds + 0.2 * (s.resting ? 1 : 0) - 0.15 * s.storm;
    this.set('pad', 0.05 + 0.05 * s.aboveClouds + 0.03 * (s.resting ? 1 : 0), 3);
    this.padFilter.frequency.setTargetAtTime(700 + 1600 * s.aboveClouds, t, 2);
    if (t >= this.nextNote) {
      const chord = AudioEngine.CHORDS[this.chord];
      const high = s.aboveClouds > 0.5 ? 12 : 0;
      const n = chord[2 + Math.floor(Math.random() * (chord.length - 2))] + high + (Math.random() < 0.3 ? 12 : 0);
      this.piano(n, t + 0.01, 0.09 + Math.random() * 0.05);
      if (Math.random() < 0.25) this.piano(chord[0] + 12, t + 0.01, 0.06); // a low note under it, sometimes
      const gap = (1.2 + Math.random() * 2.4) / Math.max(0.2, busy);
      this.nextNote = t + gap;
    }
  }

  private setPadChord() {
    if (!this.ctx) return;
    const c = AudioEngine.CHORDS[this.chord], t = this.ctx.currentTime;
    this.padOscs.forEach((o, i) => o.frequency.setTargetAtTime(NOTE(c[i + 1] - (i < 2 ? 0 : 12) + 0.03 * i), t, 2.5));
  }

  /** A soft felt-piano voice: a few partials, slightly inharmonic, a fast attack and a long decay. */
  private piano(midi: number, at: number, vel: number) {
    const ctx = this.ctx!, f0 = NOTE(midi);
    const out = ctx.createGain(); out.gain.value = 1;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800 + vel * 6000; lp.Q.value = 0.2;
    const pan = ctx.createStereoPanner(); pan.pan.value = (midi - 62) / 30;
    out.connect(lp).connect(pan); pan.connect(this.music); pan.connect(this.reverb);
    const partials = [[1, 1], [2.003, 0.38], [3.008, 0.16], [4.02, 0.07], [5.04, 0.03]];
    const decay = 2.5 + (72 - midi) * 0.06;
    for (const [mult, amp] of partials) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f0 * mult;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vel * amp, at + 0.006);
      g.gain.exponentialRampToValueAtTime(vel * amp * 0.3, at + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, at + decay / mult ** 0.5);
      o.connect(g).connect(out);
      o.start(at); o.stop(at + decay + 0.1);
    }
  }

  /** Small cues for actions. */
  cue(name: 'takeoff' | 'land' | 'bump' | 'clouds') {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const at = ctx.currentTime;
    if (name === 'takeoff') {
      const b = this.burst('pink', at, 1.2, 0, ['bandpass', 300, 0.8], 1400);
      b.g.gain.linearRampToValueAtTime(0.12, at + 0.25); b.g.gain.exponentialRampToValueAtTime(0.0001, at + 1.2); b.start();
    } else if (name === 'land') {
      const b = this.burst('brown', at, 0.4, 0, ['lowpass', 500, 0.7], 120);
      b.g.gain.linearRampToValueAtTime(0.2, at + 0.02); b.g.gain.exponentialRampToValueAtTime(0.0001, at + 0.4); b.start();
    } else if (name === 'bump') {
      const b = this.burst('brown', at, 0.25, 0, ['lowpass', 300, 0.7]);
      b.g.gain.linearRampToValueAtTime(0.15, at + 0.01); b.g.gain.exponentialRampToValueAtTime(0.0001, at + 0.25); b.start();
    } else if (name === 'clouds') {
      // breaking through: a rising chord
      const c = AudioEngine.CHORDS[0];
      [0, 0.35, 0.7, 1.05].forEach((d, i) => this.piano(c[3 + i] + 12, at + d, 0.1));
    }
  }
}
