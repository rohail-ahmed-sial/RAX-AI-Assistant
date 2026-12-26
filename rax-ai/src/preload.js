'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => async (...args) => {
  const r = await ipcRenderer.invoke(name, ...args);
  if (r.error) throw new Error(r.error);
  return r.value;
};
contextBridge.exposeInMainWorld('rax', {
  onEvent: (fn) => ipcRenderer.on('event', (_e, type, data) => fn(type, data)),
  audio: (samples) => ipcRenderer.send('audio', samples),
  say: (text, specialist) => ipcRenderer.send('say', text, specialist),
  talk: () => ipcRenderer.send('talk'),
  stop: () => ipcRenderer.send('stop'),
  mute: (m) => ipcRenderer.send('mute', m),
  answer: (yes) => ipcRenderer.send('answer', yes),
  spoken: (then) => ipcRenderer.send('spoken', then),
  show: () => ipcRenderer.send('show'),
  snapshot: call('snapshot'), saveSettings: call('settings'), saveKey: call('key'), models: call('models'), test: call('test'), voice: call('voice'),
  saveContact: call('contact-save'), removeContact: call('contact-remove'), removeReminder: call('reminder-remove'), forget: call('forget'), clear: call('clear'),
  downloadOffline: call('download-offline'), addFolder: call('add-folder'), open: call('open'), whatsapp: call('whatsapp'), vitals: call('vitals'),
});
