/* Primeira abertura, Ajustes (⌘,), menus, Dock e barra de menus, arrastar e colar. */
const sheet = $('sheet');
const ob = { step: 1, found: null, pick: new Set(), from: 'start' };
const INSTALL = { claude: 'curl -fsSL https://claude.ai/install.sh | bash' };
let appVersion = '';
if (T && T.app) T.app.getVersion().then(v => { appVersion = v; }).catch(() => {});

function openSheet(kind) {
  sheet.dataset.kind = kind;
  if (!sheet.open) sheet.showModal();
}
function stepsHTML(n, of) {
  return `<div class="steps"><span>Passo ${n} de ${of}</span><span class="bar"><i style="width:${n / of * 100}%"></i></span></div>`;
}
function openOnboarding(step = 1, from = 'start') {
  ob.step = step; ob.from = from; ob.found = null;
  openSheet('onb');
  renderOnb();
  if (!T) return;
  T.core.invoke('scan_projects').then(list => {
    const have = new Set(projects.map(p => p.path));
    ob.found = list.filter(f => !have.has(f.path));
    ob.pick = new Set(ob.found.slice(0, 5).map(f => f.path));
    if (sheet.open && sheet.dataset.kind === 'onb') renderOnb();
  }).catch(() => { ob.found = []; renderOnb(); });
}
function renderOnb() {
  if (ob.step === 1) {
    const any = AGENT_ORDER.some(isInstalled);
    $('sh-head').innerHTML = `${stepsHTML(1, 2)}<h2>Boas-vindas ao Dayshift</h2><p>Cada tarefa é um pedido para o seu agente de código, que roda num worktree só dela. Estes são os agentes desta máquina.</p>`;
    $('sh-body').innerHTML = AGENT_ORDER.map(id => {
      const ok = isInstalled(id);
      return `<div class="ob-row">${agentMark(id, 24)}<span class="ob-t"><b>${esc(agentName(id))}</b><small>${ok ? 'Encontrado em ' + esc(home(installed[id])) : 'Não instalado. No terminal:'}</small>${ok ? '' : `<code>${esc(INSTALL[id])}</code>`}</span>${ok ? `<span class="ok">${icon('check', 18)}</span>` : ''}</div>`;
    }).join('') + (any ? '' : '<p class="ob-warn">Instale pelo menos um agente e reabra o Dayshift. Os projetos você já pode escolher agora.</p>');
    $('sh-foot').innerHTML = '<span class="grow"></span><button class="btn primary" data-act="onb-next">Continuar</button>';
    return;
  }
  $('sh-head').innerHTML = `${ob.from === 'start' ? stepsHTML(2, 2) : ''}<h2>Seus projetos</h2><p>Repositórios git nas suas pastas, os mexidos há menos tempo primeiro. Marque os que quer ver aqui.</p>`;
  const f = ob.found;
  $('sh-body').innerHTML = !f ? '<div class="ob-wait"><span class="spin"></span>Procurando em ~/dev, ~/Developer, ~/Projects…</div>'
    : !f.length ? '<div class="ob-wait">Nenhum repositório novo nas pastas de sempre. Escolha a pasta do projeto abaixo.</div>'
    : f.map((x, i) => `<label class="ob-row"><input type="checkbox" data-path="${esc(x.path)}"${ob.pick.has(x.path) ? ' checked' : ''}>${projIcon({ name: x.name, logo: x.logo, mode: x.logo ? 'auto' : 'mono', color: swatches[i % swatches.length] }, 26)}<span class="ob-t"><b>${esc(x.name)}</b><small>${esc(home(x.path))}${x.modified ? ' · mexido há ' + relWhen(x.modified * 1000) : ''}</small></span></label>`).join('');
  renderOnbFoot();
}
function renderOnbFoot() {
  if (ob.step !== 2) return;
  const n = ob.pick.size;
  $('sh-foot').innerHTML = `<button class="btn plain" data-act="onb-folder">Escolher outra pasta…</button><span class="grow"></span>
    ${ob.from === 'start' ? '<button class="btn" data-act="onb-back">Voltar</button>' : '<button class="btn" data-act="sheet-close">Cancelar</button>'}
    <button class="btn primary" data-act="onb-done">${n ? `Adicionar ${n} ${n === 1 ? 'projeto' : 'projetos'}` : ob.from === 'start' ? 'Pular por agora' : 'Fechar'}</button>`;
}
function finishOnboarding() {
  for (const f of ob.found || []) if (ob.pick.has(f.path)) {
    projects.push({ id: 'p-' + Math.random().toString(36).slice(2, 9), name: f.name, path: f.path, color: freeColor(), logo: f.logo, logoSrc: f.logoSrc, mode: f.logo ? 'auto' : 'mono', agent: ui.lastAgent || firstInstalled() });
  }
  ui.onboarded = true; save();
  if (sheet.open) sheet.close();
  render();
}

