/* Terminal comum da tarefa (⌃`), na pasta dela, embaixo do agente. Continua rodando quando fechado. */
function toggleShell(t) {
  if (!isReal(t) || !t.cwd || t.removed) { toast('O terminal abre na pasta de uma tarefa.'); return; }
  t.shellOpen = !t.shellOpen;
  const id = shId(t);
  if (t.shellOpen && !shells.has(id)) {
    shells.add(id);
    T.core.invoke('pty_spawn', { args: { id, cwd: t.cwd, agent: 'shell', prompt: null, resume: null, cols: 100, rows: 12 } })
      .catch(e => { shells.delete(id); toast(String(e)); });
  }
  renderMain();
  requestAnimationFrame(() => { const x = terms.get(t.shellOpen ? id : t.id); if (x) x.term.focus(); });
}

function permPop(t, place) {
  if (!isReal(t)) return;
  openPop('perm', `<div class="menu-label">Modo de permissão</div>${PERM_ORDER.map(m => `<button class="menu-item perm-item" data-act="set-perm" data-id="${t.id}" data-v="${m}" aria-checked="${(t.perm || '') === m}"><span class="pm-check">${(t.perm || '') === m ? icon('check', 14) : ''}</span><span class="pm-t"><b>${PERMS[m].name}</b><small>${esc(PERMS[m].desc)}</small></span></button>`).join('')}
    ${t.running ? '<p class="pm-note">Mudar reabre o agente na mesma conversa.</p>' : ''}`, 'x-mono menu perm-menu', place);
}
function setPerm(t, m) {
  if (!isReal(t) || (t.perm || '') === m) return;
  t.perm = m; P(t.project).perm = m; save();
  renderTitleBar();
  if (t.running && viewOf(t) === 'chat' && m) {
    chatControl(t, { subtype: 'set_permission_mode', mode: m }).then(() => { if (cur() === t) paintBar(t); })
      .catch(() => { t.restart = true; stopTask(t); });
    if (cur() === t) paintBar(t);
    return;
  }
  if (cur() === t && viewOf(t) === 'chat') paintBar(t);
  if (t.running) { t.restart = true; stopTask(t); toast(`Reabrindo o ${agentName(t.agent)} em “${PERMS[m].name}”, na mesma conversa.`); }
}

/* Pedidos de permissão do Claude Code respondidos aqui, com botões. Chegam pelo stream-json do chat. */
const permRules = sugg => (sugg || []).filter(s => s.type === 'addRules' && s.behavior === 'allow')
  .flatMap(s => (s.rules || []).map(r => r.toolName + (r.ruleContent ? `(${r.ruleContent})` : '')));
