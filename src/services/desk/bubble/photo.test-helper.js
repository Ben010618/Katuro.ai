/** For the tests only. */
import { homography } from './reader';
import { qrModules } from './sheetPdf';

/**
 * A pretend phone photo of a filled-in sheet: the layout drawn in millimetres, seen
 * through a perspective (tilted phone), with uneven light, noise and a background.
 * marks: { item: letter | [letters] | { letter, gray } }
 */
export function photo(layout, { code, marks = {}, corners, width = 900, height = 1250, rotate180 = false, bendY = 0, bendX = 0, warp = null }) {
  const F = layout.frame;
  const m = layout.marker;
  const toFrame = homography(corners, [[0, 0], [F.w, 0], [F.w, F.h], [0, F.h]]);
  const mods = qrModules(code);
  const mod = layout.qr.size / mods.length;
  const shade = new Map();
  for (const [item, v] of Object.entries(marks)) {
    for (const one of [].concat(v)) {
      const letter = typeof one === 'string' ? one : one.letter;
      shade.set(`${item}:${letter}`, typeof one === 'string' ? 70 : one.gray);
    }
  }
  const hash = new Map();
  for (const b of layout.bubbles) {
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      const k = `${Math.floor(b.x / 3) + dx},${Math.floor(b.y / 3) + dy}`;
      if (!hash.has(k)) hash.set(k, []);
      hash.get(k).push(b);
    }
  }
  const ink = (x, y) => {
    if (x < -m / 2 - 3 || y < -m / 2 - 3 || x > F.w + m / 2 + 3 || y > F.h + m / 2 + 3) return 110; // table
    for (const [cx, cy] of [[0, 0], [F.w, 0], [F.w, F.h], [0, F.h]]) if (Math.abs(x - cx) <= m / 2 && Math.abs(y - cy) <= m / 2) return 20;
    for (const s of layout.sides || []) if (Math.abs(x - s.x) <= s.size / 2 && Math.abs(y - s.y) <= s.size / 2) return 20;
    for (const { box: k } of layout.idGrid?.rows || []) {
      const [dx, dy] = [x - k.x, y - k.y];
      if (dx >= -0.1 && dy >= -0.1 && dx <= k.size + 0.1 && dy <= k.size + 0.1 && (dx < 0.1 || dy < 0.1 || dx > k.size - 0.1 || dy > k.size - 0.1)) return 70;
    }
    const q = layout.qr;
    if (x >= q.x && y >= q.y && x < q.x + q.size && y < q.y + q.size) return mods[Math.floor((y - q.y) / mod)][Math.floor((x - q.x) / mod)] ? 20 : 238;
    for (const b of hash.get(`${Math.floor(x / 3)},${Math.floor(y / 3)}`) || []) {
      const d = Math.hypot(x - b.x, y - b.y);
      const s = shade.get(`${b.item}:${b.letter}`);
      if (s !== undefined && d <= b.r * 0.9) return s;
      if (Math.abs(d - b.r) <= 0.13) return 70;
    }
    return 238;
  };
  const gray = new Uint8Array(width * height);
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 14; };
  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      // Bent paper: the middle is shifted (mm), the corners are where they should be.
      const [x0, y0] = toFrame(px + 0.5, py + 0.5);
      const bow = (v, size) => Math.sin(Math.PI * Math.min(1, Math.max(0, v / size)));
      const [wx, wy] = warp ? warp(x0, y0) : [0, 0];
      const x = x0 + bendX * bow(x0, F.w) + wx;
      const y = y0 + bendY * bow(y0, F.h) + wy;
      const light = 0.75 + 0.25 * (px / width);
      gray[py * width + px] = Math.max(0, Math.min(255, ink(x, y) * light + noise()));
    }
  }
  if (rotate180) gray.reverse();
  return { gray, width, height };
}