function renderPrefs() {
  const s = settings(), th = document.documentElement.dataset.pref || 'system';
  const opt = (v, l, c) => `<option value="${esc(v)}"${String(v) === String(c) ? ' selected' : ''}>${esc(l)}</option>`;
  const ags = AGENT_ORDER.filter(isInstalled), ext = extEditor();
  $('sh-head').innerHTML = '<h2>Ajustes</h2>';
  $('sh-body').innerHTML = `
    <div class="pf-sec">Aparência</div><div class="pf-group">
      <div class="pf-row"><span>Tema</span><div class="seg">${[['system', 'Sistema'], ['light', 'Claro'], ['dark', 'Escuro']].map(([v, l]) => `<button data-theme-set="${v}" aria-pressed="${th === v}">${l}</button>`).join('')}</div></div>
      <div class="pf-row"><span>Texto do terminal</span><div class="seg">${[[11.5, 'Pequeno'], [12.5, 'Médio'], [14, 'Grande']].map(([v, l]) => `<button data-act="pf-font" data-v="${v}" aria-pressed="${s.font === v}">${l}</button>`).join('')}</div></div>
    </div>
    <div class="pf-sec">Agentes</div><div class="pf-group">
      <div class="pf-row"><span>Modo de tarefas novas<small>Cada projeto lembra o último modo usado nele.</small></span><select id="pf-perm">${PERM_ORDER.map(m => opt(m, PERMS[m].name, s.perm || '')).join('')}</select></div>
      <div class="pf-row"><span>Pausar agentes parados<small>Libera a memória de quem está em Pronto. A conversa volta igual quando você retomar.</small></span><select id="pf-pause">${[[0, 'Nunca'], [15, 'Após 15 min'], [30, 'Após 30 min'], [60, 'Após 1 hora'], [120, 'Após 2 horas']].map(([v, l]) => opt(v, l, s.pauseAfter)).join('')}</select></div>
      <div class="pf-row"><span>Avisar quando precisar de você<small>Notificação do macOS quando você estiver em outra tarefa ou em outro app.</small></span><input type="checkbox" class="switch" id="pf-notify" aria-label="Avisar quando precisar de você"${s.notify ? ' checked' : ''}></div>
    </div>
    <div class="pf-sec">Receitas</div><div class="pf-group" id="pf-recipes">${recipesPrefsHTML()}</div>
    <div class="pf-sec">Arquivos e projetos</div><div class="pf-group">
      <div class="pf-row"><span>Abrir fora do Dayshift em</span><select id="pf-ext">${extEditors.map(e => opt(e.id, e.name, ext && ext.id)).join('') || '<option>Nenhum editor encontrado</option>'}</select></div>
      <div class="pf-row"><span>Procurar repositórios nas suas pastas<small>~/dev, ~/Developer, ~/Projects e parecidas.</small></span><button class="btn" data-act="pf-scan">Procurar…</button></div>
    </div>`;
  $('sh-foot').innerHTML = `<span class="ver">Dayshift ${esc(appVersion)}</span><span class="grow"></span>${T ? '<button class="btn" data-act="pf-update">Procurar atualizações</button>' : ''}<button class="btn primary" data-act="sheet-close">OK</button>`;
}
function openPrefs() { closePop(); if (pal.open) pal.close(); openSheet('prefs'); renderPrefs(); }

/* Número no Dock e menu da barra de menus com quem precisa de você. */
let attKey = '';
function syncAttention() {
  if (!T) return;
  const waiting = pending().map(t => ({ id: t.id, title: t.title, project: P(t.project).name }));
  const running = tasks.filter(t => t.running).length;
  const key = JSON.stringify([waiting, running]);
  if (key === attKey) return;
  attKey = key;
  T.core.invoke('set_attention', { waiting, running }).catch(() => {});
}

