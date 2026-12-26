'use strict';
// A small globe showing the straight route between two places.
function drawGlobe(canvas, { a, b }) {
  const x = canvas.getContext('2d');
  const S = canvas.width;
  const R = S * 0.46;
  const rad = Math.PI / 180;
  const vec = (lon, lat) => [Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad)];
  const A = vec(a.lon, a.lat);
  const B = vec(b.lon, b.lat);
  const dot = Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]));
  const w = Math.acos(dot);
  const at = (t) => (w < 1e-4 ? A : A.map((v, i) => (Math.sin((1 - t) * w) * v + Math.sin(t * w) * B[i]) / Math.sin(w)));
  const m = at(0.5);
  const lon0 = Math.atan2(m[1], m[0]);
  const lat0 = Math.asin(Math.max(-1, Math.min(1, m[2]))) * 0.85;
  const project = (v) => {
    const X = Math.cos(lon0) * v[0] + Math.sin(lon0) * v[1];
    const Y = -Math.sin(lon0) * v[0] + Math.cos(lon0) * v[1];
    return [S / 2 + R * Y, S / 2 - R * (Math.cos(lat0) * v[2] - Math.sin(lat0) * X), Math.cos(lat0) * X + Math.sin(lat0) * v[2]];
  };
  const trace = (list) => { let pen = false; x.beginPath(); for (const v of list) { const p = project(v); if (p[2] < 0) { pen = false; continue; } if (pen) x.lineTo(p[0], p[1]); else x.moveTo(p[0], p[1]); pen = true; } x.stroke(); };
  const start = performance.now();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draw = (now) => {
    const k = still ? 1 : Math.min(1, (now - start) / 1400);
    x.clearRect(0, 0, S, S);
    x.fillStyle = '#0f2438';
    x.beginPath(); x.arc(S / 2, S / 2, R, 0, 7); x.fill();
    x.strokeStyle = '#1d3b56'; x.lineWidth = 1;
    for (let l = -180; l < 180; l += 30) trace(Array.from({ length: 37 }, (_, i) => vec(l, -90 + i * 5)));
    for (let l = -60; l <= 60; l += 30) trace(Array.from({ length: 73 }, (_, i) => vec(-180 + i * 5, l)));
    x.strokeStyle = '#7fa6c4'; x.lineWidth = 1.6;
    for (const ring of window.LAND) trace(ring.map(([lo, la]) => vec(lo, la)));
    x.strokeStyle = '#ffb95c'; x.lineWidth = 4; x.lineCap = 'round';
    trace(Array.from({ length: 65 }, (_, i) => at((i / 64) * k)));
    x.font = '500 26px Saira'; x.textAlign = 'center';
    for (const [v, name] of [[A, a.name], [B, b.name]]) {
      const p = project(v);
      if (p[2] < -0.02) continue;
      x.fillStyle = '#ffb95c'; x.beginPath(); x.arc(p[0], p[1], 7, 0, 7); x.fill();
      const half = x.measureText(name).width / 2 + 6;
      const tx = Math.max(half, Math.min(S - half, p[0]));
      x.lineWidth = 6; x.strokeStyle = '#0a1a2b'; x.strokeText(name, tx, p[1] - 16); x.fillStyle = '#e4eff8'; x.fillText(name, tx, p[1] - 16);
    }
    if (k < 1) requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