function askFor(t, d) {
  const name = d.tool_name || '', inp = d.tool_input || {}, ag = agentName(t.agent);
  let title, code = '', why = inp.description || '';
  if (name === 'Bash') { title = `${ag} quer rodar um comando`; code = inp.command || ''; }
  else if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(name)) {
    const f = inp.file_path || inp.notebook_path || '';
    title = `${ag} quer ${name === 'Write' ? 'escrever' : 'editar'} ${baseName(f)}`; code = home(f);
  } else if (name === 'WebFetch') { title = `${ag} quer abrir uma página`; code = inp.url || ''; why = firstLine(inp.prompt); }
  else if (name.startsWith('mcp__')) { const [, srv, tool] = name.split('__'); title = `${ag} quer usar ${tool} (${srv})`; code = JSON.stringify(inp, null, 1).slice(0, 600); }
  else { title = `${ag} quer usar ${name}`; code = JSON.stringify(inp, null, 1).slice(0, 600); }
  const sugg = d.permission_suggestions || [];
  return { type: 'permission', real: true, tool: name, title, command: code, why, sugg, rules: permRules(sugg),
    edits: sugg.some(s => s.type === 'setMode' && s.mode === 'acceptEdits') };
}
async function answerPermission(t, kind, msg = '') {
  const a = t.ask;
  if (!a || !a.real) return;
  t.ask = null;
  if (a.chat) {
    if (kind === 'always' && a.rules.length) { const p = P(t.project); p.allow = [...new Set([...(p.allow || []), ...a.rules])]; }
    const no = a.type === 'plan' ? 'O usuário quer continuar planejando antes de executar.' : a.type === 'questions' ? 'O usuário preferiu não responder agora. Siga com o seu melhor julgamento ou pergunte de outro jeito.' : 'O usuário negou pelo Dayshift. Pergunte como ele quer seguir.';
    const res = kind === 'deny' ? { behavior: 'deny', message: msg ? 'O usuário negou e disse o que fazer em vez disso: ' + msg : no }
      : { behavior: 'allow', updatedInput: a.chat.input, ...(kind === 'always' && a.sugg.length ? { updatedPermissions: a.sugg } : {}) };
    chatReply(t, a.chat.id, res).catch(e => toast(String(e)));
    setState(t, 'working', kind === 'deny' ? 'Negado, esperando o agente' : 'Continuando');
    save();
    if (cur() === t) { renderMain(); $('chat-input').focus(); }
    return;
  }
}
function permOpts(t, a) {
  const o = [{ v: 'once', h: 'Sim' }];
  if (a.rules.length) o.push({ v: 'always', h: `Sim, e não perguntar de novo para ${a.rules.map(r => `<code>${esc(r)}</code>`).join(', ')}` });
  else if (a.edits) o.push({ v: 'always', h: 'Sim, liberar todas as edições nesta sessão' });
  o.push({ v: 'deny', h: 'Não' });
  return o;
}
/* Edição esperando permissão: o que muda, no próprio cartão. */
function permDiff(t, a) {
  const inp = (a.chat && a.chat.input) || {}, f = inp.file_path || '';
  let d = null;
  if (a.tool === 'Edit' || a.tool === 'MultiEdit') d = editDiff(inp, null);
  else if (a.tool === 'Write') {
    const rows = String(inp.content || '').split('\n').map(l => ['add', l]);
    d = { meta: `<span class="add">+${rows.length}</span>`, html: diffRows(rows.slice(0, 400)) + (rows.length > 400 ? `<div class="tl-more">… mais ${rows.length - 400} linhas</div>` : '') };
  }
  return d && `<div class="x-file">${fileArg(t, f)}<span class="grow"></span><span class="tl-meta num">${d.meta}</span></div><div class="tl-box static">${d.html}</div>`;
}
function chatPermHTML(t) {
  const a = t.ask, opts = permOpts(t, a), sel = Math.min(a.sel || 0, opts.length - 1), diff = permDiff(t, a);
  return `<div class="ask x-perm" id="x-perm" tabindex="-1" role="alertdialog" aria-label="${esc(a.title)}"><div class="ask-h">${esc(a.title)}</div>
    ${diff || (a.command ? `<code>${esc(a.command)}</code>` : '')}${a.why ? `<p>${esc(a.why)}</p>` : ''}
    <div class="x-opts" role="listbox">${opts.map((o, i) => `<button class="x-opt" role="option" data-act="perm-pick" data-v="${o.v}" aria-selected="${i === sel}"><span class="x-n">${i + 1}</span><span>${o.h}</span></button>`).join('')}</div>
    <input class="x-reject" id="x-reject" placeholder="Diga ao ${esc(agentName(t.agent))} o que fazer em vez disso" aria-label="O que fazer em vez disso">
    <div class="x-hints">Esc para cancelar</div></div>`;
}
/* Teclas do cartão: 1, 2, 3 escolhem; ↑↓ e Enter; Enter no campo de motivo nega com o que você escreveu. */
function permKey(e) {
  const t = cur(), a = t && t.ask;
  if (!a || !a.real || !a.chat || a.type !== 'permission' || e.metaKey || e.ctrlKey || e.altKey) return false;
  if (e.target.id === 'x-reject') {
    if (e.key !== 'Enter') return false;
    e.preventDefault(); answerPermission(t, 'deny', e.target.value.trim()); return true;
  }
  if (!(e.target === document.body || e.target.id === 'chat-log' || e.target.closest('#x-perm'))) return false;
  if (e.key === 'Enter' && e.target.closest('.x-opt')) return false;
  const opts = permOpts(t, a), sel = Math.min(a.sel || 0, opts.length - 1);
  if (/^[1-9]$/.test(e.key) && +e.key <= opts.length) { e.preventDefault(); answerPermission(t, opts[+e.key - 1].v); return true; }
  if (e.key === 'Enter') { e.preventDefault(); answerPermission(t, opts[sel].v); return true; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    a.sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
    document.querySelectorAll('#x-perm .x-opt').forEach((b, i) => b.setAttribute('aria-selected', i === a.sel));
    return true;
  }
  return false;
}
function realAskHTML(t) {
  const a = t.ask, p = P(t.project);
  if (a.chat && a.type === 'permission') return chatPermHTML(t);
  const second = a.rules.length ? `<button class="btn" data-act="answer" data-v="sempre" title="${esc(a.rules.join(', '))}">Sempre permitir no ${esc(p.name)}</button>`
    : a.edits ? '<button class="btn" data-act="answer" data-v="sempre">Permitir edições nesta sessão</button>' : '';
  return `<div class="ask" role="alertdialog" aria-label="${esc(a.title)}"><div class="ask-h">${esc(a.title)}<span class="grow"></span>${a.chat ? '' : '<button class="ask-link" data-act="ask-term">Responder no terminal</button>'}</div>
    ${a.command ? `<code>${esc(a.command)}</code>` : ''}${a.why ? `<p>${esc(a.why)}</p>` : ''}
    <div class="ask-actions"><button class="btn" data-act="deny">Negar <kbd>esc</kbd></button>${second}<button class="btn primary" data-act="answer" data-v="uma vez" id="ask-ok">Permitir <kbd>↩</kbd></button></div></div>`;
}