/* Itens da barra de menus (e os atalhos deles) chegam aqui. */
function command(id) {
  const t = cur();
  if (id.startsWith('select:')) {
    const x = tasks.find(k => k.id === id.slice(7));
    if (x) { ui.filter = null; if (x.archived) ui.showArchived = true; select(x.id); }
    return;
  }
  if (sheet.open && id !== 'settings') sheet.close();
  switch (id) {
    case 'settings': openPrefs(); break;
    case 'update': checkUpdate(true); break;
    case 'new': openPalette('new'); break;
    case 'proj-add': closePop(); addProject(); break;
    case 'quick-open': pal.open && palState.mode === 'file' ? pal.close() : openPalette('file'); break;
    case 'grep': pal.open && palState.mode === 'grep' ? pal.close() : openPalette('grep'); break;
    case 'palette': pal.open && palState.mode === 'cmd' ? pal.close() : openPalette('cmd'); break;
    case 'next': next(); break;
    case 'toggle-sidebar': ui.sidebar = !ui.sidebar; render(); break;
    case 'toggle-companion': ui.companion = !ui.companion; save(); render(); break;
    case 'tab-browser': case 'tab-diff': case 'tab-editor': ui.tab = id.slice(4); ui.companion = true; render(); break;
    case 'shell': toggleShell(t); break;
    case 'resume': if (isReal(t)) resumeTask(t); break;
    case 'stop': if (isReal(t)) stopTask(t); break;
    case 'rename': if (t) startRename(t.id, 'side'); break;
    case 'archive': if (t) setArchived([t], true); break;
  }
}

/* Arrastar arquivos: para o agente (o caminho vai para o prompt; imagens viram anexo), para o terminal
   ou para o editor. */
const shEscape = p => p.replace(/([^A-Za-z0-9_\-.,:\/@+=%])/g, '\\$1');
function dropTarget(x, y) {
  const el = document.elementFromPoint(x, y), t = cur();
  if (!el || !isReal(t)) return null;
  if (el.closest('.companion') && ui.companion && ui.tab === 'editor' && t.cwd) return { kind: 'editor', el: $('c-body') };
  if (el.closest('#shell-pane') && shells.has(shId(t))) return { kind: 'shell', el: $('shell-host') };
  if (el.closest('#chat') && viewOf(t) === 'chat' && t.cwd && !t.removed) return { kind: 'chat', el: $('chat') };
  if (el.closest('.term') && t.running) return { kind: 'agent', el: $('xterm-host') };
  return null;
}
let dropEl = null;
function showDrop(tg) {
  if (dropEl && (!tg || dropEl.parentNode !== tg.el)) { dropEl.remove(); dropEl = null; }
  if (!tg) return;
  if (!dropEl) { dropEl = document.createElement('div'); dropEl.className = 'drop-hint'; tg.el.appendChild(dropEl); }
  dropEl.textContent = tg.kind === 'editor' ? 'Soltar para abrir no editor' : tg.kind === 'shell' ? 'Soltar para colar o caminho' : tg.kind === 'chat' ? 'Soltar para anexar à mensagem' : `Soltar para enviar ao ${agentName(cur().agent)}`;
}
function onDragDrop(p) {
  if (p.type === 'leave') return showDrop(null);
  const pos = p.position, tg = pos && dropTarget(pos.x / devicePixelRatio, pos.y / devicePixelRatio);
  if (p.type !== 'drop') return showDrop(tg);
  showDrop(null);
  if (!tg || !p.paths || !p.paths.length) return;
  const t = cur();
  if (tg.kind === 'editor') {
    for (const f of p.paths) f.startsWith(t.cwd + '/') ? openFile(f.slice(t.cwd.length + 1)) : toast(baseName(f) + ' fica fora desta tarefa.');
    return;
  }
  if (tg.kind === 'chat') { attachPaths(t, p.paths); return; }
  const id = tg.kind === 'shell' ? shId(t) : t.id;
  T.core.invoke('pty_write', { id, data: p.paths.map(shEscape).join(' ') + ' ' }).catch(e => toast(String(e)));
  const x = terms.get(id); if (x) x.term.focus();
}
function insertInChat(text) {
  const el = $('chat-input'), a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
  el.value = el.value.slice(0, a) + text + el.value.slice(b);
  el.selectionStart = el.selectionEnd = a + text.length;
  el.dispatchEvent(new Event('input')); el.focus();
}
/* ⌘V com uma imagem (print de tela, por exemplo): vira arquivo e o caminho vai para o agente. */
document.addEventListener('paste', async e => {
  if (!T || !e.target.closest || !e.target.closest('.xterm, #chat-input')) return;
  const file = [...((e.clipboardData && e.clipboardData.files) || [])].find(f => f.type.startsWith('image/'));
  if (!file) return;
  e.preventDefault(); e.stopPropagation();
  const t = cur(), id = e.target.closest('#shell-pane') ? shId(t) : t.id;
  if (e.target.id === 'chat-input') {
    const r = new FileReader();
    r.onload = () => addImage(t, { mediaType: file.type, data: String(r.result).split(',')[1] || '' });
    r.readAsDataURL(file);
    return;
  }
  try {
    const path = await T.core.invoke('save_paste', new Uint8Array(await file.arrayBuffer()), { headers: { 'x-ext': file.type.split('/')[1] || 'png' } });
    if (e.target.id === 'chat-input') insertInChat(shEscape(path) + ' ');
    else await T.core.invoke('pty_write', { id, data: shEscape(path) + ' ' });
  } catch (err) { toast('Não deu para colar a imagem: ' + err); }
}, true);

