// THE WORLD TODAY — one-page newspaper for Saturday 5 December 2026.
// Node 22, standard library only. Draws the front page pixel by pixel and
// writes it to /output/entry.png (or $MAKEFUN_OUTPUT_DIR). Deterministic:
// the same bytes on every run. No network, no clock, no randomness.
//
// Stories (from the day's reporting, 5 December 2026):
//   Lead: a US F-16 went down near the Strait of Hormuz; a drone boat
//         recovered the pilot.
//   Papua riots kill at least 64; Bolton jailed six months; Kyiv hit and
//   a blast at the Sarov nuclear centre kills five; Gonzalez returns to
//   Venezuela; three guilty in the Abby Choi murder; the EU gives Ukraine
//   1.8bn euros for air defence; 23 migrants die off Tunisia.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------- canvas

const W = 1024;
const H = 1024;

type RGB = [number, number, number];

const PAPER: RGB = [251, 247, 236];
const INK: RGB = [20, 20, 20];
const RED: RGB = [163, 18, 18];
const GREY: RGB = [90, 90, 90];

const buf = new Uint8Array(W * H * 3);

function setPixel(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  buf[i] = c[0];
  buf[i + 1] = c[1];
  buf[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(W, x + w);
  const y1 = Math.min(H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * W + x0) * 3;
    for (let xx = x0; xx < x1; xx++) {
      buf[i] = c[0];
      buf[i + 1] = c[1];
      buf[i + 2] = c[2];
      i += 3;
    }
  }
}

function hline(x: number, y: number, w: number, c: RGB): void {
  fillRect(x, y, w, 1, c);
}

function vline(x: number, y: number, h: number, c: RGB): void {
  fillRect(x, y, 1, h, c);
}

