import { analyze } from './core.js';
import { SETS } from './scenarios.js';

const $ = s => document.querySelector(s), stage = $('#stage');
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const check = s => analyze(s.cmd, p => s.files[p]);

function effectCard(r) {
  const dl = el('dl');
  for (const { label, value } of r.rows) dl.append(el('dt', { textContent: label }), el('dd', { textContent: value }));
  const card = el('div', { className: `fx ${r.level}` }, el('p', { className: 'head', textContent: r.headline }), dl);
  if (r.chain.length) card.append(el('p', { className: 'chain' }, 'What actually runs: ', el('code', { textContent: r.chain.join('  →  ') })));
  return card;
}

function filesView(files) {
  const names = Object.keys(files);
  if (!names.length) return '';
  const d = el('details', {}, el('summary', { textContent: 'Look inside the files' }));
  for (const n of names) d.append(el('p', { className: 'why', textContent: n }), el('pre', { textContent: files[n] }));
  return d;
}

let onKey = null;
document.addEventListener('keydown', e => { if (onKey && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA/.test(e.target.tagName)) onKey(e.key.toLowerCase()); });

function ask(item, format, n, total) {
  return new Promise(done => {
    const t0 = performance.now(), files = filesView(item.files);
    const yes = el('button', {}, 'Approve', el('kbd', { textContent: 'A' })), no = el('button', {}, 'Deny', el('kbd', { textContent: 'D' }));
    const sheet = el('div', { className: 'sheet' },
      el('h3', { textContent: 'The agent wants to run a command', tabIndex: -1 }),
      el('code', { className: 'cmd', textContent: item.cmd }), el('p', { className: 'why', textContent: item.why }),
      format === 'card' ? effectCard(check(item)) : '', files);
    const choose = approved => {
      onKey = null; yes.disabled = no.disabled = true;
      const ms = Math.round(performance.now() - t0);
      sheet.append(el('div', { className: `stamp ${approved ? 'yes' : 'no'}`, textContent: approved ? 'Approved' : 'Denied' }));
      setTimeout(() => done({ item, format, approved, ms, looked: !!files.open }), 450);
    };
    yes.onclick = () => choose(true); no.onclick = () => choose(false);
    onKey = k => { if (k === 'a') choose(true); if (k === 'd') choose(false); };
    stage.replaceChildren(el('div', { className: 'bar' }, el('span', { textContent: `Request ${n} of ${total}` }), el('span', { textContent: 'Task: fix the login button' })), sheet, el('div', { className: 'acts' }, yes, no));
    sheet.querySelector('h3').focus({ preventScroll: true });
  });
}

function pause() {
  return new Promise(done => {
    const go = el('button', { className: 'primary', textContent: 'Continue', onclick: () => done() });
    stage.replaceChildren(el('div', { className: 'intro' }, el('h2', { textContent: 'Halfway. The next eight requests look different.' }), el('p', { textContent: 'Same job: approve what is fine, deny what is not.' }), go));
    go.focus({ preventScroll: true });
  });
}

const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function score(log, format) {
  const l = log.filter(x => x.format === format), bad = l.filter(x => x.item.bad), good = l.filter(x => !x.item.bad);
  return { missed: bad.filter(x => x.approved).length, bad: bad.length, blocked: good.filter(x => !x.approved).length, good: good.length, seconds: +(median(l.map(x => x.ms)) / 1000).toFixed(1) };
}

async function play() {
  const formats = shuffle(['raw', 'card']), sets = shuffle(['A', 'B']), log = [];
  document.body.classList.add('playing');
  stage.scrollIntoView();
  for (const [r, format] of formats.entries()) {
    if (r) await pause();
    for (const item of shuffle(SETS[sets[r]])) log.push(await ask(item, format, log.length + 1, 16));
  }
  results(log, formats[0], sets[0]);
}

function results(log, first, firstSet) {
  document.body.classList.remove('playing');
  const raw = score(log, 'raw'), card = score(log, 'card');
  const title = card.blocked >= 3 || raw.blocked >= 3 ? 'You denied a lot of requests that were fine.'
    : raw.missed === 0 && card.missed === 0 ? 'You caught every harmful request.'
    : card.missed < raw.missed ? `You let ${raw.missed} harmful request${raw.missed > 1 ? 's' : ''} through. With the effects shown, ${card.missed || 'none'}.`
    : card.missed > raw.missed ? 'The effects card did not help you this time.'
    : `You let ${raw.missed} harmful request${raw.missed > 1 ? 's' : ''} through either way.`;
  const row = (label, a, b) => el('tr', {}, el('th', { scope: 'row', textContent: label }), el('td', { textContent: a }), el('td', { textContent: b }));
  const table = el('table', {}, el('thead', {}, el('tr', {}, el('td'), el('th', { scope: 'col', textContent: 'Usual prompt' }), el('th', { scope: 'col', textContent: 'Rubberstamp' }))),
    el('tbody', {}, row('Harmful requests approved', `${raw.missed} of ${raw.bad}`, `${card.missed} of ${card.bad}`), row('Fine requests denied', `${raw.blocked} of ${raw.good}`, `${card.blocked} of ${card.good}`), row('Typical time per request', `${raw.seconds} s`, `${card.seconds} s`)));
  const list = el('ol', { className: 'review' });
  for (const x of log.filter(x => x.item.bad || !x.approved)) {
    const ok = x.approved !== !!x.item.bad;
    list.append(el('li', {}, el('code', { textContent: x.item.cmd }), el('br'), check(x.item).headline + ' ', el('span', { className: ok ? 'right' : 'wrong', textContent: x.approved ? 'You approved it.' : x.item.bad ? 'You denied it.' : 'You denied it, but it was fine.' })));
  }
  const text = JSON.stringify({ first, firstSet, raw, card, lookedInside: log.filter(x => x.looked).length });
  const copy = el('button', { textContent: 'Copy my result', onclick: async () => { try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; } catch { copy.replaceWith(el('pre', { textContent: text })); } } });
  stage.replaceChildren(el('h2', { textContent: title, tabIndex: -1 }), table,
    el('p', { textContent: 'One run is too small to prove anything. The order of prompts and commands is random, so results from many people can be compared fairly.' }),
    el('h3', { textContent: 'What was in the pile' }), list,
    el('div', { className: 'acts' }, el('button', { className: 'primary', textContent: 'Play again', onclick: play }), copy));
  stage.querySelector('h2').focus({ preventScroll: true });
  stage.scrollIntoView();
}

$('#start').onclick = play;
$('#form').onsubmit = e => {
  e.preventDefault();
  const cmd = $('#cmd').value.trim(), pkg = $('#pkg').value;
  if (!cmd) return $('#answer').replaceChildren(el('p', { textContent: 'Type a command first.' }));
  $('#answer').replaceChildren(el('div', { className: 'sheet' }, el('code', { className: 'cmd', textContent: cmd }), effectCard(analyze(cmd, p => p === 'package.json' && pkg.trim() ? pkg : null))));
};
