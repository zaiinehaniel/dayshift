/* Terminal */
function lineHTML(l) {
  const [k, a, b] = l;
  if (k === 'user') return `<div class="l user"><span class="pr">&gt;</span>&nbsp;${esc(a)}</div>`;
  if (k === 'say') return `<div class="l say">●&nbsp;${esc(a)}</div>`;
  if (k === 'tool') {
    const arg = ['Read', 'Update', 'Write'].includes(a) ? `<a class="flink" href="#" data-act="open-file" data-f="${esc(b)}" title="Abrir no editor">${esc(b)}</a>` : esc(b);
    return `<div class="l tool"><span class="b">●</span>&nbsp;<b>${esc(a)}</b>(${arg})</div>`;
  }
  if (k === 'out') return `<div class="l out">⎿&nbsp;${esc(a)}</div>`;
  if (k === 'run') return `<div class="l run"><i class="spin"></i><span>${esc(a)}</span><small>· ${esc(b)}</small></div>`;
  return '<div class="l prompt"><span class="pr">&gt;</span> <span class="caret"></span></div>';
}
const worktree = t => `~/dev/${esc(t.project)}/.worktrees/${esc(t.branch.split('/')[1])}`;

function renderTitleBar() {
  const t = cur();
  const n = pending().length, nb = $('next-btn');
  nb.disabled = !n;
  nb.innerHTML = n ? `${icon('bell')}<span class="next-label">Próxima pendência</span><span class="badge num">${n}</span><kbd class="hide-sm">⌘J</kbd>` : `${icon('check')}<span class="next-label">Nada pendente</span>`;
  nb.setAttribute('aria-label', n ? `Ir para a próxima tarefa que precisa de você, ${n} pendentes` : 'Nada pendente');
  if (!t) { $('title').innerHTML = '<div class="tt" data-tauri-drag-region><b>Dayshift</b></div>'; return; }
  const p = P(t.project);
  const title = ui.editing === t.id && ui.editWhere === 'title'
    ? `<input class="t-edit big" id="rename" value="${esc(t.title)}" aria-label="Nome da tarefa">`
    : `<b data-act="rename-title" title="Clique duas vezes para renomear">${esc(t.title)}</b>`;
  $('title').innerHTML = `${projIcon(p, 26)}<div class="tt" data-tauri-drag-region>${title}<span data-tauri-drag-region>${esc(p.name)}${t.branch ? ' · ' + esc(t.branch) : ''} · <span class="tt-agent">${agentMark(t.agent, 12)}${esc(agentName(t.agent))}</span>${isReal(t) && hasPerms(t.agent) ? ` · <button class="tt-mode" data-act="perm-pop" title="${esc(PERMS[t.perm || ''].desc)} Clique para mudar.">${PERMS[t.perm || ''].name}</button>` : ''}</span></div>`;
}
function renderStatus() {
  const t = cur();
  if (!t) { $('status').innerHTML = ''; return; }
  const ports = t.ports.map(([port, l]) => `<button class="port" data-act="port" data-p="${port}" title="Abrir no navegador"><i></i>:${port}${l ? ' ' + l : ''}</button>`).join('');
  const mem = t.real ? (t.running ? (t.mem ? t.mem + ' MB' : '') : t.removed ? 'removida' : 'em pausa') : (t.mem ? t.mem + ' MB' : 'em pausa');
  const path = t.real ? esc(home(t.cwd)) : worktree(t);
  $('status').innerHTML = `${t.branch ? `<span>${icon('branch', 14)}${esc(t.branch)}</span>` : ''}<span class="path">${path}</span><span class="grow"></span>${t.real && t.cwd && !t.removed ? `<button class="st-btn" data-act="shell" aria-pressed="${!!t.shellOpen}" title="Terminal na pasta da tarefa (⌃\`)">${shells.has(shId(t)) ? '<i></i>' : ''}${icon('term', 13)}Terminal</button>` : ''}${ports}<span class="num">${mem}</span>`;
}
const WELCOME = `<div class="welcome"><span class="glyph">${icon('sun', 22)}</span><b>Nenhuma tarefa ainda</b><p>Uma tarefa é um pedido para o seu agente. O Dayshift cria um worktree e uma branch só para ela e abre o Claude Code lá dentro.</p><div class="row"><button class="btn primary" data-act="new">Nova tarefa <kbd>⌘N</kbd></button><button class="btn" data-act="proj-add">Adicionar projeto</button></div></div>`;
function renderMain() {
  renderTitleBar();
  const t = cur(), tr = $('transcript'), host = $('xterm-host'), slot = $('ask-slot'), real = isReal(t);
  const swapped = ui.lastMain !== (t && t.id);
  ui.lastMain = t && t.id;
  $('win').classList.toggle('win-empty', !t);
  const chat = real && viewOf(t) === 'chat';
  $('chat').hidden = !chat;
  $('shell-pane').hidden = $('sh-split').hidden = !(real && t.shellOpen);
  slot.className = real ? 'ask-float' : '';
  if (swapped && !reduce.matches) { const el = chat ? $('chat') : real ? host : tr; el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); }
  if (!real && T) keepTerms([]);
  if (!t) { host.hidden = true; tr.hidden = false; tr.innerHTML = WELCOME; slot.innerHTML = ''; renderStatus(); return; }
  if (real) {
    tr.hidden = true; host.hidden = chat;
    host.querySelectorAll('.t-over').forEach(n => n.remove());
    if (t.shellOpen) { $('shell-pane').style.height = (ui.shellH || 220) + 'px'; $('sh-path').textContent = home(t.cwd); }
    if (!TD) { keepTerms([]); if (t.shellOpen) needTerminal().then(() => { if (cur() === t) renderMain(); }).catch(e => toast(String(e))); }
    else {
      keepTerms(t.shellOpen ? [shId(t)] : []);
      if (t.shellOpen) mountTerm(shId(t), $('shell-host'), t);
    }
    requestAnimationFrame(fitAll);
    const fresh = t.ask && !t.ask.shown;
    slot.innerHTML = '';
    if (chat) renderChat(t);
    if (fresh) { t.ask.shown = true; requestAnimationFrame(() => { const b = $('x-perm') || $('ask-ok'); if (b) b.focus(); }); }
    renderStatus();
    return;
  }
  host.hidden = true; tr.hidden = false;
  const p = P(t.project);
  tr.innerHTML = `<div class="l out" style="padding-left:0;text-indent:0">${worktree(t)}</div>` + t.lines.map(lineHTML).join('');
  tr.scrollTop = tr.scrollHeight;

  let a = '';
  if (t.ask && t.ask.type === 'permission') {
    a = `<div class="ask" role="group" aria-label="${esc(t.ask.title)}"><div class="ask-h">${esc(t.ask.title)}</div>
      <code>${esc(t.ask.command)}</code><p>${esc(t.ask.why)}</p>
      <div class="ask-actions"><button class="btn plain" data-act="deny">Negar</button><span class="grow"></span>
      <button class="btn" data-act="answer" data-v="sempre">Sempre permitir no ${esc(p.name)}</button>
      <button class="btn primary" data-act="answer" data-v="uma vez">Permitir <kbd>↩</kbd></button></div></div>`;
  } else if (t.ask) {
    a = `<div class="ask" role="group" aria-label="${esc(t.ask.title)}"><div class="ask-h">${esc(t.ask.title)}</div>
      <p class="q">${esc(t.ask.text)}</p>
      <div class="ask-actions"><input class="ask-input" id="ask-input" placeholder="Outra resposta" aria-label="Outra resposta">
      ${t.ask.options.map((o, i) => `<button class="btn${i === t.ask.options.length - 1 ? ' primary' : ''}" data-act="answer" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;
  }
  $('ask-slot').innerHTML = a;

  renderStatus();
}

