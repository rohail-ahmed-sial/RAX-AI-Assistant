'use strict';
const $ = (id) => document.getElementById(id);
const MIC = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>';
let snap; let state = 'idle'; let muted = false; let target = null; let micOk = false;
const orb = new Orb($('orb'));
orb.source = Voice.bands(() => state);

const WORDS = { idle: 'Ready', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', asking: 'Is this right?', error: 'Problem' };
function show(s, note = '') {
  state = s;
  document.body.dataset.state = s;
  orb.state = s === 'idle' && (muted || !micOk) ? 'off' : s;
  const fresh = !document.body.classList.contains('has-log') && snap && snap.settings.userName;
  $('state').textContent = s === 'idle' && muted ? 'Microphone off' : s === 'idle' && fresh ? `Hello, ${snap.settings.userName}` : WORDS[s] || s;
  $('note').textContent = note || (s === 'idle' ? idleNote() : s === 'listening' ? 'Speak now. I stop when you do.' : '');
  $('btn-stop').hidden = !['thinking', 'speaking', 'listening'].includes(s);
}
function idleNote() {
  if (!snap) return '';
  if (!snap.ready) return 'Simple commands like “open YouTube” work now. Add a key in Settings for everything else.';
  if (muted) return 'Type a command, or turn the microphone on.';
  if (!micOk) return 'No microphone found. You can still type.';
  const key = snap.settings.hotkey.replace(/Control/g, 'Ctrl').replace(/\+/g, ' + ');
  return snap.settings.wakeWord ? `Say “Hey Rax”, or press ${key}.` : `Press ${key} or tap the core to talk.`;
}
function toast(text) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 5000); }

function message({ role, text, setup, old }) {
  if (!old) document.body.classList.add('has-log');
  const m = h('div', { class: `msg ${role}`, dir: 'auto' }, text);
  if (/[\u0600-\u06ff]/.test(text)) m.lang = 'ur';
  if (setup) m.append(h('button', { class: 'btn', onclick: () => Settings.open('Brain') }, 'Open Settings'));
  $('log').append(m);
  while ($('log').children.length > 80) $('log').firstChild.remove();
  $('log').scrollTop = $('log').scrollHeight;
}
function confirmCard(ask) {
  const box = $('ask');
  box.hidden = !ask;
  if (!ask) return;
  const yes = h('button', { class: 'btn warm', onclick: () => rax.answer(true) }, ask.action || 'Yes');
  const no = h('button', { class: 'btn', onclick: () => rax.answer(false) }, ask.cancel || 'Cancel');
  box.replaceChildren(h('h3', {}, ask.title), ask.body ? h('p', { dir: 'auto' }, ask.body) : '', ask.code ? h('pre', {}, ask.code) : '', ask.note ? h('p', { class: 'hint' }, ask.note) : '',
    h('div', { class: 'row' }, yes, no));
  (ask.always ? no : yes).focus();
  $('log').scrollTop = $('log').scrollHeight;
}
const steps = new Map();
function step({ id, label, state: st, detail }) {
  let li = steps.get(id);
  if (!li) { li = h('li', {}, label || ''); steps.set(id, li); const none = $('steps').querySelector('.none'); if (none) none.remove(); $('steps').prepend(li); while ($('steps').children.length > 25) $('steps').lastChild.remove(); }
  li.className = st;
  if (st === 'running' && state === 'thinking') $('note').textContent = li.firstChild.textContent;
  if (st === 'failed' && detail) li.append(h('small', {}, detail));
}
function drawReminders() {
  $('reminders').replaceChildren(...(snap.reminders.length ? snap.reminders.slice(0, 6).map((r) => h('li', {}, h('span', { dir: 'auto' }, r.text, h('small', {}, new Date(r.at).toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true }))), h('button', { onclick: async () => refresh(await rax.removeReminder(r.id)) }, 'Cancel'))) : [h('li', { class: 'hint' }, 'None. Say “remind me in 20 minutes to call home”.')]));
}
function drawTeam() {
  $('team').replaceChildren(...Object.entries(snap.specialists).map(([id, s]) => h('li', { id: `sp-${id}` }, h('button', { 'aria-pressed': String(target === id), onclick: () => { target = target === id ? null : id; drawTarget(); $('input').focus(); } }, h('b', {}, s.name), h('span', {}, s.job)))));
}
function drawTarget() {
  $('to').hidden = !target;
  if (target) $('to').textContent = `To ${snap.specialists[target].name}`;
  $('input').placeholder = target ? `What should ${snap.specialists[target].name} do?` : 'Type a command, or say “Hey Rax”';
  for (const id of Object.keys(snap.specialists)) $(`sp-${id}`).firstChild.setAttribute('aria-pressed', String(target === id));
}
function refresh(s, wipe) {
  snap = s; Settings.snap = s;
  drawReminders();
  if (wipe) { $('log').replaceChildren(); $('steps').replaceChildren(); steps.clear(); document.body.classList.remove('has-log'); $('route').hidden = true; }
  if (state === 'idle') show('idle');
}
function setMuted(m) {
  muted = m;
  rax.mute(m);
  $('btn-mic').setAttribute('aria-pressed', String(!m));
  $('btn-mic').title = m ? 'Turn the microphone on' : 'Turn the microphone off';
  $('btn-mic').innerHTML = `${MIC}${m ? '<path d="M4 4l16 16"/>' : ''}</svg>`;
  $('btn-mic').setAttribute('aria-label', $('btn-mic').title);
  if (m) Voice.stopMic(); else startMic();
  if (state === 'idle') show('idle');
}
async function startMic() {
  try { await Voice.startMic(); micOk = true; } catch (e) { micOk = false; toast(e.name === 'NotAllowedError' ? 'Windows is blocking the microphone. Allow it in Windows Settings, Privacy, Microphone.' : 'I could not find a microphone. You can still type.'); }
  if (state === 'idle') show('idle');
}
Voice.onLost = () => { micOk = false; toast('The microphone was unplugged.'); setTimeout(startMic, 2500); };
navigator.mediaDevices.addEventListener('devicechange', () => { if (!micOk && !muted) startMic(); });

