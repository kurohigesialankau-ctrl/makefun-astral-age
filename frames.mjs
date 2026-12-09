// Astral Age Sprint — procedural frame renderer (Node stdlib only).
// Draws 8 vertical 1080x1920 shots of an 80s New Age space-magic fantasy:
// a hooded traveller, crescent moon, nebula skies, a glowing sigil, chrome
// geometry, aurora. Every pixel is drawn by code; nothing is borrowed.
// Deterministic (seeded RNG) so the video is reproducible.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const W = 1080, H = 1920;

// ---------- deterministic RNG ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- PNG encoder (RGB, no filtering) ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(rgb, w, h) {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    rgb.copy(raw, y * (1 + w * 3) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- canvas ----------
class Canvas {
  constructor() { this.buf = Buffer.alloc(W * H * 3); }
  // set pixel (clamped), rgb array [r,g,b]
  px(x, y, r, g, b) {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const i = (y * W + x) * 3;
    this.buf[i] = r; this.buf[i + 1] = g; this.buf[i + 2] = b;
  }
  // additive blend: add color * a
  add(x, y, r, g, b, a) {
    if (x < 0 || x >= W || y < 0 || y >= H || a <= 0) return;
    const i = (y * W + x) * 3;
    this.buf[i] = Math.min(255, this.buf[i] + r * a);
    this.buf[i + 1] = Math.min(255, this.buf[i + 1] + g * a);
    this.buf[i + 2] = Math.min(255, this.buf[i + 2] + b * a);
  }
  // vertical gradient between stops [[t, r,g,b], ...]
  sky(stops) {
    for (let y = 0; y < H; y++) {
      const t = y / (H - 1);
      let a = stops[0], b = stops[stops.length - 1];
      for (let s = 0; s < stops.length - 1; s++) {
        if (t >= stops[s][0] && t <= stops[s + 1][0]) { a = stops[s]; b = stops[s + 1]; break; }
      }
      const f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
      const r = a[1] + (b[1] - a[1]) * f, g = a[2] + (b[2] - a[2]) * f, bl = a[3] + (b[3] - a[3]) * f;
      const row = y * W * 3;
      for (let x = 0; x < W; x++) {
        this.buf[row + x * 3] = r; this.buf[row + x * 3 + 1] = g; this.buf[row + x * 3 + 2] = bl;
      }
    }
  }
  // radial glow, additive
  glow(cx, cy, rad, r, g, b, strength) {
    const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad));
    const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy) / rad;
        if (d >= 1) continue;
        const f = (1 - d) * (1 - d) * strength;
        this.add(x, y, r, g, b, f);
      }
    }
  }
  // filled disc
  disc(cx, cy, rad, r, g, b) {
    const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad));
    const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (Math.hypot(x - cx, y - cy) <= rad) this.px(x, y, r, g, b);
  }
  // ring outline
  ring(cx, cy, rad, w, r, g, b) {
    const x0 = Math.max(0, Math.floor(cx - rad - w)), x1 = Math.min(W - 1, Math.ceil(cx + rad + w));
    const y0 = Math.max(0, Math.floor(cy - rad - w)), y1 = Math.min(H - 1, Math.ceil(cy + rad + w));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const d = Math.abs(Math.hypot(x - cx, y - cy) - rad);
        if (d <= w) this.add(x, y, r, g, b, 1 - d / (w + 1));
      }
  }
  // star with glow + optional cross sparkle
  star(x, y, rad, bright, sparkle) {
    const b = Math.floor(200 * bright + 55);
    this.glow(x, y, rad * 4, b, b, Math.min(255, b + 20), 0.55 * bright);
    this.disc(x, y, Math.max(0.7, rad), b, b, Math.min(255, b + 20));
    if (sparkle) {
      const len = rad * 7;
      for (let i = -len; i <= len; i++) {
        this.add(Math.round(x + i), y, b, b, 255, 0.5 * bright * (1 - Math.abs(i) / len));
        this.add(x, Math.round(y + i), b, b, 255, 0.5 * bright * (1 - Math.abs(i) / len));
      }
    }
  }
  // crescent moon: inside big circle, outside offset circle
  moon(cx, cy, rad, ox, oy) {
    const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad));
    const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    this.glow(cx, cy, rad * 2.6, 220, 220, 200, 0.5);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d1 = Math.hypot(x - cx, y - cy);
        const d2 = Math.hypot(x - (cx + ox), y - (cy + oy));
        if (d1 <= rad && d2 > rad * 0.92) {
          const shade = 225 + Math.floor(30 * (1 - d1 / rad));
          this.px(x, y, shade, shade, Math.min(255, shade + 10));
        }
      }
    }
  }
  // rolling hill silhouette from yBase down, sine profile
  hills(yBase, amp1, amp2, phase, r, g, b) {
    for (let x = 0; x < W; x++) {
      const yTop = yBase
        + amp1 * Math.sin(x * 0.004 + phase)
        + amp2 * Math.sin(x * 0.011 + phase * 2.3);
      for (let y = Math.max(0, Math.floor(yTop)); y < H; y++) {
        const t = (y - yTop) / (H - yTop);
        this.px(x, y,
          Math.max(0, r - t * 8), Math.max(0, g - t * 8), Math.min(255, b + t * 18));
      }
    }
  }
  // hooded traveller silhouette at (x, groundY), scale s
  traveller(x, groundY, s, glowColor) {
    // robe: trapezoid from shoulders to hem
    const shoulderY = groundY - 150 * s, hemY = groundY;
    const shoulderW = 26 * s, hemW = 62 * s;
    for (let y = Math.floor(shoulderY); y <= hemY; y++) {
      const f = (y - shoulderY) / (hemY - shoulderY);
      const halfW = shoulderW + (hemW - shoulderW) * f;
      for (let xx = Math.floor(x - halfW); xx <= Math.ceil(x + halfW); xx++)
        this.px(xx, y, 12, 10, 26);
    }
    // hood + head shadow
    this.disc(x, shoulderY - 22 * s, 24 * s, 12, 10, 26);
    this.disc(x + 3 * s, shoulderY - 20 * s, 13 * s, 4, 3, 10);
    // staff
    const sx = x + 52 * s;
    for (let y = Math.floor(groundY - 190 * s); y <= groundY; y++)
      for (let dx = -2; dx <= 2; dx++) this.px(Math.round(sx) + dx, y, 30, 24, 48);
    // glowing orb on staff
    const oy = groundY - 196 * s;
    this.glow(sx, oy, 46 * s, glowColor[0], glowColor[1], glowColor[2], 0.9);
    this.disc(sx, oy, 13 * s, 255, 240, 200);
    // faint rim light on robe edge
    for (let y = Math.floor(shoulderY); y <= hemY; y += 3)
      this.add(Math.round(x - shoulderW - 1), y, 120, 140, 255, 0.25);
  }
  // glowing sigil: concentric rings, ticks, rune dots
  sigil(cx, cy, rad, r, g, b) {
    this.glow(cx, cy, rad * 1.5, r, g, b, 0.35);
    this.ring(cx, cy, rad, 3, r, g, b);
    this.ring(cx, cy, rad * 0.72, 2, r, g, b);
    this.ring(cx, cy, rad * 0.4, 2, r, g, b);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const x1 = cx + Math.cos(a) * rad * 0.78, y1 = cy + Math.sin(a) * rad * 0.78;
      const x2 = cx + Math.cos(a) * rad * 0.94, y2 = cy + Math.sin(a) * rad * 0.94;
      for (let t = 0; t <= 1; t += 0.05)
        this.add(Math.round(x1 + (x2 - x1) * t), Math.round(y1 + (y2 - y1) * t), r, g, b, 0.9);
      this.disc(cx + Math.cos(a + 0.26) * rad * 0.56, cy + Math.sin(a + 0.26) * rad * 0.56, 4, r, g, b);
    }
    // inner star
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      const x2 = cx + Math.cos(a) * rad * 0.36, y2 = cy + Math.sin(a) * rad * 0.36;
      for (let t = 0; t <= 1; t += 0.04)
        this.add(Math.round(cx + (x2 - cx) * t), Math.round(cy + (y2 - cy) * t), r, g, b, 0.8);
    }
    this.disc(cx, cy, 8, 255, 250, 220);
  }
  // chrome pyramid: two faces + glow base.
  // REVISI: versi pertama menggambar segitiga terbalik (lebar penuh di puncak,
  // menyempit ke bawah) karena halfW dihitung (1 - y/h) dari puncak — padahal
  // piramida harus menyempit ke ATAS (apex) dan melebar ke bawah (alas).
  // Sekarang halfW = (w/2) * (y/h): 0 di apex, penuh di alas, jadi bentuknya
  // piramida tegak dengan muka kiri gelap (violet) dan muka kanan terang (chrome).
  pyramid(cx, baseY, w, h) {
    this.glow(cx, baseY - h * 0.4, w * 0.9, 140, 180, 255, 0.3);
    // left face (darker violet)
    for (let y = 0; y < h; y++) {
      const f = y / h;
      const halfW = (w / 2) * f;
      const shade = 70 + 60 * f;
      for (let x = Math.floor(cx - halfW); x <= cx; x++)
        this.px(x, Math.floor(baseY - h + y), Math.floor(shade * 0.7), Math.floor(shade * 0.8), Math.floor(shade * 1.6));
    }
    // right face (bright chrome)
    for (let y = 0; y < h; y++) {
      const f = y / h;
      const halfW = (w / 2) * f;
      const shade = 150 + 80 * f;
      for (let x = cx; x <= Math.floor(cx + halfW); x++)
        this.px(x, Math.floor(baseY - h + y), Math.floor(shade * 0.9), Math.floor(shade), Math.min(255, Math.floor(shade * 1.1)));
    }
    // apex sparkle
    this.star(cx, baseY - h, 3, 1, true);
  }
  // aurora ribbons
  aurora(yBase, amp, phase, r, g, b, strength) {
    for (let x = 0; x < W; x += 2) {
      const yc = yBase + amp * Math.sin(x * 0.006 + phase) + amp * 0.4 * Math.sin(x * 0.017 + phase * 1.7);
      for (let dy = -90; dy <= 90; dy += 2) {
        const f = (1 - Math.abs(dy) / 90) * strength;
        this.add(x, Math.round(yc + dy), r, g, b, f * 0.5);
        this.add(x + 1, Math.round(yc + dy), r, g, b, f * 0.5);
      }
    }
  }
  // nebula blobs
  nebula(rng, n, palette) {
    for (let i = 0; i < n; i++) {
      const cx = rng() * W, cy = rng() * H * 0.55;
      const rad = 140 + rng() * 320;
      const c = palette[Math.floor(rng() * palette.length)];
      this.glow(cx, cy, rad, c[0], c[1], c[2], 0.16 + rng() * 0.14);
    }
  }
  // starfield
  stars(rng, n, yMax) {
    for (let i = 0; i < n; i++) {
      const x = rng() * W, y = rng() * yMax;
      const rad = 0.6 + rng() * 1.8;
      const bright = 0.35 + rng() * 0.65;
      this.star(x, y, rad, bright, rng() < 0.06);
    }
  }
  save(path) { writeFileSync(path, encodePNG(this.buf, W, H)); }
}

