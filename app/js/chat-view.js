/* Desenho */
let chatRaf = 0, liveRaf = 0;
function drawChatSoon(t) {
  if (cur() !== t || chatRaf) return;
  chatRaf = requestAnimationFrame(() => { chatRaf = 0; const x = cur(); if (x && viewOf(x) === 'chat') renderChat(x); });
}
function drawLiveSoon(t) {
  if (cur() !== t || liveRaf) return;
  liveRaf = requestAnimationFrame(() => { liveRaf = 0; const x = cur(); if (x && viewOf(x) === 'chat') paintLive(x); });
}
const COPY_BTN = '<button class="c-copy" data-act="c-copy" title="Copiar o código">Copiar</button>';
const md = text => EDS ? EDS.renderMarkdown(text).replace(/<pre(\s[^>]*)?>/g, m => m + COPY_BTN) : `<p class="pre">${esc(text)}</p>`;
const nearEnd = el => el.scrollHeight - el.scrollTop - el.clientHeight < 90;
function renderChat(t, toEnd) {
  const c = chatOf(t), log = $('chat-log');
  if (!c.loading && !t.running) loadHistory(t).then(() => drawChatSoon(t));
  if (!EDS) needEditor().then(() => drawChatSoon(t)).catch(() => {});
  const stick = toEnd || log.dataset.task !== t.id || nearEnd(log);
  log.dataset.task = t.id;
  if (t.state === 'queued') { $('chat').classList.add('empty'); $('cc-sugg').innerHTML = ''; log.dataset.task = t.id; log.innerHTML = queuedHTML(t); paintComposer(t); return; }
  const empty = !c.items.length && !c.busy && !(t.ask && t.ask.chat);
  $('chat').classList.toggle('empty', empty);
  $('cc-sugg').innerHTML = empty ? suggHTML(t) : '';
  log.innerHTML = chatHeadHTML(t) + awayHTML(t, c) + (t.focus ? focusHTML(t, c) : itemsHTML(t, c) + quickHTML(t, c) + ctxWarnHTML(t, c)) + '<div id="chat-live"></div>' + (t.ask && t.ask.chat ? chatAskHTML(t) : '');
  paintLive(t);
  paintComposer(t);
  if (stick) log.scrollTop = log.scrollHeight;
  $('c-down').hidden = nearEnd(log);
}
function paintLive(t) {
  const el = $('chat-live'), log = $('chat-log');
  if (!el) return;
  const c = chatOf(t), stick = nearEnd(log), l = c.live;
  let h = '';
  if (l && l.k === 'text' && l.text) h = `<div class="tl"><div class="msg-ai md-prev">${md(l.text)}</div></div>`;
  else if (l && l.k === 'tool' && !t.focus) h = toolHTML(t, c, l);
  const last = c.items[c.items.length - 1];
  const toolRunning = last && last.k === 'tool' && !last.res;
  if (c.compacting && t.running && !h) h = `<div class="c-spin">${agentMark('claude', 14)}<i>Compactando conversa…</i></div>`;
  else if (c.busy && t.running && !h && !toolRunning && !t.ask) {
    h = `<div class="c-spin">${agentMark('claude', 14)}<i>${c.stopping ? 'Parando' : 'Pensando'}…</i></div>`;
  }
  el.innerHTML = h;
  if (stick) log.scrollTop = log.scrollHeight;
}
/* Ferramentas e pensamento seguidos viram um bloco só, recolhido quando terminam ("Leu 3 arquivos · rodou 1 comando"). */
const isWork = it => it.k === 'tool' || it.k === 'think';
/* Conversas longas: só as últimas CHAT_WIN mensagens vão para a tela; "Mostrar anteriores" traz mais. */
const CHAT_WIN = 120;
function chatStart(c) {
  const items = c.items;
  let s = Math.max(0, items.length - (c.shown || CHAT_WIN));
  // Não corta um bloco de passos ao meio: começa no início dele.
  while (s > 0 && isWork(items[s]) && isWork(items[s - 1])) s--;
  return s;
}
function queuedHTML(t) {
  const q = t.queued || {}, ahead = tasks.filter(x => x.state === 'queued' && !x.archived && x.changedAt < t.changedAt).length;
  return `<div class="q-card"><div class="q-h">Na fila${ahead ? ` · ${ahead} antes desta` : ''}</div><p>${esc(q.text || t.title)}</p><p class="q-sub">Começa sozinha quando um agente terminar (até ${settings().parallel || QUEUE_PAR} trabalhando juntos), ${q.inPlace ? 'direto na pasta' : 'numa branch nova'}.</p><div class="qa"><button class="qa-b pri" data-act="q-now">Começar agora</button><button class="qa-b" data-act="q-cancel">Tirar da fila</button></div></div>`;
}
/* Resumo ao voltar: o que a tarefa fez enquanto você olhava outra coisa (outra tarefa ou outro app). */
const AWAY_MIN = 20e3;
function leaveChat(t) { const c = chats.get(t.id); if (c && c.seen == null) { c.seen = c.items.length; c.leftAt = Date.now(); } }
function backToChat(t) {
  const c = chats.get(t.id);
  if (!c || c.seen == null) return;
  // Uma olhada rápida em outra tarefa não conta: só depois de AWAY_MIN fora e com algo novo do agente.
  if (Date.now() - c.leftAt > AWAY_MIN && c.items.length > c.seen && c.items.slice(c.seen).some(x => x.k !== 'user')) c.away = { from: c.seen };
  c.seen = null;
}
window.addEventListener('blur', () => { const t = cur(); if (t) leaveChat(t); });
window.addEventListener('focus', () => { const t = cur(); if (!t) return; backToChat(t); if (chats.get(t.id) && chats.get(t.id).away && viewOf(t) === 'chat') renderChat(t); });
function awayHTML(t, c) {
  const a = c.away; if (!a) return '';
  const list = c.items.slice(a.from), work = list.filter(isWork), last = [...list].reverse().find(x => x.k === 'text');
  const add = (t.files || []).reduce((n, f) => n + f[1], 0), del = (t.files || []).reduce((n, f) => n + f[2], 0);
  const wait = t.ask ? (t.ask.type === 'plan' ? 'Espera você aprovar o plano.' : t.ask.type === 'questions' ? 'Espera suas respostas.' : 'Espera sua permissão.')
    : c.busy || t.state === 'working' ? 'Ainda trabalhando.' : last && /\?\s*$/.test(last.text.trim()) ? 'Fez uma pergunta e espera sua resposta.' : 'Terminou.';
  const files = (t.files || []).length ? `<span class="num">${t.files.length} ${t.files.length === 1 ? 'arquivo alterado' : 'arquivos alterados'} <span class="add">+${add}</span> <span class="del">−${del}</span></span>` : '';
  return `<div class="away"><div class="away-t"><b>Enquanto você estava fora</b><button class="cp-ib" data-act="away-x" title="Fechar resumo" aria-label="Fechar resumo">${icon('close', 13)}</button></div>
    <p>${work.length ? esc(workSummary(work)) + '. ' : ''}${files}</p><p class="away-w">${esc(wait)}</p><div class="qa"><button class="qa-b" data-act="away-go">Ver desde onde parei</button></div></div>`;
}
function moreHTML(t, c, s) {
  if (!s && !c.histMore) return '';
  return `<div class="c-more"><button class="qa-b" data-act="c-more">${s ? `Mostrar ${Math.min(s, CHAT_WIN)} anteriores` : 'Carregar o início da conversa'}</button></div>`;
}
function showMore(t) {
  const c = chatOf(t), log = $('chat-log'), h = log.scrollHeight;
  const keep = () => { log.scrollTop += log.scrollHeight - h; };
  if (chatStart(c) > 0) { c.shown = (c.shown || CHAT_WIN) + CHAT_WIN; renderChat(t); keep(); return; }
  if (c.histMore) { c.loading = null; c.full = true; c.shown = Infinity; loadHistory(t).then(() => { renderChat(t); keep(); }); }
}
function itemsHTML(t, c) {
  const out = [], items = c.items, s = chatStart(c);
  out.push(moreHTML(t, c, s));
  let mark = c.away ? Math.max(c.away.from, s) : -1;
  for (let i = s; i < items.length;) {
    const from = i;
    if (isWork(items[i])) while (i < items.length && isWork(items[i])) i++; else i++;
    if (mark >= 0 && i > mark) { out.push('<div class="chat-note div" id="c-new">Desde a última vez</div>'); mark = -1; }
    out.push(isWork(items[from]) ? workHTML(t, c, from, i) : itemHTML(t, c, items[from], from));
  }
  return out.join('');
}
function workSummary(list) {
  const n = { think: 0, read: 0, search: 0, bash: 0, web: 0, agent: 0, other: 0 }, files = new Set();
  for (const it of list) {
    const nm = it.name || '';
    if (it.k === 'think') n.think++;
    else if (nm === 'Read') n.read++;
    else if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(nm)) files.add((it.input || {}).file_path || (it.input || {}).notebook_path || it.id);
    else if (nm === 'Bash') n.bash++;
    else if (nm === 'Grep' || nm === 'Glob') n.search++;
    else if (/^Web/.test(nm)) n.web++;
    else if (nm === 'Task' || nm === 'Agent') n.agent++;
    else n.other++;
  }
  const pl = (k, one, many) => !k ? '' : k === 1 ? one : many.replace('#', k);
  const s = [n.think && 'pensou', pl(n.read, 'leu 1 arquivo', 'leu # arquivos'), pl(n.search, 'fez 1 busca', 'fez # buscas'),
    pl(files.size, 'editou 1 arquivo', 'editou # arquivos'), pl(n.bash, 'rodou 1 comando', 'rodou # comandos'),
    pl(n.web, 'consultou a web', 'consultou a web # vezes'), pl(n.agent, 'chamou 1 subagente', 'chamou # subagentes'),
    pl(n.other, 'usou 1 ferramenta', 'usou # ferramentas')].filter(Boolean).join(' · ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function workHTML(t, c, from, to) {
  const list = c.items.slice(from, to), tools = list.filter(x => x.k === 'tool');
  if (!tools.length && list.length === 1) return itemHTML(t, c, list[0], from);
  const key = 'w' + from, live = to === c.items.length && c.busy && t.running;
  const open = c.open.has(key) ? c.open.get(key) : live;
  const st = tools.some(x => !x.res) ? 'run' : tools.some(x => x.res && x.res.err) ? 'err' : 'ok';
  // Fechado, o corpo só é montado quando você abre (o toggle preenche).
  const body = open ? workBodyHTML(t, c, from, to) : '';
  return `<details class="tl work st-${st}" data-tid="${key}" data-from="${from}" data-to="${to}"${open ? ' open' : ''}><summary>${esc(workSummary(list))}${CHEV}</summary><div class="work-body">${body}</div></details>`;
}
function workBodyHTML(t, c, from, to) {
  return c.items.slice(from, to).map((it, k) => itemHTML(t, c, it, from + k)).join('');
}
const CHEV = '<svg class="th-chev" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5l5 5-5 5"/></svg>';
/* Embaixo da última resposta: responder sim quando ela pergunta, continuar, refazer e copiar. */
function quickHTML(t, c) {
  const n = c.items.length, it = c.items[n - 1];
  if (!it || it.k !== 'text' || c.busy || t.ask || !t.cwd || t.removed) return '';
  const u = c.items.map(x => x.k).lastIndexOf('user');
  const asks = /\?\s*$/.test(it.text.trim());
  return `<div class="qa">${asks ? '<button class="qa-b pri" data-act="qa-say" data-v="Sim, pode seguir.">Sim, pode seguir</button>' : ''}<button class="qa-b" data-act="qa-say" data-v="Continue.">Continuar</button>${u >= 0 && c.items[u].uuid ? `<button class="qa-b" data-act="qa-redo" data-i="${u}">Refazer</button>` : ''}<button class="qa-b" data-act="copy-item" data-i="${n - 1}">Copiar</button></div>`;
}
/* Pedidos prontos na conversa vazia: os de sempre e as suas receitas. */
const STARTERS = [
  { name: 'Explicar o projeto', text: 'Explique como este projeto está organizado e como as partes principais se conectam.' },
  { name: 'Rodar os testes', text: 'Rode os testes do projeto e corrija o que falhar.' }
];
function suggList() {
  const seen = new Set();
  return [STARTERS[0], ...recipes(), STARTERS[1]].filter(x => x && !seen.has(x.name) && seen.add(x.name)).slice(0, 6);
}
const suggHTML = t => t.cwd && !t.removed ? suggList().map((x, i) => `<button class="sg" data-act="sg-pick" data-i="${i}" title="${esc(x.text)}">${esc(x.name)}</button>`).join('') : '';
function pickSugg(t, i) {
  const x = suggList()[i], inp = $('chat-input');
  if (!x) return;
  if (x.perm && (t.perm || '') !== x.perm) setPerm(t, x.perm);
  inp.value = x.text; chatOf(t).draft = x.text; growInput(); inp.focus();
  // Termina em ":" ou espaço: falta você completar. Senão, já vai.
  if (/[:\s]$/.test(x.text)) { inp.setSelectionRange(x.text.length, x.text.length); paintComposer(t); }
  else sendChat(t);
}
function itemHTML(t, c, it, i) {
  if (it.k === 'user') return `<div class="m-user">${it.imgs && it.imgs.length ? `<div class="m-imgs">${it.imgs.map(u => `<img src="${u}" alt="Imagem anexada">`).join('')}</div>` : ''}<div>${esc(it.text || '')}</div>${it.text ? `<button class="m-cp" data-act="copy-item" data-i="${i}" title="Copiar mensagem" aria-label="Copiar mensagem"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="9.5" height="9.5" rx="2"/><path d="M13 7V5.5A2 2 0 0 0 11 3.5H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7"/></svg></button>` : ''}${it.uuid && t.cwd && !t.removed ? `<button class="m-rw" data-act="rw-pop" data-i="${i}" title="Voltar para antes desta mensagem" aria-label="Voltar para antes desta mensagem"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 9.5a6 6 0 1 1 1.6 4.6"/><path d="M4 5v4.5h4.5"/></svg></button>` : ''}</div>`;
  if (it.k === 'text') return `<div class="tl txt"><div class="msg-ai md-prev">${it.html || (EDS ? (it.html = md(it.text)) : md(it.text))}</div><button class="m-cp" data-act="copy-item" data-i="${i}" title="Copiar resposta" aria-label="Copiar resposta"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="9.5" height="9.5" rx="2"/><path d="M13 7V5.5A2 2 0 0 0 11 3.5H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7"/></svg></button></div>`;
  if (it.k === 'tool') return toolHTML(t, c, it);
  if (it.k === 'think') return `<details class="tl think" data-tid="th${i}"${c.open.get('th' + i) ? ' open' : ''}><summary>Pensamento${CHEV}</summary><div class="msg-ai md-prev th-body">${it.html || (EDS ? (it.html = md(it.text)) : md(it.text))}</div></details>`;
  if (it.k === 'skills') return skillsHTML(t, c);
  if (it.k === 'limit') return t.limitResume ? `<div class="lim">${icon('bell', 16)}<span><b>O limite do plano foi atingido</b><small>Continua sozinho ${esc(resetWhen(it.at).replace(/^volta /, ''))}, quando a sessão de 5 h liberar.</small></span><span class="grow"></span><button class="btn" data-act="lim-cancel">Não continuar</button><button class="btn primary" data-act="lim-now">Continuar agora</button></div>` : '<div class="chat-note">Limite do plano atingido</div>';
  return `<div class="chat-note${it.err ? ' err' : ''}${it.stderr ? ' mono' : ''}${it.div ? ' div' : ''}">${esc(it.text)}</div>`;
}
function todoHTML(todos) {
  return `<div class="todo">${(todos || []).map(x => `<div class="td ${esc(x.status || '')}"><span class="td-box">${x.status === 'completed' ? icon('check', 10) : x.status === 'in_progress' ? '<i class="spin"></i>' : ''}</span>${esc(x.status === 'in_progress' && x.activeForm || x.content || '')}</div>`).join('')}</div>`;
}
const pre = s => `<pre>${esc(clip(String(s || '')))}</pre>`;
const ioBox = (id, full, rows) => {
  rows = rows.filter(Boolean);
  return rows.length ? `<div class="tl-box${full ? ' full' : ''}" data-act="tl-full" data-tid="${esc(id || '')}" title="Clique para ${full ? 'recolher' : 'ver tudo'}">${rows.map(([l, h, cls]) => `<div class="io"><span class="io-l">${l}</span><div class="io-c${cls ? ' ' + cls : ''}">${h}</div></div>`).join('')}</div>` : '';
};
function toolHTML(t, c, it) {
  const inp = it.input || {}, r = it.res, n = it.name || '', id = it.id || '', full = !!(id && c.open.get(id));
  const state = !r ? 'run' : r.err ? 'err' : 'ok';
  const OUT = r && r.text ? ['OUT', pre(r.text), r.err ? 'err' : ''] : null;
  const ERR = r && r.err && r.text ? ['ERRO', pre(r.text), 'err'] : null;
  let name = n, arg = '', plain = false, meta = '', body = '';
  if (n === 'Bash') { arg = esc(inp.description || firstLine(inp.command)); plain = !!inp.description; body = ioBox(id, full, [['IN', pre(inp.command)], OUT]); }
  else if (n === 'Read') { arg = fileArg(t, inp.file_path); const nl = r && r.data && r.data.file && r.data.file.numLines; if (nl) meta = `${nl} linhas`; body = ioBox(id, full, [ERR]); }
  else if (n === 'Edit' || n === 'MultiEdit' || n === 'Write') {
    arg = fileArg(t, inp.file_path);
    if (n === 'Write') {
      const lines = String(inp.content || '').split('\n');
      meta = `<span class="add">+${lines.length}</span>`;
      body = `<div class="tl-box static">${diffRows(lines.slice(0, 120).map(l => ['add', l]))}${lines.length > 120 ? `<div class="tl-more">… mais ${lines.length - 120} linhas</div>` : ''}</div>`;
    } else { const d = editDiff(inp, r); meta = d.meta; body = `<div class="tl-box static">${d.html}</div>`; }
    body += ioBox(id, full, [ERR]);
  }
  else if (n === 'Grep' || n === 'Glob') { arg = esc(inp.pattern || '') + (inp.path ? ' · ' + esc(home(inp.path)) : ''); body = ioBox(id, full, [OUT]); }
  else if (n === 'WebSearch') { arg = esc(inp.query || ''); plain = true; body = ioBox(id, full, [OUT]); }
  else if (n === 'WebFetch') { arg = esc(inp.url || ''); body = ioBox(id, full, [inp.prompt ? ['IN', pre(inp.prompt)] : null, OUT]); }
  else if (n === 'TodoWrite') { name = 'Tarefas'; body = todoHTML(inp.todos); return `<div class="tl st-ok"><div class="tl-sum"><b>${name}</b></div>${body}</div>`; }
  else if (n === 'Task' || n === 'Agent') { name = 'Agent'; arg = esc((inp.subagent_type ? inp.subagent_type + ' · ' : '') + (inp.description || '')); plain = true; body = subStepsHTML(it) + ioBox(id, full, [['IN', pre(inp.prompt)], OUT]); }
  else if (n === 'SubagentHandback') { name = 'Agent respondeu'; body = `<div class="tl-md msg-ai md-prev">${md(String(inp.message || ''))}</div>`; }
  else if (n === 'ExitPlanMode') { name = 'Plano'; body = `<div class="tl-md msg-ai md-prev">${md(String(inp.plan || ''))}</div>`; }
  else if (n === 'AskUserQuestion') { name = 'Pergunta'; arg = esc(((inp.questions || [])[0] || {}).question || ''); plain = true; body = r && r.text ? `<div class="tl-md">${esc(r.text.replace(/^Your questions have been answered: /, '').replace(/\. You can now continue.*$/s, ''))}</div>` : ''; }
  else if (n === 'Skill') { arg = '/' + esc(inp.skill || inp.command || '') + (inp.args ? ' ' + esc(inp.args) : ''); body = ioBox(id, full, [ERR]); }
  else if (n === 'ToolSearch') { name = 'Ferramentas'; arg = esc(String(inp.query || '').replace(/^select:/, '').replace(/mcp__[^,]*?__/g, '').split(',').join(', ')); body = ioBox(id, full, [ERR]); }
  else if (n.startsWith('mcp__')) {
    const [, srv, tool] = n.split('__');
    name = srv === 'claude-in-chrome' ? 'Chrome' : srv.replace(/^claude_ai_/, '').replace(/_/g, ' ');
    arg = esc(tool + (inp.action ? ' · ' + inp.action : inp.url ? ' · ' + inp.url : ''));
    body = ioBox(id, full, [Object.keys(inp).length ? ['IN', pre(JSON.stringify(inp, null, 1))] : null, OUT]);
  }
  else body = ioBox(id, full, [Object.keys(inp).length ? ['IN', pre(JSON.stringify(inp, null, 1))] : null, OUT]);
  return `<div class="tl tool st-${state}"><div class="tl-sum"><b>${esc(name)}</b>${arg ? `<span class="tl-arg${plain ? ' plain' : ''}">${arg}</span>` : '<span class="grow"></span>'}${meta ? `<span class="tl-meta num">${meta}</span>` : ''}</div>${body}</div>`;
}
function fileArg(t, f) {
  f = String(f || '');
  const rel = t.cwd && f.startsWith(t.cwd + '/') ? f.slice(t.cwd.length + 1) : null;
  return rel ? `<a class="flink" href="#" data-act="open-file" data-f="${esc(rel)}" title="Abrir no editor">${esc(rel)}</a>` : esc(home(f));
}
const diffRows = rows => `<div class="tl-diff">${rows.map(([k, l]) => `<div class="dl dl-${k}">${k === 'hd' ? '' : esc(l) || ' '}</div>`).join('')}</div>`;
function editDiff(inp, r) {
  const d = r && r.data, rows = [];
  if (d && Array.isArray(d.structuredPatch) && d.structuredPatch.length) {
    for (const h of d.structuredPatch) {
      if (rows.length) rows.push(['hd', '']);
      for (const l of h.lines || []) rows.push([l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : 'ctx', l.slice(1)]);
    }
  } else {
    for (const e of inp.edits || [{ old_string: inp.old_string, new_string: inp.new_string }]) {
      if (rows.length) rows.push(['hd', '']);
      for (const l of String(e.old_string || '').split('\n')) rows.push(['del', l]);
      for (const l of String(e.new_string || '').split('\n')) rows.push(['add', l]);
    }
  }
  const add = rows.filter(x => x[0] === 'add').length, del = rows.filter(x => x[0] === 'del').length;
  return { n: rows.length, meta: `<span class="add">+${add}</span> <span class="del">−${del}</span>`,
    html: diffRows(rows.slice(0, 400)) + (rows.length > 400 ? `<div class="tl-more">… mais ${rows.length - 400} linhas</div>` : '') };
}
function modelName(id) {
  if (!id) return '';
  const m = ((ccMeta || {}).models || []).find(x => x.value === id || x.resolvedModel === id);
  if (m) return m.value === 'default' ? (m.description || '').split(' · ')[0] || 'Padrão' : m.displayName;
  const g = String(id).match(/^claude-([a-z]+)-(\d+)(?:-(\d))?/);
  return g ? g[1][0].toUpperCase() + g[1].slice(1) + ' ' + g[2] + (g[3] ? '.' + g[3] : '') : id === 'default' ? 'Padrão' : id;
}
function chatHeadHTML(t) {
  return versionsHTML(t) + chatHeadBase(t);
}
function chatHeadBase(t) {
  const c = chatOf(t), i = c.info || {}, m = ccMeta || {};
  if (c.items.length) return '';
  const ver = i.version || m.version, plan = m.account && m.account.subscriptionType;
  const line = [modelName(i.model || t.model || 'default'), plan, ver && 'v' + ver].filter(Boolean).map(esc).join(' · ');
  return `<div class="cc-empty"><div class="cc-mark">${agentMark('claude', 24)}Claude Code</div>${line ? `<p>${line}</p>` : ''}<p class="mono">${esc(home(t.cwd || ''))}</p></div>`;
}
const cmdDesc = x => { let d = String(x.description || ''); if (x.descriptionEnding) d = d.replace(x.descriptionEnding, ''); return d.trim(); };
const cmdSrc = x => String(x.descriptionEnding || '').replace(/[()]/g, '').trim();
/* Uma linha de comando ou skill: ícone, nome, descrição e de onde vem. */
const cmdGroup = x => x.recipe ? 'Pedidos' : x.name.includes(':') ? x.name.split(':')[0] : x.local || x.builtin ? 'Claude Code' : /claude\.ai/.test(x.descriptionEnding || '') ? 'claude.ai' : 'Suas';
const GROUP_LABEL = { Pedidos: 'Pedidos salvos', 'Claude Code': 'Do Claude Code', Suas: 'Suas skills e comandos', 'claude.ai': 'Sincronizadas do claude.ai' };
const groupLabel = g => GROUP_LABEL[g] || 'Plugin ' + g;
const groupRank = g => g === 'Pedidos' ? -1 : g === 'Suas' ? 0 : g === 'claude.ai' ? 1 : g === 'Claude Code' ? 3 : 2;
function hueOf(str) { let h = 0; for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }
function cmdTile(x) {
  const g = cmdGroup(x);
  if (g === 'Claude Code') return `<span class="ac-tile cc">${agentMark('claude', 14, true)}</span>`;
  if (x.name.includes(':')) return `<span class="ac-tile pl" style="background:hsl(${hueOf(g)} 55% 48%)">${esc(g[0].toUpperCase())}</span>`;
  return '<span class="ac-tile"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8v2.4M8 11.8v2.4M1.8 8h2.4M11.8 8h2.4M3.6 3.6l1.7 1.7M10.7 10.7l1.7 1.7M3.6 12.4l1.7-1.7M10.7 5.3l1.7-1.7"/></svg></span>';
}
function cmdRow(x, attrs, sel, badge) {
  const [pfx, nm] = x.name.includes(':') ? [x.name.split(':')[0] + ':', x.name.split(':').slice(1).join(':')] : ['', x.name];
  return `<button class="ac-row" ${attrs} aria-selected="${!!sel}">${cmdTile(x)}<span class="ac-main"><span class="ac-name"><span class="sl">/</span>${pfx ? `<span class="pfx">${esc(pfx)}</span>` : ''}${esc(nm)}${x.argumentHint ? `<span class="hint">${esc(x.argumentHint.slice(0, 40))}</span>` : ''}</span><span class="ac-desc">${esc(cmdDesc(x)) || '&nbsp;'}</span></span>${badge ? `<span class="ac-badge">${esc(badge)}</span>` : '<span></span>'}</button>`;
}
function groupRows(list, rowFn) {
  let out = '', last = null;
  list.forEach((x, i) => { const g = cmdGroup(x); if (g !== last) { out += `<div class="ac-group">${esc(groupLabel(g))}</div>`; last = g; } out += rowFn(x, i); });
  return out;
}
const byGroup = (a, b) => groupRank(cmdGroup(a)) - groupRank(cmdGroup(b)) || cmdGroup(a).localeCompare(cmdGroup(b)) || a.name.localeCompare(b.name);
function skillsList(t, c) {
  const names = new Set((c.info && c.info.skills) || []), all = ((ccMeta || {}).commands || []);
  return (names.size ? all.filter(x => names.has(x.name)) : all.filter(x => !x.builtin)).slice().sort(byGroup);
}
function skillsHTML(t, c) {
  const list = skillsList(t, c), q = (c.skq || '').toLowerCase();
  const shown = q ? list.filter(x => (x.name + ' ' + cmdDesc(x)).toLowerCase().includes(q)) : list;
  const head = `<div class="sk-head"><span class="ac-tile cc">${agentMark('claude', 18, true)}</span><span><b>Skills</b><small>${list.length ? `${list.length} disponíveis · clique para usar` : ccMeta ? 'Nenhuma skill encontrada' : 'Carregando…'}</small></span>${list.length > 8 ? `<input class="sk-q" placeholder="Filtrar" value="${esc(c.skq || '')}" aria-label="Filtrar skills">` : ''}</div>`;
  const rows = shown.length ? groupRows(shown, x => cmdRow(x, `data-act="ac-insert" data-v="/${esc(x.name)} "`, false, '')) : `<div class="sk-empty">${list.length ? 'Nada com esse nome.' : ''}</div>`;
  return `<div class="cc-skills">${head}<div class="sk-list">${rows}</div></div>`;
}
const above = el => r => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top - r.height - 6 }; };
const FALLBACK_MODELS = [['default', 'Padrão'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['fable', 'Fable']].map(([value, displayName]) => ({ value, displayName }));
function modelPop(t, place) {
  const list = ((ccMeta || {}).models || []).length ? ccMeta.models : FALLBACK_MODELS, now = t.model || 'default';
  openPop('model', `<div class="menu-label">Modelo</div>${list.map(m => `<button class="menu-item perm-item" data-act="set-model" data-id="${t.id}" data-v="${esc(m.value)}" aria-checked="${m.value === now}"><span class="pm-check">${m.value === now ? icon('check', 14) : ''}</span><span class="pm-t"><b>${esc(m.displayName)}</b>${m.description ? `<small>${esc(m.description)}</small>` : ''}</span></button>`).join('')}`, 'x-mono menu perm-menu', place);
}
/* Esforço e pensamento estendido, como na extensão: mudam na hora, pela sessão aberta. */
const EFFORTS = ['low', 'medium', 'high', 'xhigh'], EFFORT_LABEL = { low: 'Baixo', medium: 'Médio', high: 'Alto', xhigh: 'Extra', max: 'Máximo' };
const effortOf = t => t.effort || chatOf(t).effort || 'high';
function setEffort(t, v) {
  if (!EFFORTS.includes(v)) return;
  t.effort = v; save(); paintBar(t);
  if (t.running) chatControl(t, { subtype: 'apply_flag_settings', settings: { effortLevel: v } }).catch(e => toast(String(e)));
}
function toggleThinking(t) {
  const on = t.thinking === false;
  t.thinking = on ? null : false; save(); paintBar(t);
  if (t.running) chatControl(t, { subtype: 'set_max_thinking_tokens', max_thinking_tokens: on ? 31999 : 0 }).catch(e => toast(String(e)));
}
/* Um menu só para o que antes eram vários botões: modelo, esforço, pensamento, modo e as conversas. */
function settingsPop(t) {
  const list = ((ccMeta || {}).models || []).length ? ccMeta.models : FALLBACK_MODELS, now = t.model || 'default', e = effortOf(t), mode = t.perm || '';
  const check = on => `<span class="pm-check">${on ? icon('check', 14) : ''}</span>`;
  openPop('cps', `<div class="menu-label">Modelo</div>${list.map(m => `<button class="menu-item perm-item" data-act="set-model" data-id="${t.id}" data-v="${esc(m.value)}" aria-checked="${m.value === now}">${check(m.value === now)}<span class="pm-t"><b>${esc(m.displayName)}</b></span></button>`).join('')}
    <div class="menu-label">Esforço</div><div class="seg-row">${EFFORTS.map(v => `<button class="seg-b" data-act="set-effort" data-v="${v}" aria-pressed="${v === e}">${EFFORT_LABEL[v]}</button>`).join('')}</div>
    <button class="menu-item tg-row" data-act="think-toggle" aria-pressed="${t.thinking !== false}">Pensamento estendido<span class="tg${t.thinking !== false ? ' on' : ''}"></span></button>
    <div class="menu-label">Tamanho do texto <span class="kb-hint">⌘+ ⌘−</span></div><div class="seg-row">${[[14, 'Pequeno'], [15, 'Médio'], [16.5, 'Grande'], [18, 'Enorme']].map(([v, n], k) => `<button class="seg-b" data-act="set-chatfs" data-v="${v}" aria-pressed="${settings().chatFs === v}" aria-label="${n}" title="${n}" style="font-size:${11 + k * 2}px">A</button>`).join('')}</div>
    <div class="menu-label">Modo</div>${PERM_ORDER.map(m => `<button class="menu-item perm-item" data-act="set-perm" data-id="${t.id}" data-v="${m}" aria-checked="${mode === m}" title="${esc(PERMS[m].desc)}">${check(mode === m)}<span class="pm-t"><b>${PERMS[m].name}</b></span></button>`).join('')}
    <div class="menu-sep"></div><button class="menu-item" data-act="chat-new">Conversa nova</button><button class="menu-item" data-act="hist-pop">Conversas anteriores…</button>`, 'x-mono menu perm-menu cps-pop', above($('cp-model')));
}
/* Anexar pelo clipe: imagens vão junto; outros arquivos entram como caminho no texto, como ao arrastar. */
function attachPaths(t, paths) {
  const isImg = f => /\.(png|jpe?g|gif|webp)$/i.test(f), other = paths.filter(f => !isImg(f));
  for (const f of paths.filter(isImg)) T.core.invoke('chat_image', { path: f }).then(im => addImage(t, im)).catch(e => toast(baseName(f) + ': ' + e));
  if (other.length) insertInChat(other.map(shEscape).join(' ') + ' ');
}
async function attachFiles(t) {
  let picked;
  try { picked = await T.dialog.open({ multiple: true, title: 'Anexar ao pedido', defaultPath: t.cwd }); } catch (e) { toast(String(e)); return; }
  if (picked) attachPaths(t, [].concat(picked));
}
function startToken(ch) {
  const el = $('chat-input');
  if (ch === '/' && el.value.trim()) { toast('Os comandos vão no começo de uma mensagem vazia.'); el.focus(); return; }
  const a = el.selectionStart ?? el.value.length;
  insertInChat((a > 0 && !/\s$/.test(el.value.slice(0, a)) ? ' ' : '') + ch);
}
function setModel(t, v) {
  t.model = v === 'default' ? null : v; save();
  const c = chatOf(t);
  if (t.running && viewOf(t) === 'chat') chatControl(t, { subtype: 'set_model', model: v }).then(r => { c.info = { ...(c.info || {}), model: r.model || v }; renderChat(t); }).catch(e => toast(String(e)));
  else { c.info = { ...(c.info || {}), model: v }; }
  renderChat(t);
}
const MODE_ICON = {
  plan: '<svg class="ic" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="3" height="8" rx="1" fill="currentColor"/><rect x="7" y="2" width="3" height="8" rx="1" fill="currentColor"/></svg>',
  acceptEdits: '<svg class="ic" width="13" height="12" viewBox="0 0 13 12" aria-hidden="true"><path d="M1 2.2v7.6L6.4 6zM6.6 2.2v7.6L12 6z" fill="currentColor"/></svg>',
  auto: '<svg class="ic" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7 1 2.5 7H6l-1 4L9.5 5H6z" fill="currentColor"/></svg>',
  bypassPermissions: '<svg class="ic" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.2 11 10.5H1z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M6 4.6v2.6M6 8.6v.1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  manual: '<svg class="ic" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.7 4.7a1.4 1.4 0 1 1 1.9 1.3c-.4.2-.6.5-.6.9M6 8.6v.1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  '': '<svg class="ic" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="6" cy="6" r="1.6" fill="currentColor"/></svg>'
};
function paintBar(t) {
  const c = chatOf(t), mode = t.perm || '', model = modelName((c.info && c.info.model) || t.model || 'default');
  $('chat').dataset.mode = mode;
  const f = ctxFile(t), off = f && c.ctxOff === f, e = EFFORT_LABEL[effortOf(t)] || effortOf(t);
  // À esquerda, o que você põe na mensagem; o modo só aparece quando não é o padrão.
  $('cp-bar').innerHTML = `<button class="cp-ib" data-act="cp-attach" title="Anexar arquivos ou imagens" aria-label="Anexar arquivos ou imagens"><svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15.5 9.5l-5.8 5.8a3.6 3.6 0 0 1-5.1-5.1l6.3-6.3a2.4 2.4 0 0 1 3.4 3.4l-6.2 6.2a1.2 1.2 0 0 1-1.7-1.7L12 6.2"/></svg></button><button class="cp-ib txt" data-act="cp-at" title="Citar um arquivo do projeto (@)" aria-label="Citar arquivo">@</button><button class="cp-ib txt" data-act="cp-slash" title="Comandos e skills (/)" aria-label="Comandos e skills">/</button>`
    + (mode ? `<button class="cp-chip mode" data-act="perm-pop" title="${esc(PERMS[mode].desc)}">${MODE_ICON[mode] || ''}${esc(PERMS[mode].short)}</button>` : '')
    + (t.focus ? '<button class="cp-chip on" data-act="focus-off" title="Sair do modo foco (/focus)">Foco ×</button>' : '')
    + (f ? `<button class="cp-chip ctx${off ? ' off' : ''}" data-act="ctx-toggle" title="${off ? 'Não vai junto. Clique para mandar' : 'Vai junto como contexto. Clique para não mandar'}: ${esc(f)}">&lt;/&gt; ${esc(baseName(f))}</button>` : '');
  // À direita, um botão só com modelo e esforço; o resto mora no menu dele.
  $('cp-side').innerHTML = `${ctxHTML(c)}<button class="cp-chip" id="cp-model" data-act="cp-settings" title="Modelo, esforço, pensamento, modo e conversas">${agentMark('claude', 13, true)}${esc(model || 'Modelo')} · ${esc(e)}${t.thinking === false ? ' · sem pensar' : ''}<svg width="10" height="10" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5-5 5 5"/></svg></button>`;
}

/* Autocompletar: / no começo da mensagem lista comandos e skills; @ lista arquivos do projeto. */
const ac = { kind: null, items: [], sel: 0, from: 0, seq: 0 };
const LOCAL_CMDS = [{ name: 'skills', description: 'Lista as skills que este Claude Code tem', local: true }, { name: 'focus', description: 'Liga ou desliga o modo foco: só seus pedidos, um resumo e a resposta', local: true }];
function cmdList() {
  const saved = recipes().filter(r => r.cmd).map(r => ({ name: r.cmd, description: r.name + ' · pedido salvo', recipe: true }));
  const all = [...LOCAL_CMDS, ...saved, ...((ccMeta || {}).commands || [])], seen = new Set();
  return all.filter(x => !x.name.startsWith('_') && !seen.has(x.name) && seen.add(x.name));
}
/* Sem conversa aberta, pede a lista ao Claude Code daquela pasta (as skills do projeto mudam de uma para outra). */
let metaFor = null;
function ensureMeta(t) {
  if (!t || !t.cwd || (ccMeta && ccMeta.cwd === t.cwd && ccMeta.commands.length) || metaFor === t.cwd || (t.running && chatOf(t).meta)) return;
  const cwd = metaFor = t.cwd;
  T.core.invoke('chat_meta', { cwd }).then(m => {
    if (!(chatOf(t).meta && ccMeta && ccMeta.cwd === cwd)) setMeta(m || {}, cwd);
    if (ac.kind === '/' || /^\/[\w:.-]*$/.test($('chat-input').value)) updateAc();
  }).catch(() => {}).finally(() => { if (metaFor === cwd) metaFor = null; });
}
function closeAc() { ac.kind = null; ac.items = []; paintAc(); }
async function updateAc() {
  const t = cur(), el = $('chat-input'), pos = el.selectionStart, before = el.value.slice(0, pos), seq = ++ac.seq;
  let m;
  if ((m = before.match(/^\/([\w:.-]*)$/))) {
    const q = m[1].toLowerCase();
    ensureMeta(t);
    ac.kind = '/'; ac.from = 0;
    ac.q = q;
    const hit = x => x.name.toLowerCase().includes(q) || (q.length > 2 && cmdDesc(x).toLowerCase().includes(q));
    const score = x => { const n = x.name.toLowerCase(), last = n.split(':').pop(); return n.startsWith(q) || last.startsWith(q) ? 2 : n.includes(q) ? 1 : 0; };
    ac.items = q ? cmdList().filter(hit).sort((a, b) => score(b) - score(a) || a.name.length - b.name.length || a.name.localeCompare(b.name)).slice(0, 60)
      : cmdList().sort(byGroup);
  } else if (t && (m = before.match(/(^|\s)@([^\s@]*)$/))) {
    const q = m[2].toLowerCase(), files = await projectFiles(t.project);
    if (seq !== ac.seq) return;
    ac.kind = '@'; ac.from = pos - m[2].length - 1;
    ac.items = (q ? files.map(f => [fuzzy(q, f), f]).filter(x => x[0] >= 0).sort((a, b) => b[0] - a[0]).map(x => x[1]) : files).slice(0, 40);
  } else ac.kind = null;
  if (ac.kind !== '/') ac.q = '';
  ac.sel = 0; paintAc();
}
function paintAc() {
  const el = $('chat-ac');
  if (!ac.kind || !ac.items.length) { el.hidden = true; el.innerHTML = ''; return; }
  const scroll = !el.hidden && el.firstChild ? el.firstChild.scrollTop : 0;
  el.hidden = false;
  const row = (x, i) => cmdRow(x, `role="option" data-act="ac-pick" data-i="${i}"`, i === ac.sel, ac.q ? (x.name.includes(':') ? '' : groupLabel(cmdGroup(x)).replace(/^Do /, '')) : '');
  const rows = ac.kind === '/'
    ? (ac.q ? ac.items.map(row).join('') : groupRows(ac.items, row))
    : ac.items.map((x, i) => `<button class="ac-row" role="option" data-act="ac-pick" data-i="${i}" aria-selected="${i === ac.sel}"><span class="ac-tile">${icon('file', 13)}</span><span class="ac-main"><span class="ac-name">${esc(baseName(x))}</span><span class="ac-desc">${esc(x)}</span></span><span></span></button>`).join('');
  const n = ac.items.length;
  el.innerHTML = `<div class="ac-list">${rows}</div><div class="ac-foot"><span>${ac.kind === '/' ? `${n} ${n === 1 ? 'comando' : 'comandos'}` : `${n} ${n === 1 ? 'arquivo' : 'arquivos'}`}</span><span class="grow"></span><span><kbd>↑</kbd><kbd>↓</kbd>navegar</span><span><kbd>↩</kbd>usar</span><span><kbd>esc</kbd>fechar</span></div>`;
  el.firstChild.scrollTop = scroll;
  const s = el.querySelector('[aria-selected="true"]'); if (s) s.scrollIntoView({ block: 'nearest' });
}
function pickAc(i) {
  const x = ac.items[i], el = $('chat-input');
  if (x == null) return;
  const pos = el.selectionStart, ins = ac.kind === '/' ? '/' + x.name + ' ' : '@' + x + ' ';
  el.value = el.value.slice(0, ac.from) + ins + el.value.slice(pos);
  el.selectionStart = el.selectionEnd = ac.from + ins.length;
  closeAc(); el.dispatchEvent(new Event('input')); el.focus();
}
$('chat-ac').addEventListener('mousedown', e => e.preventDefault());
function growInput() { const el = $('chat-input'); el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 220) + 'px'; }
function paintComposer(t) {
  const c = chatOf(t), inp = $('chat-input'), b = $('chat-btn');
  if (inp.dataset.task !== t.id) { inp.dataset.task = t.id; delete inp.dataset.hist; inp.value = c.draft || ''; growInput(); paintAttach(t); }
  const can = !!(t.cwd && !t.removed), ag = agentName(t.agent);
  const stop = t.running && c.busy && !inp.value.trim() && !(c.attach || []).length;
  inp.disabled = !can;
  inp.placeholder = !can ? (t.removed ? 'Esta tarefa foi encerrada' : t.status || 'A tarefa não abriu') : c.busy && t.running ? 'Mande o próximo pedido; ele entra na fila' : t.sessionId ? `Responda ao ${ag}` : `Peça algo ao ${ag}`;
  b.disabled = !can || (!stop && !inp.value.trim() && !(c.attach || []).length);
  b.innerHTML = stop ? '<span class="sq"></span>' : '<svg class="ic" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5"/></svg>';
  paintBar(t); paintDeliver(t); paintQueue(t);
  b.setAttribute('aria-label', stop ? 'Parar (esc)' : 'Enviar (↩)');
  b.title = stop ? 'Parar (esc)' : 'Enviar (↩)';
}
$('chat-input').addEventListener('input', e => { const t = cur(); if (!t) return; delete e.target.dataset.hist; chatOf(t).draft = e.target.value; growInput(); paintComposer(t); updateAc(); });
$('chat-input').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('chat-input')) closeAc(); }, 120));
$('chat-input').addEventListener('keydown', e => {
  const t = cur();
  if (!t || e.isComposing) return;
  if (e.key === 'Tab' && e.shiftKey) {
    e.preventDefault(); closeAc();
    const el = e.target; el.setRangeText('\n', el.selectionStart, el.selectionEnd, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (ac.kind && ac.items.length) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ac.sel = (ac.sel + (e.key === 'ArrowDown' ? 1 : -1) + ac.items.length) % ac.items.length; paintAc(); return; }
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
      const x = ac.items[ac.sel];
      // Enter num comando já completo e sem argumentos envia direto, como no terminal.
      if (e.key === 'Enter' && ac.kind === '/' && $('chat-input').value.trim() === '/' + x.name && !x.argumentHint) { closeAc(); e.preventDefault(); sendChat(t); return; }
      e.preventDefault(); pickAc(ac.sel); return;
    }
    if (e.key === 'Escape') { e.preventDefault(); closeAc(); return; }
  }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && recallMsg(t, e.target, e.key === 'ArrowUp')) { e.preventDefault(); return; }
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(t); }
  else if (e.key === 'Escape' && !(t.ask && t.ask.real) && chatOf(t).busy) { e.preventDefault(); interruptChat(t); }
});
/* ↑ com a caixa vazia traz de volta as mensagens já mandadas, como no terminal; ↓ volta. */
function recallMsg(t, el, up) {
  const hist = chatOf(t).items.filter(x => x.k === 'user' && x.text).map(x => x.text);
  const at = el.dataset.hist == null ? null : +el.dataset.hist;
  let n;
  if (up) {
    if ((el.value && at == null) || el.value.slice(0, el.selectionStart).includes('\n')) return false;
    n = (at == null ? hist.length : at) - 1;
    if (n < 0) return at != null;
  } else {
    if (at == null || el.value.slice(el.selectionEnd).includes('\n')) return false;
    n = at + 1;
  }
  if (n >= hist.length) { el.value = ''; delete el.dataset.hist; }
  else { el.value = hist[n]; el.dataset.hist = n; }
  el.selectionStart = el.selectionEnd = el.value.length;
  chatOf(t).draft = el.value; growInput(); paintComposer(t);
  return true;
}
$('chat-log').addEventListener('scroll', e => { $('c-down').hidden = nearEnd(e.target); }, { passive: true });
$('chat-log').addEventListener('toggle', e => {
  const d = e.target, t = cur();
  if (!t || !d.dataset || !d.dataset.tid) return;
  const c = chatOf(t); c.open.set(d.dataset.tid, d.open);
  const b = d.open && d.dataset.from && d.querySelector(':scope > .work-body');
  if (b && !b.childElementCount) b.innerHTML = workBodyHTML(t, c, +d.dataset.from, +d.dataset.to);
}, true);
$('chat-log').addEventListener('click', e => {
  const a = e.target.closest('.msg-ai a[href]'), t = cur();
  if (!a || !t) return;
  e.preventDefault();
  const href = a.getAttribute('href') || '';
  if (/^https?:\/\//i.test(href)) { t.url = href; ui.tab = 'browser'; ui.companion = true; save(); render(); }
});
