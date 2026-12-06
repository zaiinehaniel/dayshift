/* Eventos */
document.addEventListener('pointerdown', e => { if (!pop.hidden && !e.target.closest('#pop') && !e.target.closest(OPENERS)) closePop(); });
document.addEventListener('click', e => {
  if (e.target.closest('#rename')) return;
  const th = e.target.closest('[data-theme-set]');
  if (th) return setTheme(th.dataset.themeSet);
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.tagName === 'A') e.preventDefault();
  const d = el.dataset, t = cur(), task = d.id && tasks.find(x => x.id === d.id);
  switch (d.act) {
    case 'select': if (e.detail === 2 && e.target.closest('.t-title')) startRename(d.id, 'side'); else select(d.id); break;
    case 'rename-title': if (e.detail === 2) startRename(t.id, 'title'); break;
    case 'filter-set': setFilter(d.id); break;
    case 'proj-switch': ui.popKey === 'projs' ? closePop() : projSwitchPop(); break;
    case 'collapse': ui.collapsed[d.k] = !ui.collapsed[d.k]; save(); renderSidebar(); break;
    case 'toggle-sidebar': ui.sidebar = !ui.sidebar; render(); break;
    case 'toggle-companion': ui.companion = !ui.companion; save(); render(); break;
    case 'tab': ui.tab = d.t; renderCompanion(); break;
    case 'file': ui.file = +d.i; renderCompanion(); break;
    case 'open-file': openFile(d.f); break;
    case 'save-file': saveFile(); break;
    case 'quick-open': openPalette('file'); break;
    case 'resume': closePop(); { const x = task || t; if (x !== t) select(x.id); resumeTask(x); } break;
    case 'stop': closePop(); stopTask(task || t); break;
    case 'rm-wt': closePop(); removeWorktree(task); break;
    case 'b-go': T.core.invoke('browser_go', { action: d.v }).catch(() => {}); break;
    case 'update': installUpdate(); break;
    case 'ask-term': answerPermission(t, 'terminal'); break;
    case 'shell': toggleShell(t); break;
    case 'onb-next': ob.step = 2; renderOnb(); break;
    case 'onb-back': ob.step = 1; renderOnb(); break;
    case 'onb-done': finishOnboarding(); break;
    case 'onb-folder': finishOnboarding(); addProject(); break;
    case 'sheet-close': sheet.close(); break;
    case 'model-pop': if (t) ui.popKey === 'model' ? closePop() : modelPop(t, above(el)); break;
    case 'set-model': closePop(); setModel(task || t, d.v); break;
    case 'plan-ok': if (t) answerPlan(t, d.v); break;
    case 'plan-no': if (t) answerPlan(t, null); break;
    case 'q-pick': if (t) pickOption(t, +d.q, +d.o); break;
    case 'q-send': if (t) answerQuestions(t); break;
    case 'hist-pop': if (t) ui.popKey === 'hist' ? closePop() : histPop(t, el.closest('#pop') ? $('cp-model') : el); break;
    case 'hist-open': if (t) switchSession(t, d.v); break;
    case 'chat-new': if (t) { closePop(); switchSession(t, null); } break;
    case 'ctx-toggle': if (t) { const c = chatOf(t), f = ctxFile(t); c.ctxOff = c.ctxOff === f ? null : f; paintBar(t); } break;
    case 'att-rm': if (t) { const c = chatOf(t); c.attach.splice(+d.i, 1); paintAttach(t); paintComposer(t); } break;
    case 'use-pop': ui.popKey === 'use' ? closePop() : (refreshUsage(), usePop(el)); break;
    case 'use-refresh': refreshUsage(true).then(() => { if (ui.popKey === 'use') usePop($('side-use')); }); break;
    case 'rw-pop': if (t) rewindPop(t, +d.i, el); break;
    case 'rw-go': if (t) { const redo = d.redo; rewindTo(t, +d.i, d.v === 'files').then(() => { if (redo) sendChat(t); }); } break;
    case 'cq-rm': if (t) { chatOf(t).queue.splice(+d.i, 1); paintQueue(t); } break;
    case 'cq-edit': if (t) { const c = chatOf(t), m = c.queue.splice(+d.i, 1)[0], inp = $('chat-input'); if (m) { inp.value = c.draft = m.text || ''; c.attach = m.images || []; paintAttach(t); growInput(); } paintQueue(t); paintComposer(t); inp.focus(); } break;
    case 'lim-now': if (t) continueTask(t); break;
    case 'lim-cancel': if (t) { t.limitResume = null; save(); setState(t, 'done', 'Sua vez'); renderChat(t); } break;
    case 'pr-ask': if (t) askPR(t); break;
    case 'pr-ship': if (t) { t.autoMerge = true; askPR(t); toast('Entregando: commit e PR agora; junta quando as verificações passarem.'); } break;
    case 'pr-auto': if (t) { t.autoMerge = !!d.v; save(); paintDeliver(t); if (t.autoMerge) pollPR(t); } break;
    case 'pr-merge': if (t) mergePR(t); break;
    case 'pr-fix': if (t) deliverMsg(t, { text: 'As verificações do PR falharam. Veja com `gh pr checks` e os logs com `gh run view --log-failed`, corrija e envie de novo para o mesmo PR.' }); break;
    case 'dl-diff': ui.companion = true; ui.tab = 'diff'; save(); render(); break;
    case 'qa-allow': { const x = tasks.find(y => y.id === d.id); if (x) answerPermission(x, 'once'); break; }
    case 'qa-deny': { const x = tasks.find(y => y.id === d.id); if (x) answerPermission(x, 'deny'); break; }
    case 'qa-plan': { const x = tasks.find(y => y.id === d.id); if (x) answerPlan(x, 'acceptEdits'); break; }
    case 'ver-compare': if (t) compareVersions(t); break;
    case 'ver-open': if (sheet.open) sheet.close(); select(d.id); break;
    case 'ver-keep': keepVersion(d.id); break;
    case 'rc-use': { const r = recipes()[+d.i]; if (r) { palq.value = r.text; palState.perm = r.perm || palState.perm; palState.model = r.model || ''; renderPalette(); palq.focus(); palq.setSelectionRange(palq.value.length, palq.value.length); } break; }
    case 'rc-save': saveRecipe(); break;
    case 'pal-vers': palState.versions = +d.v; renderPalette(); palq.focus(); break;
    case 'rc-del': recipes().splice(+d.i, 1); save(); $('pf-recipes').innerHTML = recipesPrefsHTML(); break;
    case 'rc-add': recipes().push({ id: 'r' + Date.now().toString(36), cmd: '', name: 'Nova receita', text: '', perm: '' }); save(); $('pf-recipes').innerHTML = recipesPrefsHTML(); break;
    case 'tl-full': if (t && d.tid && !getSelection().toString()) { const c = chatOf(t); c.open.set(d.tid, !c.open.get(d.tid)); el.classList.toggle('full'); el.title = el.classList.contains('full') ? 'Clique para recolher' : 'Clique para ver tudo'; } break;
    case 'ac-pick': pickAc(+d.i); break;
    case 'ac-insert': insertInChat(d.v); break;
    case 'chat-btn': if (t) { const c = chatOf(t); c.busy && t.running && !$('chat-input').value.trim() ? interruptChat(t) : sendChat(t); } break;
    case 'pf-font': settings().font = +d.v; for (const x of terms.values()) x.term.options.fontSize = +d.v; fitAll(); save(); renderPrefs(); break;
    case 'pf-scan': openOnboarding(2, 'prefs'); break;
    case 'pf-update': checkUpdate(true); break;
    case 'grep-open': openPalette('grep'); break;
    case 'grep-opt': grepState[d.v] = !grepState[d.v]; runGrep(); palq.focus(); break;
    case 'ed-tab': cur().active = d.f; renderCompanion(); break;
    case 'ed-close': closeTab(d.f); break;
    case 'ed-discard': closeTab(cur().active, true); break;
    case 'ed-keep': activeFile(cur()).closing = false; paintEdChrome(); break;
    case 'ed-save-close': { const path = cur().active; saveFile(() => closeTab(path, true)); break; }
    case 'ed-preview': activeFile(cur()).preview = d.v === '1'; renderCompanion(); break;
    case 'ed-find': ed && ed.find(); break;
    case 'ed-line': ed && ed.gotoLine(); break;
    case 'ed-external': openExternal(); break;
    case 'port': if (isReal(t)) { t.url = 'localhost:' + d.p; ui.tab = 'browser'; ui.companion = true; save(); render(); break; }
      t.url = 'localhost:' + d.p + (t.page === 'cmv' && d.p === '3000' ? '/cmv?mes=2026-11' : ''); ui.tab = 'browser'; ui.companion = true; render(); break;
    case 'merge': mergeTask(task || t); break;
    case 'pr': if (isReal(t)) openPR(t); else { t.pr = 'PR #231 aberto · verificações em andamento'; renderCompanion(); } break;
    case 'pr-open': t.url = t.prUrl; ui.tab = 'browser'; ui.companion = true; save(); render(); break;
    case 'answer': answer(d.v); break;
    case 'perm-pick': if (t && t.ask) answerPermission(t, d.v, d.v === 'deny' ? ($('x-reject') || {}).value?.trim() || '' : ''); break;
    case 'focus-off': if (t) setFocus(t, false); break;
    case 'set-effort': if (t) { setEffort(t, d.v); settingsPop(t); } break;
    case 'set-chatfs': setChatFs(+d.v); if (t) settingsPop(t); break;
    case 'think-toggle': if (t) { toggleThinking(t); if (ui.popKey === 'cps' && !pop.hidden) settingsPop(t); } break;
    case 'cp-settings': if (t) ui.popKey === 'cps' && !pop.hidden ? closePop() : settingsPop(t); break;
    case 'cp-attach': if (t) attachFiles(t); break;
    case 'cp-at': startToken('@'); break;
    case 'cp-slash': startToken('/'); break;
    case 'sg-pick': if (t) pickSugg(t, +d.i); break;
    case 'qa-say': if (t) deliverMsg(t, { text: d.v }); break;
    case 'qa-redo': if (t) rewindPop(t, +d.i, el, true); break;
    case 'c-more': if (t) showMore(t); break;
    case 'away-x': if (t) { chatOf(t).away = null; renderChat(t); } break;
    case 'away-go': { const m = $('c-new'); if (m) m.scrollIntoView({ block: 'start', behavior: 'smooth' }); break; }
    case 'ctx-compact': if (t) deliverMsg(t, { text: '/compact' }); break;
    case 'ctx-handoff': if (t) startHandoff(t); break;
    case 'copy-item': {
      const it = t && chatOf(t).items[+d.i];
      if (it) navigator.clipboard.writeText(it.text || '').then(() => toast('Copiado')).catch(() => toast('Não deu para copiar'));
      break;
    }
    case 'c-down': $('chat-log').scrollTo({ top: $('chat-log').scrollHeight, behavior: 'smooth' }); break;
    case 'c-copy': {
      const pre = el.closest('pre'), txt = [...pre.childNodes].filter(n => n !== el).map(n => n.textContent).join('');
      navigator.clipboard.writeText(txt).then(() => { el.textContent = 'Copiado'; setTimeout(() => (el.textContent = 'Copiar'), 1200); }).catch(() => toast('Não deu para copiar'));
      break;
    }
    case 'deny': deny(); break;
    case 'next': next(); break;
    case 'palette': openPalette('cmd'); break;
    case 'new': openPalette('new'); break;
    case 'pal-run': runPalette(+d.i); break;
    case 'pal-proj-open': togglePalProj(!palState.projOpen); break;
    case 'pal-proj': palState.projOpen = false; palState.project = d.id; palState.agent = agentFor(d.id); palState.perm = permFor(d.id); renderPalette(); palq.focus(); break;
    case 'pal-perm': palState.perm = d.v; renderPalette(); palq.focus(); break;
    case 'pal-place': palState.inPlace = !!d.v; renderPalette(); palq.focus(); break;
    case 'pal-queue': palState.queue = !!d.v; renderPalette(); palq.focus(); break;
    case 'q-now': if (t && t.state === 'queued') { startQueued(t); renderMain(); } break;
    case 'q-cancel': if (t && t.state === 'queued') { t.queued = null; setState(t, 'done', 'Saiu da fila'); setArchived([t], true); } break;
    case 'perm-pop': permPop(task || t, d.id ? () => ({ x: innerWidth / 2 - 150, y: 120 }) : el.closest('.composer') ? above(el) : below(el)); break;
    case 'set-perm': closePop(); setPerm(task || t, d.v); break;
    case 'pal-agent': palState.agent = d.id; renderPalette(); palq.focus(); break;
    case 'view': ui.popKey === 'view' ? closePop() : viewPop(); break;
    case 'group': ui.group = d.v; save(); renderSidebar(); viewPop(); break;
    case 'task-menu': ui.popKey === 'task:' + d.id ? closePop() : taskMenu(d.id, below(el)); break;
    case 'rename': startRename(d.id, 'side'); break;
    case 'pin': closePop(); task.pinned = !task.pinned; save(); vt(render); break;
    case 'archive': closePop(); setArchived([task], true); break;
    case 'end': closePop(); endTask(task); break;
    case 'unarchive': closePop(); setArchived([task], false); break;
    case 'archive-done': setArchived(tasks.filter(x => x.state === 'done' && !x.archived && (!ui.filter || x.project === ui.filter)), true); break;
    case 'move': closePop(); task.project = d.v; save(); vt(render); break;
    case 'proj-edit': ui.popKey === 'proj:' + d.id ? closePop() : projPop(d.id); break;
    case 'proj-add': closePop(); addProject(); break;
    case 'pe-agent': P(ui.popProj).agent = d.v; projChanged(true); break;
    case 'pe-finish': P(ui.popProj).finish = d.v === 'merge' ? 'merge' : undefined; projChanged(true); renderCompanionHead(); break;
    case 'pe-mode': {
      const p = P(ui.popProj);
      if (d.v === 'custom') { $('pe-file').click(); break; }
      p.mode = d.v;
      projChanged(true); break;
    }
    case 'pe-remove': { const id = ui.popProj; closePop(); projects = projects.filter(p => p.id !== id); if (ui.filter === id) ui.filter = null; save(); render(); break; }
    case 'pop-close': closePop(); break;
  }
});
document.addEventListener('click', e => { if (e.target.closest('.md-prev a')) e.preventDefault(); }, true);
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'pal-pq') { $('pal-pp-list').innerHTML = palProjRows(e.target.value); return; }
  if (id === 'pj-q') { $('pj-list').innerHTML = projRows(e.target.value); return; }
  if (id === 'pe-name') { const p = P(ui.popProj); p.name = e.target.value.trim() || p.name; projChanged(false); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'pe-file' && e.target.files[0]) loadCustomLogo(e.target.files[0]);
  else if (e.target.id === 'show-arch') { ui.showArchived = e.target.checked; save(); renderSidebar(); }
});
document.addEventListener('focusout', e => { if (e.target.id === 'rename') endRename(true); });
document.addEventListener('contextmenu', e => {
  const row = e.target.closest('.task'), pr = e.target.closest('.proj');
  if (!row && !pr) return;
  e.preventDefault();
  if (row) taskMenu(row.dataset.id, () => ({ x: e.clientX, y: e.clientY })); else projPop(pr.dataset.id);
});
document.addEventListener('keydown', e => {
  if (e.defaultPrevented) return;
  const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
  if (e.target.id === 'b-url') {
    if (e.key === 'Enter' && e.target.value.trim()) { const t = cur(); t.url = e.target.value.trim(); browserKey = ''; save(); e.target.blur(); renderCompanion(); }
    if (!mod) return;
  }
  if (e.target.id === 'rename') { if (e.key === 'Enter') endRename(true); else if (e.key === 'Escape') endRename(false); return; }
  if (e.target.id === 'pj-q' && (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const rows = [...$('pj-list').querySelectorAll('.proj')];
    if (!rows.length) return;
    let i = rows.findIndex(r => r.classList.contains('kb'));
    if (e.key === 'Enter') { const r = rows[Math.max(0, i)]; setFilter(r.dataset.id); return; }
    rows.forEach(r => r.classList.remove('kb'));
    i = e.key === 'ArrowDown' ? (i + 1) % rows.length : (i <= 0 ? rows.length - 1 : i - 1);
    rows[i].classList.add('kb'); rows[i].scrollIntoView({ block: 'nearest' });
    return;
  }
  if (mod && !e.altKey && (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '0')) { e.preventDefault(); stepChatFs(e.key === '-' ? -1 : e.key === '0' ? 0 : 1); return; }
  if (mod && key === 'k') { e.preventDefault(); pal.open ? pal.close() : openPalette('cmd'); return; }
  if (mod && key === 'j') { e.preventDefault(); next(); return; }
  if (mod && key === ',') { e.preventDefault(); openPrefs(); return; }
  if (e.ctrlKey && e.code === 'Backquote') { e.preventDefault(); toggleShell(cur()); return; }
  if (mod && key === 'p') { e.preventDefault(); pal.open && palState.mode === 'file' ? pal.close() : openPalette('file'); return; }
  if (mod && key === 's' && ui.tab === 'editor') { e.preventDefault(); saveFile(); return; }
  if (mod && e.shiftKey && key === 'f') { e.preventDefault(); pal.open && palState.mode === 'grep' ? pal.close() : openPalette('grep'); return; }
  if (mod && e.altKey && e.code === 'KeyO') { e.preventDefault(); openExternal(); return; }
  const af = ui.tab === 'editor' && ui.companion && !pal.open ? activeFile(cur()) : null;
  if (mod && af && !af.preview && ed && (key === 'f' || key === 'l')) { e.preventDefault(); key === 'f' ? ed.find() : ed.gotoLine(); return; }
  if (pal.open) return;
  if (e.key === 'Escape' && !pop.hidden) { closePop(); return; }
  if (e.key === 'Escape' && cur() && cur().ask && cur().ask.real) { e.preventDefault(); deny(); return; }
  if (permKey(e)) return;
  if (e.target.closest && e.target.closest('.cm-editor, .xterm')) return;
  if (e.key === 'F2') { e.preventDefault(); startRename(ui.sel, 'side'); return; }
  if (e.target.classList.contains('task') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(e.target.dataset.id); return; }
  if (e.key === 'Enter') {
    const t = cur();
    if (!t) return;
    if (e.target.id === 'ask-input') { if (e.target.value.trim()) answer(e.target.value.trim()); return; }
    if (t.ask && t.ask.type === 'permission' && !e.target.closest('button, input, textarea, a, #pop')) { e.preventDefault(); answer('uma vez'); }
    if (t.ask && (t.ask.type === 'plan' || t.ask.type === 'questions') && !e.target.closest('button, input, textarea, a, #pop')) { const b = $('ask-ok'); if (b && !b.disabled) { e.preventDefault(); b.click(); } }
  }
});
new MutationObserver(syncBrowser).observe(pop, { attributes: true, attributeFilter: ['hidden'] });
new MutationObserver(syncBrowser).observe(pal, { attributes: true, attributeFilter: ['open'] });
new ResizeObserver(fitAll).observe($('xterm-host'));
new ResizeObserver(fitAll).observe($('shell-host'));
new MutationObserver(syncBrowser).observe($('sheet'), { attributes: true, attributeFilter: ['open'] });
new ResizeObserver(() => syncBrowser()).observe($('c-body'));
addEventListener('beforeunload', () => { if (T) T.core.invoke('browser_hide').catch(() => {}); });
mqMid.addEventListener('change', () => { if (mqMid.matches) ui.companion = false; render(); });
mqSmall.addEventListener('change', () => { ui.sidebar = !mqSmall.matches; render(); });

if (T) T.core.invoke('detect_editors').then(list => { extEditors = list; if (ui.tab === 'editor') paintEdChrome(); }).catch(() => {});
if (window.__TAURI__) {
  window.__TAURI__.core.invoke('detect_agents').then(list => {
    installed = Object.fromEntries(list.map(a => [a.id, a.path]));
    render(); if (pal.open) renderPalette();
    if (sheet.open && sheet.dataset.kind === 'onb' && ob.step === 1) renderOnb();
    if (!ui.onboarded && !projects.length) openOnboarding(1);
  }).catch(() => {}).finally(() => { agentsReady = true; takeOpenUrls(); });
}
const qp = new URLSearchParams(location.search);
if (qp.get('agents') != null) installed = Object.fromEntries(qp.get('agents').split(',').filter(Boolean).map(a => [a, '/usr/local/bin/' + a]));
if (T && !qp.get('demo')) { tasks.length = 0; ui.sel = null; }
if (!qp.has('fresh')) load();
applyChatFs();
if (qp.get('tab')) ui.tab = qp.get('tab');
if (qp.get('group')) ui.group = qp.get('group');
render();
const demo = qp.get('demo');
if (demo === 'approved') answer('uma vez');
if (demo === 'palette') openPalette('cmd');
if (demo === 'new') openPalette('new');
if (demo === 'project') projPop('mesa');
if (demo === 'menu') taskMenu('pag', below(document.querySelector('.task[data-id="pag"]')));
if (demo === 'view') viewPop();
if (demo === 'editor') { openFile('README.md'); openFile('apps/custos/models/entrada.py'); openFile('apps/custos/services/cmv.py'); }
if (demo === 'find') { openFile('apps/custos/services/cmv.py'); requestAnimationFrame(() => { ed.find(); const i = document.querySelector('.cm-search input[name=search]'); i.value = 'frete'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }); }
if (demo === 'line') { openFile('apps/custos/services/cmv.py'); requestAnimationFrame(() => ed.gotoLine()); }
if (demo === 'md') { openFile('README.md'); activeFile(cur()).preview = true; renderCompanion(); }
if (demo === 'grep') { openPalette('grep'); palq.value = qp.get('q') || 'frete'; runGrep(); }
if (demo === 'close') { openFile('apps/custos/services/cmv.py'); const f = activeFile(cur()); f.dirty = true; f.closing = true; renderCompanion(); }
if (demo === 'files') { ui.recent.mesa = ['apps/custos/models/entrada.py', 'apps/custos/services/cmv.py']; openPalette('file'); if (qp.get('q')) { palq.value = qp.get('q'); renderPalette(); } }
if (demo === 'rename') startRename('nfe', 'side');
