'use strict';
// Settings, API keys, memory, contacts and reminders. Everything stays in one
// folder on this laptop. API keys are encrypted with Windows' own key storage.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  userName: '',
  provider: 'gemini',
  models: {},            // { gemini: { chat, vision, stt, tts } }
  customUrl: '',
  stt: 'auto',           // auto | groq | gemini | openai | offline
  voice: 'auto',         // auto | system | gemini
  systemVoice: '',
  geminiVoice: 'Charon',
  speechRate: 1,
  wakeWord: true,
  followUp: true,
  confirmMessages: true,
  overlay: true,
  hotkey: 'Control+Shift+Space',
  startWithWindows: false,
  extraFolders: [],
  onboarded: false,
  trayHintShown: false,
};

class Store {
  constructor(dir, crypt) {
    this.dir = dir;
    this.crypt = crypt; // { encrypt(str)->base64, decrypt(base64)->str }
    fs.mkdirSync(dir, { recursive: true });
    this.settings = { ...DEFAULTS, ...this.read('settings.json', {}) };
    this.keys = this.read('keys.json', {});
    this.memory = this.read('memory.json', { facts: [], lessons: [] });
    this.contacts = this.read('contacts.json', []);
    this.reminders = this.read('reminders.json', []);
    this.history = this.read('history.json', []);
  }
  read(name, fallback) {
    try { return JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8')); }
    catch { return fallback; }
  }
  write(name, value) {
    const file = path.join(this.dir, name);
    fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2));
    fs.renameSync(file + '.tmp', file);
  }
  update(patch) {
    for (const k of Object.keys(patch)) if (k in DEFAULTS) this.settings[k] = patch[k];
    this.write('settings.json', this.settings);
    return this.settings;
  }

  // ---- API keys
  setKey(provider, key) {
    key = String(key || '').trim();
    if (key) this.keys[provider] = this.crypt.encrypt(key);
    else delete this.keys[provider];
    this.write('keys.json', this.keys);
  }
  getKey(provider) {
    if (!this.keys[provider]) return '';
    try { return this.crypt.decrypt(this.keys[provider]); } catch { return ''; }
  }
  savedKeys() { return Object.fromEntries(Object.keys(this.keys).map((k) => [k, true])); }

  // ---- Memory
  remember(fact) {
    fact = String(fact).trim();
    if (!fact) throw new Error('There was nothing to remember.');
    if (!this.memory.facts.some((f) => f.text.toLowerCase() === fact.toLowerCase())) {
      this.memory.facts.push({ text: fact, at: new Date().toISOString() });
      this.memory.facts = this.memory.facts.slice(-200);
      this.write('memory.json', this.memory);
    }
    return fact;
  }
  forget(query) {
    const q = String(query).toLowerCase().trim();
    if (!q) return [];
    const gone = this.memory.facts.filter((f) => f.text.toLowerCase().includes(q));
    this.memory.facts = this.memory.facts.filter((f) => !gone.includes(f));
    this.write('memory.json', this.memory);
    return gone.map((f) => f.text);
  }
  learn(lesson) {
    if (this.memory.lessons.some((l) => l.text === lesson)) return;
    this.memory.lessons.push({ text: lesson, at: new Date().toISOString() });
    this.memory.lessons = this.memory.lessons.slice(-40);
    this.write('memory.json', this.memory);
  }

  // ---- Contacts
  saveContact(name, phone) {
    name = String(name || '').trim();
    const digits = normalisePhone(phone);
    if (!name || !digits) throw new Error('A contact needs a name and a full phone number, like 0300 1234567.');
    this.contacts = this.contacts.filter((c) => c.name.toLowerCase() !== name.toLowerCase());
    this.contacts.push({ name, phone: digits });
    this.contacts.sort((a, b) => a.name.localeCompare(b.name));
    this.write('contacts.json', this.contacts);
    return { name, phone: digits };
  }
  removeContact(name) {
    this.contacts = this.contacts.filter((c) => c.name !== name);
    this.write('contacts.json', this.contacts);
  }
  // Exact name first, then a single unambiguous partial match.
  findContact(name) {
    const q = String(name || '').toLowerCase().trim();
    const exact = this.contacts.find((c) => c.name.toLowerCase() === q);
    if (exact) return { match: exact, options: [exact] };
    const words = this.contacts.filter((c) => c.name.toLowerCase().split(/\s+/).includes(q));
    const options = words.length ? words : this.contacts.filter((c) => q.length > 2 && c.name.toLowerCase().includes(q));
    return { match: options.length === 1 ? options[0] : null, options };
  }

  // ---- Reminders
  addReminder(text, at) {
    const r = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text, at: at.toISOString() };
    this.reminders.push(r);
    this.reminders.sort((a, b) => a.at.localeCompare(b.at));
    this.write('reminders.json', this.reminders);
    return r;
  }
  removeReminder(id) {
    this.reminders = this.reminders.filter((r) => r.id !== id);
    this.write('reminders.json', this.reminders);
  }
  dueReminders(now = new Date()) {
    const due = this.reminders.filter((r) => new Date(r.at) <= now);
    if (due.length) {
      this.reminders = this.reminders.filter((r) => !due.includes(r));
      this.write('reminders.json', this.reminders);
    }
    return due;
  }

  addHistory(entry) {
    this.history.push({ ...entry, at: new Date().toISOString() });
    this.history = this.history.slice(-200);
    this.write('history.json', this.history);
  }
  clearHistory() { this.history = []; this.write('history.json', []); }
}

// 0300 1234567 -> 923001234567. Numbers that already carry a country code are kept.
function normalisePhone(input) {
  const raw = String(input || '').trim();
  let d = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) return d.length >= 8 && d.length <= 15 ? d : '';
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && d.length === 11) d = '92' + d.slice(1);
  else if (d.startsWith('3') && d.length === 10) d = '92' + d;
  return d.length >= 10 && d.length <= 15 ? d : '';
}

module.exports = { Store, DEFAULTS, normalisePhone };