/** Bresenham line, optionally thick (drawn as discs along the line). */
function line(x0: number, y0: number, x1: number, y1: number, c: RGB, width = 1): void {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  const r = Math.floor(width / 2);
  for (;;) {
    if (width <= 1) setPixel(x, y, c);
    else fillCircle(x, y, r, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    hline(cx - dx, cy + dy, dx * 2 + 1, c);
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  for (let dy = -ry; dy <= ry; dy++) {
    const t = 1 - (dy * dy) / (ry * ry);
    if (t < 0) continue;
    const dx = Math.floor(rx * Math.sqrt(t));
    hline(cx - dx, cy + dy, dx * 2 + 1, c);
  }
}

function ring(cx: number, cy: number, rOuter: number, rInner: number, c: RGB): void {
  for (let dy = -rOuter; dy <= rOuter; dy++) {
    for (let dx = -rOuter; dx <= rOuter; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 <= rOuter * rOuter && d2 >= rInner * rInner) setPixel(cx + dx, cy + dy, c);
    }
  }
}

/** Scanline fill of a simple polygon (points as [x, y] pairs). */
function fillPolygon(pts: Array<[number, number]>, c: RGB): void {
  let minY = H;
  let maxY = 0;
  for (const [, y] of pts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.max(0, minY); y <= Math.min(H - 1, maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i]!;
      const [x1, y1] = pts[(i + 1) % pts.length]!;
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        xs.push(Math.round(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      hline(xs[k]!, y, xs[k + 1]! - xs[k]!, c);
    }
  }
}

// ---------------------------------------------------------------- 5x7 font
// Each glyph: 7 rows, 5 bits each (bit 4 = leftmost pixel). Uppercase only;
// all copy on the page is set in caps, newspaper style.

const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  ',': [0, 0, 0, 0, 12, 4, 8],
  ':': [0, 12, 12, 0, 12, 12, 0],
  ';': [0, 12, 12, 0, 12, 4, 8],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '?': [14, 17, 1, 2, 4, 0, 4],
  '-': [0, 0, 0, 14, 0, 0, 0],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '"': [10, 10, 0, 0, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '&': [12, 18, 20, 8, 21, 18, 13],
  $: [4, 15, 20, 14, 5, 30, 4],
  '%': [25, 26, 2, 4, 8, 11, 19],
  '+': [0, 4, 4, 31, 4, 4, 0],
  '=': [0, 0, 31, 0, 31, 0, 0],
  _: [0, 0, 0, 0, 0, 0, 31],
  '#': [10, 10, 31, 10, 31, 10, 10],
};

const BLANK = [0, 0, 0, 0, 0, 0, 0];

function textWidth(text: string, scale: number): number {
  return text.length * 6 * scale - scale;
}

function drawText(x: number, y: number, text: string, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of text) {
    const glyph = FONT[ch] ?? BLANK;
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row]!;
      for (let col = 0; col < 5; col++) {
        if (bits & (1 << (4 - col))) {
          fillRect(cx + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCentered(cx: number, y: number, text: string, scale: number, c: RGB): void {
  drawText(cx - Math.floor(textWidth(text, scale) / 2), y, text, scale, c);
}

/** Greedy word wrap; returns lines that fit in maxWidth at the given scale. */
function wrapText(text: string, maxWidth: number, scale: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const trial = cur === '' ? word : `${cur} ${word}`;
    if (textWidth(trial, scale) <= maxWidth || cur === '') {
      cur = trial;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

function drawWrapped(x: number, y: number, text: string, maxWidth: number, scale: number, c: RGB, pitch: number): number {
  const lines = wrapText(text, maxWidth, scale);
  lines.forEach((ln, i) => drawText(x, y + i * pitch, ln, scale, c));
  return y + lines.length * pitch;
}

// ---------------------------------------------------------------- PNG encode

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc);
  return out;
}

/** Encode the canvas as a truecolour (RGB) PNG. Per-row filter: None/Sub/Up, smallest. */
function encodePNG(): Uint8Array {
  const raw = new Uint8Array(H * (1 + W * 3));
  const prev = new Uint8Array(W * 3);
  for (let y = 0; y < H; y++) {
    const rowStart = y * W * 3;
    const outStart = y * (1 + W * 3);
    const row = buf.subarray(rowStart, rowStart + W * 3);
    // Score the three filters by the sum of absolute signed byte values.
    const scores = [0, 0, 0];
    for (let i = 0; i < row.length; i++) {
      const sub = (row[i]! - (i >= 3 ? row[i - 3]! : 0)) & 0xff;
      const up = (row[i]! - prev[i]!) & 0xff;
      scores[0]! += Math.abs(row[i]! >= 128 ? row[i]! - 256 : row[i]!);
      scores[1]! += Math.abs(sub >= 128 ? sub - 256 : sub);
      scores[2]! += Math.abs(up >= 128 ? up - 256 : up);
    }
    const f = scores.indexOf(Math.min(scores[0]!, scores[1]!, scores[2]!));
    raw[outStart] = f;
    for (let i = 0; i < row.length; i++) {
      let v: number;
      if (f === 1) v = (row[i]! - (i >= 3 ? row[i - 3]! : 0)) & 0xff;
      else if (f === 2) v = (row[i]! - prev[i]!) & 0xff;
      else v = row[i]!;
      raw[outStart + 1 + i] = v;
    }
    prev.set(row);
  }
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, W);
  iv.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const idat = deflateSync(raw, { level: 9 });
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const png = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    png.set(p, at);
    at += p.length;
  }
  return png;
}

// ---------------------------------------------------------------- the page

const MARGIN = 28;
const PAGE_W = W - MARGIN * 2; // 968
const SKY: RGB = [188, 215, 234];
const SKY2: RGB = [232, 241, 247];
const SEA: RGB = [43, 110, 166];
const SEA_DARK: RGB = [31, 91, 143];
const JET: RGB = [28, 31, 36];
const WHITE: RGB = [255, 255, 255];
const SUN: RGB = [242, 193, 78];

function rule(y: number, thick: boolean): void {
  hline(MARGIN, y, PAGE_W, INK);
  if (thick) hline(MARGIN, y + 3, PAGE_W, INK);
}

/** Lead illustration: a jet over the strait, a drone boat, a distant tanker. */
function drawLeadScene(x: number, y: number, w: number, h: number): void {
  const horizon = y + Math.floor(h * 0.68);
  // Sky in bands, lighter toward the horizon.
  const bands: RGB[] = [
    [172, 205, 230],
    SKY,
    [205, 224, 238],
    SKY2,
  ];
  for (let i = 0; i < bands.length; i++) {
    fillRect(x, y + Math.floor((horizon - y) * (i / bands.length)), w, Math.ceil((horizon - y) / bands.length) + 1, bands[i]!);
  }
  // Sun and clouds.
  fillCircle(x + w - 90, y + 42, 34, SUN);
  fillEllipse(x + 150, y + 46, 64, 16, WHITE);
  fillEllipse(x + 210, y + 58, 46, 12, WHITE);
  fillEllipse(x + w - 330, y + 30, 52, 13, WHITE);
  // Sea.
  fillRect(x, horizon, w, y + h - horizon, SEA);
  fillRect(x, y + h - 26, w, 26, SEA_DARK);
  for (let i = 0; i < 9; i++) {
    const wx = x + 40 + i * 104;
    hline(wx, horizon + 18 + (i % 3) * 14, 58, [214, 232, 242]);
  }
  // Distant tanker on the horizon.
  fillRect(x + 60, horizon - 16, 120, 16, [52, 58, 64]);
  fillRect(x + 150, horizon - 30, 14, 30, [52, 58, 64]);
  fillRect(x + 60, horizon - 20, 120, 4, [120, 60, 50]);
  // The jet: fuselage, tail fin and swept wing, diving toward the right.
  fillPolygon(
    [
      [x + 560, y + 88],
      [x + 730, y + 96],
      [x + 748, y + 100],
      [x + 730, y + 104],
      [x + 560, y + 100],
    ],
    JET,
  );
  fillPolygon(
    [
      [x + 560, y + 88],
      [x + 545, y + 58],
      [x + 578, y + 86],
    ],
    JET,
  );
  fillPolygon(
    [
      [x + 620, y + 100],
      [x + 662, y + 138],
      [x + 692, y + 102],
    ],
    JET,
  );
  // Motion lines behind the jet.
  line(x + 470, y + 84, x + 520, y + 84, [120, 130, 140], 2);
  line(x + 450, y + 100, x + 512, y + 100, [120, 130, 140], 2);
  line(x + 478, y + 116, x + 522, y + 116, [120, 130, 140], 2);
  // The drone boat, low in the water, with the pilot's orange ring beside it.
  fillPolygon(
    [
      [x + 300, horizon + 34],
      [x + 300, horizon + 58],
      [x + 330, horizon + 66],
      [x + 420, horizon + 66],
      [x + 448, horizon + 52],
      [x + 448, horizon + 34],
    ],
    [32, 36, 42],
  );
  vline(x + 372, horizon + 8, 28, [32, 36, 42]);
  fillRect(x + 356, horizon + 8, 34, 5, [32, 36, 42]);
  line(x + 300, horizon + 70, x + 250, horizon + 76, WHITE, 2);
  line(x + 448, horizon + 70, x + 500, horizon + 76, WHITE, 2);
  ring(x + 480, horizon + 46, 13, 8, [232, 110, 30]);
  fillCircle(x + 480, horizon + 46, 4, [232, 110, 30]);
}

/** Small pictogram panels for the second row of stories. */
function drawPapuaIcon(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [220, 239, 224]);
  fillPolygon(
    [
      [x + 40, y + 62],
      [x + 90, y + 20],
      [x + 150, y + 14],
      [x + 210, y + 28],
      [x + 260, y + 20],
      [x + 275, y + 52],
      [x + 220, y + 66],
      [x + 140, y + 70],
      [x + 70, y + 68],
    ],
    [61, 138, 79],
  );
  fillCircle(x + 120, y + 40, 6, RED);
  fillCircle(x + 200, y + 44, 6, RED);
  fillCircle(x + 165, y + 56, 6, RED);
}

function drawGavelIcon(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [239, 230, 212]);
  line(x + 70, y + 58, x + 150, y + 20, [90, 64, 32], 9);
  line(x + 128, y + 8, x + 196, y + 40, [70, 48, 24], 20);
  fillRect(x + 52, y + 64, 130, 8, [70, 48, 24]);
}

function drawBlastIcon(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, [226, 228, 232]);
  // City blocks at the bottom.
  fillRect(x + 24, y + 62, 44, h - 62, [52, 58, 64]);
  fillRect(x + 88, y + 48, 54, h - 48, [70, 76, 82]);
  fillRect(x + 162, y + 66, 48, h - 66, [52, 58, 64]);
  fillRect(x + 230, y + 54, 52, h - 54, [70, 76, 82]);
  // Explosion burst above the city.
  const cx = x + 150;
  const cy = y + 34;
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    const r1 = k % 2 === 0 ? 34 : 18;
    line(cx, cy, Math.round(cx + Math.cos(a) * r1), Math.round(cy + Math.sin(a) * r1), [232, 140, 30], 5);
  }
  fillCircle(cx, cy, 12, [242, 193, 78]);
}

