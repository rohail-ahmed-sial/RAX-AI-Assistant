'use strict';
// The Settings window and the first-time setup.
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el[k] = v; else if (k === 'class') el.className = v; else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
};

const Settings = {
  dlg: null, tab: 'Brain', snap: null, onChange: null,
  open(tab) { this.dlg = document.getElementById('settings'); if (tab) this.tab = tab; this.draw(); if (!this.dlg.open) this.dlg.showModal(); },
  async save(patch) { this.snap = await rax.saveSettings(patch); this.onChange(this.snap); },
  async run(btn, out, fn, busy = 'Working…') {
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = busy; out.textContent = ''; out.className = 'hint';
    try { const m = await fn(); out.textContent = m || ''; out.className = 'hint ok'; } catch (e) { out.textContent = e.message; out.className = 'hint bad'; }
    btn.disabled = false; btn.textContent = label;
  },
  draw() {
    const panes = { Brain: this.brain, Voice: this.voice, Messages: this.messages, Memory: this.memory, Privacy: this.privacy };
    const pane = h('div', { class: 'pane' }, h('h1', {}, this.tab));
    panes[this.tab].call(this, pane, this.snap);
    this.dlg.replaceChildren(h('div', { class: 'set' },
      h('nav', {}, Object.keys(panes).map((t) => h('button', { 'aria-current': String(t === this.tab), onclick: () => { this.tab = t; this.draw(); } }, t)), h('button', { class: 'close', onclick: () => this.dlg.close() }, 'Close')), pane));
  },
  check(label, small, key) { return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: this.snap.settings[key], onchange: (e) => this.save({ [key]: e.target.checked }) }), h('span', {}, label, small ? h('small', {}, small) : null)); },
  field(label, ...kids) { return h('div', { class: 'field' }, h('b', {}, label), ...kids); },
  select(value, options, onchange) { const s = h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v }, t))); s.value = value; return s; },
  keyField(id, label, note, url) {
    const input = h('input', { type: 'password', placeholder: this.snap.keys[id] ? 'Saved. Paste a new key to replace it.' : 'Paste your key', 'aria-label': `${label} key`, autocomplete: 'off', spellcheck: false });
    const out = h('p', { class: 'hint' }, note || '');
    const save = h('button', { class: 'btn', onclick: () => this.run(save, out, async () => { if (!input.value.trim()) throw new Error('Paste a key first.'); this.snap = await rax.saveKey(id, input.value); input.value = ''; input.placeholder = 'Saved. Paste a new key to replace it.'; this.onChange(this.snap); return 'Key saved on this laptop.'; }) }, 'Save key');
    return this.field(`${label} key`, h('div', { class: 'line' }, input, save), out, h('p', { class: 'hint' }, url ? h('button', { class: 'link', onclick: () => rax.open(url) }, 'Get a key') : null, this.snap.keys[id] ? ' ' : null, this.snap.keys[id] ? h('button', { class: 'link', onclick: async () => { this.snap = await rax.saveKey(id, ''); this.onChange(this.snap); this.draw(); } }, 'Remove the saved key') : null));
  },

  brain(p, s) {
    const id = s.settings.provider;
    const pr = s.presets[id];
    p.append(this.field('Service', this.select(id, Object.entries(s.presets).map(([k, v]) => [k, v.label + (v.free ? ' (free option)' : '')]), async (v) => { await this.save({ provider: v }); this.draw(); }), h('p', { class: 'hint' }, pr.note)));
    if (id === 'custom') p.append(this.field('Service address', h('input', { type: 'text', value: s.settings.customUrl, placeholder: 'https://example.com/v1', onchange: (e) => this.save({ customUrl: e.target.value.trim() }) })));
    if (!pr.noKey) p.append(this.keyField(id, pr.label, '', pr.keyUrl));
    const chosen = s.settings.models[id] || {};
    const listId = 'model-list';
    const names = h('datalist', { id: listId });
    const out = h('p', { class: 'hint' }, 'Leave these as they are unless a model stops working.');
    const model = (kind, label) => this.field(label, h('input', { type: 'text', list: listId, value: chosen[kind] || pr.models[kind] || '', placeholder: 'Load models, then choose one', spellcheck: false, onchange: (e) => this.save({ models: { ...this.snap.settings.models, [id]: { ...(this.snap.settings.models[id] || {}), [kind]: e.target.value.trim() } } }) }));
    const load = h('button', { class: 'btn', onclick: () => this.run(load, out, async () => { const m = await rax.models(id); names.replaceChildren(...m.map((x) => h('option', { value: x }))); return `${m.length} models found. Click a box above to choose.`; }, 'Loading…') }, 'Load models');
    const test = h('button', { class: 'btn go', onclick: () => this.run(test, out, async () => { await rax.test(); return 'It works. RAX can think.'; }, 'Testing…') }, 'Test it');
    p.append(names, model('chat', 'Thinking model'), model('vision', 'Screen reading model'), h('div', { class: 'row' }, test, load), out, h('hr', { style: 'border:0;height:18px' }), this.keyField('tavily', 'Tavily web search', 'Optional. Without it, web search covers news headlines and Wikipedia.', 'https://app.tavily.com'));
  },
  voice(p, s) {
    const voices = Voice.voices();
    p.append(
      this.check('Wait for “Hey Rax”', 'Heard on this laptop only. Nothing is sent anywhere until you say it.', 'wakeWord'),
      this.check('Keep listening after a reply', 'So you can answer back without saying “Hey Rax” again.', 'followUp'),
      this.check('Show a small panel in the corner', 'When you talk to RAX from another app.', 'overlay'),
      this.field('Voice for replies', this.select(s.settings.voice, [['auto', 'Windows voice, natural voice for Urdu and Hindi'], ['system', 'Windows voice only (free, no internet)'], ['gemini', 'Natural voice for everything (needs a Gemini key)']], (v) => this.save({ voice: v }))),
      this.field('Windows voice', voices.length ? this.select(s.settings.systemVoice || (Voice.pick('a', '').voice || {}).name, voices.map((v) => [v.name, `${v.name} (${v.lang})`]), (v) => this.save({ systemVoice: v })) : h('p', { class: 'hint' }, 'No voices are installed. Add one in Windows Settings, Time and language, Speech.')),
      this.field('Natural voice', this.select(s.settings.geminiVoice, [['Charon', 'Charon, informative'], ['Orus', 'Orus, firm'], ['Algieba', 'Algieba, smooth'], ['Iapetus', 'Iapetus, clear'], ['Aoede', 'Aoede, breezy'], ['Kore', 'Kore, firm'], ['Puck', 'Puck, upbeat'], ['Achernar', 'Achernar, soft']], (v) => this.save({ geminiVoice: v }))),
      this.field('Speaking speed', this.select(String(s.settings.speechRate), [['0.85', 'Slower'], ['1', 'Normal'], ['1.15', 'Faster'], ['1.3', 'Fastest']], (v) => this.save({ speechRate: Number(v) }))),
    );
    const tryOut = h('p', { class: 'hint' });
    p.append(h('div', { class: 'row', style: 'margin:0 0 20px' }, h('button', { class: 'btn', onclick: () => Voice.say('Hello, I am Rax. All systems are ready.', this.snap, () => {}, (m) => { tryOut.textContent = m; }) }, 'Hear the voice')), tryOut);
    p.append(this.field('Understanding speech', this.select(s.settings.stt, [['auto', 'Automatic: the best service you have a key for'], ['groq', 'Groq Whisper'], ['gemini', 'Gemini'], ['openai', 'OpenAI Whisper'], ['offline', 'On this laptop, no internet']], (v) => this.save({ stt: v }))));
    const out = h('p', { class: 'hint', id: 'dl-out' }, s.offlineReady ? 'Downloaded. RAX uses it whenever online listening fails.' : 'One download of about 200 MB. Good for English; online listening is better for Urdu.');
    const dl = h('button', { class: 'btn', disabled: s.offlineReady, onclick: () => this.run(dl, out, async () => { this.snap = await rax.downloadOffline(); this.onChange(this.snap); dl.remove(); return 'Offline listening is ready.'; }, 'Downloading…') }, s.offlineReady ? 'Downloaded' : 'Download');
    p.append(this.field('Offline listening', dl, out));
    p.append(this.field('Shortcut to talk', h('input', { type: 'text', value: s.settings.hotkey, onchange: async (e) => { await this.save({ hotkey: e.target.value.trim() || 'Control+Shift+Space' }); this.draw(); } }), h('p', { class: s.hotkeyOk ? 'hint' : 'hint bad' }, s.hotkeyOk ? 'Works from any app.' : 'Another app already uses this shortcut. Try a different one, like Control+Alt+R.')));
  },
  messages(p, s) {
    p.append(this.check('Ask before sending a message', 'RAX reads it back and waits for yes. Recommended, because speech can be misheard.', 'confirmMessages'));
    const name = h('input', { type: 'text', placeholder: 'Name', 'aria-label': 'Contact name' });
    const phone = h('input', { type: 'text', placeholder: '0300 1234567', 'aria-label': 'Phone number' });
    const out = h('p', { class: 'hint' }, 'Saved numbers are the surest way to reach the right person. Without one, RAX looks for the name in your WhatsApp chats.');
    const add = h('button', { class: 'btn go', onclick: () => this.run(add, out, async () => { this.snap = await rax.saveContact(name.value, phone.value); this.onChange(this.snap); this.draw(); }) }, 'Save');
    p.append(this.field('People', h('div', { class: 'line' }, name, phone, add), out), h('ul', { class: 'plain' }, s.contacts.map((c) => h('li', {}, h('span', {}, c.name, h('small', {}, `+${c.phone}`)), h('button', { onclick: async () => { this.snap = await rax.removeContact(c.name); this.onChange(this.snap); this.draw(); } }, 'Remove')))));
    p.append(h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { this.dlg.close(); rax.whatsapp(); } }, 'Open WhatsApp to sign in')));
  },
  memory(p, s) {
    p.append(this.field('What should RAX call you?', h('input', { type: 'text', value: s.settings.userName, onchange: (e) => this.save({ userName: e.target.value.trim().slice(0, 60) }) })));
    p.append(this.field('Things you asked RAX to remember', s.facts.length ? h('ul', { class: 'plain' }, s.facts.map((f) => h('li', {}, h('span', { dir: 'auto' }, f.text), h('button', { onclick: async () => { this.snap = await rax.forget(f.text); this.onChange(this.snap); this.draw(); } }, 'Forget')))) : h('p', { class: 'hint' }, 'Nothing yet. Say “remember that my exam is on Monday”.')));
    p.append(h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { this.snap = await rax.clear(); this.onChange(this.snap, true); this.dlg.close(); } }, 'Clear the conversation')));
  },
  privacy(p, s) {
    p.append(
      this.field('What leaves this laptop', h('p', { class: 'hint' }, 'After “Hey Rax”, your command goes to the AI service you chose, along with anything RAX needs for it: the screen when you ask it to look, or a file or chat when you ask it to read one. Free plans may use this to improve their models, so avoid private screens on them. For full privacy choose Ollama and offline listening.')),
      this.field('What stays here', h('p', { class: 'hint' }, 'Your keys (encrypted by Windows), contacts, memory, reminders and conversation. RAX has no server and no account.')),
      this.field('Folders RAX may read', h('p', { class: 'hint' }, 'Desktop, Documents, Downloads, Pictures, Videos and Music. RAX never deletes a file unless you approve the exact command.'), h('ul', { class: 'plain' }, s.settings.extraFolders.map((f) => h('li', {}, h('span', {}, f), h('button', { onclick: async () => { await this.save({ extraFolders: s.settings.extraFolders.filter((x) => x !== f) }); this.draw(); } }, 'Remove')))), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { this.snap = await rax.addFolder(); this.onChange(this.snap); this.draw(); } }, 'Add a folder'))),
      this.check('Start with Windows', 'RAX opens quietly near the clock.', 'startWithWindows'),
      h('p', { class: 'hint' }, `RAX AI ${s.version}`),
    );
  },

  // First run: a name, a service and a key.
  setup(stage, snap, done) {
    let provider = 'gemini';
    const name = h('input', { type: 'text', placeholder: 'Your name', 'aria-label': 'Your name', value: snap.settings.userName });
    const key = h('input', { type: 'password', placeholder: 'Paste your key', 'aria-label': 'Key', autocomplete: 'off' });
    const out = h('p', { class: 'hint' });
    const link = h('button', { type: 'button', class: 'link', onclick: () => rax.open(snap.presets[provider].keyUrl) }, 'Get a free Gemini key');
    const pick = (id, title, note) => h('label', {}, h('input', { type: 'radio', name: 'provider', checked: id === provider, onchange: () => { provider = id; link.textContent = `Get a free ${title} key`; } }), h('b', {}, title), h('small', {}, note));
    const go = h('button', { type: 'submit', class: 'btn go' }, 'Save and test');
    const finish = async (patch) => { const s = await rax.saveSettings({ onboarded: true, userName: name.value.trim().slice(0, 60), ...patch }); done(s); };
    const form = h('form', { class: 'setup', onsubmit: (e) => {
      e.preventDefault();
      this.run(go, out, async () => {
        if (!key.value.trim()) throw new Error('Paste your key first, or skip for now.');
        await rax.saveKey(provider, key.value);
        await rax.saveSettings({ provider });
        await rax.test();
        await finish({ provider });
      }, 'Testing…');
    } },
    h('h1', {}, 'Give RAX a brain'), h('p', {}, 'RAX is free. It thinks with an AI service that you connect once, using your own key.'),
    this.field('What should I call you?', name),
    this.field('AI service', h('div', { class: 'pick' }, pick('gemini', 'Gemini', 'Best start: one key does everything'), pick('groq', 'Groq', 'Faster, smaller daily limit'))),
    this.field('Key', key, h('p', { class: 'hint' }, link)), out,
    h('div', { class: 'row' }, go, h('button', { type: 'button', class: 'btn', onclick: () => finish({}) }, 'Skip for now')));
    stage.replaceChildren(form);
    name.focus();
  },
};
