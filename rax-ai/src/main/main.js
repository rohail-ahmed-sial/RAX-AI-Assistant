'use strict';
const { app, BrowserWindow, ipcMain, shell, session, safeStorage, clipboard, desktopCapturer, screen, globalShortcut, Tray, Menu, Notification, utilityProcess, dialog, nativeImage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('./store');
const { Providers, PRESETS } = require('./providers');
const { Assistant, SPECIALISTS } = require('./assistant');
const { WhatsApp } = require('./whatsapp');

if (process.env.RAX_DATA) app.setPath('userData', process.env.RAX_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('com.rax.assistant');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const UI = path.join(__dirname, '..', 'renderer');
const ASSETS = path.join(__dirname, '..', '..', 'assets');
const MODELS = app.isPackaged ? path.join(process.resourcesPath, 'models') : path.join(ASSETS, 'models');
const icon = path.join(ASSETS, 'icon.png');

let win; let overlay; let tray; let store; let providers; let assistant; let whatsapp; let ears;
let quitting = false;
let hotkeyOk = true;

const alive = (w) => w && !w.isDestroyed();
function ui(type, data) {
  if (alive(win)) win.webContents.send('event', type, data);
  if (alive(overlay)) overlay.webContents.send('event', type, data);
  if (type === 'state' || type === 'confirm') placeOverlay();
}
async function openExternal(url) {
  if (!/^(https?|mailto|ms-settings):/i.test(url)) throw new Error('I only open normal web addresses.');
  if (process.env.RAX_TEST) { ui('test-open', url); return; }
  await shell.openExternal(url);
}

// ---- The listening process
class EarsProcess {
  constructor() { this.jobs = new Map(); this.next = 1; this.wanted = ['off', {}]; this.start(); }
  get offlineDir() { return path.join(app.getPath('userData'), 'offline-listening'); }
  offlineReady() { return ['base-encoder.int8.onnx', 'base-decoder.int8.onnx', 'base-tokens.txt'].every((f) => fs.existsSync(path.join(this.offlineDir, f))); }
  start() {
    this.ready = false;
    this.child = utilityProcess.fork(path.join(__dirname, 'speech.js'), [], { serviceName: 'RAX listening', stdio: 'ignore' });
    this.child.on('message', (m) => this.on(m));
    this.child.on('exit', () => {
      this.jobs.forEach((j) => j.reject(new Error('Listening restarted. Please say that again.')));
      this.jobs.clear();
      this.crashes = this.ready ? 0 : (this.crashes || 0) + 1;
      if (this.crashes === 3) { ui('ears', { ok: false, message: 'it could not start on this laptop. Typing still works.' }); return; }
      if (!quitting) setTimeout(() => this.start(), 1500);
    });
    this.child.postMessage({ type: 'init', modelDir: MODELS });
  }
  on(m) {
    if (m.type === 'ready') { this.ready = true; this.mode(...this.wanted); ui('ears', { ok: true }); }
    else if (m.type === 'wake') { this.wanted = ['command', {}]; assistant.onWake(); }
    else if (m.type === 'utterance') { this.wanted = ['off', {}]; assistant.onUtterance(Buffer.from(m.wav)); }
    else if (m.type === 'silence') { this.wanted = ['off', {}]; assistant.onSilence(); }
    else if (m.type === 'progress') ui('download', { percent: m.percent });
    else if (m.type === 'error') ui('ears', { ok: false, message: m.message });
    else if (m.type === 'reply') {
      const j = this.jobs.get(m.id);
      this.jobs.delete(m.id);
      if (j) { if (m.error) j.reject(new Error(m.error)); else j.resolve(m.text); }
    }
  }
  mode(mode, opts = {}) { this.wanted = [mode, opts]; if (this.ready) this.child.postMessage({ type: 'mode', mode, ...opts }); }
  audio(samples) { if (this.ready && this.wanted[0] !== 'off') this.child.postMessage({ type: 'audio', samples }); }
  job(msg) { return new Promise((resolve, reject) => { const id = this.next++; this.jobs.set(id, { resolve, reject }); this.child.postMessage({ ...msg, id }); }); }
  transcribe(wav) {
    if (!this.offlineReady()) return Promise.reject(Object.assign(new Error('I need a way to understand speech. Add a free Gemini or Groq key in Settings, or download offline listening there.'), { code: 'setup' }));
    return this.job({ type: 'transcribe', dir: this.offlineDir, wav: new Uint8Array(wav) });
  }
  download() { return this.job({ type: 'download', dir: this.offlineDir }); }
}

// ---- Windows
const pagePrefs = { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false };
function lockDown(w) {
  w.webContents.setWindowOpenHandler(({ url }) => { openExternal(url).catch(() => {}); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
}
function createWindow() {
  win = new BrowserWindow({
    width: 1200, height: 780, minWidth: 420, minHeight: 560, show: false, icon, title: 'RAX AI', backgroundColor: '#0a1a2b', autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0a1a2b', symbolColor: '#b9d2e6', height: 44 }, webPreferences: pagePrefs,
  });
  lockDown(win);
  win.loadFile(path.join(UI, 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!store.settings.trayHintShown && Notification.isSupported() && !process.env.RAX_TEST) new Notification({ title: 'RAX is still listening', body: 'Find it near the clock. Right-click there to quit.', icon }).show();
    if (!store.settings.trayHintShown) store.update({ trayHintShown: true });
  });
  for (const e of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur']) win.on(e, placeOverlay);
}
function createOverlay() {
  overlay = new BrowserWindow({ width: 400, height: 190, show: false, frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false, webPreferences: pagePrefs });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  lockDown(overlay);
  overlay.loadFile(path.join(UI, 'overlay.html'));
}
// A small panel in the corner, shown only while the main window is out of sight.
let hideTimer;
function placeOverlay() {
  if (!alive(overlay) || !alive(win)) return;
  clearTimeout(hideTimer);
  const seen = win.isVisible() && !win.isMinimized() && win.isFocused();
  const busy = assistant && assistant.state !== 'idle';
  if (busy && !seen && store.settings.overlay) {
    const { workArea: a } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    overlay.setBounds({ x: a.x + a.width - 416, y: a.y + a.height - 206, width: 400, height: 190 });
    if (!overlay.isVisible()) overlay.showInactive();
  } else if (seen) overlay.hide();
  else hideTimer = setTimeout(() => { if (alive(overlay)) overlay.hide(); }, 3500);
}
function showMain() { if (!alive(win)) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

// ---- Seeing the screen
async function look(question) {
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  const scale = Math.min(1, 1600 / Math.max(display.size.width, display.size.height)) * 1;
  const windows = [win, overlay].filter(alive);
  windows.forEach((w) => w.setContentProtection(true)); // keeps RAX itself out of the picture
  await new Promise((r) => setTimeout(r, 180));
  let source;
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) } });
    source = sources.find((s) => s.display_id === String(display.id)) || sources[0];
  } finally { windows.forEach((w) => w.setContentProtection(false)); }
  if (!source || source.thumbnail.isEmpty()) throw new Error('I could not capture the screen.');
  return providers.look(source.thumbnail.toJPEG(82).toString('base64'), question, { signal: assistant.abort && assistant.abort.signal });
}
async function htmlToPdf(html) {
  const file = path.join(app.getPath('temp'), `rax-${Date.now()}.html`);
  fs.writeFileSync(file, html);
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try { await w.loadFile(file); return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true }); } finally { w.destroy(); fs.rmSync(file, { force: true }); }
}