/* Painel de apoio */
function browserHTML(t) {
  const bar = `<div class="b-bar"><button class="ib" aria-label="Voltar" ${t.url ? '' : 'disabled'}>${icon('back')}</button><button class="ib" aria-label="Avançar" disabled>${icon('fwd')}</button><button class="ib" aria-label="Recarregar">${icon('reload')}</button>
    <div class="b-addr">${icon('globe', 14)}<span class="url">${t.url ? esc(t.url) : 'Digite um endereço'}</span><span class="b-chip" title="Cookies do navegador padrão sincronizados há 4 min"><i></i>Sessão do Chrome</span></div></div>`;
  let view;
  if (!t.url) {
    const btns = t.ports.map(([port, l]) => `<button class="btn" data-act="port" data-p="${port}">Abrir :${port} ${l}</button>`).join('');
    view = `<div class="empty"><span class="glyph">${icon('globe', 22)}</span><b>Nenhuma página aberta</b><p>${t.ports.length ? 'As portas desta tarefa já estão no ar.' : 'Quando o agente subir um servidor, a porta aparece aqui.'}</p><div class="row">${btns}</div></div>`;
  } else if (t.page === 'cmv' && t.url.startsWith('localhost:3000')) {
    const rows = [['Carnes', '24.180,00', '612,40', '24.792,40'], ['Hortifruti', '8.940,00', '318,20', '9.258,20'], ['Bebidas', '11.260,00', '204,00', '11.464,00'], ['Laticínios', '6.730,00', '171,60', '6.901,60'], ['Secos e mercearia', '5.410,00', '96,80', '5.506,80']];
    view = `<div class="page"><h1>CMV de novembro de 2026</h1><p class="sum">Receita <b>R$ 181.000,00</b> · CMV <b>R$ 57.923,00</b> · <b>32,0%</b> da receita</p>
      <table><thead><tr><th>Categoria</th><th>Compras</th><th>Frete rateado</th><th>CMV</th></tr></thead><tbody>
      ${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}
      <tr class="total${t.cursor ? ' hl' : ''}" id="cmv-total"><td>Total</td><td>56.520,00</td><td>1.403,00</td><td>57.923,00</td></tr></tbody></table></div>
      ${t.cursor ? `<div class="agent-cursor" id="agent-cursor"><svg width="18" height="20" viewBox="0 0 18 20" aria-hidden="true"><path d="M2 1.5v15l4.2-3.8 2.7 6 2.6-1.2-2.7-5.9 5.7-.4Z" fill="#0071e3" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg><span>${esc(agentName(t.agent))}</span></div>` : ''}`;
  } else {
    view = `<div class="empty"><b>${esc(t.url)}</b><p>Esta página fica fora do protótipo. No app, ela abre aqui com a sessão do seu navegador.</p></div>`;
  }
  return bar + `<div class="b-view" id="b-view">${view}</div>`;
}

