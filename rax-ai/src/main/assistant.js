'use strict';
// Conversation flow: listen, understand, act, answer. Knows nothing about
// windows; main.js supplies the screen, the microphone process and the tools.
const { think, runTool, SPECIALISTS } = require('./agent');
const { quick, stripWake, yesNo } = require('./quick');

class Assistant {
  constructor({ store, providers, ui, speech, base }) {
    Object.assign(this, { store, providers, ui, speech, base });
    this.state = 'idle';
    this.abort = null;
    this.asking = null;
    this.muted = false;
    this.chat = store.history.slice(-10).map((h) => ({ role: h.role, content: h.text }));
    this.byVoice = false;
  }

  setState(state, note = '') { this.state = state; this.ui('state', { state, note }); }
  // Back to waiting for "Hey Rax", or fully quiet when the wake word is off.
  rest() {
    this.setState('idle');
    this.speech.mode(this.store.settings.wakeWord && !this.muted ? 'wake' : 'off');
  }
  listen({ patience = 7, note = '' } = {}) {
    if (this.muted) { this.ui('notice', { text: 'The microphone is off. Turn it on to talk.' }); return; }
    this.ui('hush');
    this.setState('listening', note);
    this.speech.mode('command', { patience });
  }
  onWake() {
    this.ui('hush');
    if (this.abort && !this.asking) this.stopWork();
    this.byVoice = true;
    this.setState('listening');
    this.ui('chime');
  }
  onSilence() { if (this.asking) { this.setState('asking'); this.speech.mode('off'); } else this.rest(); }

  async onUtterance(wav) {
    this.setState('thinking', 'Listening back');
    let text = '';
    try { text = await this.hearText(wav); } catch (e) { this.fail(e); return; }
    text = stripWake(text);
    if (!/[\p{L}\p{N}]/u.test(text)) {
      if (this.asking) { this.setState('asking'); return; }
      this.listen({ patience: 5 });
      return;
    }
    await this.say(text, { voice: true });
  }
  async hearText(wav) {
    if (this.store.settings.stt !== 'offline' && this.providers.sttProvider()) {
      try { return await this.providers.transcribe(wav); } catch (e) {
        if (!this.speech.offlineReady()) throw e;
        this.ui('notice', { text: 'Online listening failed, so I used the offline one.' });
      }
    }
    return this.speech.transcribe(wav);
  }

  // Everything the user says or types comes through here.
  async say(text, { voice = false, specialist = null } = {}) {
    text = String(text).trim();
    if (!text) return;
    if (this.asking) {
      const a = yesNo(text);
      if (a !== null) { this.ui('message', { role: 'user', text }); this.answer(a); return; }
      if (voice) { this.ui('notice', { text: `I heard "${text}". Say yes or no.` }); this.listen({ patience: 7, note: 'Say yes or no' }); return; }
      this.answer(false);
    }
    this.stopWork();
    this.ui('hush');
    this.byVoice = voice;
    this.ui('message', { role: 'user', text });
    const abort = new AbortController();
    this.abort = abort;
    this.setState('thinking');
    this.speech.mode(this.store.settings.wakeWord && !this.muted ? 'wake' : 'off');
    const ctx = this.context(abort);
    let reply;
    try {
      const q = specialist ? null : quick(text);
      if (q && q.stop) { this.abort = null; this.rest(); return; }
      if (q && q.say) reply = q.say;
      else if (q) {
        const out = await runTool(q.tool, q.args, ctx);
        if (out.cancelled) reply = 'Okay, I left it.';
        else if (out.ok) reply = q.format === 'battery' ? batteryLine(out.result) : String(out.result);
        else if (q.tool === 'open_app' && this.providers.ready()) reply = await think({ text, ctx, history: this.chat });
        else reply = out.error;
      } else {
        if (specialist) this.ui('specialist', { id: specialist, on: true });
        try { reply = await think({ text, ctx, history: this.chat, specialist }); }
        finally { if (specialist) this.ui('specialist', { id: specialist, on: false }); }
      }
    } catch (e) {
      if (abort.signal.aborted) return;
      this.abort = null;
      this.fail(e);
      return;
    }
    if (abort.signal.aborted) return;
    this.abort = null;
    this.chat.push({ role: 'user', content: text }, { role: 'assistant', content: reply });
    this.chat = this.chat.slice(-10);
    this.store.addHistory({ role: 'user', text });
    this.store.addHistory({ role: 'assistant', text: reply });
    this.reply(reply);
  }

  reply(text, { speak = true } = {}) {
    this.ui('message', { role: 'assistant', text });
    if (speak && this.byVoice) { this.setState('speaking'); this.ui('speak', { text }); } else this.rest();
  }
  fail(e) {
    const text = e && e.message ? e.message : 'Something went wrong.';
    this.ui('message', { role: 'error', text, setup: e && e.code === 'setup' });
    if (this.byVoice) { this.setState('speaking'); this.ui('speak', { text, system: true }); } else this.rest();
    this.byVoice = false;
  }
  // The screen tells us when it has finished speaking.
  onSpoken() {
    if (this.state !== 'speaking') return;
    if (this.byVoice && this.store.settings.followUp && !this.muted) this.listen({ patience: 5 });
    else this.rest();
  }

