/* Barra lateral */
const STATE_LABEL = { needs: 'precisa de você', working: 'trabalhando', queued: 'na fila', done: 'pronta' };
function stateBadge(t) {
  if (t.state === 'needs') return '<i class="sb sb-needs"></i>';
  if (t.state === 'working') return '<i class="sb sb-work"><i class="spin"></i></i>';
  if (t.state === 'queued') return '<i class="sb sb-queued"></i>';
  return `<i class="sb sb-done">${icon('check', 9)}</i>`;
}
function taskRow(t) {
  const p = P(t.project);
  const st = `<span class="av" title="${esc(p.name)} · ${STATE_LABEL[t.state]}">${projIcon(p, 22)}${stateBadge(t)}</span>`;
  const title = ui.editing === t.id && ui.editWhere === 'side'
    ? `<input class="t-edit" id="rename" value="${esc(t.title)}" aria-label="Nome da tarefa">`
    : `<span class="t-title">${esc(t.title)}</span>`;
  const sub = `<span class="t-sub"><span>${esc(t.status)}</span></span>${t.state === 'needs' && t.ask && t.ask.chat ? quickActs(t) : ''}`;
  return `<div class="task st-${t.state}${t.archived ? ' archived' : ''}" role="button" tabindex="0" data-act="select" data-id="${t.id}" aria-current="${t.id === ui.sel}" style="view-transition-name:task-${t.id}">
    ${st}${title}<span class="t-end">${t.pinned ? `<span class="t-pin" title="Fixada">${icon('pin', 13)}</span>` : ''}<span class="t-agent" title="${esc(agentName(t.agent))}">${agentMark(t.agent, 12, true)}</span><span class="t-when num">${esc(whenOf(t))}</span><button class="t-more" data-act="task-menu" data-id="${t.id}" aria-label="Opções de ${esc(t.title)}">${icon('more', 16)}</button></span>
    ${sub}</div>`;
}
function quickActs(t) {
  const a = t.ask, b = (act, label, go) => `<button class="${go ? 'go' : ''}" data-act="${act}" data-id="${t.id}">${label}</button>`;
  if (a.type === 'plan') return `<span class="t-acts">${b('qa-plan', 'Aprovar plano', true)}${b('select', 'Ver')}</span>`;
  if (a.type === 'questions') return `<span class="t-acts">${b('select', 'Responder', true)}</span>`;
  return `<span class="t-acts">${b('qa-allow', 'Permitir', true)}${b('qa-deny', 'Negar')}</span>`;
}
const sorted = (list, byState) => list.slice().sort((a, b) => (!!b.pinned - !!a.pinned) || (byState ? stateOrder[a.state] - stateOrder[b.state] : 0));
function groupHeader(key, labelHTML, n, extra = '') {
  return `<div class="group-h"><button class="group-t" data-act="collapse" data-k="${key}" aria-expanded="${!ui.collapsed[key]}">${icon('fwd', 12)}<span>${labelHTML}</span>${n == null ? '' : `<span class="num">${n}</span>`}</button>${extra}</div>`;
}
function renderSidebar() {
  let h = '';
  const vis = tasks.filter(t => !t.archived && (!ui.filter || t.project === ui.filter));
  if (ui.group === 'state') {
    for (const [state, label, emptyText] of stateGroups) {
      const list = sorted(vis.filter(t => t.state === state));
      if (!list.length && !emptyText) continue;
      h += groupHeader(state, label, list.length, state === 'done' && list.length ? '<button class="group-a" data-act="archive-done">Arquivar</button>' : '');
      if (ui.collapsed[state]) continue;
      h += list.length ? list.map(t => taskRow(t)).join('') : `<div class="group-empty">${emptyText}</div>`;
    }
  } else {
    for (const p of projects) {
      const list = sorted(vis.filter(t => t.project === p.id), true);
      if (!list.length) continue;
      h += groupHeader('p:' + p.id, `${projIcon(p, 13)}${esc(p.name)}`, list.length);
      if (!ui.collapsed['p:' + p.id]) h += list.map(t => taskRow(t)).join('');
    }
    if (!vis.length) h += '<div class="group-empty">Nenhuma tarefa aqui.</div>';
  }
  if (ui.showArchived) {
    const arch = tasks.filter(t => t.archived && (!ui.filter || t.project === ui.filter));
    h += groupHeader('archived', 'Arquivadas', arch.length);
    if (!ui.collapsed.archived) h += arch.length ? arch.map(t => taskRow(t)).join('') : '<div class="group-empty">Nada arquivado.</div>';
  }
  $('side-list').innerHTML = h;
  renderProjSwitch();
  renderSideFoot();
}