function diffHTML(t) {
  if (!t.files.length) return '<div class="empty"><span class="glyph">' + icon('branch', 22) + '</span><b>Nenhuma alteração ainda</b><p>Os arquivos editados pelo agente aparecem aqui, prontos para revisar.</p></div>';
  const files = t.files.map(([f, a, d], i) => `<button class="d-file" data-act="file" data-i="${i}" aria-current="${i === ui.file}"><span>${esc(f)}</span><span class="add num">+${a}</span><span class="del num">−${d}</span></button>`).join('');
  const hunk = t.hunk && ui.file === 0
    ? t.hunk.map(([k, n, s]) => k === 'hd' ? `<div class="d-line hd">${esc(n)}</div>` : `<div class="d-line ${k}"><span class="n num">${n}</span><span class="s">${k === 'add' ? '+' : k === 'del' ? '−' : ''}</span><span>${esc(s)}</span></div>`).join('')
    : '<div class="empty"><p>O conteúdo deste arquivo fica fora do protótipo.</p></div>';
  return `<div class="d-files">${files}</div><div class="d-hunk">${hunk}</div>`;
}

/* Editor: abas de arquivo por tarefa sobre o CodeMirror 6 (app/vendor/editor.js, gerado por npm run vendor). */
const T = window.__TAURI__;
let EDS = window.DayshiftEditor;
const projRoot = t => (t.real && t.cwd) || P(t.project).path;
function rememberRecent(pid, path) {
  const r = (ui.recent[pid] || []).filter(x => x !== path); r.unshift(path); ui.recent[pid] = r.slice(0, 12); save();
}
let ed = null;
function editor() {
  if (ed || !EDS) return ed;
  const host = document.createElement('div'); host.className = 'ed-cm';
  ed = EDS.createEditor(host, {
    onDirty: (key, dirty) => { const f = fileByKey(key); if (f && f.dirty !== dirty) { f.dirty = dirty; f.closing = false; paintEdChrome(); } },
    onSave: () => saveFile()
  });
  ed.host = host;
  return ed;
}
const fkey = (t, f) => t.id + ':' + f.path;
const activeFile = t => (t.tabs || []).find(f => f.path === t.active) || null;
function fileByKey(key) { const t = cur(); return (t.tabs || []).find(f => fkey(t, f) === key); }
const isMd = path => /\.(md|markdown)$/i.test(path);
const baseName = path => path.split('/').pop();

/* Editores externos: no app vêm do sistema; no navegador o protótipo finge Cursor e VS Code. */
let extEditors = T ? [] : [{ id: 'cursor', name: 'Cursor' }, { id: 'vscode', name: 'Visual Studio Code' }];
const extEditor = () => extEditors.find(e => e.id === ui.extEditor) || extEditors[0] || null;
const shortEd = name => name === 'Visual Studio Code' ? 'VS Code' : name;

