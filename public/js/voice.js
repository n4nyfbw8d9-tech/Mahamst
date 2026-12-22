// Ears (Web Speech API) and mouth (server TTS if configured, else the phone's voice).
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export class Ears {
  supported = !!Recognition;
  enabled = false;   // user wants the mic on
  paused = false;    // muted while the hamster talks
  lang = 'en-US';
  onFinal = () => {};
  onPartial = () => {};
  onState = () => {};

  set(enabled) { this.enabled = enabled; enabled ? this.start() : this.stop(); }
  pause() { this.paused = true; this.stop(); }
  resume() { this.paused = false; this.onState('idle'); if (this.enabled) this.start(); }
  setLang(lang) { this.lang = lang; this.stop(); this.start(); }

  start() {
    if (!this.supported || !this.enabled || this.paused || this.rec) return;
    const rec = new Recognition();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    let pending = '', done = 0, timer;
    const flush = () => {
      clearTimeout(timer);
      const text = pending.trim();
      pending = '';
      if (text && this.rec === rec) {
        this.stop();
        this.onFinal(text);
        setTimeout(() => this.start(), 250);
      }
    };
    rec.onresult = (e) => {
      let text = '', final = false;
      for (let i = done; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) { final = true; done = i + 1; }
      }
      pending = text;
      this.onPartial(text);
      clearTimeout(timer);
      // iOS often never marks a result final, so silence also ends the turn.
      if (final) flush(); else timer = setTimeout(flush, 900);
    };
    rec.onstart = () => this.onState('listening');
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { this.enabled = false; this.onState('blocked'); }
      if (e.error === 'language-not-supported') { this.enabled = false; this.onState('nolang'); }
    };
    rec.onend = () => {
      clearTimeout(timer);
      if (this.rec !== rec) return;
      this.rec = null;
      this.onState('idle');
      setTimeout(() => this.start(), 300);
    };
    this.rec = rec;
    try { rec.start(); } catch { this.rec = null; }
  }

  stop() {
    const rec = this.rec;
    this.rec = null;
    try { rec?.abort(); } catch { /* already stopped */ }
    this.onState('idle');
  }
}

export class Mouth {
  queue = [];
  speaking = false;
  useServer = false;
  muted = false;
  lang = 'en-US';
  passcode = '';
  generation = 0;
  onStart = () => {};
  onEnd = () => {};

  // Must be called from a tap: iOS only allows audio after a user gesture.
  unlock() {
    this.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    this.ctx.resume();
    this.analyser ||= this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.samples = new Uint8Array(512);
    if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(' '));
  }

  say(text) {
    text = text.replace(/[*_#]|\p{Extended_Pictographic}/gu, '').trim();
    if (!text || this.muted) return;
    this.queue.push({ text, audio: this.useServer ? this.fetchAudio(text) : null });
    if (!this.speaking) this.next();
  }

  async fetchAudio(text) {
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-passcode': this.passcode },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) return null;
      return await this.ctx.decodeAudioData(await res.arrayBuffer());
    } catch { return null; }
  }

  async next() {
    const item = this.queue.shift();
    if (!item) {
      if (this.speaking) { this.speaking = false; this.onEnd(); }
      return;
    }
    if (!this.speaking) { this.speaking = true; this.onStart(); }
    const gen = this.generation;
    const done = () => { if (gen === this.generation) this.next(); };
    const buffer = item.audio && (await item.audio);
    if (gen !== this.generation) return;
    if (buffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = 1.22; // small-animal voice
      src.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.source = src;
      src.onended = done;
      src.start();
    } else if (window.speechSynthesis) {
      const u = new SpeechSynthesisUtterance(item.text);
      const lang = /[\u0600-\u06ff]/.test(item.text) ? 'ar' : this.lang.slice(0, 2);
      const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang));
      if (voice) u.voice = voice;
      u.lang = voice?.lang || this.lang;
      u.pitch = 1.8;
      u.rate = 1.08;
      // Safari sometimes never fires onend, so keep a watchdog.
      let finished = false;
      const finish = () => { if (!finished) { finished = true; clearTimeout(watchdog); done(); } };
      const watchdog = setTimeout(finish, 2000 + item.text.length * 110);
      u.onend = u.onerror = finish;
      this.utterance = u; // keep a reference or Safari drops the events
      speechSynthesis.speak(u);
    } else done();
  }

  stop() {
    this.generation++;
    this.queue = [];
    try { this.source?.stop(); } catch { /* not started */ }
    this.source = null;
    window.speechSynthesis?.cancel();
    if (this.speaking) { this.speaking = false; this.onEnd(); }
  }

  // 0..1 lip-sync value for this frame
  level(time) {
    if (!this.speaking) return 0;
    if (this.source && this.analyser) {
      this.analyser.getByteTimeDomainData(this.samples);
      let sum = 0;
      for (const v of this.samples) sum += ((v - 128) / 128) ** 2;
      return Math.min(1, Math.sqrt(sum / this.samples.length) * 6);
    }
    // the phone's own voices expose no audio, so approximate syllables
    return 0.15 + 0.75 * Math.abs(Math.sin(time * 11) * Math.sin(time * 4.3 + 1));
  }
}