/* Divisória entre o agente e o terminal da tarefa. */
$('sh-split').addEventListener('pointerdown', e => {
  const pane = $('shell-pane'), box = pane.parentNode.getBoundingClientRect(), split = e.currentTarget;
  split.setPointerCapture(e.pointerId);
  const move = ev => { ui.shellH = Math.round(Math.max(110, Math.min(box.height - 160, box.bottom - ev.clientY - 28))); pane.style.height = ui.shellH + 'px'; };
  const up = () => { split.removeEventListener('pointermove', move); save(); fitAll(); };
  split.addEventListener('pointermove', move);
  split.addEventListener('pointerup', up, { once: true });
});

document.addEventListener('input', e => {
  const row = e.target.closest && e.target.closest('.rc-row'); if (!row) return;
  const r = recipes()[+row.dataset.i]; if (!r) return;
  if (e.target.classList.contains('rc-name')) r.name = e.target.value;
  else if (e.target.classList.contains('rc-cmdi')) r.cmd = slugOf(e.target.value);
  else if (e.target.classList.contains('rc-text')) r.text = e.target.value;
  else if (e.target.classList.contains('rc-perm')) r.perm = e.target.value;
  save();
});
document.addEventListener('change', e => {
  const s = settings(), id = e.target.id;
  if (e.target.dataset.path) { e.target.checked ? ob.pick.add(e.target.dataset.path) : ob.pick.delete(e.target.dataset.path); renderOnbFoot(); }
  else if (id === 'pf-agent') ui.lastAgent = e.target.value;
  else if (id === 'pf-pause') s.pauseAfter = +e.target.value;
  else if (id === 'pf-perm') s.perm = e.target.value;
  else if (id === 'pe-perm') { P(ui.popProj).perm = e.target.value; projChanged(true); }
  else if (id === 'pf-notify') s.notify = e.target.checked;
  else if (id === 'pf-ext') { ui.extEditor = e.target.value; if (ui.tab === 'editor') paintEdChrome(); }
  else return;
  save();
});
sheet.addEventListener('close', () => { if (sheet.dataset.kind === 'onb' && ob.from === 'start') { ui.onboarded = true; save(); } });

if (T) {
  T.event.listen('menu', e => command(String(e.payload)));
  T.event.listen('open-url', () => takeOpenUrls());
  if (T.webview) T.webview.getCurrentWebview().onDragDropEvent(e => onDragDrop(e.payload)).catch(() => {});
}

/* Lista de arquivos do projeto, para o ⌘P. No app vem do disco, respeitando o .gitignore. */
const fileCache = {};
const SAMPLE_FILES = {
  mesa: ['apps/custos/services/cmv.py', 'apps/custos/models/entrada.py', 'apps/custos/migrations/0042_entrada_custo_frete_rateado.py', 'apps/custos/tests/test_cmv.py', 'apps/custos/views.py', 'apps/custos/urls.py', 'apps/estoque/importadores/nfe.py', 'apps/insumos/views.py', 'mesa-web/src/app/cmv/cmv.component.ts', 'mesa-web/src/app/insumos/lista.component.ts', 'docker-compose.yml', 'README.md', '.env.example', 'pyproject.toml'],
  atlas: ['apps/web/app/login/page.tsx', 'apps/web/app/layout.tsx', 'api/contas/views/passkey.py', 'package.json', 'README.md'],
  ripple: ['app/emails/sender.py', 'app/emails/worker.py', 'apps/web/app/page.tsx', 'README.md'],
  'canteiro': ['src/app/page.tsx', 'src/relatorios/medicao.ts', 'package.json', 'README.md']
};
async function projectFiles(pid) {
  const t = cur(), root = t && t.project === pid ? projRoot(t) : P(pid).path, k = root || pid;
  if (fileCache[k]) return fileCache[k];
  if (T && root) { try { return (fileCache[k] = await T.core.invoke('list_files', { root })); } catch (e) { return []; } }
  return (fileCache[k] = SAMPLE_FILES[pid] || []);
}
/* Busca aproximada: letras em ordem; vale mais o nome do arquivo e letras seguidas. */
function fuzzy(q, path) {
  const s = path.toLowerCase(), base = s.lastIndexOf('/') + 1;
  let i = 0, last = -2, score = 0;
  for (const ch of q) {
    const j = s.indexOf(ch, i);
    if (j < 0) return -1;
    score += (j === last + 1 ? 4 : 1) + (j >= base ? 3 : 0) + (j === base ? 4 : 0);
    last = j; i = j + 1;
  }
  return score - s.length * .02;
}