rax.onEvent((type, d) => {
  if (type === 'state') show(d.state, d.note);
  else if (type === 'message') message(d);
  else if (type === 'step') step(d);
  else if (type === 'steps-stopped') steps.forEach((li) => { if (/running|waiting/.test(li.className)) li.className = 'failed'; });
  else if (type === 'confirm') confirmCard(d);
  else if (type === 'speak') Voice.say(d.text, { ...snap, system: d.system }, () => rax.spoken(d.then), toast);
  else if (type === 'hush') Voice.silence();
  else if (type === 'chime') Voice.chime();
  else if (type === 'notice') toast(d.text);
  else if (type === 'specialist') { const li = $(`sp-${d.id}`); if (li) li.classList.toggle('on', d.on); }
  else if (type === 'route') { $('route').hidden = false; $('route-title').textContent = `${d.a.name} to ${d.b.name}`; $('route-text').textContent = `${d.km.toLocaleString()} km in a straight line, about ${Math.floor(d.minutes / 60)} h ${d.minutes % 60} min by direct flight.`; drawGlobe($('globe'), d); }
  else if (['reminders', 'memory', 'contacts'].includes(type)) rax.snapshot().then((s) => refresh(s));
  else if (type === 'download') { const o = $('dl-out'); if (o) o.textContent = `${d.percent}% downloaded`; }
  else if (type === 'ears' && !d.ok) toast(`Listening had a problem: ${d.message}`);
});

$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('input').value.trim();
  if (!t) return;
  $('input').value = '';
  rax.say(t, target);
  if (target) { target = null; drawTarget(); }
});
$('core').onclick = () => { if (!snap.settings.onboarded) return; if (muted) setMuted(false); rax.talk(); };
$('btn-mic').onclick = () => setMuted(!muted);
$('btn-stop').onclick = () => rax.stop();
$('btn-settings').onclick = () => Settings.open();
$('btn-whatsapp').onclick = () => rax.whatsapp().catch((e) => toast(e.message));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('settings').open) rax.stop(); });

async function vitals() {
  if (document.hidden) return;
  const v = await rax.vitals();
  const put = (k, n) => { $(`v-${k}`).textContent = `${n}%`; $(`b-${k}`).style.setProperty('--v', `${n}%`); };
  put('cpu', v.cpu); put('mem', v.memory);
  const b = await navigator.getBattery().catch(() => null);
  const real = b && !(b.charging && b.level === 1 && b.chargingTime === 0 && b.dischargingTime === Infinity);
  $('row-bat').hidden = !b;
  if (b) { put('bat', Math.round(b.level * 100)); if (real && b.charging) $('v-bat').textContent += ' charging'; }
}

function ready(s) {
  refresh(s);
  $('first').hidden = true;
  $('stage').hidden = false;
  $('composer').hidden = false;
  setMuted(false);
}
rax.snapshot().then((s) => {
  snap = s; Settings.snap = s;
  Settings.onChange = refresh;
  drawTeam(); drawTarget(); refresh(s);
  $('steps').append(h('li', { class: 'none' }, 'What RAX does shows up here.'));
  $('btn-mic').innerHTML = `${MIC}</svg>`;
  for (const m of s.history) message({ role: m.role, text: m.text, old: true });
  if (s.settings.onboarded) ready(s);
  else { document.body.classList.remove('has-log'); $('composer').hidden = true; $('stage').hidden = true; $('first').hidden = false; Settings.setup($('first'), s, (n) => ready(n)); }
  vitals(); setInterval(vitals, 3000);
});