async function openFile(path, at) {
  const t = cur();
  if (!t) { toast('Crie ou abra uma tarefa para abrir arquivos.'); return; }
  const root = projRoot(t);
  rememberRecent(t.project, path);
  ui.tab = 'editor'; ui.companion = true;
  t.tabs = t.tabs || [];
  let f = t.tabs.find(x => x.path === path);
  if (f && !f.error) {
    t.active = path; if (at) f.reveal = at;
    render(); return;
  }
  if (!f) { f = { path }; t.tabs.push(f); }
  t.active = path;
  Object.assign(f, { start: 1, loading: false, error: null, dirty: false, reveal: at || null, preview: false });
  if (T && root) {
    f.loading = true; render();
    try {
      const [text, changes] = await Promise.all([
        T.core.invoke('read_text_file', { root, rel: path }),
        T.core.invoke('file_changes', { root, rel: path }).catch(() => [])
      ]);
      Object.assign(f, { text, changes, loading: false });
    } catch (e) { Object.assign(f, { loading: false, error: String(e) }); }
    if (cur() === t && ui.tab === 'editor') renderCompanion();
    return;
  }
  if (FILES[path]) Object.assign(f, FILES[path]);
  render();
}
function closeTab(path, force) {
  const t = cur(), i = (t.tabs || []).findIndex(f => f.path === path);
  if (i < 0) return;
  const f = t.tabs[i];
  if (f.dirty && !force) { t.active = path; f.closing = true; renderCompanion(); return; }
  if (ed) ed.close(fkey(t, f));
  t.tabs.splice(i, 1);
  if (t.active === path) t.active = (t.tabs[i] || t.tabs[i - 1] || {}).path || null;
  renderCompanion();
}
async function saveFile(then) {
  const t = cur(), f = activeFile(t);
  if (!f || !f.dirty || !ed) return;
  const key = fkey(t, f), text = ed.text(key);
  if (T && projRoot(t)) {
    try { await T.core.invoke('write_text_file', { root: projRoot(t), rel: f.path, text }); }
    catch (e) { f.note = 'Não salvou: ' + e; paintEdChrome(); return; }
    T.core.invoke('file_changes', { root: projRoot(t), rel: f.path }).then(c => { f.changes = c; paintEdChrome(); }).catch(() => {});
  }
  f.text = text; ed.markSaved(key); f.dirty = false; f.closing = false; f.note = 'Salvo';
  paintEdChrome();
  setTimeout(() => { if (f.note === 'Salvo') { f.note = ''; paintEdChrome(); } }, 1600);
  if (then) then();
}
async function openExternal(id) {
  const t = cur(), f = activeFile(t), e = extEditors.find(x => x.id === id) || extEditor();
  if (!f || !e) return;
  ui.extEditor = e.id; save();
  const line = ed && !f.preview && ed.has(fkey(t, f)) ? ed.currentLine() + (f.start || 1) - 1 : 1;
  if (T && projRoot(t)) {
    try { await T.core.invoke('open_external', { root: projRoot(t), rel: f.path, editor: e.id, line }); f.note = ''; }
    catch (err) { f.note = String(err); }
  } else f.note = `No app, abre no ${shortEd(e.name)} na linha ${line}.`;
  paintEdChrome();
}
function changeCount(f) { return (f.changes || []).length; }

