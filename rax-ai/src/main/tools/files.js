'use strict';
// Finding, reading and creating files. Reading is limited to the user's own
// folders, and private places such as keys and passwords are always skipped.
const fs = require('fs');
const path = require('path');
const { makeWord, makePdf, makePowerPoint } = require('../documents');

const SKIP = new Set(['node_modules', '.git', 'appdata', '$recycle.bin', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next']);
const PRIVATE = /(^|[\\/])(\.ssh|\.aws|\.gnupg|\.env[^\\/]*|id_rsa[^\\/]*|[^\\/]*\.(pem|key|pfx|kdbx|ppk))($|[\\/])/i;
const TEXT = new Set('.txt .md .csv .tsv .json .xml .yaml .yml .ini .log .html .htm .css .js .mjs .cjs .ts .tsx .jsx .py .c .h .cpp .hpp .cs .java .kt .go .rs .rb .php .sql .sh .ps1 .bat .ipynb .toml .tex .srt'.split(' '));

function roots(ctx) {
  return ['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music'].map((n) => ctx.folder(n)).filter(Boolean).concat(ctx.settings.extraFolders || []);
}
function real(p) { try { return fs.realpathSync(p); } catch { return path.resolve(p); } }
function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}
function allowed(file, ctx) {
  const full = real(file);
  if (PRIVATE.test(full)) throw new Error('That looks like a private key or password file, so I leave it alone.');
  if (!roots(ctx).some((r) => inside(full, real(r)))) throw new Error('That is outside the folders I can read. You can add a folder in Settings, under Privacy.');
  return full;
}

function* walk(dir, state, depth = 0) {
  if (depth > 7 || state.seen > 60000) return;
  let items;
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const it of items) {
    if (++state.seen > 60000) return;
    if (it.name.startsWith('.') || SKIP.has(it.name.toLowerCase())) continue;
    const full = path.join(dir, it.name);
    yield { full, name: it.name, dir: it.isDirectory() };
    if (it.isDirectory()) yield* walk(full, state, depth + 1);
  }
}

function findFiles(query, ctx, limit = 12) {
  const words = String(query).toLowerCase().split(/[\s,]+/).filter((w) => w && !['the', 'my', 'a', 'file', 'folder', 'named', 'called'].includes(w));
  if (!words.length) throw new Error('Tell me part of the file name.');
  const hits = [];
  const seen = new Set();
  for (const root of roots(ctx)) {
    for (const f of walk(root, { seen: 0 })) {
      const n = f.name.toLowerCase();
      const score = words.filter((w) => n.includes(w)).length;
      if (!score || seen.has(f.full)) continue;
      seen.add(f.full);
      let m = 0;
      try { m = fs.statSync(f.full).mtimeMs; } catch { /* unreadable */ }
      hits.push({ path: f.full, folder: f.dir, score, m });
    }
  }
  const best = Math.max(0, ...hits.map((h) => h.score));
  return hits.filter((h) => h.score === best).sort((a, b) => b.m - a.m).slice(0, limit)
    .map((h) => ({ path: h.path, type: h.folder ? 'folder' : 'file', changed: new Date(h.m).toISOString().slice(0, 10) }));
}