function renderCompanionHead() {
  const t = cur();
  if (!t) { $('c-head').innerHTML = ''; return; }
  const add = t.files.reduce((n, f) => n + f[1], 0), del = t.files.reduce((n, f) => n + f[2], 0);
  const pr = t.prUrl ? '<button class="btn plain" data-act="pr-open">Ver PR</button>' : t.pr ? `<span class="c-meta">${esc(t.pr)}</span>` : isReal(t) && (!t.branch || t.removed) ? '' : isReal(t) && finishFor(t.project) === 'merge' ? `<button class="btn" data-act="merge">Juntar na ${esc(t.baseRef || 'main')}</button>` : '<button class="btn" data-act="pr">Criar PR</button>';
  const meta = ui.tab === 'diff' && t.files.length ? `<span class="c-meta num">${t.files.length} ${t.files.length === 1 ? 'arquivo' : 'arquivos'} · <span class="add">+${add}</span> <span class="del">−${del}</span></span>${pr}` : '';
  const tab = (id, label) => `<button role="tab" data-act="tab" data-t="${id}" aria-selected="${ui.tab === id}">${label}</button>`;
  $('c-head').innerHTML = `<div class="seg" role="tablist" aria-label="Painel de apoio">${tab('browser', 'Navegador')}${tab('diff', 'Alterações' + (t.files.length ? ' ' + t.files.length : ''))}${tab('editor', 'Arquivo')}</div><span class="grow"></span>${meta}`;
}
function renderCompanion() {
  renderCompanionHead();
  const t = cur();
  if (!t) { $('c-body').innerHTML = ''; syncBrowser(); return; }
  $('c-body').innerHTML = ui.tab === 'browser' ? (isReal(t) ? realBrowserHTML(t) : browserHTML(t)) : ui.tab === 'diff' ? (isReal(t) ? realDiffHTML(t) : diffHTML(t)) : editorHTML(t);
  if (ui.tab === 'editor') mountEditor();
  placeCursor(t);
  syncBrowser();
  if (viewOf(t) === 'chat') paintBar(t);
}

function placeCursor(t) {
  const c = $('agent-cursor'), target = $('cmv-total'), view = $('b-view');
  if (!c || !target || !view) return;
  const vr = view.getBoundingClientRect(), cell = target.lastElementChild.getBoundingClientRect();
  const to = `translate(${cell.right - vr.left - 128 + view.scrollLeft}px, ${cell.bottom - vr.top - 8 + view.scrollTop}px)`;
  if (t.cursorDone || reduce.matches) { c.classList.add('now'); c.style.transform = to; return; }
  c.classList.add('now'); c.style.transform = `translate(${vr.width - 170}px, 24px)`;
  t.cursorDone = true;
  requestAnimationFrame(() => requestAnimationFrame(() => { c.classList.remove('now'); c.style.transform = to; }));
}

function render() {
  const w = $('win');
  w.classList.toggle('sidebar-open', ui.sidebar);
  w.classList.toggle('companion-open', ui.companion);
  $('sidebar').inert = !ui.sidebar;
  $('comp-toggle').setAttribute('aria-pressed', ui.companion);
  renderSidebar(); renderMain(); renderCompanion();
}

