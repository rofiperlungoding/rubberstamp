// Claude Code hook for PreToolUse, PostToolUse and PostToolUseFailure.
// It asks once, remembers what you approved, and asks again only when the effects change.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from './core.js';
import { decide, sayEffect, snapshot } from './seal.js';

const sha = t => createHash('sha256').update(t.replace(/\r\n/g, '\n')).digest('hex').slice(0, 32);
const HERE = dirname(fileURLToPath(import.meta.url));
export const storeDir = () => process.env.RUBBERSTAMP_HOME ?? join(homedir(), '.rubberstamp');

export function projectReader(root) {
  const base = realpathSync(root);
  return p => {
    try {
      const full = realpathSync(resolve(base, p)), rel = relative(base, full);
      if (rel.startsWith('..') || isAbsolute(rel)) return null; // never read outside the project
      const s = statSync(full);
      return s.isFile() && s.size <= 256 * 1024 ? readFileSync(full, 'utf8') : null;
    } catch { return null; }
  };
}

const fileFor = root => join(storeDir(), `${sha(resolve(root))}.json`);
function load(root) {
  try { const s = JSON.parse(readFileSync(fileFor(root), 'utf8')); if (s.v === 1) return s; } catch { /* missing or damaged: start empty, which only means more questions */ }
  return { v: 1, pending: {}, commands: {} };
}
function save(root, s) {
  const trim = (o, n) => Object.fromEntries(Object.entries(o).slice(-n));
  s.pending = trim(s.pending, 50); s.commands = trim(s.commands, 1000);
  mkdirSync(storeDir(), { recursive: true, mode: 0o700 });
  const f = fileFor(root), tmp = `${f}.${process.pid}`;
  writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 }); renameSync(tmp, f);
}
export const forget = root => rmSync(fileFor(root), { force: true });

const reply = (permissionDecision, text) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason: `[Rubberstamp] ${text}` } });

export function explain(r, d, when) {
  const lines = [];
  if (d.why === 'changed') {
    lines.push(when ? `This is not what you approved on ${when}.` : 'This does more than the last time it ran.');
    if (d.added.length) lines.push(`New: ${d.added.map(sayEffect).join('; ')}`);
    if (d.files.length) lines.push(`Changed: ${d.files.slice(0, 4).join(', ')}${d.files.length > 4 ? ` and ${d.files.length - 4} more` : ''}`);
  }
  lines.push(r.headline, ...r.rows.map(x => `${x.label}: ${x.value}`));
  if (r.chain.length) lines.push(`What actually runs: ${r.chain.join(' → ')}`);
  return lines.join('\n');
}

export function handle(input) {
  const { hook_event_name: event = 'PreToolUse', tool_name: tool, tool_input: args = {}, tool_use_id: id, permission_mode: mode = 'default' } = input;
  const cwd = input.cwd ?? process.cwd(), root = process.env.CLAUDE_PROJECT_DIR ?? cwd;

  if (event === 'PreToolUse' && /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) {
    const f = resolve(cwd, args.file_path ?? args.notebook_path ?? ''), inside = d => { const r = relative(d, f); return !r.startsWith('..') && !isAbsolute(r); };
    return /[\\/]\.claude[\\/]settings(\.local)?\.json$/.test(f) || inside(storeDir()) || (inside(HERE) && resolve(root) !== HERE) ? reply('ask', `This changes what needs your approval: ${f}`) : null;
  }
  if (tool !== 'Bash' || typeof args.command !== 'string') return null;

  const state = load(root);
  if (event !== 'PreToolUse') { // the command ran, so whatever we asked about was approved
    const p = state.pending[id];
    if (!p) return null;
    delete state.pending[id];
    const old = state.commands[p.key]; delete state.commands[p.key]; // re-insert as newest
    state.commands[p.key] = { last: p.snap, approved: p.asked ? { ...p.snap, at: new Date().toISOString() } : old?.approved ?? null };
    save(root, state);
    return null;
  }

  const r = analyze(args.command, projectReader(cwd)), now = snapshot(r, sha);
  const key = sha(`${relative(root, cwd)}\n${args.command.trim()}`), known = state.commands[key];
  const person = /^(default|acceptEdits|plan)$/.test(mode); // in other modes a yes may not come from a person
  const d = decide(now, known?.approved ?? known?.last ?? null, { approved: !!known?.approved, canAsk: person, strict: process.env.RUBBERSTAMP_STRICT === '1' });
  if (id) { state.pending[id] = { key, snap: now, asked: d.action === 'ask' && person }; save(root, state); }

  if (d.action === 'quiet') return null;
  const text = explain(r, d, known?.approved?.at.slice(0, 10));
  if (d.action === 'allow') return reply('allow', `Same effects as you approved on ${known.approved.at.slice(0, 10)}.`);
  return d.action === 'ask' ? reply('ask', text) : { systemMessage: `[Rubberstamp] ${text}` };
}

export async function runHook() {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  let event;
  try {
    const data = JSON.parse(input); event = data.hook_event_name;
    const out = handle(data);
    if (out) console.log(JSON.stringify(out));
  } catch (e) {
    if (!event || event === 'PreToolUse') console.log(JSON.stringify(reply('ask', `Could not check this command: ${e.message}`))); // fail towards asking
  }
}
