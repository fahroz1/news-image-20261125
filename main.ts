// THE WORLD — Wednesday, 25 November 2026
// A one-page classic newspaper front page, drawn from scratch:
// own rasterizer, own 5x7 bitmap font, own PNG encoder. No network,
// no external assets, no fonts downloaded. Fully deterministic.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------- colours
const PAPER: [number, number, number] = [247, 242, 231]; // ivory
const INK: [number, number, number] = [22, 20, 18]; // near-black
const RED: [number, number, number] = [176, 32, 28]; // lead-story accent
const ORANGE: [number, number, number] = [214, 110, 30];
const GOLD: [number, number, number] = [190, 140, 40];
const BLUE: [number, number, number] = [40, 80, 130];
const GREY: [number, number, number] = [110, 105, 95];
const LIGHT: [number, number, number] = [232, 224, 205];

// ------------------------------------------------- deterministic PRNG
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261125);

// ---------------------------------------------------------------- canvas
type RGB = [number, number, number];
class Canvas {
  data: Buffer;
  w: number;
  h: number;
  constructor(w: number, h: number, bg: RGB) {
    this.w = w; this.h = h;
    this.data = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      this.data[i * 3] = bg[0]; this.data[i * 3 + 1] = bg[1]; this.data[i * 3 + 2] = bg[2];
    }
  }
  px(x: number, y: number, c: RGB): void {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2];
  }
  get(x: number, y: number): RGB {
    x = Math.max(0, Math.min(this.w - 1, Math.round(x)));
    y = Math.max(0, Math.min(this.h - 1, Math.round(y)));
    const i = (y * this.w + x) * 3;
    return [this.data[i], this.data[i + 1], this.data[i + 2]];
  }
  rect(x: number, y: number, w: number, h: number, c: RGB): void {
    for (let j = Math.round(y); j < Math.round(y + h); j++)
      for (let i = Math.round(x); i < Math.round(x + w); i++) this.px(i, j, c);
  }
  // Parametric DDA line, thickness t (square brush). Always terminates,
  // even for fractional endpoints from the wobble pen.
  line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
    const dx = x1 - x0, dy = y1 - y0;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    const r = Math.floor(t / 2);
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + (dx * i) / steps);
      const y = Math.round(y0 + (dy * i) / steps);
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) this.px(x + a, y + b, c);
    }
  }
  // slightly wobbly hand-drawn line: straight segments with seeded jitter
  sketchLine(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 2, wobble = 1.6): void {
    const segs = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 26));
    let px0 = x0, py0 = y0;
    for (let s = 1; s <= segs; s++) {
      const f = s / segs;
      const jx = s === segs ? 0 : (rnd() - 0.5) * 2 * wobble;
      const jy = s === segs ? 0 : (rnd() - 0.5) * 2 * wobble;
      const nx = x0 + (x1 - x0) * f + jx, ny = y0 + (y1 - y0) * f + jy;
      this.line(px0, py0, nx, ny, c, t);
      px0 = nx; py0 = ny;
    }
  }
  sketchRect(x: number, y: number, w: number, h: number, c: RGB, t = 2): void {
    this.sketchLine(x, y, x + w, y, c, t);
    this.sketchLine(x + w, y, x + w, y + h, c, t);
    this.sketchLine(x + w, y + h, x, y + h, c, t);
    this.sketchLine(x, y + h, x, y, c, t);
  }
  circle(cx: number, cy: number, r: number, c: RGB, t = 2): void {
    for (let a = 0; a < 360; a += 2) {
      const rad = (a * Math.PI) / 180;
      this.px(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r, c);
      if (t > 1) {
        this.px(cx + Math.cos(rad) * (r - 1), cy + Math.sin(rad) * (r - 1), c);
        this.px(cx + Math.cos(rad) * (r + 1), cy + Math.sin(rad) * (r + 1), c);
      }
    }
  }
  disc(cx: number, cy: number, r: number, c: RGB): void {
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++)
        if (x * x + y * y <= r * r) this.px(cx + x, cy + y, c);
  }
  // scanline polygon fill
  poly(points: [number, number][], c: RGB): void {
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of points) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) {
      const xs: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[i], [x1, y1] = points[(i + 1) % points.length];
        if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
          xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) this.px(x, y, c);
    }
  }
  // wavy horizontal line (sea, smoke)
  wave(x0: number, x1: number, y: number, amp: number, wl: number, c: RGB, t = 2): void {
    let px0 = x0, py0 = y;
    for (let x = x0 + 4; x <= x1; x += 4) {
      const ny = y + Math.sin((x / wl) * Math.PI * 2) * amp;
      this.line(px0, py0, x, ny, c, t);
      px0 = x; py0 = ny;
    }
  }
  hline(x0: number, x1: number, y: number, c: RGB, t = 1): void {
    for (let x = Math.round(x0); x <= Math.round(x1); x++)
      for (let k = 0; k < t; k++) this.px(x, Math.round(y) + k, c);
  }
}