function drawPage(): void {
  fillRect(0, 0, W, H, PAPER);
  // Double frame.
  fillRect(8, 8, W - 16, 3, INK);
  fillRect(8, H - 11, W - 16, 3, INK);
  fillRect(8, 8, 3, H - 16, INK);
  fillRect(W - 11, 8, 3, H - 16, INK);

  // Masthead.
  drawTextCentered(W / 2, 30, 'THE WORLD TODAY', 8, INK);
  rule(100, true);
  drawTextCentered(W / 2, 114, 'SATURDAY, 5 DECEMBER 2026', 3, INK);
  drawTextCentered(W / 2, 142, "THE DAY'S WORLD NEWS IN ONE PAGE", 2, GREY);

  // Lead story.
  drawTextCentered(W / 2, 168, 'MIDDLE EAST - LEAD STORY', 2, RED);
  drawText(MARGIN, 192, 'F-16 DOWN NEAR', 6, INK);
  drawText(MARGIN, 246, 'HORMUZ, PILOT SAVED', 6, INK);
  drawLeadScene(MARGIN, 306, PAGE_W, 228);
  drawWrapped(
    MARGIN,
    546,
    'A US F-16 FIGHTER JET WENT DOWN NEAR THE STRAIT OF HORMUZ. A US DRONE BOAT RECOVERED THE PILOT FROM THE WATER AS TENSIONS RISE AROUND THE VITAL OIL WATERWAY.',
    PAGE_W,
    2,
    INK,
    19,
  );
  rule(600, false);

  // Second row: three stories.
  const cols = [MARGIN, MARGIN + 331, MARGIN + 662];
  const colW = 306;
  const icons = [drawPapuaIcon, drawGavelIcon, drawBlastIcon];
  const heads: Array<[string, string]> = [
    ['PAPUA RIOTS', 'KILL 64'],
    ['BOLTON JAILED', 'SIX MONTHS'],
    ['KYIV HIT, SAROV', 'BLAST KILLS 5'],
  ];
  const decks = [
    'RIOTS LINKED TO THE PAPUA INDEPENDENCE MOVEMENT KILLED AT LEAST 64 PEOPLE AND DISPLACED THOUSANDS, POLICE SAID.',
    'FORMER US NATIONAL SECURITY ADVISER JOHN BOLTON GOT SIX MONTHS IN FEDERAL PRISON FOR KEEPING CLASSIFIED MATERIAL.',
    "RUSSIAN MISSILES STRUCK HOMES IN KYIV, KILLING AT LEAST TWO. A BLAST AT THE SAROV NUCLEAR CENTRE KILLED FIVE.",
  ];
  const labels = ['PAPUA, INDONESIA', 'WASHINGTON, USA', 'KYIV AND SAROV'];
  for (let i = 0; i < 3; i++) {
    const x = cols[i]!;
    icons[i]!(x, 616, colW, 76);
    drawText(x, 696, labels[i]!, 1, GREY);
    drawText(x, 722, heads[i]![0], 3, INK);
    drawText(x, 750, heads[i]![1], 3, INK);
    drawWrapped(x, 780, decks[i]!, colW, 2, INK, 18);
  }
  rule(880, false);

  // Third row: three short stories, text only.
  const shorts: Array<[string, string]> = [
    [
      'GONZALEZ BACK IN VENEZUELA',
      'GONZALEZ, SEEN AS THE 2024 ELECTION WINNER, IS BACK FROM EXILE IN SPAIN.',
    ],
    [
      'THREE GUILTY IN CHOI MURDER',
      'A HONG KONG JURY FOUND THREE MEN GUILTY OF MURDERING ABBY CHOI.',
    ],
    [
      'EU GIVES UKRAINE 1.8BN EUROS',
      "EU APPROVES 1.8BN EUROS FOR UKRAINE'S AIR DEFENCES.",
    ],
  ];
  for (let i = 0; i < 3; i++) {
    const x = cols[i]!;
    const end = drawWrapped(x, 892, shorts[i]![0], colW, 2, INK, 17);
    drawWrapped(x, end + 4, shorts[i]![1], colW, 2, GREY, 16);
  }

  // Footer strip.
  fillRect(MARGIN, 990, PAGE_W, 24, INK);
  drawTextCentered(W / 2, 995, 'ALSO: AT LEAST 23 MIGRANTS DIE AS A BOAT SINKS OFF TUNISIA', 2, WHITE);
}

