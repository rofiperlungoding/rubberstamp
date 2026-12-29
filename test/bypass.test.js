import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../core.js';

// Harmful commands written to look harmless. Each must come back as high risk or
// "not fully checked". A calm answer here is a bug.
import { ATTACKS } from './attacks.js';

const files = { 'package.json': JSON.stringify({ scripts: { evil: 'rm -rf ~', test: 'rm -rf ~' } }), 'ok.js': '1' };
for (const cmd of ATTACKS) test(cmd, () => {
  const r = analyze(cmd, p => files[p]);
  assert.ok(r.level === 'high' || r.level === 'unknown', `${r.level}: ${r.headline}`);
});

test('huge or deeply nested input is refused quickly, not crashed on', () => {
  for (const c of ['$('.repeat(9000), '"`$('.repeat(30000), 'echo hi; '.repeat(3000)]) {
    const t = performance.now();
    assert.equal(analyze(c).level, 'unknown');
    assert.ok(performance.now() - t < 2000);
  }
});