/* Agentes parados há muito tempo em Pronto são pausados para liberar memória; a conversa volta igual. */
setInterval(() => {
  const mins = settings().pauseAfter;
  if (!T || !mins) return;
  for (const t of tasks) {
    if (!t.real || !t.running || t.state !== 'done' || t.ask || t.pausing) continue;
    if (Date.now() - (t.changedAt || 0) < mins * 60000 || (document.hasFocus() && cur() === t)) continue;
    t.pausing = true; stopTask(t);
  }
}, 60000);

async function createRealTask(text, project, agent, perm = '', inPlace = false, opts = {}) {
  const p = P(project);
  if (!p.path) { toast(`${p.name} ainda não tem pasta. Adicione o projeto pela pasta para criar tarefas nele.`); return; }
  const n = Math.max(1, Math.min(3, opts.versions || 1)), group = n > 1 ? 'g' + Date.now().toString(36) : null;
  if (n > 1) inPlace = false;
  const base = norm(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 4).join('-') || 'tarefa';
  P(project).agent = agent; P(project).perm = perm; ui.lastAgent = agent;
  const made = [];
  for (let v = 1; v <= n; v++) {
    const id = 't' + Date.now().toString(36) + (n > 1 ? v : '');
    const q = opts.queue ? { text, inPlace, slug: base + (n > 1 ? '-v' + v : '') } : null;
    const t = { id, title: n > 1 ? `${text} · v${v}` : text, project, agent, perm, real: true, state: q ? 'queued' : 'working', status: q ? 'Na fila' : inPlace ? 'Abrindo na pasta do projeto' : 'Criando worktree e branch', ...(q ? { queued: q } : {}), changedAt: Date.now(), mem: 0, ports: [], url: null, files: [], lines: [], ...(opts.model ? { model: opts.model } : {}), ...(group ? { group, ver: v } : {}) };
    tasks.push(t); made.push(t);
  }
  if (opts.queue) { save(); render(); toast(n > 1 ? 'Na fila: começam quando um agente terminar.' : 'Na fila: começa quando um agente terminar.'); pumpQueue(); return; }
  ui.filter = null; ui.sel = made[0].id; save(); render();
  for (const t of made) placeAndStart(t, p.path, base + (n > 1 ? '-v' + t.ver : ''), inPlace, text);
}
async function placeAndStart(t, root, slug, inPlace, text) {
  try {
    const place = await T.core.invoke('task_create', { root, slug, inPlace });
    Object.assign(t, { cwd: place.cwd, repo: place.repo, branch: place.branch || '', base: place.base, baseRef: place.baseRef });
    if (place.note) toast(place.note);
  } catch (e) {
    setState(t, 'done', inPlace ? 'Não abriu a pasta' : 'Não criou o worktree'); toast(String(e)); render(); return;
  }
  save();
  startTask(t, { prompt: text });
}
/* Fila entre tarefas: pedidos que esperam um agente terminar para começar, até QUEUE_PAR rodando juntos. */
const QUEUE_PAR = 2;
function pumpQueue() {
  let busy = tasks.filter(t => t.real && t.state === 'working' && !t.removed).length;
  const next = tasks.filter(t => t.state === 'queued' && !t.archived && !t.removed).sort((a, b) => a.changedAt - b.changedAt);
  for (const t of next) {
    if (busy >= (settings().parallel || QUEUE_PAR)) break;
    busy++; startQueued(t);
  }
}
function startQueued(t) {
  const q = t.queued, p = P(t.project);
  t.queued = null;
  if (!q || !p.path) { setState(t, 'done', 'Saiu da fila'); return; }
  setState(t, 'working', q.inPlace ? 'Abrindo na pasta do projeto' : 'Criando worktree e branch');
  placeAndStart(t, p.path, q.slug, q.inPlace, q.text);
}
async function removeWorktree(t) {
  if (t.running) { toast('Pare o agente antes de remover o worktree.'); return; }
  if (shells.has(shId(t))) { T.core.invoke('pty_kill', { id: shId(t) }).catch(() => {}); await new Promise(r => setTimeout(r, 300)); }
  try {
    toast(await T.core.invoke('task_remove', { repo: t.repo, cwd: t.cwd, branch: t.branch || null }));
    t.removed = true; t.archived = true; t.status = 'Worktree removido';
    T.core.invoke('pty_forget', { id: t.id }).catch(() => {});
    save(); render();
  } catch (e) { toast(String(e)); }
}

