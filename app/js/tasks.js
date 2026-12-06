/* Tarefas de verdade (só no app): terminal com o agente, worktree, estado pelos ganchos, navegador embutido. */
let TD = window.DayshiftTerminal;
const terms = new Map();
const isReal = t => !!(t && t.real);
const curPid = () => (cur() || {}).project || ui.filter || (projects[0] || {}).id;
const home = s => String(s || '').replace(/^\/Users\/[^/]+/, '~');
const firstLine = s => String(s || '').trim().split('\n')[0].slice(0, 90);

function relWhen(ms) {
  if (!ms) return '';
  const m = Math.floor((Date.now() - ms) / 60000);
  return m < 1 ? 'agora' : m < 60 ? m + ' min' : m < 1440 ? Math.floor(m / 60) + ' h' : Math.floor(m / 1440) + ' d';
}
const whenOf = t => t.real ? (t.state === 'working' ? '' : relWhen(t.changedAt)) : t.when;

let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 5200);
}

function termTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg-term').trim();
  return dark ? {
    background: bg, foreground: '#e5e5ea', cursor: '#e5e5ea', cursorAccent: bg, selectionBackground: 'rgba(90, 150, 255, .35)',
    black: '#48484a', red: '#ff6f66', green: '#3ddc68', yellow: '#ffd60a', blue: '#57a9ff', magenta: '#ff7ab2', cyan: '#5dd8ff', white: '#d1d1d6',
    brightBlack: '#8e8e93', brightRed: '#ff8a82', brightGreen: '#5fe384', brightYellow: '#ffe066', brightBlue: '#7dbdff', brightMagenta: '#ff9ccb', brightCyan: '#8ce4ff', brightWhite: '#ffffff'
  } : {
    background: bg, foreground: '#1d1d1f', cursor: '#1d1d1f', cursorAccent: bg, selectionBackground: 'rgba(0, 100, 220, .22)',
    black: '#1d1d1f', red: '#c9241c', green: '#1d7a34', yellow: '#a85400', blue: '#0064d6', magenta: '#ad3da4', cyan: '#0b6a86', white: '#6e6e73',
    brightBlack: '#6e6e73', brightRed: '#e0352b', brightGreen: '#248a3d', brightYellow: '#b25000', brightBlue: '#0071e3', brightMagenta: '#bf4fb6', brightCyan: '#0e7c9c', brightWhite: '#3a3a3c'
  };
}
function retheme() { for (const x of terms.values()) x.term.options.theme = termTheme(); }

/* Terminais na tela: só os da tarefa aberta existem. A saída das outras fica guardada no lado nativo
   e é redesenhada quando você volta para elas, então dez tarefas pesam quase o mesmo que uma. */
const loadingScripts = {};
function needScript(src, global) {
  if (window[global]) return Promise.resolve(window[global]);
  return loadingScripts[src] || (loadingScripts[src] = new Promise((ok, fail) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = () => ok(window[global]);
    s.onerror = () => { delete loadingScripts[src]; fail(new Error('Não carregou ' + src)); };
    document.head.appendChild(s);
  }));
}
const needTerminal = () => needScript('vendor/terminal.js', 'DayshiftTerminal').then(m => (TD = m));
const needEditor = () => needScript('vendor/editor.js', 'DayshiftEditor').then(m => (EDS = m));

const settings = () => (ui.settings = { notify: true, pauseAfter: 30, font: 12.5, chatFs: 15, ...(ui.settings || {}) });
/* Tamanho do texto do chat: ⌘+ e ⌘− ou o menu de ajustes da caixa. */
const CHAT_FS = [13, 14, 15, 16.5, 18, 20], CHAT_FS_NAME = { 13: 'Mínimo', 14: 'Pequeno', 15: 'Médio', 16.5: 'Grande', 18: 'Enorme', 20: 'Máximo' };
function applyChatFs() { document.documentElement.style.setProperty('--fs', settings().chatFs + 'px'); }
function setChatFs(v) {
  settings().chatFs = Math.max(CHAT_FS[0], Math.min(CHAT_FS[CHAT_FS.length - 1], v)); save(); applyChatFs();
  const t = cur(); if (t && isReal(t)) { growInput(); toast('Texto do chat: ' + (CHAT_FS_NAME[settings().chatFs] || settings().chatFs)); }
}
function stepChatFs(dir) {
  const now = settings().chatFs, i = CHAT_FS.findIndex(x => x >= now);
  setChatFs(dir === 0 ? 15 : CHAT_FS[Math.max(0, Math.min(CHAT_FS.length - 1, (i < 0 ? CHAT_FS.length - 1 : i) + dir))]);
}
applyChatFs();
const shId = t => t.id + '~sh';
const shells = new Set();
const ptyLive = id => id.endsWith('~sh') ? shells.has(id) : !!(tasks.find(t => t.id === id) || {}).running;

