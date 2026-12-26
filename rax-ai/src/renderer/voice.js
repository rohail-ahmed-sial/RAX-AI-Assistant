'use strict';
// Microphone in, voice out.
const Voice = {
  mic: null, out: null, playing: null, token: 0, kick: 0,

  async startMic() {
    this.stopMic();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ctx = new AudioContext({ sampleRate: 16000 });
    await ctx.audioWorklet.addModule('mic-worklet.js');
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 0 });
    node.port.onmessage = (e) => rax.audio(e.data);
    const an = ctx.createAnalyser();
    an.fftSize = 256; an.smoothingTimeConstant = 0.72;
    src.connect(node); src.connect(an);
    stream.getAudioTracks()[0].onended = () => { this.stopMic(); this.onLost && this.onLost(); };
    this.mic = { stream, ctx, an, data: new Uint8Array(an.frequencyBinCount) };
  },
  stopMic() { if (this.mic) { this.mic.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); }); this.mic.ctx.close(); this.mic = null; } },

  // Fills 24 bands from whichever sound matters right now.
  bands(state) {
    return (out) => {
      const src = state() === 'listening' ? this.mic : state() === 'speaking' && this.playing && this.playing.an ? this.playing : null;
      if (src) {
        src.an.getByteFrequencyData(src.data);
        for (let i = 0; i < 24; i++) { const j = 1 + Math.floor(Math.pow(i / 24, 1.5) * (src.data.length * 0.75)); out[i] = Math.min(1, Math.max(0, (src.data[j] - 60) / 170)); }
      } else if (state() === 'speaking') {
        // Windows voices give no sound data, only word marks, so each word gives a push.
        this.kick *= 0.9;
        for (let i = 0; i < 24; i++) out[i] = this.kick * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + performance.now() / 130)));
      } else out.fill(0);
    };
  },

  chime() {
    const c = this.out || (this.out = new AudioContext());
    [660, 990].forEach((f, i) => {
      const o = c.createOscillator(); const g = c.createGain(); const t = c.currentTime + i * 0.09;
      o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.18);
    });
  },

  voices() { return speechSynthesis.getVoices(); },
  pick(text, wanted) {
    const all = this.voices();
    const lang = /[\u0600-\u06ff]/.test(text) ? 'ur' : /[\u0900-\u097f]/.test(text) ? 'hi' : 'en';
    if (lang !== 'en') return { lang, voice: all.find((v) => v.lang.toLowerCase().startsWith(lang)) };
    return { lang, voice: all.find((v) => v.name === wanted) || all.find((v) => /george|ryan|thomas/i.test(v.name)) || all.find((v) => /david|guy|mark/i.test(v.name)) || all.find((v) => v.lang.startsWith('en')) || all[0] };
  },
  clean(t) { return t.replace(/https?:\/\/\S+/g, 'the link').replace(/[*_#`>|]/g, '').replace(/\s+/g, ' ').trim(); },
  split(t) {
    const out = [];
    for (const s of t.match(/[^.!?۔।]+[.!?۔।]*\s*/g) || [t]) { if (out.length && (out[out.length - 1] + s).length < 220) out[out.length - 1] += s; else out.push(s); }
    return out.map((s) => s.trim()).filter(Boolean);
  },

  // Speaks, then calls done() unless something interrupted it.
  async say(text, { settings, keys, system = false }, done, notice) {
    const my = ++this.token;
    this.silence(false);
    text = this.clean(text);
    if (!text) { done(); return; }
    const { lang, voice } = this.pick(text, settings.systemVoice);
    const natural = keys.gemini && !system && (settings.voice === 'gemini' || (settings.voice === 'auto' && lang !== 'en' && !voice));
    if (natural) {
      try { await this.sayNatural(text, my, settings.speechRate); if (my === this.token) done(); return; } catch (e) { if (my !== this.token) return; notice(`${e.message} Using the Windows voice instead.`); }
    }
    if (!voice || (lang !== 'en' && !voice)) {
      notice(lang === 'en' ? 'Windows has no voice installed, so I can only show replies.' : 'Windows has no Urdu or Hindi voice. Choose the natural voice in Settings to hear this aloud.');
      done();
      return;
    }
    await this.saySystem(text, voice, my, settings.speechRate);
    if (my === this.token) done();
  },
  saySystem(text, voice, my, rate) {
    return new Promise((resolve) => {
      const parts = this.split(text);
      const next = () => {
        if (my !== this.token || !parts.length) { resolve(); return; }
        const u = new SpeechSynthesisUtterance(parts.shift());
        u.voice = voice; u.lang = voice.lang; u.rate = rate || 1;
        u.onboundary = () => { this.kick = 0.8; };
        u.onstart = () => { this.kick = 0.8; };
        const guard = setTimeout(go, 4000 + u.text.length * 180);
        let went = false;
        function go() { if (went) return; went = true; clearTimeout(guard); next(); }
        u.onend = go; u.onerror = go;
        speechSynthesis.speak(u);
      };
      next();
    });
  },
  async sayNatural(text, my, rate) {
    const c = this.out || (this.out = new AudioContext());
    const parts = this.split(text);
    const fetchPart = (i) => (i < parts.length ? rax.voice(parts[i]).then((b) => c.decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))) : null);
    let coming = fetchPart(0);
    for (let i = 0; i < parts.length; i++) {
      const audio = await coming;
      if (my !== this.token) return;
      coming = fetchPart(i + 1);
      if (coming) coming.catch(() => {});
      const an = c.createAnalyser(); an.fftSize = 512; an.smoothingTimeConstant = 0.7;
      const s = c.createBufferSource(); s.buffer = audio; s.playbackRate.value = rate || 1; s.connect(an).connect(c.destination);
      this.playing = { an, data: new Uint8Array(an.frequencyBinCount), s };
      await new Promise((r) => { s.onended = r; s.start(); });
      this.playing = null;
      if (my !== this.token) return;
    }
  },
  silence(cancel = true) {
    if (cancel) this.token++;
    speechSynthesis.cancel();
    if (this.playing) { try { this.playing.s.stop(); } catch { /* already over */ } this.playing = null; }
  },
};
