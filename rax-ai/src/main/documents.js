'use strict';
// Turns Markdown into Word, PDF and PowerPoint files.
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

function parse(md) {
  const blocks = [];
  const lines = String(md).replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (/^\s*```/.test(l)) {
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      blocks.push({ type: 'code', text: code.join('\n') });
    } else if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) blocks.push({ type: 'heading', level: m[1].length, text: m[2].replace(/#+\s*$/, '').trim() });
    else if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim()));
      i--;
      blocks.push({ type: 'table', rows });
    } else if ((m = /^(\s*)[-*•]\s+(.*)$/.exec(l))) blocks.push({ type: 'bullet', level: Math.min(2, Math.floor(m[1].length / 2)), text: m[2] });
    else if ((m = /^\s*(\d+)[.)]\s+(.*)$/.exec(l))) blocks.push({ type: 'number', n: Number(m[1]), text: m[2] });
    else if (/^\s*([-*_])\1{2,}\s*$/.test(l) || !l.trim()) continue;
    else if (blocks.length && blocks[blocks.length - 1].type === 'text' && lines[i - 1] && lines[i - 1].trim()) blocks[blocks.length - 1].text += ' ' + l.trim();
    else blocks.push({ type: 'text', text: l.trim() });
  }
  return blocks;
}
// Splits **bold** and *italic* into runs.
function runs(text) {
  return String(text).split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/).filter(Boolean).map((p) => {
    if (/^\*\*.+\*\*$/.test(p)) return { text: p.slice(2, -2), bold: true };
    if (/^\*.+\*$/.test(p)) return { text: p.slice(1, -1), italic: true };
    if (/^`.+`$/.test(p)) return { text: p.slice(1, -1), code: true };
    return { text: p };
  });
}
const plain = (t) => runs(t).map((r) => r.text).join('');
const sameTitle = (b, title) => b && b.type === 'heading' && b.level === 1 && plain(b.text).toLowerCase() === String(title).toLowerCase();

async function makeWord(title, md) {
  const D = require('docx');
  const blocks = parse(md);
  if (sameTitle(blocks[0], title)) blocks.shift();
  const run = (text) => runs(text).map((r) => new D.TextRun({ text: r.text, bold: r.bold, italics: r.italic, font: r.code ? 'Consolas' : undefined, rightToLeft: RTL.test(r.text) || undefined }));
  const para = (text, o = {}) => new D.Paragraph({ children: run(text), bidirectional: RTL.test(text) || undefined, spacing: { after: 120, line: 276 }, ...o });
  let list = 0;
  let prev = null;
  const kids = [new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: run(title), bidirectional: RTL.test(title) || undefined, spacing: { after: 240 } })];
  for (const b of blocks) {
    if (b.type === 'heading') kids.push(new D.Paragraph({ heading: [D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3, D.HeadingLevel.HEADING_4][b.level - 1], children: run(b.text), bidirectional: RTL.test(b.text) || undefined, spacing: { before: 240, after: 100 }, keepNext: true }));
    else if (b.type === 'bullet') kids.push(para(b.text, { bullet: { level: b.level }, spacing: { after: 60 } }));
    else if (b.type === 'number') { if (prev !== 'number') list++; kids.push(para(b.text, { numbering: { reference: 'steps', level: 0, instance: list }, spacing: { after: 60 } })); }
    else if (b.type === 'code') b.text.split('\n').forEach((t) => kids.push(new D.Paragraph({ children: [new D.TextRun({ text: t, font: 'Consolas', size: 20 })], shading: { type: D.ShadingType.CLEAR, fill: 'F1F4F7' } })));
    else if (b.type === 'table') {
      const cols = Math.max(...b.rows.map((r) => r.length));
      const w = Math.floor(9026 / cols);
      kids.push(new D.Table({ width: { size: w * cols, type: D.WidthType.DXA }, columnWidths: Array(cols).fill(w), rows: b.rows.map((r, i) => new D.TableRow({ tableHeader: i === 0, children: Array.from({ length: cols }, (_, c) => new D.TableCell({ width: { size: w, type: D.WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 }, shading: i === 0 ? { type: D.ShadingType.CLEAR, fill: 'E3EDF5' } : undefined, children: [new D.Paragraph({ children: runs(r[c] || '').map((x) => new D.TextRun({ text: x.text, bold: x.bold || i === 0 })) })] })) })) }), new D.Paragraph(''));
    } else kids.push(para(b.text));
    prev = b.type;
  }
  const doc = new D.Document({
    title,
    styles: { default: { document: { run: { font: 'Calibri', size: 23 } } } },
    numbering: { config: [{ reference: 'steps', levels: [{ level: 0, format: D.LevelFormat.DECIMAL, text: '%1.', alignment: D.AlignmentType.START, style: { paragraph: { indent: { left: 560, hanging: 360 } } } }] }] },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children: kids }],
  });
  return D.Packer.toBuffer(doc);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (t) => runs(t).map((r) => (r.bold ? `<b>${esc(r.text)}</b>` : r.italic ? `<i>${esc(r.text)}</i>` : r.code ? `<code>${esc(r.text)}</code>` : esc(r.text))).join('');
function toHtml(title, md) {
  const blocks = parse(md);
  if (sameTitle(blocks[0], title)) blocks.shift();
  let html = '';
  let open = '';
  const close = () => { if (open) html += `</${open}>`; open = ''; };
  for (const b of blocks) {
    const want = b.type === 'bullet' ? 'ul' : b.type === 'number' ? 'ol' : '';
    if (want !== open) { close(); if (want) html += want === 'ol' ? `<ol start="${b.n}" dir="auto">` : '<ul dir="auto">'; open = want; }
    if (want) html += `<li dir="auto"${b.level ? ` style="margin-left:${b.level * 18}px"` : ''}>${inline(b.text)}</li>`;
    else if (b.type === 'heading') html += `<h${b.level + 1} dir="auto">${inline(b.text)}</h${b.level + 1}>`;
    else if (b.type === 'code') html += `<pre>${esc(b.text)}</pre>`;
    else if (b.type === 'table') html += `<table dir="auto">${b.rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`)).join('')}</tr>`).join('')}</table>`;
    else html += `<p dir="auto">${inline(b.text)}</p>`;
  }
  close();
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:A4;margin:22mm 20mm}body{font:11.5pt/1.55 Calibri,"Segoe UI",Arial,sans-serif;color:#17212b}
:is(p,li,h1,h2,h3,h4,h5):lang(ur),[dir=rtl]{font-family:"Jameel Noori Nastaleeq","Urdu Typesetting","Noto Nastaliq Urdu",serif}
h1{font-size:23pt;line-height:1.2;margin:0 0 14pt}h2{font-size:16pt;margin:18pt 0 5pt}h3{font-size:13pt;margin:14pt 0 4pt}h4,h5{font-size:11.5pt;margin:10pt 0 3pt}h1,h2,h3,h4,h5{break-after:avoid}
p{margin:0 0 8pt}ul,ol{margin:0 0 9pt;padding-inline-start:20pt}li{margin:0 0 3pt}table{border-collapse:collapse;width:100%;margin:6pt 0 12pt}th,td{border:1px solid #c3ced8;padding:5pt 7pt;text-align:start;vertical-align:top}th{background:#e8f0f6}tr{break-inside:avoid}
pre{background:#f1f4f7;padding:9pt;white-space:pre-wrap;font:9.5pt/1.45 Consolas,monospace}code{font-family:Consolas,monospace;font-size:.93em}</style></head><body><h1 dir="auto">${inline(title)}</h1>${html}</body></html>`;
}
const makePdf = (title, md, ctx) => ctx.htmlToPdf(toHtml(title, md));