function mountTerm(id, host, t) {
  let x = terms.get(id);
  if (x) { if (x.el.parentNode !== host) host.prepend(x.el); return x; }
  const el = document.createElement('div'); el.className = 'xt';
  host.prepend(el);
  const made = TD.createTerminal({ theme: termTheme(), fontSize: settings().font, onLink: uri => { t.url = uri; ui.tab = 'browser'; ui.companion = true; render(); } });
  made.open(el);
  x = { ...made, el, id, size: '' };
  terms.set(id, x);
  made.term.onData(d => {
    if (!ptyLive(id)) return;
    T.core.invoke('pty_write', { id, data: d }).catch(() => {});
  });
  made.term.onBinary(d => ptyLive(id) && T.core.invoke('pty_write', { id, data: d }).catch(() => {}));
  const chan = new T.core.Channel();
  chan.onmessage = data => { if (terms.get(id) === x) x.term.write(data instanceof Uint8Array ? data : new Uint8Array(data)); };
  T.core.invoke('pty_attach', { id, onData: chan }).then(live => {
    if (!live || terms.get(id) !== x) return;
    // Pede ao programa que se redesenhe inteiro no tamanho desta tela.
    requestAnimationFrame(() => {
      fitTerm(id);
      const { cols, rows } = x.term;
      T.core.invoke('pty_resize', { id, cols, rows: Math.max(5, rows - 1) })
        .then(() => T.core.invoke('pty_resize', { id, cols, rows })).catch(() => {});
    });
  }).catch(() => {});
  return x;
}
function unmountTerm(id) {
  const x = terms.get(id);
  if (!x) return;
  terms.delete(id);
  T.core.invoke('pty_detach', { id }).catch(() => {});
  x.term.dispose(); x.el.remove();
}
function keepTerms(ids) { for (const id of [...terms.keys()]) if (!ids.includes(id)) unmountTerm(id); }
function fitTerm(id) {
  const x = terms.get(id);
  if (!x || !x.el.isConnected || !x.el.clientWidth) return;
  try { x.fit.fit(); } catch (e) { return; }
  const size = x.term.cols + 'x' + x.term.rows;
  if (ptyLive(id) && size !== x.size) { x.size = size; T.core.invoke('pty_resize', { id, cols: x.term.cols, rows: x.term.rows }).catch(() => {}); }
}
const fitAll = () => { for (const id of terms.keys()) fitTerm(id); };

function setState(t, state, status) {
  const was = t.state;
  t.state = state; if (status != null) t.status = status;
  if (state !== was) t.changedAt = Date.now();
  if (state !== was && state !== 'working') notify(t);
  save();
  if (was === 'working' && state !== 'working') setTimeout(pumpQueue);
  if (state !== was) renderSidebar(); else { const row = document.querySelector(`.task[data-id="${t.id}"] .t-sub span`); if (row) row.textContent = t.status; }
  if (cur() === t) { renderTitleBar(); renderStatus(); }
}
function notify(t) {
  if (!T || !T.notification || !settings().notify || (document.hasFocus() && cur() === t)) return;
  const body = t.state === 'needs' ? t.status : 'Terminou. ' + t.status;
  T.notification.isPermissionGranted().then(ok => ok || T.notification.requestPermission().then(r => r === 'granted'))
    .then(ok => ok && T.notification.sendNotification({ title: t.title, body })).catch(() => {});
}

const TOOL_VERB = { Read: 'Lendo', Edit: 'Editando', MultiEdit: 'Editando', Write: 'Escrevendo', NotebookEdit: 'Editando' };
function toolStatus(name, input) {
  input = input || {};
  if (TOOL_VERB[name] && (input.file_path || input.notebook_path)) return `${TOOL_VERB[name]} ${baseName(input.file_path || input.notebook_path)}`;
  if (name === 'Bash') return 'Rodando ' + firstLine(input.command).slice(0, 60);
  if (name === 'Grep' || name === 'Glob') return 'Buscando no código';
  if (name === 'WebFetch' || name === 'WebSearch') return 'Pesquisando na web';
  if (name === 'Task' || name === 'Agent') return 'Rodando um subagente';
  if (name === 'TodoWrite') return 'Organizando os passos';
  return name ? 'Usando ' + name : 'Trabalhando';
}
function onHook({ task, payload: d }) {
  const t = tasks.find(x => x.id === task);
  if (!t || !d || typeof d !== 'object') return;
  if (d.session_id) t.sessionId = d.session_id;
  switch (d.hook_event_name) {
    case 'UserPromptSubmit': setState(t, 'working', 'Pensando'); break;
    case 'PreToolUse': setState(t, 'working', toolStatus(d.tool_name, d.tool_input)); break;
    case 'PostToolUse': if (/Edit|Write/.test(d.tool_name || '')) refreshDiffSoon(t); break;
    case 'Notification':
      if (t.ask) break;
      if (/permission/i.test(d.message || '')) setState(t, 'needs', 'Quer permissão' + ((d.message.match(/use (\w+)/) || [])[1] ? ' para ' + d.message.match(/use (\w+)/)[1] : ''));
      else if (t.state !== 'done') setState(t, 'needs', 'Esperando você');
      break;
    case 'Stop': setState(t, 'done', 'Sua vez'); refreshDiff(t); break;
    default: save();
  }
}

function startTask(t, opts = {}) { return startChat(t, opts); }
function resumeTask(t) { if (!t.running) startTask(t, { resume: t.sessionId || 'last' }); }
function stopTask(t) { if (t.running) T.core.invoke('pty_kill', { id: t.id }).catch(() => {}); }
/* Encerra mesmo travada (o agente nem abriu ou não responde): mata o que houver e arquiva. */
function endTask(t) {
  if (!isReal(t)) return;
  T.core.invoke('pty_kill', { id: t.id }).catch(() => {});
  if (shells.has(shId(t))) T.core.invoke('pty_kill', { id: shId(t) }).catch(() => {});
  Object.assign(t, { running: false, ask: null, pausing: false, restart: false });
  setState(t, 'done', 'Encerrada');
  setArchived([t], true);
}
