// Reads the shell commands you already allow in Claude Code and reports what each rule covers today.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { analyze } from './core.js';

const json = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const RANK = ['low', 'medium', 'unknown', 'high'];

export function covers(rule, command) { // Bash(npm run *), Bash(npm run:*), Bash(npm test)
  const spec = rule.match(/^Bash(?:\((.*)\))?$/s);
  if (!spec) return false;
  if (spec[1] === undefined || spec[1] === '*' || spec[1] === '') return true;
  const p = spec[1].replace(/:\*$/, ' *');
  const re = p.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*').replace(/ \.\*$/, '( .*)?');
  return new RegExp(`^${re}$`, 's').test(command);
}

export function audit(root, reader, files = [join(root, '.claude', 'settings.json'), join(root, '.claude', 'settings.local.json'), join(homedir(), '.claude', 'settings.json')]) {
  const scripts = Object.keys(json(join(root, 'package.json'))?.scripts ?? {});
  const commands = scripts.map(s => (/^(test|start|stop)$/.test(s) ? `npm ${s}` : `npm run ${s}`));
  const out = [];
  for (const file of files) for (const rule of json(file)?.permissions?.allow ?? []) {
    if (!/^Bash(\(|$)/.test(rule)) continue;
    const exact = rule.match(/^Bash\(([^*]+?)\)$/)?.[1];
    const results = [...new Set([...(exact ? [exact] : []), ...commands.filter(c => covers(rule, c))])].map(c => analyze(c, reader)).sort((a, b) => RANK.indexOf(b.level) - RANK.indexOf(a.level));
    out.push({ file, rule, open: !exact, results });
  }
  return out;
}

export function auditText(list) {
  if (!list.length) return 'No Bash allow rules found. Your agent asks about shell commands every time.';
  const lines = [];
  for (const { rule, file, open, results } of list) {
    lines.push('', `${rule}   (${file})`);
    if (open) lines.push('  Covers anything that matches, including scripts added or rewritten later.');
    else lines.push('  Matches the text of the command. If its script is rewritten, this rule still applies.');
    for (const r of results.slice(0, 12)) lines.push(`  ${r.level.toUpperCase().padEnd(8)} ${r.command}: ${r.headline}`);
    if (results.length > 12) lines.push(`  and ${results.length - 12} more`);
  }
  return lines.join('\n').trim();
}
