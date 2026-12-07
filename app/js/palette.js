/* Paleta de comandos */
const pal = $('pal'), palq = $('palq');
const palState = { mode: 'cmd', idx: 0, items: [], project: 'mesa', agent: null };
function openPalette(mode) {
  closePop();
  if (!projects.length && mode !== 'cmd') { if (pal.open) pal.close(); toast('Adicione um projeto antes.'); addProject(); return; }
  palState.mode = mode; palState.idx = 0; palState.projOpen = false; palState.versions = 1; palState.model = ''; palState.project = ui.filter || curPid(); palState.agent = agentFor(palState.project); palState.perm = permFor(palState.project); palState.inPlace = false; palState.queue = false;
  palq.value = mode === 'grep' ? grepState.q : '';
  if (!pal.open) pal.showModal();
  if (mode === 'grep') { runGrep(); palq.select(); } else renderPalette();
  palq.focus();
}
/* Lista de projetos da nova tarefa: busca por nome, ↑/↓ e Enter. */
function palProjRows(q) {
  q = norm((q || '').trim());
  const list = projects.filter(p => !q || norm(p.name).includes(q));
  if (!list.length) return '<div class="pj-none">Nenhum projeto com esse nome.</div>';
  return list.map((p, i) => `<button class="pal-item" role="option" data-act="pal-proj" data-id="${p.id}" aria-selected="${q ? i === 0 : p.id === palState.project}">${projIcon(p, 16)}<span>${esc(p.name)}</span>${p.id === palState.project ? icon('check', 14) : ''}</button>`).join('');
}
function togglePalProj(open) {
  palState.projOpen = open; renderPalette();
  if (open) { $('pal-pq').focus(); const on = $('pal-pp-list').querySelector('[aria-selected="true"]'); if (on) on.scrollIntoView({ block: 'nearest' }); }
  else palq.focus();
}
function renderPalette() {
  const isNew = palState.mode === 'new';
  const pn = P(curPid()).name;
  palq.placeholder = isNew ? 'O que o agente deve fazer?' : palState.mode === 'file' ? `Abrir arquivo do ${pn}` : palState.mode === 'grep' ? `Buscar em todos os arquivos do ${pn}` : 'Buscar tarefa ou executar um comando';
  $('pal-new').className = 'pal-new';
  if (palState.mode === 'file') return renderFiles();
  if (palState.mode === 'grep') return renderGrep();
  $('pal-new').hidden = !isNew; $('pal-list').hidden = isNew;
  if (isNew) {
    const ag = palState.agent, pn = P(palState.project).name;
    const agents = AGENT_ORDER.filter(isInstalled);
    const cp = P(palState.project);
    $('pal-new').innerHTML = `<div class="pal-row"><span>Projeto</span><button class="pal-pick" data-act="pal-proj-open" aria-haspopup="listbox" aria-expanded="${!!palState.projOpen}">${projIcon(cp, 16)}<span>${esc(cp.name)}</span>${icon('fwd', 12)}</button></div>
      ${palState.projOpen ? `<div class="pal-pp"><input id="pal-pq" type="text" placeholder="Buscar projeto" autocomplete="off" spellcheck="false" aria-label="Buscar projeto"><div class="pal-pp-list" id="pal-pp-list" role="listbox" aria-label="Projeto">${palProjRows('')}</div></div>` : ''}
      ${agents.length > 1 ? `<div class="pal-row"><span>Agente</span><div class="seg" role="group" aria-label="Agente">${agents.map(id => `<button class="ag" data-act="pal-agent" data-id="${id}" aria-pressed="${id === ag}">${agentMark(id, 13)}${esc(agentName(id))}</button>`).join('')}</div></div>
      ${hasPerms(ag) ? `<div class="pal-row"><span>Modo</span><div class="seg" role="group" aria-label="Modo de permissão">${PERM_ORDER.map(m => `<button data-act="pal-perm" data-v="${m}" aria-pressed="${m === palState.perm}" title="${esc(PERMS[m].desc)}">${PERMS[m].short}</button>`).join('')}</div></div>` : ''}
      ${T ? `<div class="pal-row"><span>Versões</span><div class="seg" role="group" aria-label="Quantas versões">${[1, 2, 3].map(n => `<button data-act="pal-vers" data-v="${n}" aria-pressed="${(palState.versions || 1) === n}" title="${n === 1 ? 'Um agente' : n + ' agentes com o mesmo pedido, cada um no seu worktree, para comparar'}">${n}</button>`).join('')}</div></div>` : ''}
      <div class="pal-recipes"><span>Receitas</span>${recipes().map((r, i) => `<button class="rc-chip" data-act="rc-use" data-i="${i}" title="${esc(r.text)}">${esc(r.name)}</button>`).join('')}<button class="rc-chip save" data-act="rc-save" title="Salva o pedido e o modo atuais como receita">+ Salvar como receita</button></div>
      ${T ? `<div class="pal-row"><span>Onde</span><div class="seg" role="group" aria-label="Onde a tarefa roda"><button data-act="pal-place" data-v="" aria-pressed="${!palState.inPlace}" title="Uma cópia do projeto num branch só desta tarefa">Branch nova</button><button data-act="pal-place" data-v="1" aria-pressed="${!!palState.inPlace}" title="Direto na pasta do projeto, sem branch">Na pasta</button></div></div>` : ''}
      ${T ? `<div class="pal-row"><span>Quando</span><div class="seg" role="group" aria-label="Quando começa"><button data-act="pal-queue" data-v="" aria-pressed="${!palState.queue}">Agora</button><button data-act="pal-queue" data-v="1" aria-pressed="${!!palState.queue}" title="Espera um agente terminar e começa sozinha">Na fila</button></div></div>` : ''}
      <p class="pal-hint">${hasPerms(ag) ? esc(PERMS[palState.perm].desc) + ' ' : ''}${palState.queue ? 'Enter põe na fila e, quando um agente terminar, inicia' : 'Enter inicia'} <code>${esc(AGENTS[ag].cmd)}</code> ${palState.inPlace ? 'direto na pasta' : 'num worktree novo'} do ${esc(pn)}.${agents.length > 1 ? ' ⌥Tab troca o agente.' : ''}</p>`
      : `<p class="pal-warn">Nenhum agente encontrado nesta máquina. Instale o Claude Code (<code>curl -fsSL https://claude.ai/install.sh | bash</code>) e abra esta janela de novo.</p>`}`;
    return;
  }
  const q = norm(palq.value.trim()), t = cur();
  const actions = [
    { label: 'Nova tarefa', hint: '⌘N', run: () => openPalette('new'), keep: true },
    ...recipes().map(r => ({ label: 'Receita: ' + r.name, run: () => useRecipe(r), keep: true })),
    { label: 'Abrir arquivo do projeto', hint: '⌘P', run: () => openPalette('file'), keep: true },
    { label: 'Buscar em todos os arquivos', hint: '⇧⌘F', run: () => openPalette('grep'), keep: true },
    ...(t && activeFile(t) ? extEditors.map(x => ({ label: `Abrir ${baseName(activeFile(t).path)} no ${shortEd(x.name)}`, hint: x.id === (extEditor() || {}).id ? '⌥⌘O' : '', run: () => openExternal(x.id) })) : []),
    { label: 'Ir para a próxima que precisa de você', hint: '⌘J', run: next },
    ...(t ? [
      { label: 'Renomear tarefa atual', hint: 'F2', run: () => startRename(t.id, 'side') },
      { label: t.pinned ? 'Desafixar tarefa atual' : 'Fixar tarefa atual no topo', run: () => { t.pinned = !t.pinned; save(); vt(render); } }] : []),
    ...(isReal(t) ? [t.running ? { label: 'Parar o agente desta tarefa', run: () => stopTask(t) } : { label: 'Retomar o agente desta tarefa', run: () => resumeTask(t) }] : []),
    { label: ui.group === 'state' ? 'Agrupar tarefas por projeto' : 'Agrupar tarefas por estado', run: () => { ui.group = ui.group === 'state' ? 'project' : 'state'; save(); vt(render); } },
    { label: 'Mostrar ou ocultar o painel de apoio', run: () => { ui.companion = !ui.companion; save(); render(); } },
    { label: 'Alternar aparência clara e escura', run: () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') },
    ...(T ? [] : [{ label: 'Restaurar dados de exemplo', run: () => { try { localStorage.removeItem(STORE); } catch (e) {} location.reload(); } }])
  ].filter(a => norm(a.label).includes(q));
  const found = tasks.filter(x => !x.archived && norm(x.title + ' ' + P(x.project).name).includes(q)).map(x => ({ label: x.title, proj: P(x.project), run: () => select(x.id) }));
  palState.items = [...actions, ...found];
  palState.idx = Math.min(palState.idx, Math.max(palState.items.length - 1, 0));
  let h = '', i = 0;
  if (actions.length) h += '<div class="pal-sec">Ações</div>';
  for (const a of actions) h += `<button class="pal-item" role="option" data-act="pal-run" data-i="${i}" aria-selected="${i++ === palState.idx}"><span>${esc(a.label)}</span>${a.hint ? `<kbd>${a.hint}</kbd>` : ''}</button>`;
  if (found.length) h += '<div class="pal-sec">Tarefas</div>';
  for (const f of found) h += `<button class="pal-item" role="option" data-act="pal-run" data-i="${i}" aria-selected="${i++ === palState.idx}">${projIcon(f.proj, 16)}<span>${esc(f.label)}</span><small>${esc(f.proj.name)}</small></button>`;
  $('pal-list').innerHTML = h || '<div class="pal-none">Nada encontrado. Tente o nome de uma tarefa ou de um projeto.</div>';
  const selEl = $('pal-list').querySelector('[aria-selected="true"]');
  if (selEl) selEl.scrollIntoView({ block: 'nearest' });
}
async function renderFiles() {
  $('pal-new').hidden = true; $('pal-list').hidden = false;
  const pid = curPid(), q = norm(palq.value.trim()).replace(/\s+/g, '');
  const all = await projectFiles(pid);
  if (palState.mode !== 'file') return;
  let list;
  if (!q) {
    const recent = (ui.recent[pid] || []).filter(f => all.includes(f));
    list = [...recent, ...all.filter(f => !recent.includes(f))].slice(0, 60);
  } else {
    list = all.map(f => [f, fuzzy(q, f)]).filter(x => x[1] >= 0).sort((a, b) => b[1] - a[1]).slice(0, 60).map(x => x[0]);
  }
  palState.items = list.map(f => ({ run: () => openFile(f) }));
  palState.idx = Math.min(palState.idx, Math.max(list.length - 1, 0));
  const recentSet = new Set(ui.recent[pid] || []);
  $('pal-list').innerHTML = list.length ? list.map((f, i) => {
    const name = f.split('/').pop(), dir = f.slice(0, -name.length).replace(/\/$/, '');
    return `<button class="pal-item" role="option" data-act="pal-run" data-i="${i}" aria-selected="${i === palState.idx}">${icon('file', 15)}<span class="pf"><b>${esc(name)}</b>${dir ? `<small>${esc(dir)}</small>` : ''}</span>${!q && recentSet.has(f) ? '<small>recente</small>' : ''}</button>`;
  }).join('') : `<div class="pal-none">${all.length ? 'Nenhum arquivo com esse nome.' : (P(pid).path ? 'Nenhum arquivo encontrado na pasta do projeto.' : 'Este projeto ainda não tem pasta. Adicione o projeto pela pasta para abrir arquivos.')}</div>`;
  const selEl = $('pal-list').querySelector('[aria-selected="true"]');
  if (selEl) selEl.scrollIntoView({ block: 'nearest' });
}
function runPalette(i) {
  const it = palState.items[i];
  if (!it) return;
  if (!it.keep) pal.close();
  it.run();
}
pal.addEventListener('keydown', e => {
  if (e.target.id !== 'pal-pq') return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); togglePalProj(false); return; }
  if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault(); e.stopPropagation();
  const rows = [...$('pal-pp-list').querySelectorAll('.pal-item')];
  if (!rows.length) return;
  let i = rows.findIndex(r => r.getAttribute('aria-selected') === 'true');
  if (e.key === 'Enter') { rows[Math.max(0, i)].click(); return; }
  i = e.key === 'ArrowDown' ? (i + 1) % rows.length : (i <= 0 ? rows.length - 1 : i - 1);
  rows.forEach((r, k) => r.setAttribute('aria-selected', k === i));
  rows[i].scrollIntoView({ block: 'nearest' });
});
palq.addEventListener('input', () => { palState.idx = 0; palState.mode === 'grep' ? runGrep() : renderPalette(); });
palq.addEventListener('keydown', e => {
  if (palState.mode === 'new') {
    if (e.key === 'Enter' && palq.value.trim() && palState.agent) { const v = palq.value.trim(); pal.close(); createTask(v, palState.project, palState.agent, palState.perm, palState.inPlace, { versions: palState.versions || 1, model: palState.model || '', queue: !!palState.queue }); }
    else if (e.key === 'Tab' && e.altKey) {
      e.preventDefault();
      const list = AGENT_ORDER.filter(isInstalled); if (list.length < 2) return;
      palState.agent = list[(list.indexOf(palState.agent) + (e.shiftKey ? list.length - 1 : 1)) % list.length]; renderPalette();
    }
    return;
  }
  if (e.key === 'Escape' && palq.value && (palState.mode === 'file' || palState.mode === 'grep')) {
    e.preventDefault(); palq.value = ''; palState.idx = 0; palState.mode === 'grep' ? runGrep() : renderPalette();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = palState.items.length; if (!n) return;
    palState.idx = (palState.idx + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; renderPalette();
  } else if (e.key === 'Enter') { e.preventDefault(); runPalette(palState.idx); }
});
pal.addEventListener('click', e => { if (e.target === pal) pal.close(); });

/* Aparência */
function setTheme(pref) {
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.pref = pref;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  try { localStorage.setItem('proto-theme', pref); } catch (e) {}
  document.querySelectorAll('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', b.dataset.themeSet === pref));
  try { retheme(); } catch (e) {}
  if (window.__TAURI__) window.__TAURI__.window.getCurrentWindow().setTheme(pref === 'system' ? null : pref).catch(() => {});
}
setTheme(document.documentElement.dataset.pref);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (document.documentElement.dataset.pref === 'system') setTheme('system'); });
