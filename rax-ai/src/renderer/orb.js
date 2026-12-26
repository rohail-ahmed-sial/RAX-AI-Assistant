'use strict';
// The core: a sphere of points. Each band of latitude follows one band of the
// real sound spectrum, so it moves with your voice and with RAX's.
class Orb {
  constructor(canvas, { points = 1100 } = {}) {
    this.c = canvas;
    this.x = canvas.getContext('2d');
    this.state = 'idle';
    this.bands = new Float32Array(24);
    this.source = null;
    this.level = 0;
    this.color = [98, 198, 255];
    this.pts = [];
    const g = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < points; i++) {
      const y = 1 - (2 * i + 1) / points;
      this.pts.push({ y, r: Math.sqrt(1 - y * y), a: g * i, band: Math.min(23, Math.floor(Math.abs(y) * 24)), s: (i * 7919) % 97 / 97 });
    }
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    this.t = 0;
    this.last = 0;
    this.swirl = 0;
    requestAnimationFrame((n) => this.frame(n));
  }
  target() { return { thinking: [255, 185, 92], asking: [255, 185, 92], error: [255, 133, 119], off: [120, 148, 172] }[this.state] || [98, 198, 255]; }
  frame(now) {
    requestAnimationFrame((n) => this.frame(n));
    const calm = this.state === 'idle' || this.state === 'off';
    if (document.hidden || now - this.last < (calm ? 40 : 15)) return;
    const dt = Math.min(0.06, (now - this.last) / 1000);
    this.last = now;
    const px = Math.round(this.c.clientWidth * Math.min(2, devicePixelRatio));
    if (!px) return;
    if (this.c.width !== px) { this.c.width = px; this.c.height = px; }
    const busy = this.state === 'thinking' || this.state === 'asking';
    this.t += dt * (this.still.matches ? 0.15 : busy ? 0.9 : 0.28);
    this.swirl += ((busy ? 1 : 0) - this.swirl) * 0.08;
    if (this.source) this.source(this.bands); else this.bands.fill(0);
    let sum = 0;
    for (const b of this.bands) sum += b;
    this.level += (sum / 24 - this.level) * 0.3;
    const to = this.target();
    for (let i = 0; i < 3; i++) this.color[i] += (to[i] - this.color[i]) * 0.12;
    const [r, g, b] = this.color.map(Math.round);
    const x = this.x;
    const mid = px / 2;
    const R = px * 0.335 * (1 + this.level * 0.12);
    x.clearRect(0, 0, px, px);
    const tilt = 0.42;
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    const small = px < 200;
    const step = small ? 3 : 1;
    const hearing = this.state === 'listening';
    for (let i = 0; i < this.pts.length; i += step) {
      const p = this.pts[i];
      const spin = p.a + this.t * (1 + this.swirl * (p.band % 2 ? 2.2 : -1.6));
      const push = 1 + this.bands[p.band] * 0.42 + Math.sin(this.t * 3 + p.s * 6.3) * 0.012;
      const X = Math.cos(spin) * p.r * push;
      const Z0 = Math.sin(spin) * p.r * push;
      const Y0 = p.y * push;
      const Y = Y0 * ct - Z0 * st;
      const Z = Y0 * st + Z0 * ct;
      const near = (Z + 1.4) / 2.6;
      const size = (small ? 1.9 : 1) * px * (0.0026 + near * 0.0052);
      x.fillStyle = `rgba(${r},${g},${b},${Math.max(0.1, Math.min(1, near * near * (hearing ? 1.5 : 1.2)))})`;
      x.fillRect(mid + X * R - size / 2, mid + Y * R - size / 2, size, size);
    }
    // Outer dial: 72 marks that lengthen with sound; fully lit while listening.
    const lit = hearing || this.state === 'speaking';
    x.lineWidth = Math.max(1, px * 0.004);
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2 - Math.PI / 2;
      const v = this.bands[Math.abs((i % 48) - 24) % 24];
      const inner = px * 0.442;
      const len = px * (0.012 + v * 0.045);
      x.strokeStyle = `rgba(${r},${g},${b},${lit ? 0.9 : busy && Math.floor(this.t * 14) % 72 === i ? 1 : 0.4})`;
      x.beginPath();
      x.moveTo(mid + Math.cos(a) * inner, mid + Math.sin(a) * inner);
      x.lineTo(mid + Math.cos(a) * (inner + len), mid + Math.sin(a) * (inner + len));
      x.stroke();
    }
  }
}