/* Ações sobre tarefas */
function select(id) {
  if (id === ui.sel && !ui.editing) { if (mqSmall.matches && ui.sidebar) { ui.sidebar = false; render(); } return; }
  const prev = cur(); if (prev) leaveChat(prev);
  ui.sel = id; ui.file = 0; ui.editing = null;
  if (mqSmall.matches) ui.sidebar = false;
  const nx = cur(); if (nx) backToChat(nx);
  render();
  const t = cur();
  if (isReal(t) && t.running) requestAnimationFrame(() => { const x = terms.get(t.id); if (x) x.term.focus(); });
}
function answer(value) {
  const t = cur();
  if (!t.ask) return;
  if (t.ask.real) return answerPermission(t, value === 'sempre' ? 'always' : 'once');
  vt(() => {
    if (t.ask.type === 'question') t.lines.push(['user', value]);
    t.lines.push(...t.after.lines);
    t.state = 'working'; t.status = t.after.status; t.when = ''; t.cursor = !!t.after.cursor; t.ask = null;
    if (t.cursor && ui.companion) ui.tab = 'browser';
    render();
  });
}
function deny() {
  const t = cur();
  if (t.ask && t.ask.real) return answerPermission(t, 'deny');
  vt(() => {
    t.lines.push(['say', 'Comando negado. Aguardando sua instrução.'], ['prompt']);
    t.state = 'done'; t.status = 'Parado: comando negado'; t.when = 'agora'; t.mem = 0; t.ask = null;
    render();
  });
}
function next() {
  const list = pending();
  if (!list.length) return;
  select(list[(list.findIndex(t => t.id === ui.sel) + 1) % list.length].id);
}
function newTask({ id, title, project, agent, branch }) {
  return { id, title, project, agent, branch, created: true, state: 'working', status: 'Criando worktree e branch', when: '', mem: 180, ports: [], url: null, files: [],
    lines: [['user', title], ['run', `Iniciando ${agentName(agent)} num worktree novo`, 'esc para interromper']] };
}
function createTask(text, project, agent, perm, inPlace = false, opts = {}) {
  if (T) return createRealTask(text, project, agent, perm, inPlace, opts);
  const id = 'n' + Date.now().toString(36);
  const slug = norm(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 3).join('-') || 'nova';
  P(project).agent = agent; ui.lastAgent = agent;
  vt(() => {
    tasks.push(newTask({ id, title: text, project, agent, branch: 'tarefa/' + slug }));
    ui.filter = null; save(); select(id);
  });
}
function startRename(id, where) {
  closePop();
  ui.editing = id; ui.editWhere = where === 'side' && !ui.sidebar ? 'title' : where;
  render();
  const el = $('rename');
  if (el) { el.focus(); el.select(); }
}
function endRename(commit) {
  if (!ui.editing) return;
  const el = $('rename'), t = tasks.find(x => x.id === ui.editing);
  ui.editing = null;
  if (commit && el && t && el.value.trim()) { t.title = el.value.trim(); save(); }
  render();
}
function setArchived(list, value) {
  vt(() => {
    for (const t of list) { t.archived = value; if (value) t.pinned = false; }
    if (value && cur().archived && !ui.showArchived) { const first = tasks.find(t => !t.archived); if (first) ui.sel = first.id; }
    save(); render();
  });
}

/* Menus e folhas flutuantes */
const pop = $('pop');
const OPENERS = '[data-act="view"], [data-act="task-menu"], [data-act="proj-edit"], [data-act="proj-switch"]';
function openPop(key, html, cls, place) {
  const same = !pop.hidden && ui.popKey === key;
  ui.popKey = key;
  pop.className = 'pop ' + cls + (same ? ' noanim' : '');
  pop.innerHTML = html; pop.hidden = false; pop.style.left = pop.style.top = '0px';
  const r = pop.getBoundingClientRect(), at = place(r);
  pop.style.left = Math.max(8, Math.min(at.x, innerWidth - r.width - 8)) + 'px';
  pop.style.top = Math.max(8, Math.min(at.y, innerHeight - r.height - 8)) + 'px';
}
function closePop() { if (pop.hidden) return; const was = ui.popKey; pop.hidden = true; pop.innerHTML = ''; ui.popKey = null; ui.popProj = null; if (was === 'projs') renderProjSwitch(); }
const below = el => () => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.bottom + 6 }; };

function taskMenu(id, place) {
  const t = tasks.find(x => x.id === id);
  const others = projects.filter(p => p.id !== t.project);
  openPop('task:' + id, `<button class="menu-item" data-act="rename" data-id="${id}">${icon('pencil', 15)}Renomear</button>
    <button class="menu-item" data-act="pin" data-id="${id}">${icon('pin', 15)}${t.pinned ? 'Desafixar' : 'Fixar no topo'}</button>
    ${t.archived ? `<button class="menu-item" data-act="unarchive" data-id="${id}">${icon('archive', 15)}Restaurar</button>`
      : t.real && t.state !== 'done' ? `<button class="menu-item" data-act="end" data-id="${id}">${icon('close', 15)}Encerrar tarefa</button>`
      : `<button class="menu-item" data-act="archive" data-id="${id}" ${t.state === 'done' ? '' : 'disabled title="Só tarefas prontas podem ser arquivadas"'}>${icon('archive', 15)}Arquivar</button>`}
    ${t.real && hasPerms(t.agent) ? `<button class="menu-item" data-act="perm-pop" data-id="${id}">${icon('chip', 15)}Modo: ${PERMS[t.perm || ''].name}…</button>` : ''}
    ${t.real ? `<div class="menu-sep"></div>${t.running ? `<button class="menu-item" data-act="stop" data-id="${id}">${icon('close', 15)}Parar agente</button>` : t.cwd && !t.removed ? `<button class="menu-item" data-act="resume" data-id="${id}">${icon('reload', 15)}Retomar agente</button>` : ''}
      ${t.repo && t.branch && !t.removed ? `<button class="menu-item" data-act="merge" data-id="${id}">${icon('check', 15)}Juntar na ${esc(t.baseRef || 'main')}</button>` : ''}
      ${t.repo && !t.removed ? `<button class="menu-item" data-act="rm-wt" data-id="${id}" ${t.running ? 'disabled title="Pare o agente antes"' : ''}>${icon('archive', 15)}Remover worktree</button>` : ''}` : ''}
    <div class="menu-sep"></div><div class="menu-label">Mover para</div>
    ${others.map(p => `<button class="menu-item" data-act="move" data-id="${id}" data-v="${p.id}">${projIcon(p, 15)}${esc(p.name)}</button>`).join('')}`, 'menu', place);
}
function viewPop() {
  const el = document.querySelector('[data-act="view"]');
  const pref = document.documentElement.dataset.pref;
  openPop('view', `<h3>Agrupar por</h3><div class="seg full" role="group" aria-label="Agrupar por">
      <button data-act="group" data-v="state" aria-pressed="${ui.group === 'state'}">Estado</button><button data-act="group" data-v="project" aria-pressed="${ui.group === 'project'}">Projeto</button></div>
    <h3>Aparência</h3><div class="seg full" role="group" aria-label="Aparência">${[['system', 'Sistema'], ['light', 'Claro'], ['dark', 'Escuro']].map(([v, l]) => `<button data-theme-set="${v}" aria-pressed="${pref === v}">${l}</button>`).join('')}</div>
    <label class="check"><input type="checkbox" id="show-arch" ${ui.showArchived ? 'checked' : ''}>Mostrar arquivadas (${tasks.filter(t => t.archived).length})</label>`, 'sheet', below(el));
}

