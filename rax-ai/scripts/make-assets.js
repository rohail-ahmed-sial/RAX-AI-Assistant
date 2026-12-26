'use strict';
// Copies fonts and builds the small world outline used by the globe.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'src/renderer/vendor');
fs.mkdirSync(out, { recursive: true });
const font = (pkg, file) => fs.copyFileSync(path.join(root, 'node_modules/@fontsource', pkg, 'files', file), path.join(out, file));
for (const w of [400, 500, 600]) font('saira-semi-condensed', `saira-semi-condensed-latin-${w}-normal.woff2`);
for (const w of [400, 600]) font('saira-extra-condensed', `saira-extra-condensed-latin-${w}-normal.woff2`);
font('noto-nastaliq-urdu', 'noto-nastaliq-urdu-arabic-400-normal.woff2');
const topo = require('world-atlas/land-110m.json');
const { feature } = require('topojson-client');
const rings = [];
for (const f of feature(topo, topo.objects.land).features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const p of polys) rings.push(p[0].map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
}
fs.writeFileSync(path.join(out, 'land.js'), `window.LAND=${JSON.stringify(rings)};\n`);
console.log('fonts and map ready', rings.length);
