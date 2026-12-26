'use strict';
// Common commands understood without any AI: instant, free, and they work with
// no API key. English, Roman Urdu/Hindi and Urdu script. Anything unclear
// returns null and goes to the AI.
const { APPS, SITES } = require('./tools/windows');

const WAKE = /^[\s,.!?]*(?:(?:hey|hi|hello|ok|okay|ہیلو|ہائے|ہے|हे|हैलो)[\s,.!]*)?(?:rax|rex|racks?|wrecks|raks|recks|reks|ریکس|راکس|ریکز|रैक्स|रेक्स)(?![a-z])[\s,.!?:]*/i;
const stripWake = (t) => String(t || '').replace(/^[\s,.!?]*(?:hey|hi|hello|ok|okay)[\s,.!]+(?:rax|rex|racks?|wrecks|raks|recks|reks)\b[\s,.!?:]*/i, '').replace(WAKE, (m) => (/[a-z\u0600-\u06ff\u0900-\u097f]/i.test(m) ? '' : m)).trim();

const YES = /^(yes|yeah|yep|yup|sure|ok|okay|send( it)?|do it|go ahead|confirm|haan?( ji)?|han|ji( haan?)?|theek hai|bhej do|kar do|ہاں|جی|جی ہاں|بھیج دو|ٹھیک ہے|हाँ|हां|जी|भेज दो)[\s.!،۔]*$/i;
const NO = /^(no|nope|nah|cancel|stop|don'?t( send( it)?)?|do not send|nahi+n?|mat bhejo|rehne do|chor(o| do)?|نہیں|رہنے دو|مت بھیجو|नहीं|रहने दो)[\s.!،۔]*$/i;
const yesNo = (t) => { const s = stripWake(t); return YES.test(s) ? true : NO.test(s) ? false : null; };

const clean = (t) => stripWake(t).replace(/[.!?،۔؟]+$/g, '').replace(/^(please|can you|could you|zara|plz|kindly)\s+/i, '').replace(/\s+(please|plz|for me|now)$/i, '').trim();
const pct = (s) => { const m = /(\d{1,3})\s*(%|percent|per cent|فیصد)?/.exec(s); return m ? Math.min(100, Number(m[1])) : null; };
const act = (action, value) => ({ tool: 'laptop_control', args: value === undefined || value === null ? { action } : { action, value } });

function quick(input) {
  const raw = clean(input);
  const s = raw.toLowerCase();
  if (!s || s.length > 70) return null;
  if (/^(stop|stop talking|be quiet|quiet|cancel|never ?mind|chup|chup ho jao|bas|بس|چپ|रुको|चुप)$/.test(s)) return { stop: true };

  // Time and date
  if (/^(what('s| is) )?(the )?time( is it)?$|^what time is it|^(kitne baje hain|kya time (hua|hai|ho raha).*|time kya (hua|hai|ho raha).*)$|^(کتنے بجے ہیں|وقت کیا ہوا ہے)$/.test(s)) return { say: `It's ${new Date().toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}.` };
  if (/^what('s| is) (the |today'?s )?(date|day)( today| is it)?$|^what day is it( today)?$|^aaj (kya|konsi) (date|tareekh|din) hai$|^آج کیا تاریخ ہے$/.test(s)) return { say: `Today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.` };

  // Sound
  const vol = /\b(volume|sound|awa+z|voice)\b|آواز|والیوم|आवाज़|आवाज/;
  if (/^(mute|mute (the )?(sound|volume|laptop|pc)|awa+z band (karo|kar do)|آواز بند کرو)$/.test(s)) return act('mute');
  if (/^(unmute|unmute (the )?(sound|volume|laptop|pc)|sound on|awa+z (khol|on) (karo|do|kar do)|awa+z kholo)$/.test(s)) return act('unmute');
  const setting = /^(set |turn |make |change |put |increase |decrease |raise |lower |reduce )?(the |my )?(volume|sound|awa+z|brightness|roshni|screen brightness|آواز|والیوم|روشنی)\b/;
  const levelOnly = !/\b(and|then|aur|phir|on youtube|in spotify)\b|اور|،|,/.test(s);
  if (levelOnly && (setting.test(s) || /^(turn|increase|raise|lower|decrease|reduce) (up |down )?(the |my )?(volume|sound|brightness)/.test(s) || /^(آواز|والیوم|روشنی)/.test(s))) {
    const kind = vol.test(s) ? 'volume' : 'brightness';
    const n = pct(s);
    const up = /\b(up|increase|raise|louder|brighter|more|barha+o|barha do|zyada|tez|upar|full|max)\b|بڑھا|زیادہ|تیز/.test(s);
    const down = /\b(down|decrease|lower|reduce|less|quieter|dim|kam|ghata+o|neeche|low)\b|کم/.test(s);
    if (/\b(full|max|maximum)\b/.test(s)) return act(`${kind}_set`, 100);
    if (n !== null && (up || down) && /\bby\b/.test(s)) return act(`${kind}_${up ? 'up' : 'down'}`, n);
    if (n !== null) return act(`${kind}_set`, n);
    if (up !== down) return act(`${kind}_${up ? 'up' : 'down'}`);
    return null;
  }

  // Power and screen
  if (/^lock( (my|the|this))?( (pc|laptop|computer|screen|system))?$|^(pc|laptop|computer|screen) lock (karo|kar do|kardo)$|^لیپ ٹاپ لاک کرو$/.test(s)) return act('lock');
  if (/^(shut ?down|turn off|switch off)( (my|the|this))? ?(pc|laptop|computer|system)?$|^(pc|laptop|computer) band (karo|kar do|kardo)$|^لیپ ٹاپ بند کرو$/.test(s) && !/^turn off$|^switch off$/.test(s)) return act('shutdown');
  if (/^(restart|reboot)( (my|the|this))?( (pc|laptop|computer|system))?$/.test(s)) return act('restart');
  if (/^(cancel|stop|abort) (the )?(shut ?down|restart)$/.test(s)) return act('cancel_shutdown');
  if (/^(show|go to) (the )?desktop$|^minimi[sz]e (everything|all)( windows)?$/.test(s)) return act('show_desktop');
  if (/^(turn on|enable|switch to) dark mode$|^dark mode( on)?$/.test(s)) return act('dark_mode');
  if (/^(turn on|enable|switch to) light mode$|^light mode( on)?$|^turn off dark mode$/.test(s)) return act('light_mode');
  let m = /^turn (on|off) (the |my )?(wi-?fi|bluetooth)$/.exec(s) || /^(?:the |my )?(wi-?fi|bluetooth) (on|off|band|chalao|chalu)( karo| kar do)?$/.exec(s);
  if (m) {
    const words = m.join(' ');
    return act(`${/blue/.test(words) ? 'bluetooth' : 'wifi'}_${/\boff\b|band/.test(words) ? 'off' : 'on'}`);
  }

  // Media
  if (/^(play|pause|resume)( (the )?(music|song|video|media))?$/.test(s)) return act('play_pause');
  if (/^(next|skip)( (song|track|video|this))?$|^agla gana$/.test(s)) return act('next_track');
  if (/^(previous|last)( (song|track|video))?$|^pichla gana$/.test(s)) return act('previous_track');

  if (/^(how much |what('s| is) (the |my )?)?battery( (level|percentage|left|status))?( do i have| is left)?( left)?$|^battery kitni hai$|^(laptop|system|pc) status$/.test(s)) return { tool: 'laptop_status', args: {}, format: 'battery' };

  // WhatsApp
  if (/^(open|show)( me)? (my )?(whats ?app )?chats?$|^(open|show) (my )?whats ?app$|^whats ?app (kholo|khol do|open karo)$|^(واٹس ایپ|واٹس اپ) (کھولو|کھول دو)$/.test(s)) return { tool: 'whatsapp_chats', args: { action: 'open' } };

  // Open an app or site we recognise by name
  m = /^(?:open|launch|start|run|go to)(?: up)? (?:the |my )?(.+?)(?: app| website| site)?$/.exec(s) || /^(.+?) (?:kholo|khol do|kholdo|open karo|open kar do|chalao|chala do)$/.exec(s) || /^(.+?) (?:کھولو|کھول دو|چلاؤ)$/.exec(s);
  if (m) {
    const urdu = { یوٹیوب: 'youtube', گوگل: 'google', کروم: 'chrome', 'فیس بک': 'facebook', کیلکولیٹر: 'calculator' };
    const name = urdu[m[1]] || m[1].trim();
    if (APPS[name] || SITES[name]) return { tool: 'open_app', args: { name } };
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(name)) return { tool: 'open_website', args: { url: name } };
  }
  m = /^(?:search|google)(?: for)? (.+?)(?: on (youtube|google))?$/.exec(s) || /^youtube (?:pe|par) (.+?) (?:search karo|lagao|chalao)$/.exec(s);
  if (m && !/\b(and|then|tell me)\b/.test(m[1]) && (m[2] || /^google /.test(s) || /^youtube /.test(s))) return { tool: 'open_website', args: { search: m[1], site: m[2] || (/^youtube/.test(s) ? 'youtube' : 'google') } };
  return null;
}

module.exports = { quick, stripWake, yesNo };