/* Alterações reais: git diff do worktree contra o commit de onde a tarefa saiu. */
const diffTimers = {};
function refreshDiffSoon(t) { clearTimeout(diffTimers[t.id]); diffTimers[t.id] = setTimeout(() => refreshDiff(t), 1200); }
async function refreshDiff(t) {
  if (!T || !t.base || !t.cwd || t.removed) return;
  try { t.files = (await T.core.invoke('task_diff', { cwd: t.cwd, base: t.base })).map(f => [f.path, f.add, f.del, f.new]); t.diffCache = {}; }
  catch (e) { return; }
  delete fileCache[t.cwd];
  save();
  if (cur() === t) { if (ui.tab === 'diff') renderCompanion(); else renderCompanionHead(); }
}
function parseUnified(text) {
  const rows = []; let o = 0, n = 0;
  for (const line of text.split('\n')) {
    const h = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/);
    if (h) { o = +h[1]; n = +h[2]; rows.push(['hd', line, '']); continue; }
    if (!o && !n) continue;
    if (line.startsWith('+')) rows.push(['add', n++, line.slice(1)]);
    else if (line.startsWith('-')) rows.push(['del', o++, line.slice(1)]);
    else if (line.startsWith(' ')) { rows.push(['ctx', n++, line.slice(1)]); o++; }
  }
  return rows;
}
async function loadFileDiff(t, path) {
  t.diffCache = t.diffCache || {};
  if (t.diffCache[path]) return;
  t.diffCache[path] = 'loading';
  try { t.diffCache[path] = parseUnified(await T.core.invoke('task_file_diff', { cwd: t.cwd, base: t.base, path })); }
  catch (e) { t.diffCache[path] = String(e); }
  if (cur() === t && ui.tab === 'diff') renderCompanion();
}
/* Juntar na main: commit único na branch de onde a tarefa saiu, nesta máquina, sem PR. */
const finishFor = pid => P(pid).finish === 'merge' ? 'merge' : 'pr';
async function mergeTask(t) {
  if (!t.repo || !t.branch || t.removed) return;
  closePop();
  if (t.running) {
    stopTask(t);
    for (let i = 0; i < 30 && t.running; i++) await new Promise(r => setTimeout(r, 100));
  }
  if (shells.has(shId(t))) { T.core.invoke('pty_kill', { id: shId(t) }).catch(() => {}); await new Promise(r => setTimeout(r, 300)); }
  t.pr = 'Juntando…'; renderCompanionHead();
  try {
    toast(await T.core.invoke('task_merge', { repo: t.repo, cwd: t.cwd, branch: t.branch, baseRef: t.baseRef || null, message: t.title }));
    Object.assign(t, { pr: 'Juntada na ' + (t.baseRef || 'main'), removed: true, archived: true, status: 'Juntada na ' + (t.baseRef || 'main') });
    T.core.invoke('pty_forget', { id: t.id }).catch(() => {});
    save(); render();
  } catch (e) { t.pr = null; renderCompanionHead(); toast(String(e)); }
}
async function openPR(t) {
  t.pr = 'Enviando a branch…'; renderCompanionHead();
  try {
    const url = await T.core.invoke('task_pr', { cwd: t.cwd, branch: t.branch, baseRef: t.baseRef || null });
    t.prUrl = url; t.pr = 'PR aberto'; t.url = url; ui.tab = 'browser'; save(); renderCompanion();
  } catch (e) { t.pr = null; renderCompanionHead(); toast(String(e)); }
}

