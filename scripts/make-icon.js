// Draws the Lewar logo and writes assets/logo.svg, assets/icon.png and assets/icon.ico.
// "Lêwar" is Sorani Kurdish for edge: the mark is light spilling over the top edge of a tile.
// Run with: npm run icon   (Electron is used only to turn the SVG into pixels)
// Other concepts: npm run icon -- monogram   or   npm run icon -- island
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const SIZE = 1024;
// Apple's icon shape is a "squircle": a superellipse, whose corners ease in instead of starting abruptly.
const squircle = (() => {
  const c = SIZE / 2, r = SIZE * 0.47, n = 5;
  const points = Array.from({ length: 361 }, (_, i) => {
    const a = (i / 360) * Math.PI * 2, cos = Math.cos(a), sin = Math.sin(a);
    return `${(c + r * Math.sign(cos) * Math.abs(cos) ** (2 / n)).toFixed(1)} ${(c + r * Math.sign(sin) * Math.abs(sin) ** (2 / n)).toFixed(1)}`;
  });
  return 'M' + points.join('L') + 'Z';
})();
const TOP = SIZE * 0.03;

const tile = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs><clipPath id="tile"><path d="${squircle}"/></clipPath>${defs}</defs>
  <g clip-path="url(#tile)">${body}</g>
</svg>
`;
const linear = (id, stops, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
const blur = (id, amount) => `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${amount}"/></filter>`;
const full = (fill) => `<rect width="${SIZE}" height="${SIZE}" fill="${fill}"/>`;

const CONCEPTS = {
  // A half sun resting on the top edge of a night sky.
  edge: tile(
    linear('sky', [[0, '#5a55a8'], [1, '#2e2b63']]) +
    linear('sun', [[0, '#ff8f70'], [0.55, '#ffb286'], [1, '#ffe3b8']]) +
    linear('rim', [[0, '#ffffff', 0.45], [1, '#ffffff', 0.28]]) +
    blur('glow', 70),
    `${full('url(#sky)')}
    <circle cx="512" cy="${TOP}" r="390" fill="#ff8a6a" opacity=".55" filter="url(#glow)"/>
    <circle cx="512" cy="${TOP}" r="475" fill="none" stroke="#ffd2b0" stroke-opacity=".2" stroke-width="30"/>
    <circle cx="512" cy="${TOP}" r="600" fill="none" stroke="#ffd2b0" stroke-opacity=".11" stroke-width="30"/>
    <circle cx="512" cy="${TOP}" r="345" fill="url(#sun)"/>
    <path d="${squircle}" fill="none" stroke="url(#rim)" stroke-width="14"/>`),
  // A soft white L whose foot is the edge, with the reminder dot.
  monogram: tile(
    linear('bg', [[0, '#7db4ff'], [1, '#4a4fe0']], 0.4) +
    linear('ink', [[0, '#ffffff'], [1, '#e6e9ff']]) +
    blur('soft', 22),
    `${full('url(#bg)')}
    <path d="M370 272V604A128 128 0 0 0 498 732H694" fill="none" stroke="#1d1f7a" stroke-opacity=".3" stroke-width="128" stroke-linecap="round" filter="url(#soft)" transform="translate(0 26)"/>
    <path d="M370 272V604A128 128 0 0 0 498 732H694" fill="none" stroke="url(#ink)" stroke-width="128" stroke-linecap="round"/>
    <circle cx="672" cy="330" r="76" fill="#ffd27a"/>`),
  // The notch itself, hanging from the top of a porcelain tile.
  island: tile(
    linear('bg', [[0, '#ffffff'], [1, '#dcdce3']]) +
    linear('bar', [[0, '#ff9f0a'], [1, '#ff7a59']], 1, 0) +
    blur('soft', 30),
    `${full('url(#bg)')}
    <rect x="196" y="-60" width="632" height="420" rx="150" fill="#000" opacity=".28" filter="url(#soft)" transform="translate(0 34)"/>
    <rect x="196" y="-60" width="632" height="420" rx="150" fill="#0b0b0d"/>
    <rect x="300" y="208" width="424" height="56" rx="28" fill="#2c2c30"/>
    <rect x="300" y="208" width="270" height="56" rx="28" fill="url(#bar)"/>
    <g fill="#c4c4cc"><rect x="244" y="528" width="536" height="66" rx="33"/><rect x="244" y="668" width="368" height="66" rx="33"/></g>`),
};

const chosen = process.argv.find((a) => CONCEPTS[a]) || 'edge';
const previewDir = process.argv.find((a) => a.startsWith('--preview='))?.slice(10);
const SIZES = [16, 24, 32, 48, 64, 128, 256];

function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    head[e] = head[e + 1] = size === 256 ? 0 : size;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<meta charset="utf-8">');
  const png = async (svg, size) => Buffer.from((await win.webContents.executeJavaScript(`new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = ${size};
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, ${size}, ${size});
      done(c.toDataURL('image/png').split(',')[1]);
    };
    img.onerror = () => fail(new Error('bad svg'));
    img.src = 'data:image/svg+xml;base64,${Buffer.from(svg.replace('<svg ', `<svg width="${size}" height="${size}" `)).toString('base64')}';
  })`)), 'base64');

  if (previewDir) {
    for (const [name, svg] of Object.entries(CONCEPTS)) {
      for (const size of [512, 32, 16]) fs.writeFileSync(path.join(previewDir, `logo-${name}-${size}.png`), await png(svg, size));
    }
  }
  const dir = path.join(__dirname, '..', 'assets');
  fs.mkdirSync(dir, { recursive: true });
  const images = [];
  for (const size of SIZES) images.push({ size, data: await png(CONCEPTS[chosen], size) });
  fs.writeFileSync(path.join(dir, 'logo.svg'), CONCEPTS[chosen]);
  fs.writeFileSync(path.join(dir, 'icon.ico'), ico(images));
  fs.writeFileSync(path.join(dir, 'icon.png'), images.at(-1).data);
  console.log(`wrote assets/logo.svg, assets/icon.ico and assets/icon.png (${chosen})`);
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
