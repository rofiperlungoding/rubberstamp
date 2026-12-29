// WCAG 2.2 AA contrast for the colours in style.css, in sRGB and on wide-gamut screens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const lin = x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
const lum = (rgb, w) => rgb.reduce((s, x, i) => s + w[i] * lin(x), 0);
const SRGB = [.2126, .7152, .0722], P3 = [.22897, .69174, .07929], sets = {};
const hex = h => lum([1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), SRGB);
for (const [i, theme] of ['light', 'dark'].entries()) {
  const c = {}, wide = {};
  for (const [, n, a, b] of css.matchAll(/--([\w-]+):light-dark\((#[0-9a-f]{6}),(#[0-9a-f]{6})\)/g)) c[n] = hex([a, b][i]);
  for (const [, n, a] of css.matchAll(/--([\w-]+):(#[0-9a-f]{6});/g)) c[n] = hex(a);
  for (const [, n, v] of css.matchAll(/--([\w-]+):color\(display-p3 ([\d. ]+)\)/g)) wide[n] = lum(v.split(' ').map(Number), P3);
  sets[theme] = c; sets[`${theme}, wide gamut`] = { ...c, ...wide };
}

const on = ['primary', 'blue', 'tonal', 'mint', 'cream'].map(c => [`on-${c}`, c, 4.5]);
const pairs = [...on, ['ink', 'bg', 4.5], ['ink', 'sheet', 4.5], ['ink', 'fill', 4.5], ['soft', 'bg', 4.5], ['soft', 'sheet', 4.5], ['soft', 'fill', 4.5], ['link', 'bg', 4.5], ['link', 'sheet', 4.5], ['wrong', 'bg', 4.5], ['white', 'green', 4.5], ['white', 'red', 4.5], ['black', 'yellow', 4.5], ['edge', 'bg', 3], ['edge', 'sheet', 3], ['primary', 'bg', 3]];
for (const [gamut, c] of Object.entries(sets)) for (const [a, b, min] of pairs) test(`${gamut}: ${a} on ${b} is at least ${min}:1`, () => {
  const [hi, lo] = [c[a], c[b]].sort((x, y) => y - x), ratio = (hi + .05) / (lo + .05);
  assert.ok(ratio >= min, `${ratio.toFixed(2)}:1`);
});
