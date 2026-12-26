'use strict';
const $ = (id) => document.getElementById(id);
let state = 'idle'; let kick = 0; let asking = '';
const orb = new Orb($('orb'), { points: 900 });
orb.source = (out) => { kick = state === 'listening' || state === 'speaking' ? 0.3 + 0.2 * Math.sin(performance.now() / 240) : kick * 0.9; for (let i = 0; i < 24; i++) out[i] = kick * Math.abs(Math.sin(i * 1.3 + performance.now() / 160)); };
const WORDS = { idle: 'Done', listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking', asking: 'Is this right?' };
rax.onEvent((type, d) => {
  if (type === 'state') { state = d.state; document.body.dataset.state = state; orb.state = state; $('state').textContent = WORDS[state] || state; if (asking) $('text').textContent = asking; else if (d.note) $('text').textContent = d.note; else if (state === 'listening') $('text').textContent = ''; }
  else if (type === 'message' && !asking) $('text').textContent = d.text;
  else if (type === 'step' && d.label && !asking) $('text').textContent = d.label;
  else if (type === 'confirm') {
    $('row').hidden = !d;
    asking = d ? `${d.title} ${d.code || d.body || ''}` : '';
    if (!d) return;
    $('text').textContent = asking;
    const b = (t, c, v) => { const x = document.createElement('button'); x.className = `btn ${c}`; x.textContent = t; x.onclick = (e) => { e.stopPropagation(); rax.answer(v); }; return x; };
    $('row').replaceChildren(b(d.cancel || 'Cancel', '', false), b(d.action || 'Yes', 'warm', true));
  }
});
$('mini').onclick = () => rax.show();