async function readAny(file) {
  const ext = path.extname(file).toLowerCase();
  const size = fs.statSync(file).size;
  if (size > 40 * 2 ** 20) throw new Error('That file is too big for me to read.');
  if (ext === '.pdf') {
    const { extractText } = await import('unpdf');
    const { text, totalPages } = await extractText(new Uint8Array(fs.readFileSync(file)), { mergePages: true });
    if (!text.trim()) throw new Error('This PDF is a scan with no text inside. Open it and ask me to look at the screen instead.');
    return `(${totalPages} pages)\n${text}`;
  }
  if (ext === '.docx' || ext === '.pptx') {
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    const names = Object.keys(zip.files).filter((n) => (ext === '.docx' ? n === 'word/document.xml' : /^ppt\/slides\/slide\d+\.xml$/.test(n)))
      .sort((a, b) => Number((/\d+/.exec(a) || [0])[0]) - Number((/\d+/.exec(b) || [0])[0]));
    const parts = [];
    for (const n of names) {
      const xml = await zip.files[n].async('string');
      parts.push(xml.replace(/<\/(w|a):p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'));
    }
    return parts.map((p, i) => (ext === '.pptx' ? `[Slide ${i + 1}]\n${p.trim()}` : p)).join('\n\n');
  }
  if (TEXT.has(ext) || (size < 200000 && !fs.readFileSync(file).subarray(0, 1000).includes(0))) return fs.readFileSync(file, 'utf8');
  throw new Error(`I can't read ${ext || 'this kind of'} files. I can read text, code, PDF, Word and PowerPoint.`);
}

function safeName(name, ext) {
  const base = String(name || 'Untitled').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80) || 'Untitled';
  return base + ext;
}
function freePath(dir, name) {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}
function outDir(ctx, sub = '') {
  const d = path.join(ctx.folder('documents'), 'RAX AI', sub);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const tools = [
  {
    name: 'find_files', group: 'files', description: "Search the user's folders for a file or folder by name.",
    params: { query: { type: 'string' } }, required: ['query'],
    run({ query }, ctx) {
      const hits = findFiles(query, ctx);
      if (!hits.length) throw new Error(`I found no file or folder with "${query}" in its name.`);
      return { found: hits };
    },
  },
  {
    name: 'open_file', group: 'files', description: 'Open a file or folder in its normal app. Use the full path from find_files.',
    params: { path: { type: 'string' } }, required: ['path'],
    confirm: ({ path: p }) => (/\.(exe|msi|bat|cmd|ps1|vbs|js|jse|wsf|scr|com|lnk|reg|hta|jar)$/i.test(p) ? { title: 'Open this program?', body: p, action: 'Open it', always: true } : null),
    async run({ path: p }, ctx) {
      const full = allowed(p, ctx);
      if (!fs.existsSync(full)) throw new Error('That file is not there any more.');
      const err = await ctx.openPath(full);
      if (err) throw new Error(err);
      return `Opened ${path.basename(full)}.`;
    },
  },
  {
    name: 'read_file', group: 'files', description: 'Read a text, code, PDF, Word or PowerPoint file so you can answer about it.',
    params: { path: { type: 'string' }, from: { type: 'number', description: 'character to start from, for long files' } }, required: ['path'],
    async run({ path: p, from = 0 }, ctx) {
      const text = await readAny(allowed(p, ctx));
      const max = ctx.maxResult - 300;
      const part = text.slice(from, from + max);
      return { file: path.basename(p), text: part, ...(from + max < text.length ? { more: `continue with from=${from + max}; ${text.length} characters in total` } : {}) };
    },
  },
  {
    name: 'list_folder', group: 'files', description: 'List what is inside a folder, or map a code project.',
    params: { path: { type: 'string', description: 'full path, or desktop, documents, downloads' }, deep: { type: 'boolean' } }, required: ['path'],
    run({ path: p, deep }, ctx) {
      const full = allowed(ctx.folder(String(p).toLowerCase()) || p, ctx);
      if (deep) return { folder: full, files: [...walk(full, { seen: 0 })].filter((f) => !f.dir).slice(0, 250).map((f) => path.relative(full, f.full)) };
      return { folder: full, items: fs.readdirSync(full, { withFileTypes: true }).filter((i) => !i.name.startsWith('.')).slice(0, 120).map((i) => i.name + (i.isDirectory() ? '\\' : '')) };
    },
  },
  {
    name: 'create_document', group: 'documents',
    description: 'Create a Word, PDF, PowerPoint or text file and open it. Write the full content in Markdown. For PowerPoint start each slide with "# Slide title" and use short bullets.',
    params: { kind: { type: 'string', enum: ['word', 'pdf', 'powerpoint', 'text'] }, title: { type: 'string' }, content: { type: 'string' } }, required: ['kind', 'title', 'content'],
    async run({ kind, title, content }, ctx) {
      const make = { word: ['.docx', makeWord], pdf: ['.pdf', makePdf], powerpoint: ['.pptx', makePowerPoint], text: ['.txt', async (t, c) => Buffer.from(c, 'utf8')] }[kind];
      if (!make) throw new Error('Choose word, pdf, powerpoint or text.');
      const file = freePath(outDir(ctx), safeName(title, make[0]));
      fs.writeFileSync(file, await make[1](title, content, ctx));
      await ctx.openPath(file);
      return `Created "${path.basename(file)}" in Documents, RAX AI, and opened it.`;
    },
  },
  {
    name: 'write_code', group: 'code', description: 'Save a code or web page file in a project folder. Web pages open in the browser. Put HTML, CSS and JS in one file unless asked otherwise.',
    params: { project: { type: 'string' }, file: { type: 'string', description: 'like index.html or main.py' }, content: { type: 'string' } }, required: ['project', 'file', 'content'],
    async run({ project, file, content }, ctx) {
      const dir = outDir(ctx, path.join('Projects', safeName(project, '')));
      const target = path.resolve(dir, String(file));
      if (!inside(target, dir)) throw new Error('The file must stay inside its project folder.');
      if (!TEXT.has(path.extname(target).toLowerCase())) throw new Error('I can only write text and code files.');
      const replaced = fs.existsSync(target);
      if (replaced) fs.copyFileSync(target, target + '.old');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, String(content));
      if (/\.html?$/i.test(target)) await ctx.openPath(target);
      return `Saved ${file} in Documents, RAX AI, Projects, ${path.basename(dir)}.${replaced ? ' The earlier version is kept beside it as .old.' : ''}`;
    },
  },
];

module.exports = { tools, findFiles, readAny, allowed, safeName, freePath };