function applySettings() {
  globalShortcut.unregisterAll();
  try { hotkeyOk = globalShortcut.register(store.settings.hotkey, () => { if (assistant.state === 'listening') assistant.stop(); else { assistant.stop(); assistant.byVoice = true; assistant.listen(); ui('chime'); } }); } catch { hotkeyOk = false; }
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: store.settings.startWithWindows, args: ['--hidden'] });
  if (assistant.state === 'idle') assistant.rest();
}

function snapshot() {
  const s = store.settings;
  return {
    settings: s, keys: store.savedKeys(), version: app.getVersion(), hotkeyOk, muted: assistant.muted,
    presets: Object.fromEntries(Object.entries(PRESETS).map(([id, p]) => [id, { label: p.label, note: p.note, free: Boolean(p.free), keyUrl: p.keyUrl || '', noKey: Boolean(p.noKey), models: p.models, stt: Boolean(p.sttMode) }])),
    ready: providers.ready(), canHear: Boolean(s.stt !== 'offline' && providers.sttProvider()) || ears.offlineReady(), offlineReady: ears.offlineReady(),
    specialists: Object.fromEntries(Object.entries(SPECIALISTS).map(([id, x]) => [id, { name: x.name, job: x.job }])),
    contacts: store.contacts, reminders: store.reminders, facts: store.memory.facts, history: store.history.slice(-30),
  };
}

