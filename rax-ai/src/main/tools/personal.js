'use strict';
// Messages, contacts, reminders, memory and looking at the screen.
const { normalisePhone } = require('../store');

function parseWhen({ in_minutes: mins, at }, now = new Date()) {
  if (mins !== undefined && mins !== null && mins !== '') {
    const n = Number(mins);
    if (!(n > 0)) throw new Error('Tell me how many minutes from now.');
    return new Date(now.getTime() + n * 60000);
  }
  const s = String(at || '').trim();
  const t = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (t) {
    const d = new Date(now);
    d.setHours(Number(t[1]), Number(t[2]), 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    return d;
  }
  // A time without a zone means the laptop's own clock.
  const d = new Date(s.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) throw new Error('I did not understand that time.');
  if (d <= now) throw new Error('That time has already passed.');
  return d;
}

const tools = [
  {
    name: 'send_whatsapp', group: 'messages',
    description: "Send a WhatsApp message to one person. Use the user's own wording. 'to' is a contact name or phone number.",
    params: { to: { type: 'string' }, message: { type: 'string' } }, required: ['to', 'message'],
    confirm({ to, message }, ctx) {
      const phone = normalisePhone(to);
      const { match, options } = phone ? { match: { name: to, phone }, options: [] } : ctx.store.findContact(to);
      if (!match && options.length > 1) throw new Error(`Several contacts match "${to}": ${options.map((o) => o.name).join(', ')}. Ask which one.`);
      if (!ctx.settings.confirmMessages) return null;
      return { title: `Send this to ${match ? match.name : to} on WhatsApp?`, body: message, note: match ? `+${match.phone}` : 'Found by name in your WhatsApp chats', action: 'Send', cancel: "Don't send" };
    },
    async run({ to, message }, ctx) {
      const phone = normalisePhone(to);
      const { match } = phone ? { match: { name: to, phone } } : ctx.store.findContact(to);
      return ctx.whatsapp.send(match ? { name: match.name, phone: match.phone } : { name: to }, message);
    },
  },
  {
    name: 'whatsapp_chats', group: 'messages', description: "Open WhatsApp, list recent and unread chats, or read the latest messages in one person's chat.",
    params: { action: { type: 'string', enum: ['open', 'list', 'read'] }, name: { type: 'string', description: 'whose chat to open or read' } }, required: ['action'],
    async run({ action, name }, ctx) {
      if (action === 'list') return ctx.whatsapp.list();
      const { match } = name ? ctx.store.findContact(name) : { match: null };
      const who = name ? match || { name } : null;
      if (action === 'read') { if (!who) return ctx.whatsapp.list(); return ctx.whatsapp.read(who); }
      return ctx.whatsapp.show(who);
    },
  },
  {
    name: 'write_email', group: 'messages', description: 'Open a ready-to-send email draft in Gmail. The user presses Send.',
    params: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } }, required: ['subject', 'body'],
    async run({ to = '', subject, body }, ctx) {
      const q = new URLSearchParams({ view: 'cm', fs: '1', to: /@/.test(to) ? to : '', su: subject, body });
      await ctx.openExternal(`https://mail.google.com/mail/?${q}`);
      return 'The draft is open in Gmail. It has not been sent; the user checks it and presses Send.';
    },
  },
  {
    name: 'save_contact', group: 'messages', description: "Save someone's phone number for WhatsApp.",
    params: { name: { type: 'string' }, phone: { type: 'string' } }, required: ['name', 'phone'],
    run({ name, phone }, ctx) { const c = ctx.store.saveContact(name, phone); ctx.emit('contacts'); return `Saved ${c.name}, +${c.phone}.`; },
  },
  {
    name: 'look_at_screen', group: 'core', description: "Look at the user's screen to read, explain or fix what is on it.",
    params: { question: { type: 'string' } }, required: ['question'],
    async run({ question }, ctx) { return ctx.look(question); },
  },
  {
    name: 'set_reminder', group: 'core', description: 'Remind the user later, or set a timer. Give in_minutes, or at as HH:MM (24h) or YYYY-MM-DDTHH:MM local time.',
    params: { text: { type: 'string' }, in_minutes: { type: 'number' }, at: { type: 'string' } }, required: ['text'],
    run(args, ctx) {
      const r = ctx.store.addReminder(String(args.text), parseWhen(args));
      ctx.emit('reminders');
      return `Reminder set for ${new Date(r.at).toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true, day: 'numeric', month: 'short' })}.`;
    },
  },
  {
    name: 'reminders', group: 'reminders', description: 'List or cancel reminders.',
    params: { action: { type: 'string', enum: ['list', 'cancel'] }, text: { type: 'string', description: 'which one to cancel' } }, required: ['action'],
    run({ action, text }, ctx) {
      if (action === 'list') return ctx.store.reminders.length ? ctx.store.reminders.map((r) => ({ text: r.text, at: new Date(r.at).toLocaleString('en-GB') })) : 'There are no reminders.';
      const q = String(text || '').toLowerCase();
      const hits = ctx.store.reminders.filter((r) => q && r.text.toLowerCase().includes(q));
      if (!hits.length) throw new Error('No reminder matches that.');
      hits.forEach((r) => ctx.store.removeReminder(r.id));
      ctx.emit('reminders');
      return `Cancelled: ${hits.map((h) => h.text).join(', ')}.`;
    },
  },
  {
    name: 'remember', group: 'core', description: 'Save a lasting fact about the user when they ask you to remember it, or forget one. Never save passwords or card numbers.',
    params: { action: { type: 'string', enum: ['save', 'forget'] }, fact: { type: 'string' } }, required: ['action', 'fact'],
    run({ action, fact }, ctx) {
      if (action === 'forget') {
        const gone = ctx.store.forget(fact);
        ctx.emit('memory');
        return gone.length ? `Forgot: ${gone.join('; ')}` : 'I had nothing saved about that.';
      }
      if (/\b(password|passcode|pin|cvv|otp)\b.{0,20}\d|\b(?:\d[ -]?){13,19}\b/i.test(fact)) throw new Error('I do not store passwords, PINs or card numbers.');
      ctx.store.remember(fact);
      ctx.emit('memory');
      return 'Saved.';
    },
  },
];

module.exports = { tools, parseWhen };