  // ---- Approval for anything sensitive, by button or by voice
  confirm(ask) {
    return new Promise((resolve) => {
      this.asking = { resolve, ask };
      this.setState('asking');
      this.speech.mode('off');
      this.ui('confirm', ask);
      if (this.byVoice && !this.muted) this.ui('speak', { text: ask.code ? `${ask.title} ${ask.body}` : ask.body && ask.body.length < 200 && ask.tool === 'send_whatsapp' ? `${ask.title} It says: ${ask.body}` : ask.title, then: 'answer' });
    });
  }
  onAsked() { if (this.asking && !this.muted) this.listen({ patience: 8, note: 'Say yes or no' }); }
  answer(yes) {
    if (!this.asking) return;
    const { resolve } = this.asking;
    this.asking = null;
    this.ui('hush');
    this.ui('confirm', null);
    this.setState('thinking');
    this.speech.mode(this.store.settings.wakeWord && !this.muted ? 'wake' : 'off');
    resolve(Boolean(yes));
  }

  stopWork() {
    if (this.abort) { this.abort.abort(); this.abort = null; this.ui('steps-stopped'); }
    if (this.asking) { const { resolve } = this.asking; this.asking = null; this.ui('confirm', null); resolve(false); }
  }
  stop() { this.stopWork(); this.ui('hush'); this.byVoice = false; this.rest(); }
  setMuted(muted) { this.muted = muted; if (muted && this.state === 'listening') this.stop(); else if (this.state === 'idle') this.rest(); }
  clear() { this.stop(); this.chat = []; this.store.clearHistory(); }

  context(abort) {
    const p = this.providers;
    let n = 0;
    return {
      ...this.base,
      store: this.store, settings: this.store.settings, providers: p, signal: abort.signal,
      getKey: (id) => this.store.getKey(id),
      maxResult: p.preset().tight ? 3500 : 12000,
      emit: (type, data) => this.ui(type, data),
      onWait: (s) => this.setState('thinking', `Waiting ${s} seconds for the free limit`),
      throwIfStopped: () => { if (abort.signal.aborted) throw new Error('Stopped'); },
      confirm: (ask) => this.confirm(ask),
      step: (tool, args) => {
        const id = `${Date.now()}-${n++}`;
        this.ui('step', { id, label: label(tool.name, args), state: 'running' });
        return {
          waiting: () => this.ui('step', { id, state: 'waiting' }),
          running: () => this.ui('step', { id, state: 'running' }),
          done: (ok, detail) => this.ui('step', { id, state: ok ? 'done' : 'failed', detail: String(detail || '').slice(0, 200) }),
        };
      },
    };
  }
}

function batteryLine(r) {
  if (r.battery_percent === null || r.battery_percent === undefined) return `This computer has no battery. Memory is ${r.memory_used_percent}% used.`;
  return `Battery is at ${r.battery_percent}%${r.charging ? ' and charging' : ''}. Memory is ${r.memory_used_percent}% used.`;
}

// Plain words for the activity list.
function label(name, a = {}) {
  const short = (s, n = 42) => { s = String(s || ''); return s.length > n ? `${s.slice(0, n)}…` : s; };
  const map = {
    open_app: () => `Opening ${short(a.name)}`, close_app: () => `Closing ${short(a.name)}`, open_website: () => (a.search ? `Searching for ${short(a.search)}` : `Opening ${short(a.url)}`),
    laptop_control: () => String(a.action || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) + (a.value !== undefined ? ` ${a.value}` : ''),
    laptop_status: () => 'Checking the laptop', type_text: () => 'Typing for you', clipboard: () => (a.action === 'write' ? 'Copying text' : 'Reading what you copied'),
    run_powershell: () => 'Running a command', security_check: () => 'Checking laptop safety', find_files: () => `Finding ${short(a.query)}`, open_file: () => `Opening ${short(String(a.path).split(/[\\/]/).pop())}`,
    read_file: () => `Reading ${short(String(a.path).split(/[\\/]/).pop())}`, list_folder: () => 'Looking in a folder', create_document: () => `Making ${short(a.title)}`, write_code: () => `Writing ${short(a.file)}`,
    web_search: () => `Searching for ${short(a.query)}`, read_web_page: () => 'Reading a web page', weather: () => `Weather in ${short(a.city)}`, plan_route: () => `${short(a.from, 18)} to ${short(a.to, 18)}`,
    send_whatsapp: () => `Messaging ${short(a.to)}`, whatsapp_chats: () => (a.action === 'open' ? 'Opening WhatsApp' : 'Reading WhatsApp'), write_email: () => 'Writing an email draft', save_contact: () => `Saving ${short(a.name)}`,
    look_at_screen: () => 'Looking at your screen', set_reminder: () => 'Setting a reminder', reminders: () => 'Checking reminders', remember: () => (a.action === 'forget' ? 'Forgetting that' : 'Remembering that'),
  };
  return (map[name] || (() => name.replace(/_/g, ' ')))();
}

module.exports = { Assistant, label, batteryLine, SPECIALISTS };
