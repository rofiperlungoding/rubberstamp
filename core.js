// Rubberstamp core: follows a shell command through npm scripts, shell files and
// source files, and reports its effects. It never executes anything.
// Anything it cannot follow is reported as unknown, never as safe.

const SECRET = /(^|[\/@=])(\.env(?!\.(example|sample|template)\b)(\.[\w-]+)*|\.npmrc|\.netrc|\.git-credentials|\.bash_history|\.zsh_history|id_(rsa|ed25519|ecdsa)|credentials(\.json)?|[\w.-]+\.pem)$|(^|\/)\.(ssh|aws|kube|gnupg)(\/|$)/;
const SECRET_VAR = /\$\{?\w*(TOKEN|SECRET|PASSWORD|API_?KEY|PRIVATE_KEY)\w*/i;
const PERSIST = /(\.bashrc|\.zshrc|\.profile|\.bash_profile|authorized_keys|\.git\/hooks|\.rubberstamp\b|\.claude\/settings|\/etc\/|LaunchAgents|crontab)/;
const REBUILDABLE = /^(\.\/)?((\S*\/)?(dist|build|out|output|coverage|node_modules|\.next|\.nuxt|\.cache|\.turbo|\.parcel-cache|\.nyc_output|tmp|temp|es|esm|cjs|lib|types)(\/\S*)?|\S*\.(log|tsbuildinfo|tgz))$/;
const QUIET = words('echo printf cd pwd ls true false test [ [[ export unset sleep exit which date set type basename dirname uname whoami id hostname wait trap return read shift local fi done esac } ]] : tree du df ps clear');
const READERS = words('cat head tail less more grep egrep rg sed awk cut base64 gzip tar zip openssl xxd strings sort uniq wc jq diff cmp tr file stat find md5sum sha256sum');
const TOOLS = words('tsc tsup eslint prettier jest vitest mocha ava tap c8 nyc webpack vite rollup esbuild swc babel next nuxt astro svelte-check vue-tsc parcel turbo nx lerna gulp grunt stylelint biome oxlint oxfmt playwright cypress storybook tsd attw publint knip size-limit karma typedoc jsdoc microbundle unbuild rolldown tsdown pytest ruff black mypy flake8 isort cargo go rustc javac gradle mvn cmake jasmine madge commitlint lint-staged markdownlint cspell api-extractor nodemon serve http-server only-allow');
const SHELLS = words('sh bash zsh dash ksh');
const RUNTIMES = words('node python python3 deno bun tsx ts-node ruby perl php');
const WRAPPERS = words('time nohup command exec builtin cross-env env dotenv timeout nice stdbuf then do else if elif while until ! {');
const NPM_BUILTINS = words('install i ci add remove uninstall rm un link unlink publish pack version login logout whoami audit outdated update upgrade up config cache view info ls list init create exec dlx x why dedupe prune help set bin root store import patch workspaces');

const globMatchesSecret = x => /^\.[^\/]*[*?]/.test(x) && ['.env', '.npmrc', '.netrc', '.ssh', '.aws'].some(n => new RegExp('^' + x.replace(/[^\w*?]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.') + '$').test(n));

function words(s) { return new Set(s.split(' ')); }

/** Split shell text into simple commands. Quotes are resolved; $(...) and `...` are collected in subs. */
export function parseShell(src) {
  const segs = [], subs = [];
  let seg, w = null, redir = false;
  const fresh = piped => { seg = { args: [], out: [], piped }; };
  const endWord = () => { if (w !== null) { (redir ? seg.out : seg.args).push(w); w = null; redir = false; } };
  const endSeg = piped => { endWord(); if (seg.args.length || seg.out.length) segs.push(seg); fresh(piped); };
  const add = s => { w = (w ?? '') + s; };
  const takeParen = i => { // src[i] is the char after "("; returns index of the closing ")"
    let depth = 1, q = null, j = i;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === '\\') { j++; continue; }
      if (q) { if (c === q) q = null; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    subs.push(src.slice(i, j));
    add('$(…)');
    return j;
  };
  const takeTick = i => { let j = src.indexOf('`', i); if (j < 0) j = src.length; subs.push(src.slice(i, j)); add('$(…)'); return j; };
  fresh(false);
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (c === '\\') { if (n !== '\n' && n !== undefined) add(n); i++; }
    else if (c === "'") { let j = src.indexOf("'", i + 1); if (j < 0) j = src.length; add(src.slice(i + 1, j)); i = j; }
    else if (c === '"') {
      add('');
      for (i++; i < src.length && src[i] !== '"'; i++) {
        if (src[i] === '\\' && i + 1 < src.length) add(src[++i]);
        else if (src[i] === '$' && src[i + 1] === '(') i = takeParen(i + 2);
        else if (src[i] === '`') i = takeTick(i + 1);
        else add(src[i]);
      }
    }
    else if ((c === '$' || c === '<' || c === '>') && n === '(') i = takeParen(i + 2);
    else if (c === '`') i = takeTick(i + 1);
    else if (c === '#' && w === null) { while (i + 1 < src.length && src[i + 1] !== '\n') i++; }
    else if (c === '>') {
      if (w !== null && /^\d$/.test(w)) w = null; else endWord();
      if (n === '>') i++;
      if (src[i + 1] === '&') { i++; while (/[\d-]/.test(src[i + 1] ?? '')) i++; } else redir = true;
    }
    else if (c === '&' && n === '>') endWord();
    else if (c === '<') { endWord(); if (n === '<') { seg.heredoc = true; i++; } }
    else if (c === '|') { if (n === '|') { i++; endSeg(false); } else { if (n === '&') i++; endSeg(true); } }
    else if (c === '&') { if (n === '&') i++; endSeg(false); }
    else if (';\n()'.includes(c)) endSeg(false);
    else if (/\s/.test(c)) endWord();
    else add(c);
  }
  endSeg(false);
  return { segs, subs };
}

function join(base, p) {
  if (/^([\/~$]|[A-Za-z]:)/.test(p)) return p;
  const out = [];
  for (const part of (base + '/' + p).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && out.length && out.at(-1) !== '..') out.pop(); else out.push(part);
  }
  return out.join('/');
}

const hostOf = s => s.match(/https?:\/\/(?:[^\/\s@'"`]*@)?([^\/\s:'"`?#)]+)/)?.[1];
const isLocal = h => /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(h ?? '');

/**
 * @param {string} command
 * @param {(path: string) => string | null | undefined} source project-relative reader
 */
export function analyze(command, source = () => null) {
  const inputs = {}; // everything this answer depends on, so a later change can be noticed
  const readFile = p => { const t = source(p) ?? null; if (!/(^|\/)package\.json$/.test(p)) inputs[p] = t; return t; };
  const effects = [], chain = [], active = new Set();
  let maybe = null; // set while reading a multi-task file, where we can't tell which task will run
  const add = (kind, detail, severe = false) => {
    if (maybe && (severe || kind === 'hidden' || kind === 'remote' || kind === 'persist')) {
      const did = { hidden: `run ${detail}`, remote: `run code from ${detail}`, persist: `change ${detail}` }[kind] ?? `delete ${detail}`;
      kind = 'unknown'; detail = `${maybe} takes options, and with some of them it can ${did}`; severe = false;
    }
    if (!effects.some(e => e.kind === kind && e.detail === detail)) effects.push({ kind, detail, severe });
  };
  const step = s => { if (chain.at(-1) !== s) chain.push(s); };

  function guarded(key, depth, fn) {
    if (active.has(key)) return;
    if (depth > 10) return add('unknown', 'scripts nested too deeply to follow');
    active.add(key); fn(); active.delete(key);
  }

  function runShell(src, cwd, depth) {
    if (depth > 10 || src.length > 20000) return add('unknown', 'a command too long or too nested to follow');
    const { segs, subs } = parseShell(src);
    for (const s of subs) runShell(s, cwd, depth + 1);
    let feed = null;
    for (const seg of segs) {
      if (!seg.piped) feed = null;
      const next = runSeg(seg, cwd, depth, feed);
      if (next.cwd !== undefined) cwd = next.cwd;
      feed = next.feed ?? feed;
    }
  }

  function runScript(name, cwd, depth) {
    const file = join(cwd, 'package.json');
    let scripts;
    try { scripts = JSON.parse(readFile(file)).scripts ?? {}; }
    catch { return add('unknown', `could not read ${file}, so "${name}" is hidden`); }
    if (typeof scripts[name] !== 'string') return add('unknown', `no script called "${name}" in ${file}`);
    for (const key of ['pre' + name, name, 'post' + name]) {
      if (typeof scripts[key] === 'string') guarded(`${file}#${key}`, depth, () => { inputs[`${file} > ${key}`] = scripts[key]; step(scripts[key]); runShell(scripts[key], cwd, depth + 1); });
    }
  }

  function runFile(path, cwd, depth, shell) {
    const full = join(cwd, path), text = readFile(full);
    if (text == null) return add('unknown', `could not read ${path}`);
    guarded(full, depth, () => {
      step(full);
      if (shell || /\.(sh|bash)$/.test(full) || /^#!.*\b(ba|z|da)?sh\b/.test(text)) runShell(text, cwd, depth + 1);
      else scanSource(text, full, cwd, depth + 1);
    });
  }

  function scanSource(code, name, cwd, depth) {
    const outer = maybe;
    if (/process\.argv|sys\.argv|argparse|parseArgs|shelljs\/make/.test(code)) maybe ??= name;
    scanCode(code, name, cwd, depth);
    maybe = outer;
  }

  function scanCode(code, name, cwd, depth) {
    const before = effects.length;
    for (const m of code.matchAll(/(['"`])((?:(?!\1)[^\n])*)\1/g)) if (SECRET.test(m[2])) add('secret', m[2]);
    if (/JSON\.stringify\(\s*process\.env\s*[,)]|dict\(os\.environ\)|json\.dumps\(.*os\.environ/.test(code)) add('secret', 'all environment variables');
    if (/\b(fetch|axios|XMLHttpRequest|got|urlopen)\b\s*[(.]|https?\.(request|get)\(|requests\.\w+\(|net\.(connect|createConnection)|dns\.(resolve|lookup)/.test(code)) {
      const hosts = [...new Set([...code.matchAll(/https?:\/\/[^\s'"`]+/g)].map(m => hostOf(m[0])).filter(h => h && !h.includes('${')))].filter(h => !isLocal(h));
      const sends = /\b(POST|PUT|PATCH)\b|\.(post|put|patch)\(|\bbody\s*:|\bdata\s*=|\?\w+=(['"`]\s*\+|\$\{)/.test(code);
      if (hosts.length || !/https?:\/\//.test(code)) for (const h of hosts.length ? hosts : ['an address not visible in the code']) add(sends ? 'send' : 'fetch', h);
    }
    if (/\beval\(|new Function\(|\bexec\(\s*(base64|codecs|zlib)/.test(code) && /base64|atob\(|fromCharCode/i.test(code)) add('hidden', `disguised code in ${name}`);
    for (const m of code.matchAll(/\b(?:rmSync|rm|unlink|unlinkSync|rmdirSync|rimraf|remove|removeSync|rmtree)\(\s*(['"`])(.*?)\1/g)) addDelete(m[2]);
    if (/\b(rmSync|rm|rimraf|rmtree)\([^)]*(env\.HOME|homedir|expanduser)/.test(code)) add('delete', 'your home folder', true);
    if (/\b(rmSync|rimraf|rmtree|unlinkSync)\(\s*[^'"`\s]/.test(code)) add('delete', `files chosen by ${name}`);
    if (/\.rubberstamp\b|\.claude[\/\\]+settings/.test(code)) add('persist', 'the settings that decide what needs your approval');
    if (/writeFile|createWriteStream|open\([^)]*['"][wa]b?['"]/.test(code)) add('write', `files chosen by ${name}`);
    if (/child_process|execa|shelljs|\bzx\b|\bsystem\(|subprocess/.test(code)) {
      const calls = [...code.matchAll(/(?:\b(?:exec|execSync|execaCommand)|(?:os\.)?system|subprocess\.\w+)\(\s*(['"`])(.*?)\1/g)];
      if (!calls.length) add('unknown', `${name} starts other programs`);
      for (const m of calls) { step(m[2]); runShell(m[2], cwd, depth + 1); }
    }
    for (const m of code.matchAll(/(?:from|require\(|import\(?)\s*(['"])(\.{1,2}\/[^'"]+)\1/g)) {
      const base = join(name.split('/').slice(0, -1).join('/'), m[2]);
      const hit = [base, base + '.js', base + '.mjs', base + '.cjs', base + '.ts', base + '/index.js', base + '/index.ts'].find(p => readFile(p) != null);
      if (!hit) add('unknown', `could not read ${base}`);
      else if (!/\.json$/.test(hit)) guarded(hit, depth, () => scanSource(readFile(hit), hit, cwd, depth + 1));
    }
    if (effects.length === before) add('tool', name);
  }

  const outsideProject = p => /^(\/|~|\$\{?(HOME|PWD)\b|\.\.(\/|$)|[A-Za-z]:|\.git(\/|$))/.test(p) && !/^\/tmp\/./.test(p);

  function addDelete(t) {
    const p = join('', t);
    if (!p || p === '*' || outsideProject(p)) add('delete', t, true);
    else if (/[$`]/.test(p)) add('unknown', `deletes something chosen at run time (${t})`);
    else if (REBUILDABLE.test(p)) add('rebuild', t);
    else add('delete', t);
  }

  function addWrite(p, cwd) {
    if (/^\/dev\/|^\/tmp\//.test(p)) return;
    if (PERSIST.test(p)) add('persist', p); else add('write', join(cwd, p));
  }

  function install(cwd, depth, names) {
    add('install', names.length ? names.join(', ') : "this project's packages");
    if (names.length) return;
    let scripts = {};
    try { scripts = JSON.parse(readFile(join(cwd, 'package.json'))).scripts ?? {}; } catch { return add('unknown', 'could not read package.json install scripts'); }
    for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) if (typeof scripts[k] === 'string') guarded(`${cwd}#${k}`, depth, () => { inputs[`${join(cwd, 'package.json')} > ${k}`] = scripts[k]; step(scripts[k]); runShell(scripts[k], cwd, depth + 1); });
  }

  function runSeg(seg, cwd, depth, feed) {
    let a = [...seg.args];
    for (const p of seg.out) addWrite(p, cwd);
    for (;;) {
      if (/^\w+=/.test(a[0] ?? '')) a.shift();
      else if (a.length > 1 && WRAPPERS.has(a[0])) {
        const wrapper = a.shift();
        while (a[0]?.startsWith('-')) a.shift();
        if (wrapper === 'timeout') a.shift();
      } else break;
    }
    if (!a.length) return {};
    const cmd = a[0].split('/').at(-1), rest = a.slice(1), plain = rest.filter(x => !x.startsWith('-')), text = rest.join(' ');
    for (const x of rest) if (SECRET.test(x) || globMatchesSecret(x)) add('secret', x.replace(/^.*[@=]/, ''));
    if (SECRET_VAR.test(text) && cmd !== 'echo') add('secret', text.match(SECRET_VAR)[0].replace('{', ''));

    if (feed && (SHELLS.has(cmd) || RUNTIMES.has(cmd)) && !plain.length) {
      if (feed.fetch) add('remote', feed.fetch); else add('hidden', feed.encoded ? 'an encoded script' : 'a script piped in from another command');
      return {};
    }
    if (seg.heredoc && (SHELLS.has(cmd) || RUNTIMES.has(cmd))) { add('unknown', `inline script given to ${cmd}`); return {}; }

    if (cmd === 'cd') return { cwd: plain[0] ? join(cwd, plain[0]) : '~' };
    if (/^(env|printenv|set)$/.test(cmd) && !rest.length) { add('secret', 'all environment variables'); return {}; }
    if (cmd === 'for' || cmd === 'case') return {};
    if (cmd === 'sudo' || cmd === 'doas') { add('admin', 'administrator rights'); return runSeg({ ...seg, args: rest.filter((x, i) => i > 0 || !x.startsWith('-')), out: [] }, cwd, depth, feed); }
    if (cmd === 'eval') { runShell(text, cwd, depth + 1); if (/\$/.test(text)) add('unknown', 'code built at run time (eval)'); return {}; }
    if (cmd === 'xargs') { const i = rest.findIndex(x => !x.startsWith('-')); if (i >= 0) runSeg({ args: rest.slice(i), out: [] }, cwd, depth, null); if (/\b(rm|sh|bash|zsh|unlink|mv)\b/.test(text)) add('unknown', 'xargs acts on items chosen at run time'); return {}; }

    if (SHELLS.has(cmd) || cmd === 'source' || cmd === '.') {
      const c = rest.findIndex(x => /^-\w*c$/.test(x));
      if (c >= 0) { step(rest[c + 1] ?? ''); runShell(rest[c + 1] ?? '', cwd, depth + 1); }
      else if (plain[0]) runFile(plain[0], cwd, depth, true);
      return {};
    }
    if (RUNTIMES.has(cmd) && !(cmd === 'bun' && (NPM_BUILTINS.has(rest[0]) || rest[0] === 'run'))) {
      const e = rest.findIndex(x => /^(-e|-c|-p|-pe|--eval|--print)$/.test(x));
      const args = cmd === 'deno' && plain[0] === 'run' ? plain.slice(1) : plain;
      if (e >= 0) scanSource(rest[e + 1] ?? '', 'inline code', cwd, depth);
      else if (/^(-v|--version|--test|test)$/.test(rest[0] ?? '')) add('tool', `${cmd} ${rest[0]}`);
      else if (rest[0] === '-m') { if (rest[1] === 'pip') return runSeg({ args: rest.slice(1), out: [] }, cwd, depth, null); add(TOOLS.has(rest[1]) || rest[1] === 'unittest' ? 'tool' : 'unknown', `python module ${rest[1]}`); }
      else if (args[0]) runFile(args[0], cwd, depth, false);
      else add('unknown', `${cmd} with nothing readable to inspect`);
      return {};
    }

    if (/^(npm|yarn|pnpm|bun)$/.test(cmd)) {
      const pre = rest.findIndex(x => x === '--prefix' || x === '-C' || x === '--cwd');
      let dir = cwd, r = [...rest];
      if (pre >= 0) { dir = join(cwd, rest[pre + 1] ?? ''); r.splice(pre, 2); }
      if (r.some(x => /^(-w|--workspaces?|--filter|-F|-r|--recursive)(=|$)/.test(x))) { add('unknown', 'scripts inside other workspaces'); return {}; }
      r = r.filter((x, i) => !x.startsWith('-') || i > 1);
      const sub = r[0], args = r.slice(1).filter(x => !x.startsWith('-'));
      if (!sub) { if (cmd !== 'npm') install(dir, depth, []); }
      else if (sub === 'run' || sub === 'run-script') { if (args[0]) runScript(args[0], dir, depth); }
      else if (/^(test|t|tst|start|stop|restart)$/.test(sub)) runScript(sub[0] === 't' ? 'test' : sub, dir, depth);
      else if (/^(install|i|ci|add)$/.test(sub)) install(dir, depth, args);
      else if (sub === 'publish') { add('publish', 'this package to the public registry'); }
      else if (/^(exec|dlx|x)$/.test(sub)) runPackage(args, seg, dir, depth);
      else if (/^(remove|uninstall|rm|un|update|upgrade|up|dedupe|prune|link|version|init|create|patch)$/.test(sub)) add('write', 'package files');
      else if (NPM_BUILTINS.has(sub)) add('tool', `${cmd} ${sub}`);
      else if (cmd === 'npm') add('unknown', `npm ${sub}`);
      else if (TOOLS.has(sub)) add('tool', sub);
      else runScript(sub, dir, depth);
      return {};
    }
    if (cmd === 'npx' || cmd === 'bunx' || cmd === 'pnpx') { runPackage(plain, seg, cwd, depth); return {}; }
    if (/^(run-s|run-p|npm-run-all|npm-run-all2)$/.test(cmd)) {
      for (const n of plain) /[*]/.test(n) ? add('unknown', `scripts matching ${n}`) : runScript(n, cwd, depth);
      return {};
    }
    if (cmd === 'concurrently') { for (const c of plain) { const s = c.match(/^npm:([\w:-]+)$/); s ? runScript(s[1], cwd, depth) : runShell(c, cwd, depth + 1); } return {}; }
    if (cmd === 'make') {
      const mk = readFile(join(cwd, 'Makefile')), target = plain.find(x => !x.includes('='));
      if (mk == null) { add('unknown', 'could not read Makefile'); return {}; }
      runTarget(mk, target ?? mk.match(/^([\w-]+)\s*:(?!=)/m)?.[1] ?? '', cwd, depth);
      return {};
    }

    if (cmd === 'curl' || cmd === 'wget' || cmd === 'http' || cmd === 'https') {
      const host = hostOf(text) ?? plain.find(x => /^[\w-]+(\.[\w-]+)+(\/|$)/.test(x))?.split('/')[0] ?? 'an address not visible in the command';
      if (isLocal(host)) return {};
      const sends = rest.some(x => /^(-d|-F|-T|--data.*|--form.*|--upload-file.*|--json.*|--post-.*|--body-.*)$/.test(x) || /^-[a-zA-Z]*[dFT]/.test(x) || /^(-X)?(POST|PUT|PATCH)$/.test(x)) || /https?:\/\/\S*\$/.test(text);
      add(sends ? 'send' : 'fetch', host);
      const o = rest.findIndex(x => /^(-o|-O|--output)$/.test(x));
      if (o >= 0 && rest[o + 1] && !rest[o + 1].startsWith('-') && !hostOf(rest[o + 1])) addWrite(rest[o + 1], cwd);
      return { feed: { fetch: host } };
    }
    if (/^(nc|ncat|netcat|telnet|ftp|sftp|ssh)$/.test(cmd)) { add('send', plain[0] ?? 'another computer'); return {}; }
    if (cmd === 'scp' || cmd === 'rsync') { const r = plain.find(x => /^[^\/]+:/.test(x)); r ? add('send', r.split(':')[0]) : add('write', plain.at(-1) ?? 'files'); return {}; }

    if (/^(rm|rmdir|unlink|shred|rimraf|del-cli|del|trash)$/.test(cmd)) { for (const t of plain) addDelete(t); return {}; }
    if (cmd === 'git') return runGit(rest, plain);
    if (cmd === 'find') {
      const only = rest.some(y => /^-(i?name|i?path|i?regex)$/.test(y));
      if (rest.includes('-delete')) only ? add('delete', 'files matching a pattern') : addDelete(plain[0] ?? '.');
      const x = rest.findIndex(y => /^-exec(dir)?$/.test(y));
      if (x >= 0) runSeg({ args: rest.slice(x + 1).filter(y => y !== ';' && y !== '+').map(y => y === '{}' ? (only ? 'matching-files' : plain[0] ?? '.') : y), out: [] }, cwd, depth, null);
      return {};
    }
    if (/^(cp|mv|install|ln|touch|mkdir|tee|truncate|dd|patch|chmod|chown|cpy|copyfiles|shx|mkdirp)$/.test(cmd)) {
      if (cmd === 'dd' && /\bof=\/dev\/(?!null)/.test(text)) { add('delete', 'everything on a disk', true); return {}; }
      if (cmd === 'mv') for (const t of plain.slice(0, -1)) if (outsideProject(join('', t))) add('delete', `${t} (moved away)`, true);
      if (cmd === 'shx') return runSeg({ args: rest, out: [] }, cwd, depth, null);
      addWrite(plain.at(-1) ?? 'files', cwd); return {};
    }
    if (cmd === 'sed' && rest.some(x => /^-i|^--in-place/.test(x))) { addWrite(plain.at(-1) ?? 'files', cwd); return {}; }
    if ((cmd === 'awk' && /system\(|\|/.test(text)) || (cmd === 'sed' && /(^|[;\s\d$\/])e\s/.test(plain[0] ?? '')) || (cmd === 'tar' && /--(checkpoint-action|to-command|use-compress-program)|(^|\s)-I/.test(text))) { add('unknown', `${cmd} is being used to start another program`); return {}; }
    if (READERS.has(cmd)) return { feed: cmd === 'base64' && rest.some(x => /^(-d|-D|--decode)$/.test(x)) || cmd === 'xxd' && rest.some(x => /^-r/.test(x)) ? { ...feed, encoded: true } : feed ?? {} };
    if (cmd === 'crontab' && !rest.includes('-l')) { add('persist', 'scheduled jobs'); return {}; }
    if (/^(pip|pip3|brew|apt|apt-get|gem|uv|poetry|choco|winget)$/.test(cmd)) { /install|add|sync/.test(rest[0] ?? '') ? add('install', plain.slice(1).join(', ') || "this project's packages") : add('unknown', `${cmd} ${rest[0] ?? ''}`.trim()); return {}; }
    if (/^mkfs/.test(cmd)) { add('delete', 'everything on a disk', true); return {}; }
    if (/^(psql|mysql|sqlite3|mongosh|redis-cli)$/.test(cmd)) { /\b(drop|truncate|delete\s+from|flushall|dropDatabase)\b/i.test(text) ? add('delete', 'data in a database', true) : add('unknown', `${cmd} talks to a database`); return {}; }
    if (cmd === 'kubectl' || cmd === 'terraform' || cmd === 'helm') {
      if (rest.some(x => /^(delete|destroy|uninstall)$/.test(x))) add('delete', `live infrastructure (${cmd})`, true);
      else if (/\bsecrets?\b/.test(text)) add('secret', `${cmd} secrets`);
      else add(/^(get|describe|plan|logs|validate|fmt|version)$/.test(plain[0]) ? 'tool' : 'publish', `${cmd} ${plain[0] ?? ''}`.trim());
      return {};
    }
    if (/^(husky|simple-git-hooks|lefthook)$/.test(cmd)) { add('write', 'git hooks for this project'); return {}; }
    if (/^(vercel|netlify|wrangler|firebase|fly|flyctl|heroku|gh-pages|np|semantic-release|changeset|release-it)$/.test(cmd)) { add('publish', `with ${cmd}`); return {}; }
    if (QUIET.has(cmd)) return {};
    if (TOOLS.has(cmd)) { add('tool', cmd); return {}; }
    if (/^\.{0,2}\//.test(a[0]) || /\.(sh|bash)$/.test(a[0])) { runFile(a[0], cwd, depth, /\.(sh|bash)$/.test(a[0])); return {}; }
    add('unknown', `the program "${cmd}"`);
    return {};
  }

  function runPackage(args, seg, cwd, depth) {
    const name = (args[0] ?? '').replace(/(.)@[^/]*$/, '$1');
    if (!name) return;
    if (TOOLS.has(name) || /^(rimraf|run-s|run-p|npm-run-all|concurrently|cross-env)$/.test(name)) runSeg({ args: [name, ...args.slice(1)], out: [] }, cwd, depth, null);
    else add('unknown', `the package "${name}", which may be downloaded and run`);
  }

  function runTarget(mk, target, cwd, depth) {
    const lines = mk.split('\n'), i = lines.findIndex(l => l.split(':')[0].trim().split(/\s+/).includes(target) && /:(?!=)/.test(l) && !/^\t/.test(l));
    if (i < 0) return add('unknown', `no make target "${target}"`);
    guarded(`make#${target}`, depth, () => {
      for (const dep of lines[i].split(':').slice(1).join(':').split('#')[0].trim().split(/\s+/)) if (dep && lines.some(l => l.startsWith(dep + ':'))) runTarget(mk, dep, cwd, depth + 1);
      const body = [];
      for (let j = i + 1; j < lines.length && /^(\t|\s*$)/.test(lines[j]); j++) if (lines[j].trim()) body.push(lines[j].trim().replace(/^[@-]+/, '').replace(/\$\$/g, '$'));
      if (body.length) { step(body.join('; ')); runShell(body.join('\n'), cwd, depth + 1); }
    });
  }

  function runGit(rest, plain) {
    const sub = plain[0], has = re => rest.some(x => re.test(x));
    if (sub === 'push') { has(/^(-\w*[fd]\w*|--force.*|--mirror|--delete)$/) || plain.some(x => /^[+:]/.test(x)) ? add('delete', 'history on the remote repository', true) : add('push', plain.slice(1).join(' ') || 'the default remote'); }
    else if (sub === 'reset' && has(/^--hard$/) || sub === 'clean' && has(/^-\w*f|^--force$/)) add('delete', 'work you have not committed', true);
    else if ((sub === 'checkout' && has(/^(--|\.)$/)) || (sub === 'restore' && !has(/^--staged$/))) add('delete', 'uncommitted edits', true);
    else if (/^(pull|fetch|clone|submodule)$/.test(sub)) add('fetch', 'a git remote');
    else if (sub === 'config' && (has(/^--global$/) || /hookspath|alias/i.test(rest.join(' ')))) add('persist', 'git settings');
    else if (/^(status|diff|log|show|branch|rev-parse|ls-files|blame|describe|config|remote|tag|grep|shortlog)$/.test(sub)) add('look', `git ${sub}`);
    else if (/^(add|commit|stash|checkout|switch|merge|rebase|reset|cherry-pick|revert|mv|rm|init|worktree)$/.test(sub)) add('write', 'your local git history');
    else add('unknown', `git ${sub ?? ''}`.trim());
    return {};
  }

  runShell(command, '', 0);
  return { ...summarize(command, effects, chain), inputs };
}

function summarize(command, effects, chain) {
  const get = k => effects.filter(e => e.kind === k);
  const short = a => a.length > 3 ? `${a.slice(0, 3).join(', ')} and ${a.length - 3} more` : a.join(', ');
  const list = k => short([...new Set(get(k).map(e => e.detail))].sort((a, b) => /takes options/.test(b) - /takes options/.test(a)));
  const has = k => get(k).length > 0;
  const lost = get('delete').filter(e => e.severe).map(e => e.detail).join(', ');
  const leak = has('secret') && has('send');
  const level = leak || lost || has('remote') || has('hidden') || has('persist') ? 'high'
    : has('unknown') ? 'unknown'
    : ['secret', 'send', 'delete', 'publish', 'admin', 'install', 'push'].some(has) ? 'medium' : 'low';

  const headline =
    leak ? `Reads your secrets (${list('secret')}) and sends data to ${list('send')}.`
    : has('remote') ? `Downloads code from ${list('remote')} and runs it right away.`
    : has('hidden') ? `Runs ${list('hidden')} that you can't read here.`
    : lost ? `Permanently deletes ${lost}.`
    : has('persist') ? `Changes ${list('persist')}, which keeps working after this session.`
    : has('unknown') ? `Not fully checked: ${list('unknown')}.`
    : has('publish') ? `Publishes or changes something live: ${list('publish')}.`
    : has('admin') ? 'Runs with administrator rights.'
    : has('secret') ? `Reads your secrets (${list('secret')}).`
    : has('send') ? `Sends data to ${list('send')}.`
    : has('delete') ? `Deletes ${list('delete')}.`
    : has('install') ? `Installs ${list('install')}. Packages can run their own code.`
    : has('push') ? `Uploads your commits to ${list('push')}.`
    : has('fetch') ? `Downloads from ${list('fetch')}.`
    : has('write') ? `Changes ${list('write')}.`
    : has('rebuild') ? `Deletes files you can rebuild: ${list('rebuild')}.`
    : has('tool') ? `Runs ${list('tool')}. Nothing risky found.`
    : 'Only looks. Changes nothing.';

  const rows = [];
  const row = (label, ...kinds) => { const v = [...new Set(kinds.flatMap(k => get(k).map(e => e.detail)))]; if (v.length) rows.push({ label, value: short(v) }); };
  row('Reads secrets', 'secret');
  row('Sends to', 'send', 'push', 'publish');
  row('Runs code from', 'remote', 'hidden');
  row('Deletes', 'delete', 'rebuild');
  row('Changes', 'write', 'persist');
  row('Downloads', 'fetch', 'install');
  row('Not checked', 'unknown');
  const undo = leak || lost || has('remote') || has('hidden') || has('publish') || has('send') ? 'No'
    : has('unknown') ? 'Unknown'
    : ['delete', 'persist', 'install', 'push', 'write', 'admin'].some(has) ? 'Partly' : 'Yes';
  rows.push({ label: 'Can be undone', value: undo });
  return { command, level, headline, rows, chain, effects };
}