/* Seletor de projeto: botão no topo da barra lateral que abre uma lista com busca. */
function renderProjSwitch() {
  const p = ui.filter && projects.find(x => x.id === ui.filter);
  const n = tasks.filter(t => !t.archived && (!p || t.project === p.id)).length;
  const el = $('proj-switch');
  el.innerHTML = `${p ? projIcon(p, 18) : icon('folder', 16)}<span class="ps-name">${p ? esc(p.name) : 'Todos os projetos'}</span><span class="num">${n}</span>${icon('fwd', 12).replace('class="ic"', 'class="ic ps-chev"')}`;
  el.title = 'Trocar de projeto';
  el.setAttribute('aria-expanded', ui.popKey === 'projs');
}
function projRows(q) {
  q = (q || '').trim().toLowerCase();
  const list = projects.filter(p => !q || p.name.toLowerCase().includes(q));
  const row = (id, iconHTML, name, n) => `<div class="proj"${id ? ` data-id="${id}"` : ''}><button class="proj-main" data-act="filter-set" data-id="${id}" aria-pressed="${(ui.filter || '') === id}">${iconHTML}<span>${name}</span><span class="num">${n}</span></button>${id ? `<button class="t-more" data-act="proj-edit" data-id="${id}" aria-label="Personalizar ${name}">${icon('more', 16)}</button>` : ''}</div>`;
  let h = q ? '' : row('', icon('folder', 18), 'Todos os projetos', tasks.filter(t => !t.archived).length);
  h += list.map(p => row(p.id, projIcon(p, 18), esc(p.name), tasks.filter(t => t.project === p.id && !t.archived).length)).join('');
  if (q && !list.length) h += '<div class="pj-none">Nenhum projeto com esse nome.</div>';
  return h;
}
function projSwitchPop() {
  const el = $('proj-switch');
  openPop('projs', `<input class="pj-q" id="pj-q" type="text" placeholder="Buscar projeto" autocomplete="off" spellcheck="false" aria-label="Buscar projeto">
    <div class="pj-list" id="pj-list">${projRows('')}</div>
    <div class="menu-sep"></div><button class="menu-item" data-act="proj-add">${icon('plus', 15)}Adicionar projeto</button>`, 'projs', below(el));
  renderProjSwitch();
  $('pj-q').focus();
  const on = $('pj-list').querySelector('.proj-main[aria-pressed="true"]');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function setFilter(id) { ui.filter = id || null; closePop(); renderSidebar(); }

/* Uso do plano do Claude (sessão de 5 h e semana): vem em toda resposta do agente e, sem agente
   rodando, do /usage, que é local e não gasta do limite. */
let planUse = (() => { try { return JSON.parse(localStorage.getItem('dayshift-plan-use') || 'null'); } catch (e) { return null; } })();
function setUsage(u) {
  planUse = { ...(planUse || {}), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)), when: Date.now() };
  try { localStorage.setItem('dayshift-plan-use', JSON.stringify(planUse)); } catch (e) {}
  renderUsage();
}
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function parseReset(str) {
  const m = /([A-Z][a-z]{2})\w* (\d+)(?:,? (\d{4}))?(?: at (\d+)(?::(\d+))?\s*(am|pm))?/i.exec(str || '');
  if (!m) { const h = /(\d+)(?::(\d+))?\s*(am|pm)/i.exec(str || ''); if (!h) return 0; const d = new Date(); d.setHours((+h[1] % 12) + (/pm/i.test(h[3]) ? 12 : 0), +(h[2] || 0), 0, 0); if (d < Date.now()) d.setDate(d.getDate() + 1); return +d; }
  const d = new Date(m[3] ? +m[3] : new Date().getFullYear(), MONTHS[m[1].toLowerCase()] ?? 0, +m[2], m[4] ? (+m[4] % 12) + (/pm/i.test(m[6]) ? 12 : 0) : 0, +(m[5] || 0));
  if (!m[3] && d < Date.now() - 864e5) d.setFullYear(d.getFullYear() + 1);
  return +d;
}
function parseUsageText(txt) {
  const out = {}, models = [];
  const ses = /Current session:\s*(\d+)% used(?:\s*·\s*resets ([^\n]+))?/i.exec(txt);
  if (ses) out.five = { u: +ses[1], at: parseReset(ses[2]) };
  const wk = /Current week \(all models\):\s*(\d+)% used(?:\s*·\s*resets ([^\n]+))?/i.exec(txt);
  if (wk) out.week = { u: +wk[1], at: parseReset(wk[2]) };
  for (const m of txt.matchAll(/Current week \((?!all models)([^)]+)\):\s*(\d+)% used/gi)) models.push({ name: m[1], u: +m[2] });
  if (models.length) out.models = models;
  out.sub = /subscription/i.test(txt);
  return out;
}
let usageBusy = false;
async function refreshUsage(force) {
  const expired = planUse && [planUse.five, planUse.week].some(x => x && x.at && x.at < Date.now() && x.at > planUse.when);
  if (!T || usageBusy || (!force && !expired && planUse && Date.now() - planUse.when < 4 * 60e3)) return;
  usageBusy = true;
  try { const p = parseUsageText(await T.core.invoke('chat_usage')); if (p.five || p.week) setUsage(p); } catch (e) {}
  finally { usageBusy = false; renderUsage(); }
}
function resetWhen(ms) {
  if (!ms) return '';
  const d = new Date(ms), now = new Date(), mins = Math.round((ms - Date.now()) / 60e3);
  if (mins <= 0) return 'já liberou';
  if (mins < 60) return `volta em ${mins} min`;
  const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `volta às ${hm}`;
  return `volta ${d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}, ${hm}`;
}
function useRow(label, x) {
  if (x.at && x.at < Date.now()) x = { u: 0, at: 0, fresh: true };
  const cls = x.u >= 90 ? ' hot' : x.u >= 75 ? ' warn' : '';
  return `<div class="su-row${cls}"><span>${esc(label)} <b>${x.u}%</b></span><span>${esc(x.fresh ? 'renovada' : resetWhen(x.at))}</span><span class="su-bar"><i style="width:${Math.min(100, Math.max(2, x.u))}%"></i></span></div>`;
}
function renderUsage() {
  const el = $('side-use');
  if (!T || !planUse || !(planUse.five || planUse.week)) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<div class="su-head">${agentMark('claude', 12, true)}Uso do Claude<small>${esc(relWhen(planUse.when) === 'agora' ? 'agora' : 'há ' + relWhen(planUse.when))}</small></div>${planUse.five ? useRow('Sessão', planUse.five) : ''}${planUse.week ? useRow('Semana', planUse.week) : ''}`;
  el.setAttribute('data-act', 'use-pop');
  el.setAttribute('role', 'button');
  el.setAttribute('title', 'Ver o uso do plano');
}
function usePop(el) {
  const u = planUse || {};
  const rows = [u.five && useRow('Sessão atual (5 h)', u.five), u.week && useRow('Semana, todos os modelos', u.week), ...(u.models || []).map(m => useRow('Semana, ' + m.name, { u: m.u, at: u.week && u.week.at }))].filter(Boolean).join('');
  openPop('use', `<h3>Uso do plano do Claude</h3>${rows || '<p class="pm-note">Ainda sem dados.</p>'}<p class="note">Conta o uso de todas as sessões do Claude Code, não só as do Dayshift.</p><button class="btn" data-act="use-refresh">Atualizar agora</button>`, 'sheet use-pop', r => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top - r.height - 8 }; });
}
setInterval(() => { refreshUsage(); renderUsage(); }, 60e3);
setTimeout(() => { renderUsage(); refreshUsage(); }, 800);

function renderSideFoot() {
  syncAttention();
  let txt;
  if (T) {
    const run = tasks.filter(t => t.running), mb = run.reduce((n, t) => n + (t.mem || 0), 0);
    txt = run.length ? `${run.length} ${run.length === 1 ? 'agente rodando' : 'agentes rodando'}${mb ? ' · ' + (mb >= 1000 ? (mb / 1000).toFixed(1).replace('.', ',') + ' GB' : mb + ' MB') : ''}` : 'Nenhum agente rodando';
  } else {
    const active = tasks.filter(t => t.state !== 'done');
    const gb = (active.reduce((n, t) => n + t.mem, 0) / 1000).toFixed(1).replace('.', ',');
    const paused = tasks.filter(t => t.state === 'done' && !t.archived).length;
    txt = `${active.length} agentes ativos · ${gb} GB${paused ? ` · ${paused} em pausa` : ''}`;
  }
  $('side-foot').innerHTML = `${icon('chip', 14)}<span class="num">${txt}</span>${update ? `<button class="upd" data-act="update" title="Instala a versão ${esc(update.version)} e reabre o Dayshift">Atualizar</button>` : ''}`;
}