const INDIGO = [[0, 8, 10, 38], [0.45, 24, 18, 72], [0.75, 52, 28, 96], [1, 16, 12, 44]];
const NEBULA = [[150, 80, 200], [60, 200, 190], [220, 110, 170], [90, 120, 240]];

function shot0() { // opening: crescent moon, traveller on hill
  const c = new Canvas(); const rng = mulberry32(11);
  c.sky(INDIGO); c.nebula(rng, 5, NEBULA); c.stars(rng, 520, 1300);
  c.moon(800, 330, 150, 62, -28);
  c.hills(1450, 60, 26, 1.2, 14, 12, 40);
  c.hills(1620, 46, 20, 4.1, 10, 9, 30);
  c.traveller(540, 1560, 1.15, [255, 210, 140]);
  c.glow(540, 1560, 260, 120, 140, 255, 0.12);
  return c;
}
function shot1() { // nebula clouds
  const c = new Canvas(); const rng = mulberry32(22);
  c.sky([[0, 10, 8, 44], [0.5, 40, 22, 88], [1, 18, 12, 46]]);
  c.nebula(rng, 10, NEBULA); c.stars(rng, 480, 1200);
  c.glow(540, 700, 420, 200, 120, 220, 0.22);
  c.hills(1650, 50, 22, 2.2, 12, 10, 34);
  c.traveller(760, 1640, 0.8, [200, 140, 255]);
  return c;
}
function shot2() { // sigil in the sky
  const c = new Canvas(); const rng = mulberry32(33);
  c.sky(INDIGO); c.nebula(rng, 4, NEBULA); c.stars(rng, 500, 1250);
  c.sigil(540, 760, 300, 255, 210, 130);
  c.hills(1600, 55, 24, 0.6, 12, 10, 36);
  c.traveller(540, 1640, 0.95, [255, 210, 140]);
  return c;
}
function shot3() { // chrome geometry
  const c = new Canvas(); const rng = mulberry32(44);
  c.sky([[0, 6, 8, 34], [0.5, 30, 20, 78], [1, 14, 10, 40]]);
  c.nebula(rng, 5, NEBULA); c.stars(rng, 540, 1300);
  c.moon(220, 300, 90, 36, -16);
  c.pyramid(540, 1250, 620, 520);
  c.pyramid(880, 1380, 300, 240);
  c.hills(1650, 48, 20, 3.3, 11, 10, 32);
  c.traveller(300, 1640, 0.85, [180, 200, 255]);
  return c;
}
function shot4() { // the walk: aurora + traveller mid-frame
  const c = new Canvas(); const rng = mulberry32(55);
  c.sky(INDIGO); c.stars(rng, 460, 1150);
  c.aurora(520, 90, 1.0, 80, 230, 170, 0.5);
  c.aurora(760, 70, 3.0, 120, 160, 255, 0.4);
  c.moon(850, 280, 110, 44, -20);
  c.hills(1500, 70, 30, 2.0, 13, 11, 36);
  c.traveller(470, 1520, 1.5, [255, 210, 140]);
  return c;
}
function shot5() { // aurora ribbons over mountains
  const c = new Canvas(); const rng = mulberry32(66);
  c.sky([[0, 8, 14, 40], [0.5, 20, 40, 70], [1, 12, 10, 38]]);
  c.stars(rng, 560, 1100);
  c.aurora(420, 110, 0.4, 90, 240, 180, 0.65);
  c.aurora(640, 90, 2.2, 60, 200, 230, 0.55);
  c.aurora(860, 70, 4.4, 160, 120, 255, 0.4);
  c.hills(1480, 90, 40, 1.5, 12, 10, 34);
  c.hills(1660, 60, 26, 5.0, 9, 8, 28);
  c.traveller(820, 1620, 0.75, [140, 230, 180]);
  return c;
}
function shot6() { // starburst: traveller reaches up
  const c = new Canvas(); const rng = mulberry32(77);
  c.sky(INDIGO); c.nebula(rng, 4, NEBULA); c.stars(rng, 520, 1300);
  c.glow(540, 700, 520, 255, 220, 150, 0.4);
  c.star(540, 700, 7, 1, true);
  c.ring(540, 700, 180, 2, 255, 220, 150);
  c.ring(540, 700, 260, 2, 200, 180, 255);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    c.glow(540 + Math.cos(a) * 330, 700 + Math.sin(a) * 330, 40, 255, 210, 140, 0.7);
    c.disc(540 + Math.cos(a) * 330, 700 + Math.sin(a) * 330, 9, 255, 230, 170);
  }
  c.hills(1620, 52, 22, 0.9, 12, 10, 36);
  c.traveller(540, 1640, 1.0, [255, 210, 140]);
  return c;
}
function shot7() { // home: bookend under full star sky
  const c = new Canvas(); const rng = mulberry32(88);
  c.sky(INDIGO); c.nebula(rng, 6, NEBULA); c.stars(rng, 620, 1350);
  c.moon(810, 320, 140, 56, -26);
  c.glow(540, 1500, 380, 255, 200, 120, 0.25);
  c.hills(1440, 62, 28, 1.2, 14, 12, 40);
  c.hills(1620, 46, 20, 4.1, 10, 9, 30);
  c.traveller(540, 1560, 1.2, [255, 210, 140]);
  return c;
}

const shots = [shot0, shot1, shot2, shot3, shot4, shot5, shot6, shot7];
const outDir = process.argv[2] || 'shots';
mkdirSync(outDir, { recursive: true });
shots.forEach((fn, i) => {
  const t0 = Date.now();
  const c = fn();
  c.save(`${outDir}/shot-${i}.png`);
  console.log(`shot-${i}.png ${Date.now() - t0}ms`);
});
console.log('done');
