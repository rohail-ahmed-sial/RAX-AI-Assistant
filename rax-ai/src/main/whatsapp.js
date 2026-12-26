'use strict';
// WhatsApp Web in its own window with its own sign-in. The user scans the QR
// code once. Messages go to one person at a time, the way a person would do it.
//
// WhatsApp changes its page now and then. Everything that depends on the page
// is in SEL below, so a fix is usually one line.
const SEL = {
  ready: '#pane-side',
  qr: 'canvas[aria-label], [data-ref] canvas, canvas',
  search: ['#side [contenteditable="true"]', '#side input[type="text"]', '[aria-label*="Search"][contenteditable="true"]', 'input[aria-label*="Search"]'],
  row: '#pane-side [role="row"], #pane-side [role="listitem"]',
  composer: ['#main footer [contenteditable="true"]', 'footer [contenteditable="true"]'],
  send: ['#main footer button[aria-label="Send"]', 'button[data-testid="compose-btn-send"]', '#main footer [data-icon*="send"]', 'footer [data-icon*="send"]'],
  header: '#main header',
  message: '#main [data-id] .copyable-text, #main .message-in .copyable-text, #main .message-out .copyable-text',
  invalid: '[role="dialog"], [data-animate-modal-popup]',
};
const CHROME_UA = (v) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v} Safari/537.36`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class WhatsApp {
  constructor({ BrowserWindow, openExternal, icon, url = 'https://web.whatsapp.com', speed = 1 }) {
    Object.assign(this, { BrowserWindow, openExternal, icon, url, speed });
    this.win = null;
    this.busy = Promise.resolve();
  }

  window() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.win = new this.BrowserWindow({
      width: 1100, height: 760, show: false, title: 'WhatsApp', icon: this.icon, autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { partition: 'persist:whatsapp', contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    const wc = this.win.webContents;
    wc.setUserAgent(CHROME_UA(process.versions.chrome || '140.0.0.0'));
    wc.session.setPermissionRequestHandler((_w, perm, cb) => cb(['notifications', 'media', 'clipboard-sanitized-write'].includes(perm)));
    wc.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) this.openExternal(url); return { action: 'deny' }; });
    wc.on('will-navigate', (e, url) => { if (new URL(url).origin !== new URL(this.url).origin) { e.preventDefault(); if (/^https?:/.test(url)) this.openExternal(url); } });
    // Closing the window only hides it, so the next message is quick.
    this.win.on('close', (e) => { if (!this.quitting) { e.preventDefault(); this.win.hide(); } });
    return this.win;
  }
  js(fn, ...args) { return this.window().webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`, true); }
  async until(fn, args, ms, step = 250) {
    const end = Date.now() + ms * this.speed;
    for (;;) {
      const v = await this.js(fn, ...args).catch(() => null);
      if (v) return v;
      if (Date.now() > end) return null;
      await wait(step * this.speed);
    }
  }
  // One job at a time, so two requests can't mix up chats.
  queue(job) { const p = this.busy.then(job, job); this.busy = p.catch(() => {}); return p; }

  async load() {
    const w = this.window();
    const here = w.webContents.getURL();
    if (!here || new URL(here).origin !== new URL(this.url).origin) await w.loadURL(this.url).catch(() => { throw new Error("I can't open WhatsApp. Check your internet connection."); });
    const state = await this.until((ready, qr) => (document.querySelector(ready) ? 'ready' : document.querySelector(qr) ? 'qr' : null), [SEL.ready, SEL.qr], 40000);
    // The QR canvas can appear for a moment while a signed-in session loads.
    if (state === 'qr') {
      const late = await this.until((ready) => Boolean(document.querySelector(ready)), [SEL.ready], 4000);
      if (!late) { w.show(); throw new Error('WhatsApp needs you to sign in once. I opened it: on your phone go to WhatsApp, Settings, Linked devices, Link a device, and scan the code. Then ask me again.'); }
    } else if (!state) { w.show(); throw new Error('WhatsApp is taking too long to load. I opened the window so you can check it.'); }
  }

  async openChat({ name, phone }) {
    await this.load();
    if (phone) {
      await this.window().loadURL(`${this.url}/send?phone=${phone}&type=phone_number&app_absent=0`).catch(() => {});
      const got = await this.until((composer, invalid) => {
        if (composer.some((s) => document.querySelector(s))) return 'ok';
        const d = document.querySelector(invalid);
        return d && /invalid|isn.t on whatsapp|not on whatsapp/i.test(d.innerText) ? 'invalid' : null;
      }, [SEL.composer, SEL.invalid], 45000);
      if (got === 'invalid') throw new Error(`WhatsApp says +${phone} is not on WhatsApp.`);
      if (!got) throw new Error("WhatsApp did not open that chat. I haven't sent anything.");
      return name;
    }
    const wc = this.window().webContents;
    const focused = await this.js((sels) => {
      for (const s of sels) { const el = document.querySelector(s); if (el) { el.focus(); if ('value' in el) el.select(); else document.execCommand('selectAll'); return true; } }
      return false;
    }, SEL.search);
    if (!focused) throw new Error('I could not find the search box in WhatsApp. Save the number instead: say "save Ahmed\'s number, 0300 1234567".');
    await wc.insertText(name);
    await wait(1200 * this.speed);
    const titles = await this.until((row) => {
      const t = [...document.querySelectorAll(row)].map((r) => (r.querySelector('span[title]') || {}).title).filter(Boolean);
      return t.length ? [...new Set(t)] : null;
    }, [SEL.row], 6000) || [];
    const q = name.toLowerCase();
    const exact = titles.filter((t) => t.toLowerCase() === q);
    const close = exact.length ? exact : titles.filter((t) => t.toLowerCase().split(/\s+/).includes(q));
    if (close.length !== 1) {
      await this.clearSearch();
      if (close.length > 1) throw new Error(`Several WhatsApp chats match "${name}": ${close.slice(0, 6).join(', ')}. Ask which one.`);
      throw new Error(`No WhatsApp chat is called "${name}".${titles.length ? ` The nearest are: ${titles.slice(0, 5).join(', ')}.` : ''} The user can also save the number.`);
    }
    const box = await this.js((row, title) => {
      const r = [...document.querySelectorAll(row)].find((x) => (x.querySelector('span[title]') || {}).title === title);
      if (!r) return null;
      r.scrollIntoView({ block: 'center' });
      const b = r.getBoundingClientRect();
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
    }, SEL.row, close[0]);
    if (!box) throw new Error("The chat disappeared from the list. I haven't sent anything.");
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
    // Make sure the chat that opened is the right one before anything is typed.
    const right = await this.until((header, title, composer) => {
      const h = document.querySelector(header);
      return Boolean(h && h.innerText.toLowerCase().includes(title.toLowerCase()) && composer.some((s) => document.querySelector(s)));
    }, [SEL.header, close[0], SEL.composer], 8000);
    if (!right) throw new Error("WhatsApp did not open that chat. I haven't sent anything.");
    return close[0];
  }
  async clearSearch() {
    await this.js((sels) => { for (const s of sels) { const el = document.querySelector(s); if (el) { el.focus(); if ('value' in el) el.select(); else document.execCommand('selectAll'); document.execCommand('delete'); return; } } }, SEL.search).catch(() => {});
  }

  send(to, message) {
    return this.queue(async () => {
      const text = String(message).trim();
      if (!text) throw new Error('The message is empty.');
      const who = await this.openChat(to);
      const wc = this.window().webContents;
      const before = await this.js((m) => document.querySelectorAll(m).length, SEL.message);
      await this.js((sels) => { for (const s of sels) { const el = document.querySelector(s); if (el) { el.focus(); document.execCommand('selectAll'); document.execCommand('delete'); return; } } }, SEL.composer);
      await wc.insertText(text);
      const typed = await this.until((sels, want) => {
        const el = sels.map((s) => document.querySelector(s)).find(Boolean);
        const flat = (x) => x.replace(/\s+/g, '');
        return Boolean(el && flat(el.innerText) === flat(want));
      }, [SEL.composer, text], 4000);
      if (!typed) { this.window().show(); throw new Error('I could not type the message into WhatsApp. I opened the chat so you can check. Nothing was sent.'); }
      const clicked = await this.js((sels) => { for (const s of sels) { const el = document.querySelector(s); if (el) { (el.closest('button') || el).click(); return true; } } return false; }, SEL.send);
      if (!clicked) for (const type of ['keyDown', 'char', 'keyUp']) wc.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : 'Enter' });
      const sent = await this.until((sels, msgSel, n) => {
        const el = sels.map((s) => document.querySelector(s)).find(Boolean);
        return Boolean(el && !el.innerText.trim() && document.querySelectorAll(msgSel).length > n);
      }, [SEL.composer, SEL.message, before], 10000);
      if (!sent) { this.window().show(); throw new Error('I pressed send but could not confirm the message went out. I opened the chat; please check it before trying again.'); }
      return `Sent to ${who} on WhatsApp.`;
    });
  }

  list() {
    return this.queue(async () => {
      await this.load();
      await this.clearSearch();
      await wait(500 * this.speed);
      const chats = await this.js((row) => [...document.querySelectorAll(row)].slice(0, 20).map((r) => {
        const name = (r.querySelector('span[title]') || {}).title || '';
        const badge = r.querySelector('[aria-label*="unread"]');
        const unread = badge ? Number((/\d+/.exec(badge.getAttribute('aria-label')) || [1])[0]) : 0;
        const lines = r.innerText.split('\n').map((x) => x.trim()).filter((x) => x && x !== name && !/^\d{1,3}$/.test(x));
        return name ? { name, last: lines.slice(0, 3).join(' | ').slice(0, 140), unread } : null;
      }).filter(Boolean), SEL.row);
      return { unread_chats: chats.filter((c) => c.unread).length, chats };
    });
  }
  read(who) {
    return this.queue(async () => {
      const name = await this.openChat(who);
      await wait(900 * this.speed);
      const messages = await this.js((sel) => [...document.querySelectorAll(sel)].slice(-15).map((m) => {
        const meta = m.getAttribute('data-pre-plain-text') || (m.querySelector('[data-pre-plain-text]') || { getAttribute: () => '' }).getAttribute('data-pre-plain-text') || '';
        return `${meta}${m.innerText.replace(/\s+/g, ' ')}`.slice(0, 400);
      }), SEL.message);
      return { chat: name, messages: [...new Set(messages)] };
    });
  }
  show(who) {
    return this.queue(async () => {
      this.window().show();
      if (!who) { this.load().catch(() => {}); return 'WhatsApp is open.'; }
      const name = await this.openChat(who);
      this.window().show();
      this.window().focus();
      return `${name}'s chat is open.`;
    });
  }
  destroy() { this.quitting = true; if (this.win && !this.win.isDestroyed()) this.win.destroy(); }
}

module.exports = { WhatsApp, SEL };