function edTabsHTML(t) {
  return `<div class="ed-tabs" role="tablist" aria-label="Arquivos abertos">${(t.tabs || []).map(x => {
    const n = baseName(x.path), on = x.path === t.active;
    return `<div class="ed-tab" role="presentation" aria-current="${on}" title="${esc(x.path)}"><button role="tab" aria-selected="${on}" data-act="ed-tab" data-f="${esc(x.path)}">${esc(n)}</button><button class="ed-x${x.dirty ? ' dirty' : ''}" data-act="ed-close" data-f="${esc(x.path)}" aria-label="Fechar ${esc(n)}">${icon('close', 12)}</button></div>`;
  }).join('')}<button class="ib ed-add" data-act="quick-open" title="Abrir arquivo ⌘P" aria-label="Abrir arquivo">${icon('plus', 14)}</button></div>`;
}
function edBarHTML(t, f) {
  const n = baseName(f.path), dir = f.path.slice(0, -n.length).replace(/\/$/, '');
  if (f.closing) return `<span class="ed-ask">Salvar as alterações em <b>${esc(n)}</b>?</span><span class="grow"></span>
    <button class="btn plain danger" data-act="ed-discard">Não salvar</button><button class="btn" data-act="ed-keep">Cancelar</button><button class="btn primary" data-act="ed-save-close">Salvar</button>`;
  const ready = f.text != null && !f.loading && !f.error;
  const e = extEditor(), nc = changeCount(f);
  const state = f.note ? `<span class="ed-state">${esc(f.note)}</span>` : f.dirty ? '<span class="ed-state edited">Editado</span>'
    : nc ? `<span class="ed-state agent" title="Linhas marcadas na margem">${nc} ${nc === 1 ? 'trecho mudou' : 'trechos mudaram'}</span>` : '';
  return `<span class="ed-name" title="${esc(f.path)}">${dir ? `<span>${esc(dir)}/</span>` : ''}<b>${esc(n)}</b></span>${state}
    ${ready && isMd(f.path) ? `<div class="seg ed-mode" role="group" aria-label="Modo"><button data-act="ed-preview" data-v="0" aria-pressed="${!f.preview}">Editar</button><button data-act="ed-preview" data-v="1" aria-pressed="${!!f.preview}">Prévia</button></div>` : ''}
    ${ready && !f.preview ? `<button class="ib" data-act="ed-find" title="Buscar no arquivo ⌘F" aria-label="Buscar no arquivo">${icon('search', 15)}</button><button class="ib" data-act="ed-line" title="Ir para a linha ⌘L" aria-label="Ir para a linha">${icon('hash', 15)}</button>` : ''}
    ${ready && e ? `<button class="ib" data-act="ed-external" title="Abrir no ${esc(e.name)} ⌥⌘O" aria-label="Abrir no ${esc(e.name)}">${icon('external', 15)}</button>` : ''}
    ${ready ? `<button class="btn" data-act="save-file" ${f.dirty ? '' : 'disabled'}>Salvar <kbd>⌘S</kbd></button>` : ''}`;
}
function editorHTML(t) {
  const f = activeFile(t);
  if (!f) return '<div class="empty"><b>Nenhum arquivo aberto</b><p>Abra qualquer arquivo do projeto com ⌘P, busque em todos com ⇧⌘F, ou clique num caminho no terminal.</p><div class="row"><button class="btn" data-act="quick-open">Abrir arquivo <kbd>⌘P</kbd></button><button class="btn" data-act="grep-open">Buscar no projeto <kbd>⇧⌘F</kbd></button></div></div>';
  return edTabsHTML(t) + `<div class="ed-bar" id="ed-bar">${edBarHTML(t, f)}</div><div class="ed-body" id="ed-body"></div>`;
}
function paintEdChrome() {
  const t = cur(), f = activeFile(t), bar = $('ed-bar');
  if (!bar || !f) return;
  bar.innerHTML = edBarHTML(t, f);
  const tabs = document.querySelector('.ed-tabs');
  if (tabs) tabs.outerHTML = edTabsHTML(t);
}
function mountEditor() {
  const t = cur(), f = activeFile(t), body = $('ed-body');
  if (!body || !f) return;
  if (f.loading) { body.innerHTML = '<div class="empty"><p>Abrindo…</p></div>'; return; }
  if (f.error) { body.innerHTML = `<div class="empty"><b>Não deu para abrir</b><p>${esc(f.error)}</p></div>`; return; }
  if (f.text == null) { body.innerHTML = '<div class="empty"><p>O conteúdo deste arquivo fica fora do protótipo. No app, ele abre do disco.</p></div>'; return; }
  if (!EDS) {
    body.innerHTML = '<div class="empty"><p>Abrindo…</p></div>';
    needEditor().then(() => { if (ui.tab === 'editor') mountEditor(); })
      .catch(() => { body.innerHTML = '<div class="empty"><p>O editor não carregou. Rode <code>npm run vendor</code>.</p></div>'; });
    return;
  }
  const e = editor(), key = fkey(t, f);
  if (!e) { body.innerHTML = '<div class="empty"><p>O editor não carregou. Rode <code>npm run vendor</code>.</p></div>'; return; }
  if (f.preview) {
    body.innerHTML = `<article class="md-prev">${EDS.renderMarkdown(e.has(key) ? e.text(key) : f.text)}</article>`;
    return;
  }
  body.appendChild(e.host);
  e.show(key, f);
  if (f.reveal) { const r = f.reveal; f.reveal = null; requestAnimationFrame(() => e.reveal(r.line - (f.start || 1) + 1, r.col || 0, (r.col || 0) + (r.len || 0))); }
}