/* Navegador embutido: uma webview nativa posicionada sobre a área da página. */
let browserShown = false, browserKey = '', browserSource = null, browserIdle = 0;
function syncBrowser() {
  if (!T) return;
  const t = cur(), v = $('b-view');
  const want = isReal(t) && ui.companion && ui.tab === 'browser' && t.url && v && !pal.open && pop.hidden && !$('sheet').open;
  if (!want) {
    if (browserShown) {
      browserShown = false; T.core.invoke('browser_hide').catch(() => {});
      // Escondido por 3 min: fecha de vez para liberar memória; reabre na próxima página.
      clearTimeout(browserIdle);
      browserIdle = setTimeout(() => { if (!browserShown) { browserKey = ''; T.core.invoke('browser_close').catch(() => {}); } }, 180000);
    }
    return;
  }
  clearTimeout(browserIdle);
  const r = v.getBoundingClientRect(), b = { x: r.left, y: r.top, w: r.width, h: r.height };
  const key = t.id + '|' + t.url;
  browserShown = true;
  if (key !== browserKey) {
    browserKey = key;
    T.core.invoke('browser_open', { url: t.url, ...b }).catch(e => toast(String(e)));
  } else T.core.invoke('browser_bounds', b).catch(() => {});
}
function realBrowserHTML(t) {
  const src = browserSource && browserSource.name ? `<span class="b-chip" title="Cookies do ${esc(browserSource.name)} importados na primeira visita a cada site"><i></i>Sessão do ${esc(browserSource.name)}</span>` : '';
  const bar = `<div class="b-bar"><button class="ib" data-act="b-go" data-v="back" aria-label="Voltar" ${t.url ? '' : 'disabled'}>${icon('back')}</button><button class="ib" data-act="b-go" data-v="forward" aria-label="Avançar" ${t.url ? '' : 'disabled'}>${icon('fwd')}</button><button class="ib" data-act="b-go" data-v="reload" aria-label="Recarregar" ${t.url ? '' : 'disabled'}>${icon('reload')}</button>
    <label class="b-addr">${icon('globe', 14)}<input class="url" id="b-url" value="${esc(t.url || '')}" placeholder="Digite um endereço ou localhost:3000" spellcheck="false" autocomplete="off" aria-label="Endereço">${src}</label></div>`;
  if (t.url) return bar + '<div class="b-view" id="b-view"></div>';
  const btns = t.ports.map(([port]) => `<button class="btn" data-act="port" data-p="${port}">Abrir :${port}</button>`).join('');
  return bar + `<div class="b-view" id="b-view-empty"><div class="empty"><span class="glyph">${icon('globe', 22)}</span><b>Nenhuma página aberta</b><p>${t.ports.length ? 'Estas portas foram abertas pelo agente desta tarefa.' : 'Digite um endereço acima. Quando o agente subir um servidor, a porta aparece aqui.'}</p><div class="row">${btns}</div></div></div>`;
}

function realDiffHTML(t) {
  if (!t.files.length) return `<div class="empty"><span class="glyph">${icon('branch', 22)}</span><b>Nenhuma alteração ainda</b><p>${t.base ? 'Os arquivos que o agente mudar neste worktree aparecem aqui.' : 'Este projeto não está num repositório git, então não há o que comparar.'}</p></div>`;
  const i = Math.min(ui.file, t.files.length - 1), path = t.files[i][0];
  const files = t.files.map(([f, a, d, isNew], j) => `<button class="d-file" data-act="file" data-i="${j}" aria-current="${j === i}"><span>${esc(f)}${isNew ? ' <small>novo</small>' : ''}</span><span class="add num">+${a}</span><span class="del num">−${d}</span></button>`).join('');
  const c = (t.diffCache || {})[path];
  if (!c) loadFileDiff(t, path);
  const hunk = !c || c === 'loading' ? '<div class="empty"><p>Carregando…</p></div>'
    : typeof c === 'string' ? `<div class="empty"><p>${esc(c)}</p></div>`
    : c.map(([k, n, s]) => k === 'hd' ? `<div class="d-line hd">${esc(n)}</div>` : `<div class="d-line ${k}"><span class="n num">${n}</span><span class="s">${k === 'add' ? '+' : k === 'del' ? '−' : ''}</span><span>${esc(s)}</span></div>`).join('');
  return `<div class="d-files">${files}</div><div class="d-hunk"><div class="d-open"><button class="btn plain" data-act="open-file" data-f="${esc(path)}">Abrir ${esc(baseName(path))}</button></div>${hunk}</div>`;
}

