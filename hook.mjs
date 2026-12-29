#!/usr/bin/env node
// Claude Code PreToolUse hook. It never approves anything.
// Only high risk forces a question: asking about everything is how people learn to click yes.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { analyze } from './core.js';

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

export function toHookOutput(r) {
  if (r.level === 'low') return null; // quiet when there is nothing to say
  const lines = [r.headline, ...r.rows.map(x => `${x.label}: ${x.value}`)];
  if (r.chain.length) lines.push(`What actually runs: ${r.chain.join(' → ')}`);
  const text = `[Rubberstamp] ${lines.join('\n')}`;
  if (r.level !== 'high') return { systemMessage: text }; // a note; Claude Code's own rules still decide
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: text } };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url))) {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  try {
    const { tool_name, tool_input, cwd } = JSON.parse(input);
    if (tool_name === 'Bash' && typeof tool_input?.command === 'string') {
      const out = toHookOutput(analyze(tool_input.command, projectReader(cwd ?? process.cwd())));
      if (out) console.log(JSON.stringify(out));
    }
  } catch (e) {
    // Fail towards asking, not towards silence.
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: `[Rubberstamp] Could not check this command: ${e.message}` } }));
  }
}