/* Busca no projeto (⇧⌘F). No app, ripgrep embutido no Rust; no navegador, nos arquivos de exemplo. */
const grepState = { q: '', case: false, regex: false, hits: [], truncated: false, error: '', busy: false, seq: 0 };
let grepTimer = 0;
function runGrep() {
  clearTimeout(grepTimer);
  const q = palq.value, seq = ++grepState.seq, pid = curPid(), root = cur() ? projRoot(cur()) : P(pid).path;
  grepState.q = q; grepState.error = '';
  if (!q.trim()) { grepState.hits = []; grepState.truncated = false; renderGrep(); return; }
  grepTimer = setTimeout(async () => {
    let res;
    if (T && root) {
      grepState.busy = true; renderGrep();
      try { res = await T.core.invoke('search_project', { root, query: q, caseSensitive: grepState.case, regex: grepState.regex }); }
      catch (e) { res = { hits: [], truncated: false }; grepState.error = String(e); }
    } else res = grepSample(q);
    if (seq !== grepState.seq) return;
    grepState.busy = false; grepState.hits = res.hits; grepState.truncated = res.truncated;
    palState.idx = 0; renderGrep();
  }, T ? 140 : 0);
}
function grepSample(q) {
  let re;
  try { re = new RegExp(grepState.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), grepState.case ? 'g' : 'gi'); }
  catch (e) { grepState.error = 'expressão inválida'; return { hits: [], truncated: false }; }
  const hits = [];
  for (const [path, f] of Object.entries(FILES)) f.text.split('\n').forEach((text, i) => {
    const ranges = [...text.matchAll(re)].filter(m => m[0]).map(m => [m.index, m.index + m[0].length]);
    if (ranges.length) hits.push({ path, line: i + (f.start || 1), col: ranges[0][0], len: ranges[0][1] - ranges[0][0], text, ranges });
  });
  return { hits, truncated: false };
}
function markRanges(text, ranges) {
  let out = '', i = 0;
  for (const [a, b] of ranges) { out += esc(text.slice(i, a)) + `<mark>${esc(text.slice(a, b))}</mark>`; i = b; }
  return out + esc(text.slice(i));
}
function renderGrep() {
  $('pal-new').hidden = false; $('pal-list').hidden = false;
  $('pal-new').className = 'pal-new pal-grep';
  const files = new Set(grepState.hits.map(h => h.path)).size, n = grepState.hits.length;
  $('pal-new').innerHTML = `<div class="seg" role="group" aria-label="Opções da busca">
      <button data-act="grep-opt" data-v="case" aria-pressed="${grepState.case}" title="Diferenciar maiúsculas">Aa</button>
      <button data-act="grep-opt" data-v="regex" aria-pressed="${grepState.regex}" title="Expressão regular">.*</button></div>
    <span class="pal-hint">${grepState.error ? esc(grepState.error) : grepState.busy ? 'Buscando…' : grepState.q.trim() ? (n ? `${n}${grepState.truncated ? '+' : ''} ${n === 1 ? 'resultado' : 'resultados'} em ${files} ${files === 1 ? 'arquivo' : 'arquivos'}` : 'Nada encontrado') : 'Busca em todos os arquivos do projeto, sem os que o .gitignore esconde.'}</span>`;
  palState.items = grepState.hits.map(h => ({ run: () => openFile(h.path, { line: h.line, col: h.col, len: h.len }) }));
  palState.idx = Math.min(palState.idx, Math.max(n - 1, 0));
  let h = '', last = null;
  grepState.hits.forEach((x, i) => {
    if (x.path !== last) { last = x.path; const nm = baseName(x.path), dir = x.path.slice(0, -nm.length).replace(/\/$/, ''); h += `<div class="pal-sec grep-file">${icon('file', 13)}<b>${esc(nm)}</b><span>${esc(dir)}</span></div>`; }
    h += `<button class="pal-item grep-hit" role="option" data-act="pal-run" data-i="${i}" aria-selected="${i === palState.idx}"><small class="num">${x.line}</small><span class="gl">${markRanges(x.text, x.ranges)}</span></button>`;
  });
  $('pal-list').innerHTML = h;
  const selEl = $('pal-list').querySelector('[aria-selected="true"]');
  if (selEl) selEl.scrollIntoView({ block: 'nearest' });
}