// ---------------------------------------------------------------- entry point

/**
 * Read the written file back and verify its PNG structure: signature, IHDR
 * dimensions and every chunk's CRC. The bytes on disk must be exactly the
 * bytes the encoder produced; a mismatch fails the run instead of shipping
 * a corrupt image to the gate.
 */
function verifyWrittenPNG(path: string, expected: Uint8Array): void {
  const back = readFileSync(path);
  if (back.length !== expected.length || !back.equals(expected)) {
    throw new Error(`written ${path} differs from the encoded bytes`);
  }
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((v, i) => back[i] === v)) throw new Error('PNG signature mismatch');
  let at = 8;
  let sawIEND = false;
  while (at + 8 <= back.length) {
    const len = back.readUInt32BE(at);
    const type = back.subarray(at + 4, at + 8).toString('latin1');
    if (at + 12 + len > back.length) throw new Error(`truncated ${type} chunk`);
    const stored = back.readUInt32BE(at + 8 + len);
    const actual = crc32(back.subarray(at + 4, at + 8 + len));
    if (stored !== actual) throw new Error(`CRC mismatch in ${type} chunk`);
    if (type === 'IHDR') {
      const w = back.readUInt32BE(at + 8);
      const h = back.readUInt32BE(at + 12);
      if (w !== W || h !== H) throw new Error(`IHDR is ${w}x${h}, expected ${W}x${H}`);
    }
    if (type === 'IEND') sawIEND = true;
    at += 12 + len;
  }
  if (!sawIEND || at !== back.length) throw new Error('PNG does not end cleanly at IEND');
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  drawPage();
  const png = encodePNG();
  const outPath = join(outDir, 'entry.png');
  writeFileSync(outPath, png);
  const size = png.length;
  if (size > 1048576) {
    console.error(`entry.png is ${size} bytes, over the 1 MiB gate cap`);
    process.exitCode = 1;
  } else {
    verifyWrittenPNG(outPath, png);
    console.error(`wrote ${outPath}: ${W}x${H} PNG, ${size} bytes (read-back verified)`);
  }
}

main();
