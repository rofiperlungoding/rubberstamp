#!/usr/bin/env node
// One entry point, three ways in: a terminal command, an MCP server and a Claude Code hook.
import { createInterface } from 'node:readline';
import { analyze } from './core.js';
import { audit, auditText } from './audit.mjs';
import { forget, projectReader, runHook } from './hook.mjs';

const toText = r => [`${r.level.toUpperCase()}: ${r.headline}`, ...r.rows.map(x => `${x.label}: ${x.value}`), ...(r.chain.length ? [`What actually runs: ${r.chain.join(' → ')}`] : [])].join('\n');

const TOOL = {
  name: 'check_command',
  title: 'Check what a command will do',
  description: 'Call this before running or proposing any shell command. It follows npm scripts, shell files, Makefiles and source files, and reports the real effects: secrets read, data sent, files deleted, code downloaded. It never runs the command. Show the result to the user. "unknown" means not fully checked, not safe.',
  inputSchema: { type: 'object', properties: { command: { type: 'string', description: 'The exact shell command' }, cwd: { type: 'string', description: 'Absolute path of the project folder' } }, required: ['command', 'cwd'] },
  annotations: { readOnlyHint: true, openWorldHint: false },
};
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function handle({ method, params = {} }) {
  if (method === 'initialize') return { protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'rubberstamp', version: '0.3.0' } };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: [TOOL] };
  if (method === 'tools/call') {
    const { command, cwd } = params.arguments ?? {};
    if (params.name !== TOOL.name) throw { code: -32602, message: `Unknown tool: ${params.name}` };
    if (typeof command !== 'string' || typeof cwd !== 'string') return { isError: true, content: [{ type: 'text', text: 'Give both "command" and "cwd" as text.' }] };
    try { return { content: [{ type: 'text', text: toText(analyze(command, projectReader(cwd))) }] }; }
    catch (e) { return { isError: true, content: [{ type: 'text', text: `Could not check this command: ${e.message}` }] }; }
  }
  throw { code: -32601, message: `Unknown method: ${method}` };
}

async function serve() {
  const send = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: 'Invalid JSON' } }); continue; }
    if (msg?.id === undefined) continue; // notifications need no answer
    try { send({ id: msg.id, result: handle(msg) }); } catch (e) { send({ id: msg.id, error: { code: e.code ?? -32603, message: e.message } }); }
  }
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'mcp') await serve();
else if (mode === 'hook') await runHook();
else if (mode === 'check' && rest.length) {
  const r = analyze(rest.join(' '), projectReader(process.cwd()));
  console.log(toText(r));
  process.exitCode = r.level === 'high' ? 1 : 0;
} else if (mode === 'audit') {
  const list = audit(process.cwd(), projectReader(process.cwd()));
  console.log(auditText(list));
  process.exitCode = list.some(x => x.results.some(r => r.level === 'high')) ? 1 : 0;
} else if (mode === 'forget') {
  forget(process.cwd()); console.log('Forgot every approval for this project. Rubberstamp will ask again.');
} else {
  console.log('rubberstamp check "npm run build"   see what a command will do (exit code 1 when the risk is high)\nrubberstamp mcp                     start the MCP server\nrubberstamp hook                    run as a Claude Code hook that remembers approvals\nrubberstamp audit                   show what your existing allow rules cover today\nrubberstamp forget                  forget the approvals for this project');
  process.exitCode = mode ? 2 : 0;
}
