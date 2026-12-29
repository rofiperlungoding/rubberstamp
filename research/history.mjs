// How often would you be asked, if an agent ran every npm script at every commit of a real project?
// Usage: git clone --bare --depth 300 --single-branch <url> x.git ; node research/history.mjs x.git [...]
import { spawnSync } from 'node:child_process';
import { analyze } from '../core.js';
import { decide, snapshot } from '../seal.js';

const total = {};
for (const repo of process.argv.slice(2)) {
  const git = (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
  const commits = git('rev-list', '--first-parent', '--reverse', 'HEAD').trim().split('\n'), blobs = new Map(), state = new Map();
  const n = { commits: commits.length, scripts: 0, runs: 0, rewritten: 0, asksByName: 0, asksByBytes: 0, asksByEffect: 0, highRuns: 0, gained: 0, blind: 0 };
  const seen = new Set();
  for (const c of commits) {
    const tree = new Map(git('ls-tree', '-r', c).split('\n').filter(l => l.includes(' blob ')).map(l => { const [m, p] = l.split('\t'); return [p, m.split(' ')[2]]; }));
    const read = p => { const id = tree.get(p); if (!id) return null; if (!blobs.has(id)) blobs.set(id, git('cat-file', 'blob', id)); return blobs.get(id); };
    let scripts; try { scripts = JSON.parse(read('package.json')).scripts ?? {}; } catch { continue; }
    for (const name of Object.keys(scripts)) {
      n.runs++;
      const prev = state.get(name), pkg = tree.get('package.json');
      if (prev && prev.pkg === pkg && prev.deps.every(([p, id]) => tree.get(p) === id)) { if (prev.now.level === 'high') { n.highRuns++; n.asksByEffect++; } continue; }
      const r = analyze(`npm run ${name}`, read), now = snapshot(r), deps = Object.keys(r.inputs).filter(k => !k.includes(' > ')).map(p => [p, tree.get(p)]);
      if (!prev) { n.asksByName++; n.asksByBytes++; if (!seen.has(name)) { seen.add(name); n.scripts++; } }
      const same = prev && JSON.stringify(prev.now.inputs) === JSON.stringify(now.inputs);
      const d = decide(now, prev?.approved ?? prev?.now ?? null, { approved: !!prev?.approved });
      if (prev && !same) { n.rewritten++; n.asksByBytes++; if (d.added.length) n.gained++; else if (d.why === 'changed') n.blind++; }
      if (now.level === 'high') n.highRuns++;
      if (d.action === 'ask') n.asksByEffect++;
      state.set(name, { pkg, deps, now, approved: d.action === 'ask' ? now : prev?.approved ?? null });
    }
  }
  console.log(JSON.stringify({ repo: repo.replace(/.*[\\/]|\.git$/g, ''), ...n }));
}
