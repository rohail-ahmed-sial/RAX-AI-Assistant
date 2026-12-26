'use strict';
// Web search, reading pages, weather and travel distance. Works without extra
// keys; an optional Tavily key in Settings gives full web search.
const net = require('net');
const dns = require('dns').promises;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) RAX-AI/1.0';

function decode(s) {
  return String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
}
function htmlToText(html) {
  const main = (/<(article|main)[\s>][\s\S]*<\/\1>/i.exec(html) || [html])[0];
  return decode(main.replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe|template)[\s>][\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}
function isPrivate(ip) {
  if (net.isIPv6(ip)) { const l = ip.toLowerCase(); if (l.startsWith('::ffff:')) return isPrivate(l.slice(7)); return l === '::1' || l === '::' || /^f[cd]|^fe[89ab]/.test(l); }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}
// Pages must be on the public internet, never the home router or this laptop.
async function assertPublic(url) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('I only read normal web pages.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => { throw new Error(`I can't find the site ${host}.`); })).map((x) => x.address);
  if (ips.some(isPrivate)) throw new Error('That address is on a private network, so I will not open it.');
}
async function fetchPage(url, ctx) {
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(url);
    const res = await ctx.fetch(url, { redirect: 'manual', headers: { 'User-Agent': UA, 'Accept-Language': 'en,ur;q=0.8' }, signal: AbortSignal.timeout(15000) });
    const next = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!next) return { res, url };
    url = new URL(next, url).href;
  }
  throw new Error('That page keeps redirecting.');
}
async function json(url, ctx, init) {
  const res = await ctx.fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init && init.headers) }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`The service answered with error ${res.status}.`);
  return res.json();
}

async function news(query, ctx) {
  const res = await ctx.fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-PK&gl=PK&ceid=PK:en`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
  const xml = await res.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 6).map(([, x]) => {
    const g = (t) => decode((new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(x) || [])[1] || '');
    return { title: g('title'), date: g('pubDate').slice(5, 16), source: g('source') };
  });
}
async function wiki(query, ctx) {
  const j = await json(`https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=3&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=900&gsrsearch=${encodeURIComponent(query)}`, ctx);
  return Object.values((j.query || {}).pages || {}).sort((a, b) => a.index - b.index).map((p) => ({ title: p.title, url: p.fullurl, text: p.extract }));
}

const WMO = { 0: 'clear sky', 1: 'mostly clear', 2: 'partly cloudy', 3: 'cloudy', 45: 'fog', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 80: 'light showers', 81: 'showers', 82: 'heavy showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'heavy thunderstorm with hail' };
async function place(name, ctx) {
  const j = await json(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(name)}`, ctx);
  const p = j.results && j.results[0];
  if (!p) throw new Error(`I can't find a place called "${name}".`);
  return { name: p.name, country: p.country, lat: p.latitude, lon: p.longitude, timezone: p.timezone };
}
function distanceKm(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const tools = [
  {
    name: 'web_search', group: 'web', description: 'Look up facts, news or prices on the internet.',
    params: { query: { type: 'string' }, news: { type: 'boolean', description: 'true for recent news' } }, required: ['query'],
    async run({ query, news: wantNews }, ctx) {
      const key = ctx.getKey('tavily');
      if (key) {
        const j = await json('https://api.tavily.com/search', ctx, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ query, max_results: 6, include_answer: true, topic: wantNews ? 'news' : 'general' }) });
        return { answer: j.answer, results: (j.results || []).map((r) => ({ title: r.title, url: r.url, text: String(r.content || '').slice(0, 700) })) };
      }
      const [n, w] = await Promise.allSettled([news(query, ctx), wantNews ? Promise.resolve([]) : wiki(query, ctx)]);
      const out = { news: n.value || [], wikipedia: w.value || [], note: 'Only news headlines and Wikipedia were searched. If these do not answer the question, say so and offer to open the Google results.' };
      if (!out.news.length && !out.wikipedia.length) throw new Error('I found nothing. I can open the Google results in your browser instead.');
      return out;
    },
  },
  {
    name: 'read_web_page', group: 'web', description: 'Read the text of a public web page.',
    params: { url: { type: 'string' } }, required: ['url'],
    async run({ url }, ctx) {
      const page = await fetchPage(/^https?:/i.test(url) ? url : `https://${url}`, ctx);
      if (!page.res.ok) throw new Error(`That page answered with error ${page.res.status}.`);
      const type = page.res.headers.get('content-type') || '';
      if (!/text|json|xml/.test(type)) throw new Error('That link is a file, not a page I can read.');
      const body = (await page.res.text()).slice(0, 2e6);
      const text = /html/.test(type) ? htmlToText(body) : body;
      return { url: page.url, title: decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body) || [])[1] || '').trim(), text: text.slice(0, ctx.maxResult - 400) };
    },
  },
  {
    name: 'weather', group: 'web', description: 'Weather now and for the next days in a city.',
    params: { city: { type: 'string' } }, required: ['city'],
    async run({ city }, ctx) {
      const p = await place(city, ctx);
      const j = await json(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=4&timezone=auto`, ctx);
      return {
        place: `${p.name}, ${p.country}`,
        now: { celsius: j.current.temperature_2m, feels_like: j.current.apparent_temperature, humidity: j.current.relative_humidity_2m, wind_kmh: j.current.wind_speed_10m, sky: WMO[j.current.weather_code] || 'unknown' },
        days: j.daily.time.map((d, i) => ({ date: d, high: j.daily.temperature_2m_max[i], low: j.daily.temperature_2m_min[i], rain_chance: j.daily.precipitation_probability_max[i], sky: WMO[j.daily.weather_code[i]] || 'unknown' })),
      };
    },
  },
  {
    name: 'plan_route', group: 'travel', description: 'Straight-line distance and rough flight time between two cities. Shows them on the globe.',
    params: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'],
    async run({ from, to }, ctx) {
      const [a, b] = await Promise.all([place(from, ctx), place(to, ctx)]);
      const km = Math.round(distanceKm(a, b));
      const minutes = Math.round((km / 830) * 60 + 30);
      ctx.emit('route', { a, b, km, minutes });
      return { from: `${a.name}, ${a.country}`, to: `${b.name}, ${b.country}`, straight_line_km: km, rough_direct_flight: `${Math.floor(minutes / 60)} h ${minutes % 60} min`, note: 'An estimate, not a timetable. Real flights may have stops.' };
    },
  },
];

module.exports = { tools, htmlToText, isPrivate, distanceKm, decode };