// ------------------------------------------------------- 5x7 bitmap font
// Each glyph: 7 rows of 5 bits, written as strings. Uppercase, digits and
// punctuation only — the whole page is set in capitals, newspaper style.
const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "01100", "00100", "01000"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  ";": ["00000", "01100", "01100", "00000", "01100", "00100", "01000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  "?": ["01110", "10001", "00001", "00110", "00100", "00000", "00100"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  "+": ["00000", "00100", "00100", "01110", "00100", "00100", "00000"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  '"': ["01010", "01010", "00000", "00000", "00000", "00000", "00000"],
  $: ["00100", "01111", "10100", "01110", "00101", "11110", "00100"],
  "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
  "*": ["00000", "10101", "01110", "11111", "01110", "10101", "00000"],
};

const CHAR_W = 5, CHAR_H = 7;
function textWidth(s: string, scale: number): number {
  return s.length * (CHAR_W + 1) * scale - scale;
}
function drawChar(cv: Canvas, ch: string, x: number, y: number, scale: number, c: RGB): void {
  const g = FONT[ch] ?? FONT["?"];
  for (let r = 0; r < CHAR_H; r++)
    for (let col = 0; col < CHAR_W; col++)
      if (g[r][col] === "1") cv.rect(x + col * scale, y + r * scale, scale, scale, c);
}
function drawText(cv: Canvas, s: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s) {
    drawChar(cv, ch, cx, y, scale, c);
    cx += (CHAR_W + 1) * scale;
  }
}
function drawTextCentered(cv: Canvas, s: string, cx: number, y: number, scale: number, c: RGB): void {
  drawText(cv, s, cx - textWidth(s, scale) / 2, y, scale, c);
}
// word-wrap into lines that fit maxW (in px)
function wrap(s: string, scale: number, maxW: number): string[] {
  const words = s.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const trial = cur ? cur + " " + w : w;
    if (textWidth(trial, scale) <= maxW || !cur) cur = trial;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}
function drawWrapped(cv: Canvas, s: string, x: number, y: number, scale: number, maxW: number, c: RGB, lh?: number): number {
  const lines = wrap(s, scale, maxW);
  const lineH = lh ?? CHAR_H * scale + 4;
  lines.forEach((ln, i) => drawText(cv, ln, x, y + i * lineH, scale, c));
  return lines.length;
}

 // ------------------------------------------------------------- PNG writer
