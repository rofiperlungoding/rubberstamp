// An approval covers what a command did when you approved it, not its name.
// Rewritten code with the same effects stays approved. A new effect, or changed code we cannot follow, asks again.

const SAY = { secret: 'reads', send: 'sends data to', push: 'uploads commits to', publish: 'publishes', remote: 'downloads and runs code from', hidden: 'runs', delete: 'deletes', rebuild: 'deletes rebuildable', write: 'changes', persist: 'changes', fetch: 'downloads from', install: 'installs', admin: 'uses', unknown: 'not checked:', tool: 'runs', look: 'uses' };
const HARMLESS = new Set(['tool', 'look', 'rebuild', 'write']);
// These reach other people or cannot be taken back, so an old yes never skips your agent's own prompt.
const EVERY_TIME = new Set(['secret', 'send', 'push', 'publish', 'remote', 'hidden', 'delete', 'persist', 'admin', 'install']);
const AT_RUN_TIME = /run time|inline script|downloaded and run/;

/** What to remember about a result. digest keeps file contents out of the record. */
export function snapshot(r, digest = t => t) {
  return { level: r.level, headline: r.headline, effects: r.effects.map(e => [e.kind, e.detail]), inputs: Object.fromEntries(Object.entries(r.inputs).map(([k, v]) => [k, v === null ? null : digest(v)])) };
}

export function compare(before, now) {
  const had = new Set(before.effects.map(e => e.join('\n')));
  const files = [...new Set([...Object.keys(before.inputs), ...Object.keys(now.inputs)])].filter(k => (before.inputs[k] ?? null) !== (now.inputs[k] ?? null));
  return { files, added: now.effects.filter(e => !HARMLESS.has(e[0]) && !had.has(e.join('\n'))) };
}

/**
 * @returns {{ action: 'quiet' | 'note' | 'allow' | 'ask', why: 'low' | 'high' | 'first' | 'same' | 'changed', files: string[], added: string[][] }}
 * before: the snapshot that a person approved (or, with approved = false, the one that last ran).
 */
export function decide(now, before = null, { approved = false, strict = false, canAsk = true } = {}) {
  const diff = before ? compare(before, now) : { files: [], added: [] };
  const blind = now.effects.some(e => e[0] === 'unknown');
  const changed = before && (diff.added.length > 0 || (diff.files.length > 0 && (strict || blind)));
  if (now.level === 'high') return { action: 'ask', why: changed ? 'changed' : 'high', ...diff };
  if (now.level === 'low' && !(changed && (strict || diff.added.length))) return { action: 'quiet', why: 'low', ...diff };
  if (changed) return { action: 'ask', why: 'changed', ...diff };
  if (approved) return { action: now.effects.some(e => EVERY_TIME.has(e[0]) || (e[0] === 'unknown' && AT_RUN_TIME.test(e[1]))) ? 'note' : 'allow', why: 'same', ...diff };
  return { action: canAsk ? 'ask' : 'note', why: 'first', ...diff };
}

export const sayEffect = ([kind, detail]) => `${SAY[kind] ?? kind} ${detail}`;