const noteFor = p => p.mode === 'auto' ? `Logo encontrada em ${esc(p.logoSrc)}.` : p.mode === 'custom' ? 'Imagem escolhida por você.' : (p.logo ? 'Inicial do nome do projeto.' : 'Nenhuma logo encontrada na pasta. Usando a inicial do nome.');
function projPop(id, focusName) {
  const p = P(id), row = document.querySelector(`.proj[data-id="${id}"]`), sb = $('sidebar').getBoundingClientRect();
  const top = row ? row.getBoundingClientRect().top : sb.top + 80;
  const n = tasks.filter(t => t.project === id).length;
  openPop('proj:' + id, `<div class="pe-head"><span id="pe-prev">${projIcon(p, 40)}</span><input class="pe-name" id="pe-name" value="${esc(p.name)}" aria-label="Nome do projeto"></div>
    <h3>Ícone</h3><div class="seg full" role="group" aria-label="Ícone">
      <button data-act="pe-mode" data-v="auto" aria-pressed="${p.mode === 'auto'}" ${p.logo ? '' : 'disabled'}>Logo</button>
      <button data-act="pe-mode" data-v="mono" aria-pressed="${p.mode === 'mono'}">Letra</button>
      <button data-act="pe-mode" data-v="custom" aria-pressed="${p.mode === 'custom'}">Imagem…</button></div>
    <p class="pe-note">${noteFor(p)}</p><input type="file" id="pe-file" accept="image/*" hidden>
    ${AGENT_ORDER.filter(isInstalled).length > 1 ? `<h3>Agente</h3><div class="seg full" role="group" aria-label="Agente do projeto">${AGENT_ORDER.filter(isInstalled).map(a => `<button class="ag" data-act="pe-agent" data-v="${a}" aria-pressed="${agentFor(id) === a}">${agentMark(a, 13)}${esc(agentName(a))}</button>`).join('')}</div>
    <p class="pe-note">Tarefas novas deste projeto começam com ele. Muda sozinho quando você escolhe outro ao criar uma tarefa.</p>
    <h3>Modo de permissão</h3><select class="pe-sel" id="pe-perm" aria-label="Modo de permissão do projeto">${PERM_ORDER.map(m => `<option value="${m}"${m === permFor(id) ? ' selected' : ''}>${PERMS[m].name}</option>`).join('')}</select>
    <p class="pe-note">${esc(PERMS[permFor(id)].desc)}</p>` : ''}
    ${p.path ? `<h3>Ao terminar uma tarefa</h3><div class="seg full" role="group" aria-label="Ao terminar uma tarefa">
      <button data-act="pe-finish" data-v="pr" aria-pressed="${finishFor(id) === 'pr'}">Abrir PR</button>
      <button data-act="pe-finish" data-v="merge" aria-pressed="${finishFor(id) === 'merge'}">Juntar na main</button></div>
    <p class="pe-note">${finishFor(id) === 'merge' ? 'Junta as alterações direto na branch de onde a tarefa saiu, nesta máquina, em um commit.' : 'Envia a branch da tarefa para o GitHub e abre um pull request.'} Cada tarefa continua no próprio branch.</p>` : ''}
    <div class="pe-foot">${n ? '' : '<button class="btn plain danger" data-act="pe-remove">Remover</button>'}<span class="grow"></span><button class="btn primary" data-act="pop-close">Concluído</button></div>`,
    'sheet', () => ({ x: mqSmall.matches ? 8 : sb.right + 8, y: top - 46 }));
  ui.popProj = id;
  if (focusName) { const el = $('pe-name'); el.focus(); el.select(); }
}
function projChanged(reopen) {
  save(); renderSidebar(); renderMain();
  if (reopen) projPop(ui.popProj); else { const pv = $('pe-prev'); if (pv) pv.innerHTML = projIcon(P(ui.popProj), 40); }
}
function analyzeImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = 96, c = document.createElement('canvas'); c.width = c.height = s;
      const g = c.getContext('2d'), k = Math.min(s / (img.width || s), s / (img.height || s)), w = (img.width || s) * k, h = (img.height || s) * k;
      g.drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
      const d = g.getImageData(0, 0, s, s).data; let r = 0, gg = 0, b = 0, sum = 0;
      for (let i = 0; i < d.length; i += 4) {
        const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        const wgt = (mx ? (mx - mn) / mx : 0) ** 2 * (d[i + 3] / 255);
        r += d[i] * wgt; gg += d[i + 1] * wgt; b += d[i + 2] * wgt; sum += wgt;
      }
      resolve({ dataUrl: c.toDataURL('image/png'), color: sum > 1 ? '#' + [r, gg, b].map(v => Math.round(v / sum).toString(16).padStart(2, '0')).join('') : null });
    };
    img.onerror = reject;
    img.src = src;
  });
}
async function loadCustomLogo(file) {
  const id = ui.popProj, url = URL.createObjectURL(file);
  try {
    const { dataUrl } = await analyzeImage(url), p = P(id);
    p.custom = dataUrl; p.mode = 'custom';
    ui.popProj = id; projChanged(true);
  } catch (e) {} finally { URL.revokeObjectURL(url); }
}
const freeColor = () => { const used = projects.map(p => p.color); return swatches.find(c => !used.includes(c)) || swatches[5]; };
/* No app: escolhe a pasta e o Dayshift encontra nome e logo. No navegador: cria um projeto em branco. */
async function addProject() {
  const id = 'p-' + Date.now().toString(36);
  if (!T) {
    projects.push({ id, name: 'Novo projeto', color: freeColor(), logo: null, logoSrc: null, mode: 'mono', agent: ui.lastAgent || firstInstalled() });
    save(); renderSidebar(); projPop(id, true); return;
  }
  const dir = await T.dialog.open({ directory: true, multiple: false, title: 'Escolha a pasta do projeto' });
  if (!dir) return;
  const info = await T.core.invoke('detect_project', { path: dir });
  projects.push({ id, name: info.name, path: info.path, color: freeColor(), logo: info.logo, logoSrc: info.logoSrc, mode: info.logo ? 'auto' : 'mono', agent: ui.lastAgent || firstInstalled() });
  save(); renderSidebar(); projPop(id);
}