async function makePowerPoint(title, md) {
  const Pptx = require('pptxgenjs');
  const p = new Pptx();
  p.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in
  p.title = title;
  const NAVY = '0C2238';
  const BLUE = '1F78B4';
  const slides = [];
  for (const b of parse(md)) {
    if (b.type === 'heading' && b.level <= 2) slides.push({ title: plain(b.text), body: [] });
    else { if (!slides.length) slides.push({ title: '', body: [] }); slides[slides.length - 1].body.push(b); }
  }
  let subtitle = '';
  if (slides[0] && (slides[0].title.toLowerCase() === title.toLowerCase() || !slides[0].title)) {
    const s = slides.shift();
    const text = s.body.filter((b) => b.text).map((b) => plain(b.text)).join(' ');
    if (text.length <= 180) subtitle = text; else slides.unshift({ title: 'Overview', body: s.body });
  }
  const cover = p.addSlide();
  cover.background = { color: NAVY };
  cover.addText(title, { x: 0.9, y: 2.2, w: 11.5, h: 2, fontSize: 42, bold: true, color: 'FFFFFF', fontFace: 'Calibri', valign: 'bottom', fit: 'shrink', rtlMode: RTL.test(title), align: RTL.test(title) ? 'right' : 'left' });
  if (subtitle) cover.addText(subtitle, { x: 0.9, y: 4.4, w: 11.5, h: 1.2, fontSize: 20, color: 'B9CFE2', fontFace: 'Calibri', valign: 'top' });
  for (const s of slides) {
    // Long slides are split so nothing runs off the bottom.
    const pages = [];
    let page = [];
    let used = 0;
    for (const b of s.body) {
      const cost = b.type === 'table' ? b.rows.length + 1 : b.type === 'code' ? b.text.split('\n').length : Math.ceil((b.text || '').length / 85);
      if (page.length && (used + cost > 9 || b.type === 'table' || page[0].type === 'table')) { pages.push(page); page = []; used = 0; }
      page.push(b);
      used += cost;
    }
    pages.push(page);
    pages.forEach((body, i) => {
      const sl = p.addSlide();
      const rtl = RTL.test(s.title + body.map((b) => b.text || '').join(''));
      sl.background = { color: 'FFFFFF' };
      sl.addText(s.title + (i ? ' (continued)' : ''), { x: 0.7, y: 0.45, w: 11.9, h: 0.95, fontSize: 30, bold: true, color: NAVY, fontFace: 'Calibri', valign: 'middle', fit: 'shrink', align: rtl ? 'right' : 'left', rtlMode: rtl });
      const table = body.find((b) => b.type === 'table');
      if (table) {
        sl.addTable(table.rows.map((r, ri) => r.map((c) => ({ text: plain(c), options: { bold: ri === 0, color: ri === 0 ? 'FFFFFF' : '1B2B3A', fill: { color: ri === 0 ? BLUE : ri % 2 ? 'FFFFFF' : 'F1F6FA' } } }))), { x: 0.7, y: 1.7, w: 11.9, fontSize: 15, fontFace: 'Calibri', border: { type: 'solid', color: 'CBD8E3', pt: 1 }, autoPage: true });
        return;
      }
      const lines = body.flatMap((b) => {
        const o = { breakLine: true, fontSize: b.type === 'heading' ? 21 : b.type === 'code' ? 14 : 19, bold: b.type === 'heading', fontFace: b.type === 'code' ? 'Consolas' : 'Calibri', color: '1B2B3A', paraSpaceAfter: 8, rtlMode: rtl, align: rtl ? 'right' : 'left' };
        if (b.type === 'bullet') { o.bullet = true; o.indentLevel = b.level; }
        if (b.type === 'number') o.bullet = { type: 'number' };
        const rs = b.type === 'code' ? [{ text: b.text }] : runs(b.text);
        return rs.map((r, k) => ({ text: r.text, options: { ...o, bold: o.bold || r.bold, italic: r.italic, breakLine: k === rs.length - 1, ...(k ? { bullet: undefined } : {}) } }));
      });
      if (lines.length) sl.addText(lines, { x: 0.7, y: 1.6, w: 11.9, h: 5.3, valign: 'top', fit: 'shrink' });
    });
  }
  return p.write({ outputType: 'nodebuffer' });
}

module.exports = { parse, runs, toHtml, makeWord, makePdf, makePowerPoint };