const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}
function encodePNG(cv: Canvas): Buffer {
  const raw = Buffer.alloc((cv.w * 3 + 1) * cv.h);
  for (let y = 0; y < cv.h; y++) {
    raw[y * (cv.w * 3 + 1)] = 0; // filter: none
    cv.data.copy(raw, y * (cv.w * 3 + 1) + 1, y * cv.w * 3, (y + 1) * cv.w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(cv.w, 0); ihdr.writeUInt32BE(cv.h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------- hand-drawn illustrations
// All drawn with the seeded wobble pen, so the page looks hand-inked.

function flame(cv: Canvas, x: number, y: number, s: number): void {
  // tongue of flame, base at (x,y), height ~ s
  cv.poly([[x, y], [x - s * 0.42, y - s * 0.55], [x - s * 0.18, y - s * 0.8], [x, y - s * 1.05], [x + s * 0.2, y - s * 0.75], [x + s * 0.45, y - s * 0.5]], ORANGE);
  cv.poly([[x, y - s * 0.08], [x - s * 0.2, y - s * 0.4], [x, y - s * 0.62], [x + s * 0.22, y - s * 0.38]], RED);
  cv.sketchLine(x - s * 0.3, y - s * 0.5, x, y - s * 1.05, RED, 2);
  cv.sketchLine(x + s * 0.3, y - s * 0.45, x, y - s * 1.05, RED, 2);
}
function smoke(cv: Canvas, x: number, y: number, r: number, count = 4, step = 0.9): void {
  // stacked grey puffs, rising `count` puffs of `step*r` each — keep the
  // base low enough that the top puff stays inside the picture box
  for (let i = 0; i < count; i++) {
    const yy = y - i * r * step;
    const xx = x + Math.sin(i * 1.7) * r * 0.5;
    cv.disc(xx, yy, r * (1 - i * 0.12), GREY);
    cv.circle(xx, yy, r * (1 - i * 0.12), INK, 1);
  }
}
function mine(cv: Canvas, x: number, y: number, r: number): void {
  cv.disc(x, y, r, INK);
  for (let a = 0; a < 360; a += 45) {
    const rad = (a * Math.PI) / 180;
    cv.line(x + Math.cos(rad) * r * 0.7, y + Math.sin(rad) * r * 0.7,
      x + Math.cos(rad) * r * 1.7, y + Math.sin(rad) * r * 1.7, INK, 2);
  }
  cv.disc(x, y, r * 0.45, PAPER);
}

// LEAD: two tankers burning in the strait, mines in the water.
function drawLeadArt(cv: Canvas, x: number, y: number, w: number, h: number): void {
  cv.rect(x, y, w, h, LIGHT);
  cv.sketchRect(x, y, w - 1, h - 1, INK, 2);
  const seaY = y + h * 0.64;
  // sky hatching
  for (let i = 0; i < 3; i++) cv.sketchLine(x + 14, y + 12 + i * 8, x + 110, y + 10 + i * 8, GREY, 1, 0.6);
  // distant headland
  cv.poly([[x + w - 240, seaY], [x + w - 180, y + 26], [x + w - 110, seaY]], GREY);
  cv.sketchLine(x + w - 240, seaY, x + w - 180, y + 26, INK, 2);
  cv.sketchLine(x + w - 180, y + 26, x + w - 110, seaY, INK, 2);
  // --- tanker 1 (left, on fire)
  const hx = x + 60, hy = seaY - 40;
  cv.poly([[hx, seaY], [hx + 330, seaY], [hx + 300, hy], [hx + 20, hy]], INK);
  cv.rect(hx + 30, hy + 4, 270, 5, PAPER);
  cv.rect(hx + 40, hy - 18, 60, 18, INK); // bridge
  cv.rect(hx + 46, hy - 13, 48, 7, PAPER);
  cv.rect(hx + 250, hy - 24, 26, 24, INK); // funnel
  smoke(cv, hx + 263, hy - 24, 7, 3, 0.5);
  flame(cv, hx + 130, hy, 26);
  flame(cv, hx + 210, hy, 20);
  flame(cv, hx + 90, hy, 18);
  // --- tanker 2 (right, bow up)
  const hx2 = x + 470, hy2 = seaY - 34;
  cv.poly([[hx2, seaY], [hx2 + 300, seaY], [hx2 + 280, hy2], [hx2 + 16, hy2]], INK);
  cv.rect(hx2 + 24, hy2 + 4, 240, 5, PAPER);
  cv.rect(hx2 + 200, hy2 - 16, 52, 16, INK);
  cv.rect(hx2 + 60, hy2 - 12, 40, 12, INK);
  flame(cv, hx2 + 120, hy2, 22);
  flame(cv, hx2 + 190, hy2, 17);
  smoke(cv, hx2 + 150, hy2 - 20, 7, 3, 0.5);
  // sea
  cv.wave(x + 8, x + w - 8, seaY + 7, 3, 46, INK, 2);
  cv.wave(x + 8, x + w - 8, seaY + 20, 3, 38, INK, 2);
  cv.wave(x + 8, x + w - 8, seaY + 33, 3, 52, GREY, 2);
  // mines floating
  mine(cv, x + 400, seaY + 16, 8);
  mine(cv, x + 830, seaY + 27, 7);
}

// 2. Ras Tanura refinery
function drawRefinery(cv: Canvas, x: number, y: number, w: number, h: number): void {
  const s = h / 96;
  cv.rect(x, y, w, h, LIGHT);
  cv.sketchRect(x, y, w - 1, h - 1, INK, 2);
  const gy = y + h - 8;
  cv.rect(x + 14, gy - 34 * s, 22, 34 * s, INK);
  cv.rect(x + 44, gy - 48 * s, 18, 48 * s, INK);
  cv.rect(x + 70, gy - 26 * s, 30, 26 * s, INK);
  cv.line(x + 104, gy, x + 116, gy - 58 * s, INK, 3); // tower
  cv.line(x + 116, gy - 58 * s, x + 128, gy, INK, 3);
  cv.line(x + 104, gy - 20 * s, x + 128, gy - 20 * s, INK, 2);
  cv.line(x + 108, gy - 38 * s, x + 124, gy - 38 * s, INK, 2);
  cv.disc(x + 150, gy - 12 * s, 10 * s, INK); // tank
  flame(cv, x + 116, gy - 58 * s, 20 * s);
  smoke(cv, x + 116, gy - 58 * s, 5 * s, 3, 0.6);
  cv.wave(x + 8, x + w - 8, gy + 3, 2, 30, GREY, 1);
}

// 3. Macy's parade balloon over New York
function drawParade(cv: Canvas, x: number, y: number, w: number, h: number): void {
  const s = h / 96;
  cv.rect(x, y, w, h, LIGHT);
  cv.sketchRect(x, y, w - 1, h - 1, INK, 2);
  const gy = y + h - 8;
  // buildings
  cv.rect(x + 12, gy - 26 * s, 20, 26 * s, INK);
  cv.rect(x + 36, gy - 40 * s, 18, 40 * s, INK);
  cv.rect(x + 150, gy - 30 * s, 22, 30 * s, INK);
  cv.rect(x + 176, gy - 46 * s, 18, 46 * s, INK);
  // balloon: big round character balloon with ropes
  const bx = x + w / 2 + 6, by = y + 30 * s;
  cv.disc(bx, by, 18 * s, RED);
  cv.circle(bx, by, 18 * s, INK, 2);
  cv.disc(bx - 7, by - 3, 2.5, INK);
  cv.disc(bx + 6, by - 3, 2.5, INK);
  cv.sketchLine(bx - 5, by + 5, bx + 5, by + 5, INK, 2); // smile
  cv.sketchLine(bx - 12, by + 15 * s, bx - 22, gy - 6, INK, 2);
  cv.sketchLine(bx + 12, by + 15 * s, bx + 22, gy - 6, INK, 2);
  // storm cloud
  cv.disc(x + 150, y + 12 * s, 8 * s, GREY);
  cv.disc(x + 162, y + 9 * s, 10 * s, GREY);
  cv.disc(x + 174, y + 13 * s, 7 * s, GREY);
  // marchers
  cv.disc(x + 62, gy - 10 * s, 3.5, INK);
  cv.line(x + 62, gy - 7 * s, x + 62, gy, INK, 2);
  cv.disc(x + 84, gy - 10 * s, 3.5, INK);
  cv.line(x + 84, gy - 7 * s, x + 84, gy, INK, 2);
}

// 4. Cairo fuel tanker crash
function drawCairo(cv: Canvas, x: number, y: number, w: number, h: number): void {
  const s = h / 96;
  cv.rect(x, y, w, h, LIGHT);
  cv.sketchRect(x, y, w - 1, h - 1, INK, 2);
  const gy = y + h - 10;
  // motorway
  cv.hline(x + 6, x + w - 6, gy, INK, 2);
  // overturned tanker: cylinder on its side + cab
  cv.sketchLine(x + 40, gy - 22 * s, x + 130, gy - 22 * s, INK, 3);
  cv.sketchLine(x + 40, gy - 6 * s, x + 130, gy - 6 * s, INK, 3);
  cv.line(x + 40, gy - 22 * s, x + 40, gy - 6 * s, INK, 3);
  cv.line(x + 130, gy - 22 * s, x + 130, gy - 6 * s, INK, 3);
  cv.circle(x + 58, gy - 3, 5, INK, 2);
  cv.circle(x + 112, gy - 3, 5, INK, 2);
  cv.rect(x + 136, gy - 20 * s, 26, 20 * s, INK);
  cv.rect(x + 140, gy - 17 * s, 18, 6 * s, PAPER);
  // big fire
  flame(cv, x + 85, gy - 20 * s, 28 * s);
  flame(cv, x + 120, gy - 20 * s, 20 * s);
  smoke(cv, x + 100, gy - 46 * s, 5 * s, 3, 0.6);
  // road sign
  cv.line(x + w - 34, gy - 26 * s, x + w - 34, gy, INK, 2);
  cv.sketchRect(x + w - 48, gy - 38 * s, 28, 12 * s, INK, 2);
}

// 5. Shenzhou-24 docking at Tiangong
function drawSpace(cv: Canvas, x: number, y: number, w: number, h: number): void {
  const s = h / 96;
  cv.rect(x, y, w, h, LIGHT);
  cv.sketchRect(x, y, w - 1, h - 1, INK, 2);
  // stars
  const stars: [number, number][] = [[18, 10], [44, 20], [180, 8], [196, 24], [150, 34], [30, 38], [90, 10]];
  for (const [sx, sy] of stars) { cv.disc(x + sx, y + sy * s, 2, INK); }
  // Earth curve at bottom
  cv.poly([[x, y + h - 6], [x + w, y + h - 6], [x + w, y + h], [x, y + h]], BLUE);
  // station: core module + panels
  const cx = x + w / 2, cy = y + 32 * s;
  cv.rect(cx - 34, cy - 7 * s, 68, 14 * s, INK);
  cv.rect(cx - 26, cy - 4 * s, 52, 3 * s, PAPER);
  cv.rect(cx - 84, cy - 4 * s, 44, 8 * s, BLUE);
  cv.rect(cx + 40, cy - 4 * s, 44, 8 * s, BLUE);
  cv.line(cx - 84, cy, cx - 40, cy, INK, 1);
  cv.line(cx + 40, cy, cx + 84, cy, INK, 1);
  cv.disc(cx, cy, 9 * s, INK);
  // capsule approaching from below-left
  cv.poly([[cx - 52, cy + 26 * s], [cx - 34, cy + 26 * s], [cx - 30, cy + 17 * s], [cx - 56, cy + 17 * s]], RED);
  cv.line(cx - 43, cy + 26 * s, cx - 43, cy + 33 * s, ORANGE, 2);
  cv.disc(cx - 43, cy + 35 * s, 2.5, ORANGE);
}

// 6. Pacific pact: two islands, flags, handshake of documents
function drawPacific(cv: Canvas, x: number, y: number, w: number, h: number): void {
  const s = h / 96;
  cv.rect(x, y, w, h, LIGHT);
  cv.sketchRect(x, y, w - 1, h - 1, INK, 2);
  const seaY = y + h - 16;
  // sun
  cv.disc(x + 30, y + 14 * s, 8 * s, GOLD);
  cv.circle(x + 30, y + 14 * s, 8 * s, INK, 1);
  // two islands
  cv.poly([[x + 26, seaY], [x + 62, y + 26 * s], [x + 96, seaY]], INK);
  cv.poly([[x + 118, seaY], [x + 152, y + 30 * s], [x + 186, seaY]], INK);
  // palm on left island
  cv.line(x + 62, y + 26 * s, x + 62, y + 12 * s, INK, 2);
  cv.sketchLine(x + 62, y + 12 * s, x + 46, y + 6 * s, INK, 2);
  cv.sketchLine(x + 62, y + 12 * s, x + 78, y + 6 * s, INK, 2);
  cv.sketchLine(x + 62, y + 12 * s, x + 62, y + 3 * s, INK, 2);
  // flag pole with small flag
  cv.line(x + 152, y + 30 * s, x + 152, y + 12 * s, INK, 2);
  cv.poly([[x + 152, y + 12 * s], [x + 172, y + 15 * s], [x + 152, y + 19 * s]], RED);
  // sea + a "no base" crossed sign
  cv.wave(x + 8, x + w - 8, seaY + 5, 2, 34, INK, 2);
  cv.circle(x + w - 32, y + 20 * s, 10 * s, RED, 2);
  cv.line(x + w - 40, y + 13 * s, x + w - 24, y + 27 * s, RED, 2);
}

// 7. Trade: plane over cargo, tariff sign
function drawTrade(cv: Canvas, x: number, y: number, w: number, h: number): void {
  const s = h / 96;
  cv.rect(x, y, w, h, LIGHT);
  cv.sketchRect(x, y, w - 1, h - 1, INK, 2);
  const gy = y + h - 8;
  // cargo boxes
  cv.sketchRect(x + 16, gy - 18 * s, 26, 18 * s, INK, 2);
  cv.sketchRect(x + 46, gy - 18 * s, 26, 18 * s, INK, 2);
  cv.sketchRect(x + 31, gy - 36 * s, 26, 18 * s, INK, 2);
  cv.line(x + 16, gy - 9 * s, x + 42, gy - 9 * s, INK, 1);
  // plane
  const px = x + 108, py = y + 22 * s;
  cv.poly([[px, py], [px + 62, py + 5], [px, py + 10]], INK);
  cv.line(px + 18, py + 2, px + 30, py - 10 * s, INK, 3);
  cv.line(px + 30, py + 8, px + 40, py + 16 * s, INK, 3);
  cv.line(px + 56, py + 3, px + 66, py - 5 * s, INK, 2);
  // motion lines
  cv.line(px - 26, py + 2, px - 6, py + 2, GREY, 1);
  cv.line(px - 20, py + 8, px - 4, py + 8, GREY, 1);
  // tariff tag: big % in a circle
  cv.circle(x + w - 34, gy - 24 * s, 13 * s, RED, 2);
  drawText(cv, "%", x + w - 41, gy - 33 * s, 2, RED);
  drawText(cv, "10%", x + 14, y + 8 * s, 2, RED);
}

 // ------------------------------------------------------------------ layout
const MX = 40; // page margin
const CW = W - MX * 2; // 944 content width

interface Story {
  kicker: string;
  headline: string;
  summary: string;
  art: (cv: Canvas, x: number, y: number, w: number, h: number) => void;
}

const STORIES: Story[] = [
  {
    kicker: "SAUDI ARABIA",
    headline: "HOUTHIS SAY THEY HIT RAS TANURA REFINERY",
    summary: "YEMEN'S HOUTHIS SAID THEY ATTACKED RAS TANURA, SAUDI ARABIA'S LARGEST OIL REFINERY, AND STARTED A FIRE.",
    art: drawRefinery,
  },
  {
    kicker: "NEW YORK",
    headline: "THANKSGIVING PARADE PUT OFF TWO DAYS BY STORM",
    summary: "THE PARADE MOVES TO SATURDAY, ITS FIRST DELAY IN 100 YEARS, AS A BIG STORM NEARS THE EAST COAST.",
    art: drawParade,
  },
  {
    kicker: "CAIRO",
    headline: "AT LEAST 31 DEAD IN FUEL TANKER CRASH",
    summary: "AT LEAST 31 PEOPLE DIED AFTER A FUEL TANKER CRASHED AND CAUGHT FIRE ON A MOTORWAY NEAR CAIRO.",
    art: drawCairo,
  },
  {
    kicker: "SPACE",
    headline: "SHENZHOU-24 DOCKS WITH FIRST PAKISTANI ASTRONAUT",
    summary: "SHENZHOU-24 DOCKED AT TIANGONG WITH PAKISTAN'S FIRST ASTRONAUT, THE FIRST FOREIGNER ON A CHINESE MISSION.",
    art: drawSpace,
  },
  {
    kicker: "THE PACIFIC",
    headline: "AUSTRALIA AND SOLOMON ISLANDS SIGN SECURITY PACT",
    summary: "THE TWO COUNTRIES SIGNED A DEAL BARRING FOREIGN MILITARY OR SECURITY BASES IN THE SOLOMON ISLANDS.",
    art: drawPacific,
  },
  {
    kicker: "TRADE",
    headline: "U.S. PROPOSES NEW TARIFFS ON BRAZIL IMPORTS",
    summary: "THE UNITED STATES PROPOSED NEW TARIFFS ON IMPORTS FROM BRAZIL, INCLUDING A 10% DUTY ON AIRCRAFT.",
    art: drawTrade,
  },
];

function drawPage(): Canvas {
  const cv = new Canvas(W, H, PAPER);

  // paper edge: double border frame
  cv.sketchRect(14, 14, W - 29, H - 29, INK, 2);
  cv.sketchRect(20, 20, W - 41, H - 41, INK, 1);

  // ---- masthead
  const mast = "THE WORLD";
  drawTextCentered(cv, mast, W / 2, 30, 12, INK);
  // thin rules under masthead
  cv.hline(MX, W - MX, 124, INK, 2);
  // dateline
  drawTextCentered(cv, "WEDNESDAY, 25 NOVEMBER 2026", W / 2, 134, 3, RED);
  cv.hline(MX, W - MX, 166, INK, 3);
  cv.hline(MX, W - MX, 171, INK, 1);

  // ---- lead story
  let y = 184;
  drawText(cv, "STRAIT OF HORMUZ", MX, y, 3, RED);
  y += 26;
  const leadHead = wrap("TWO OIL TANKERS STRUCK BY MINES AND SET ABLAZE", 4, CW);
  leadHead.forEach((ln, i) => drawText(cv, ln, MX, y + i * 34, 4, INK));
  y += leadHead.length * 34 + 6;
  const artH = 112;
  drawLeadArt(cv, MX, y, CW, artH);
  y += artH + 8;
  const leadSum = "TWO TANKERS HIT SEA MINES AND CAUGHT FIRE IN THE STRAIT OF HORMUZ, IRAN'S REVOLUTIONARY GUARD SAID, ON A ROUTE THAT WAS NOT PERMITTED.";
  const nLead = drawWrapped(cv, leadSum, MX, y, 2, CW, INK, 18);
  y += nLead * 18 + 8;
  cv.hline(MX, W - MX, y, INK, 3);
  y += 10;

  // ---- six stories: 2 columns x 3 rows
  const gutter = 24;
  const colW = (CW - gutter) / 2; // 460
  const artW = colW;
  const artH2 = 58;
  const rowH = 164;
  for (let i = 0; i < STORIES.length; i++) {
    const s = STORIES[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = MX + col * (colW + gutter);
    const yy = y + row * rowH;
    s.art(cv, x, yy, artW, artH2);
    let ty = yy + artH2 + 5;
    drawText(cv, s.kicker, x, ty, 2, RED);
    ty += 16;
    const hl = wrap(s.headline, 2, colW);
    hl.forEach((ln, k) => drawText(cv, ln, x, ty + k * 15, 2, INK));
    ty += hl.length * 15 + 3;
    drawWrapped(cv, s.summary, x, ty, 2, colW, INK, 14);
    if (col === 0) {
      // vertical divider between columns
      for (let dy = yy; dy < yy + rowH - 6; dy += 6) cv.px(x + colW + gutter / 2, dy, GREY);
    }
    if (row < 2) {
      cv.hline(x, x + colW, yy + rowH - 3, GREY, 1);
    }
  }

  // ---- footer
  const fy = H - 46;
  cv.hline(MX, W - MX, fy - 10, INK, 2);
  drawTextCentered(cv, "THE WORLD  |  WEDNESDAY, 25 NOVEMBER 2026", W / 2, fy, 2, INK);
  return cv;
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  const cv = drawPage();
  const png = encodePNG(cv);
  writeFileSync(join(outDir, "entry.png"), png);
}

main();