/* dayshift://open?path=…&task=…&here=1, do comando `dayshift` no terminal: abre o projeto da pasta
   (adicionando se for novo) e cria a tarefa, ou abre a paleta de tarefa nova. */
let agentsReady = false;
const openQueue = [];
async function takeOpenUrls() {
  if (!T) return;
  openQueue.push(...await T.core.invoke('take_open_urls').catch(() => []));
  if (!agentsReady) return;
  while (openQueue.length) await openFromUrl(openQueue.shift());
}
const trimSlash = x => x.replace(/\/+$/, '');
async function openFromUrl(raw) {
  let u; try { u = new URL(raw); } catch { return; }
  const path = trimSlash(u.searchParams.get('path') || ''), text = (u.searchParams.get('task') || '').trim(), here = u.searchParams.get('here') === '1';
  if (!path) return;
  if (sheet.open) sheet.close();
  if (pal.open) pal.close();
  let p = projects.filter(x => x.path && (path === trimSlash(x.path) || path.startsWith(trimSlash(x.path) + '/')))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!p) {
    try {
      const info = await T.core.invoke('detect_project', { path });
      p = { id: 'p-' + Date.now().toString(36), name: info.name, path: info.path, color: freeColor(), logo: info.logo, logoSrc: info.logoSrc, mode: info.logo ? 'auto' : 'mono', agent: ui.lastAgent || firstInstalled() };
      projects.push(p); ui.onboarded = true; save(); toast(`${p.name} adicionado aos projetos.`);
    } catch (e) { toast(String(e)); return; }
  }
  ui.filter = p.id; render();
  if (text && agentFor(p.id)) createTask(text, p.id, agentFor(p.id), permFor(p.id), here);
  else { openPalette('new'); if (here) { palState.inPlace = true; renderPalette(); } }
}
