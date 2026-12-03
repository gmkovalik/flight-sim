// Synthesised engine, wind, weapons and warning sounds (Web Audio), plus spoken callouts.
export class Sound {
  constructor() { this.ok = false; this.vol = 0.8; this.lastSpeak = {}; }
  init() {
    if (this.ok) { this.ctx.resume(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = this.vol; this.master.connect(c.destination);
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 18000; this.lp.connect(this.master);
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.5 + b * 2; }
    this.noiseBuf = buf;
    const noise = () => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const chain = (src, type, f, q, g) => { const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const ga = c.createGain(); ga.gain.value = g; src.connect(fl); fl.connect(ga); ga.connect(this.lp); return { fl, ga }; };
    this.roar = chain(noise(), 'bandpass', 500, 0.7, 0);
    this.rumble = chain(noise(), 'lowpass', 160, 1, 0);
    this.wind = chain(noise(), 'bandpass', 800, 0.5, 0);
    this.ab = chain(noise(), 'lowpass', 300, 0.8, 0);
    const whine = c.createOscillator(); whine.type = 'sine'; whine.frequency.value = 3000; whine.start(); this.whine = chain(whine, 'lowpass', 9000, 0.5, 0); this.whineOsc = whine;
    const prop = c.createOscillator(); prop.type = 'sawtooth'; prop.frequency.value = 80; prop.start(); this.prop = chain(prop, 'lowpass', 400, 2, 0); this.propOsc = prop;
    const horn = c.createOscillator(); horn.type = 'square'; horn.frequency.value = 420; horn.start(); this.horn = chain(horn, 'lowpass', 1500, 0.5, 0);
    const tone = c.createOscillator(); tone.type = 'sine'; tone.frequency.value = 1050; tone.start(); this.tone = chain(tone, 'highpass', 200, 0.5, 0); this.toneOsc = tone;
    // gun: noise gated by a square LFO
    const gsrc = noise(); const gbp = c.createBiquadFilter(); gbp.type = 'bandpass'; gbp.frequency.value = 700; gbp.Q.value = 0.6;
    const gate = c.createGain(); gate.gain.value = 0; const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 40; const lfoG = c.createGain(); lfoG.gain.value = 0.5; lfo.connect(lfoG); lfoG.connect(gate.gain); lfo.start();
    this.gunOut = c.createGain(); this.gunOut.gain.value = 0;
    gsrc.connect(gbp); gbp.connect(gate); gate.connect(this.gunOut); this.gunOut.connect(this.lp); this.gunLfo = lfo;
    this.ok = true;
  }
  setVolume(v) { this.vol = v; if (this.ok) this.master.gain.value = v; }
  set(node, v, t = 0.08) { node.ga.gain.setTargetAtTime(v, this.ctx.currentTime, t); }
  update(s) {
    if (!this.ok) return;
    const pl = s.plane, inside = s.view === 'cockpit', t = this.ctx.currentTime;
    if (!pl || s.paused) { for (const n of [this.roar, this.rumble, this.wind, this.ab, this.whine, this.prop, this.horn, this.tone]) this.set(n, 0); this.gunOut.gain.setTargetAtTime(0, t, 0.02); return; }
    const n1 = pl.crashed ? 0 : pl.n1, jet = pl.spec.eng.type === 'turbofan', big = Math.min(1, pl.spec.mtow / 80000);
    this.lp.frequency.setTargetAtTime(inside ? 2400 : 16000, t, 0.1);
    if (jet) {
      this.set(this.roar, n1 * n1 * (0.35 + 0.25 * big)); this.roar.fl.frequency.setTargetAtTime(300 + n1 * 900, t, 0.2);
      this.set(this.whine, Math.max(0, n1 - 0.15) * 0.04); this.whineOsc.frequency.setTargetAtTime(1800 + n1 * 4200 * (pl.spec.mil ? 1.2 : 0.8), t, 0.3);
      this.set(this.rumble, n1 * 0.4); this.set(this.prop, 0);
    } else {
      const rpm = pl.propSpin;
      this.set(this.prop, n1 > 0.05 ? 0.12 + n1 * 0.15 : 0); this.propOsc.frequency.setTargetAtTime(Math.max(20, rpm * (pl.spec.eng.blades || 2) * 0.9), t, 0.1);
      this.prop.fl.frequency.setTargetAtTime(300 + n1 * 900, t, 0.2);
      this.set(this.rumble, n1 * 0.35); this.set(this.roar, pl.spec.eng.type === 'turboprop' ? n1 * 0.25 : n1 * 0.08); this.set(this.whine, pl.spec.eng.type === 'turboprop' ? n1 * 0.03 : 0);
    }
    this.set(this.ab, pl.abPos * 0.6);
    const v = Math.min(1, pl.V / 250);
    this.set(this.wind, v * v * (inside ? 0.35 : 0.5)); this.wind.fl.frequency.setTargetAtTime(400 + v * 1600, t, 0.2);
    const stall = !pl.onGround && pl.ias > 15 && (pl.stall > 0.05 || pl.alpha > pl.alphaS * 0.92);
    this.set(this.horn, stall ? 0.06 : 0, 0.02);
    const cs = s.combat;
    let tone = 0;
    if (cs && s.combatOn) {
      if (cs.mws > 0) { tone = (Math.floor(t * 8) % 2) * 0.12; this.toneOsc.frequency.value = 1400; }
      else if (cs.locked) { tone = 0.08; this.toneOsc.frequency.value = 1050; }
      else if (cs.lockT > 0) { tone = (Math.floor(t * 4) % 2) * 0.05; this.toneOsc.frequency.value = 700; }
    }
    this.set(this.tone, tone, 0.01);
    this.gunOut.gain.setTargetAtTime(s.firing ? 0.9 : 0, t, 0.01);
    if (s.firing) this.gunLfo.frequency.value = Math.min(60, pl.spec.weapons?.gun?.rps || 40);
  }
  play(name, dist = 0, size = 1) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime, att = 1 / (1 + dist / 600);
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(), g = c.createGain();
    src.connect(f); f.connect(g); g.connect(this.lp);
    const env = (peak, dur, ft, f0, f1) => { f.type = ft; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(peak * att, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); src.start(t, Math.random()); src.stop(t + dur + 0.05); };
    if (name === 'boom') env(1.4 * Math.min(2, size), 2.2, 'lowpass', 900, 60);
    else if (name === 'launch') env(0.8, 1.6, 'bandpass', 1400, 300);
    else if (name === 'hit') env(0.6, 0.15, 'bandpass', 2000, 800);
    else if (name === 'flare') env(0.3, 0.3, 'highpass', 3000, 1500);
    else if (name === 'touch') env(0.35 * size, 0.35, 'bandpass', 1200, 600);
    else if (name === 'gear') env(0.25, 0.8, 'lowpass', 300, 80);
    else if (name === 'gunfar') env(0.15, 0.3, 'bandpass', 500, 300);
    else if (name === 'click') env(0.15, 0.05, 'highpass', 3000, 2000);
    else if (name === 'complete') { const o = c.createOscillator(); o.frequency.value = 660; o.connect(g); g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8); f.disconnect(); o.start(); o.stop(t + 0.8); }
  }
  say(text, key = text, gap = 3) {
    if (!window.speechSynthesis) return;
    const now = performance.now() / 1000;
    if (this.lastSpeak[key] && now - this.lastSpeak[key] < gap) return;
    this.lastSpeak[key] = now;
    const u = new SpeechSynthesisUtterance(text); u.rate = 1.15; u.pitch = 0.8; u.volume = Math.min(1, this.vol + 0.2);
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
}