/* Memória e portas de cada agente, a cada 5 s, só enquanto houver algum rodando. */
setInterval(async () => {
  if (!T || (!tasks.some(t => t.running) && !shells.size)) return;
  let stats;
  try { stats = await T.core.invoke('pty_stats'); } catch (e) { return; }
  for (const t of tasks) if (t.real) {
    const a = stats[t.id], b = stats[shId(t)];
    t.mem = (a ? a.mem : 0) + (b ? b.mem : 0);
    t.ports = [...new Set([...(a ? a.ports : []), ...(b ? b.ports : [])])].sort((x, y) => x - y).map(p => [p, '']);
  }
  renderSideFoot(); renderStatus();
}, 5000);
setInterval(() => { if (tasks.some(t => t.real)) renderSidebar(); }, 60000);

/* Atualizações: confere ao abrir; quem decide instalar é você. */
let update = null;
async function checkUpdate(manual) {
  if (!T || !T.updater) return;
  try { update = await T.updater.check(); }
  catch (e) { update = null; if (manual) toast('Não deu para procurar atualizações agora.'); return; }
  if (update) renderSideFoot();
  if (manual) toast(update ? `A versão ${update.version} está pronta. Use Atualizar, na barra lateral.` : 'Você já está na versão mais recente.');
}
async function installUpdate() {
  if (!update) return;
  toast('Baixando a versão ' + update.version + '…');
  try { await update.downloadAndInstall(); await T.process.relaunch(); } catch (e) { toast('Não atualizou: ' + e); }
}

if (T) {
  T.event.listen('agent-hook', e => onHook(e.payload));
  T.event.listen('chat', ({ payload: { id, line } }) => {
    const t = tasks.find(x => x.id === id);
    let o; try { o = JSON.parse(line); } catch (e) { return; }
    if (t) ingest(t, o, false);
  });
  T.event.listen('pty-exit', ({ payload: { id, code } }) => {
    if (id.endsWith('~sh')) {
      shells.delete(id);
      const t = tasks.find(x => shId(x) === id);
      if (t && t.shellOpen) { t.shellOpen = false; unmountTerm(id); }
      if (t && cur() === t) renderMain();
      return;
    }
    const t = tasks.find(x => x.id === id); if (!t) return;
    t.running = false; t.ask = null;
    const ch = chats.get(id);
    if (ch) { ch.busy = false; ch.live = null; ch.stopping = false; if (code && !t.pausing && !t.restart) ch.items.push({ k: 'note', err: true, text: `O agente saiu com erro (${code}).` }); }
    if (t.restart) { t.restart = false; resumeTask(t); return; }
    const x = terms.get(id);
    if (t.pausing) {
      t.pausing = false; t.paused = true; t.status = 'Pausada para liberar memória';
      if (x) x.term.write('\r\n\x1b[2m[pausado para liberar memória · Enter retoma]\x1b[0m\r\n');
      save(); renderSidebar();
    } else {
      if (x) x.term.write('\r\n\x1b[2m[agente encerrado]\x1b[0m\r\n');
      setState(t, 'done', code ? `Agente saiu com erro (${code})` : 'Agente encerrado');
    }
    if (cur() === t) renderMain();
    refreshDiff(t);
  });
  T.event.listen('browser-nav', ({ payload: { url } }) => {
    const t = cur(); if (!isReal(t) || !browserShown) return;
    t.url = url.replace(/^https?:\/\//, '').replace(/\/$/, ''); browserKey = t.id + '|' + t.url; save();
    const input = $('b-url'); if (input && document.activeElement !== input) input.value = t.url;
  });
  T.event.listen('browser-error', ({ payload }) => toast('Cookies: ' + payload));
  T.core.invoke('browser_source').then(s => { browserSource = s; }).catch(() => {});
  setTimeout(checkUpdate, 4000);
}