function setupIpc() {
  const mine = (e) => [win, overlay].some((w) => alive(w) && e.sender === w.webContents);
  const on = (name, fn) => ipcMain.on(name, (e, ...a) => { if (mine(e)) fn(...a); });
  const handle = (name, fn) => ipcMain.handle(name, async (e, ...a) => {
    if (!mine(e)) return { error: 'Not allowed' };
    try { return { value: await fn(...a) }; } catch (err) { return { error: err.message }; }
  });
  on('audio', (samples) => ears.audio(samples));
  on('say', (text, specialist) => assistant.say(text, { specialist: SPECIALISTS[specialist] ? specialist : null }));
  on('talk', () => { if (assistant.state === 'listening') assistant.stop(); else { assistant.stop(); assistant.byVoice = true; assistant.listen(); } });
  on('stop', () => assistant.stop());
  on('mute', (m) => assistant.setMuted(Boolean(m)));
  on('answer', (yes) => assistant.answer(yes));
  on('spoken', (then) => (then === 'answer' ? assistant.onAsked() : assistant.onSpoken()));
  on('show', showMain);
  handle('snapshot', snapshot);
  handle('settings', (patch) => { store.update(patch); applySettings(); return snapshot(); });
  handle('key', (id, key) => { if (!PRESETS[id] && id !== 'tavily') throw new Error('Unknown service.'); store.setKey(id, key); return snapshot(); });
  handle('models', (id) => providers.listModels(id));
  handle('test', async () => (await providers.chat({ messages: [{ role: 'user', content: 'Reply with exactly: Ready' }], maxTokens: 300 })).text);
  handle('voice', async (text) => new Uint8Array(await providers.speak(text)));
  handle('contact-save', (n, p) => { store.saveContact(n, p); return snapshot(); });
  handle('contact-remove', (n) => { store.removeContact(n); return snapshot(); });
  handle('reminder-remove', (id) => { store.removeReminder(id); return snapshot(); });
  handle('forget', (fact) => { store.memory.facts = store.memory.facts.filter((f) => f.text !== fact); store.write('memory.json', store.memory); return snapshot(); });
  handle('clear', () => { assistant.clear(); return snapshot(); });
  handle('download-offline', async () => { await ears.download(); return snapshot(); });
  handle('add-folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: 'Choose a folder RAX may read' });
    if (!r.canceled) store.update({ extraFolders: [...new Set([...store.settings.extraFolders, r.filePaths[0]])] });
    return snapshot();
  });
  handle('open', (url) => openExternal(url));
  handle('whatsapp', () => whatsapp.show());
  let last = os.cpus();
  handle('vitals', () => {
    const now = os.cpus();
    let idle = 0; let total = 0;
    now.forEach((c, i) => { const p = (last[i] || c).times; for (const k of Object.keys(c.times)) { const d = c.times[k] - p[k]; total += d; if (k === 'idle') idle += d; } });
    last = now;
    return { cpu: total ? Math.round(100 * (1 - idle / total)) : 0, memory: Math.round(100 * (1 - os.freemem() / os.totalmem())), uptime: os.uptime() };
  });
}

app.whenReady().then(() => {
  const canEncrypt = safeStorage.isEncryptionAvailable();
  store = new Store(path.join(app.getPath('userData'), 'rax'), {
    encrypt: (s) => { if (!canEncrypt) { if (process.env.RAX_TEST) return Buffer.from(s).toString('base64'); throw new Error('Windows key storage is not available, so I did not save the key.'); } return safeStorage.encryptString(s).toString('base64'); },
    decrypt: (s) => (canEncrypt ? safeStorage.decryptString(Buffer.from(s, 'base64')) : Buffer.from(s, 'base64').toString()),
  });
  if (process.env.RAX_TEST_URL) for (const p of Object.values(PRESETS)) if (p.url) p.url = process.env.RAX_TEST_URL;
  providers = new Providers(store);
  // Only RAX's own pages may use the microphone.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media' && wc.getURL().startsWith('file:')));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === 'media' && Boolean(wc) && wc.getURL().startsWith('file:'));

  whatsapp = new WhatsApp({ BrowserWindow, openExternal, icon, url: process.env.RAX_TEST_WHATSAPP || undefined });
  createWindow();
  createOverlay();
  ears = new EarsProcess();
  assistant = new Assistant({
    store, providers, ui,
    speech: { mode: (m, o) => ears.mode(m, o), transcribe: (w) => ears.transcribe(w), offlineReady: () => ears.offlineReady() },
    base: {
      whatsapp, look, htmlToPdf, openExternal, clipboard,
      fetch: (u, o) => fetch(u, o).catch((e) => { throw new Error(e.name === 'TimeoutError' ? 'That website took too long to answer.' : "I can't reach that website right now."); }),
      openPath: (p) => (process.env.RAX_TEST ? '' : shell.openPath(p)),
      folder: (n) => { try { return ['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music'].includes(n) ? app.getPath(n) : ''; } catch { return ''; } },
      stepAside: async () => { if (win.isFocused()) { win.minimize(); await new Promise((r) => setTimeout(r, 300)); } },
    },
  });
  setupIpc();
  applySettings();

  tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
  tray.setToolTip('RAX AI');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open RAX', click: showMain },
    { label: 'Talk', click: () => { assistant.stop(); assistant.byVoice = true; assistant.listen(); } },
    { label: 'Open WhatsApp', click: () => whatsapp.show().catch(() => {}) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showMain);

  setInterval(() => {
    for (const r of store.dueReminders()) {
      const late = Date.now() - new Date(r.at) > 5 * 60000;
      const text = `${late ? 'You missed a reminder' : 'Reminder'}: ${r.text}`;
      if (Notification.isSupported()) { const n = new Notification({ title: 'RAX', body: text, icon }); n.on('click', showMain); n.show(); }
      ui('reminders');
      ui('message', { role: 'assistant', text });
      if (assistant.state === 'idle') { assistant.byVoice = false; assistant.setState('speaking'); ui('speak', { text }); }
    }
  }, 5000);
});
app.on('second-instance', showMain);
app.on('before-quit', () => { quitting = true; if (whatsapp) whatsapp.destroy(); });
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (ears && ears.child) ears.child.kill(); });
app.on('window-all-closed', () => {});
