/* Claude Code como chat: o agente roda em stream-json e a conversa é desenhada aqui. O terminal da tarefa
   fica só para o shell. */
const chats = new Map();
/* Comandos, skills, modelos e conta, como o Claude Code respondeu ao initialize. Guardado para o
   autocompletar funcionar antes de abrir uma conversa. */
let ccMeta = (() => { try { return JSON.parse(localStorage.getItem('dayshift-cc-meta') || 'null'); } catch (e) { return null; } })();
function setMeta(m, cwd) {
  ccMeta = { cwd: cwd || '', commands: m.commands || [], models: m.models || [], account: m.account || null, version: m.claude_code_version || '' };
  try { localStorage.setItem('dayshift-cc-meta', JSON.stringify(ccMeta)); } catch (e) {}
}
const ctlWait = new Map();
let ctlSeq = 0;
function chatControl(t, request) {
  const id = 'r' + (++ctlSeq);
  return new Promise((ok, fail) => {
    ctlWait.set(id, { ok, fail });
    chatWrite(t, { type: 'control_request', request_id: id, request }).catch(e => { ctlWait.delete(id); fail(e); });
  });
}
const viewOf = t => isReal(t) ? 'chat' : 'term';
function chatOf(t) {
  let c = chats.get(t.id);
  if (!c) { c = { items: [], tools: new Map(), live: null, busy: false, loading: null, open: new Map(), draft: '' }; chats.set(t.id, c); }
  return c;
}
const chatWrite = (t, o) => T.core.invoke('chat_send', { id: t.id, line: JSON.stringify(o) });
const chatReply = (t, id, response) => chatWrite(t, { type: 'control_response', response: { subtype: 'success', request_id: id, response } });
const clip = (s, n = 4000) => s.length > n ? s.slice(0, n) + '\n…' : s;

/* A conversa gravada pelo Claude Code, para quem reabre o app com a tarefa pausada. */
const HIST_TAIL = 400;
function loadHistory(t) {
  const c = chatOf(t);
  return c.loading || (c.loading = (async () => {
    if (!t.sessionId || !T) return;
    let lines = [];
    // Só o fim da conversa: abre rápido mesmo em sessões enormes. O começo vem no "Carregar o início".
    try { const r = await T.core.invoke('chat_history', { session: t.sessionId, limit: c.full ? null : HIST_TAIL }); lines = r.lines || []; c.histMore = !!r.more; } catch (e) { return; }
    // No recarregar completo, o que já veio do histórico sai; fica só o que chegou ao vivo depois.
    const live = c.items.slice(c.histCount || 0); c.items = []; c.tools = new Map();
    for (const l of lines) { try { ingest(t, JSON.parse(l), true); } catch (e) {} }
    c.histCount = c.items.length;
    c.items.push(...live);
    c.live = null;
  })());
}

const blocksOf = m => typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content || []);
const resultText = x => typeof x === 'string' ? x : Array.isArray(x) ? x.map(b => b.type === 'text' ? b.text : b.type === 'image' ? '[imagem]' : '').join('\n') : '';
function ingest(t, o, past) {
  const c = chatOf(t);
  if (o.parent_tool_use_id) { if (!past) subagentStep(t, c, o); return; }
  if (o.isSidechain) return;
  switch (o.type) {
    case 'control_response': {
      const r = o.response || {}, w = ctlWait.get(r.request_id);
      if (r.request_id === 'init') {
        if (r.subtype === 'success') { setMeta(r.response || {}, t.cwd); c.meta = true; }
        // O esforço em uso (das configurações ou do --effort), para a barra da caixa mostrar o certo.
        chatControl(t, { subtype: 'get_settings' }).then(x => { const e = ((x || {}).effective || {}).effortLevel; if (e) { c.effort = e; if (cur() === t) paintBar(t); } }).catch(() => {});
      }
      else if (w) { ctlWait.delete(r.request_id); r.subtype === 'success' ? w.ok(r.response || {}) : w.fail(r.error || 'erro'); return; }
      else return;
      break;
    }
    case 'rate_limit_event': {
      const info = o.rate_limit_info || {}, w = info.unifiedWindows || {};
      if (info.status && !/^allowed/.test(info.status)) c.limitAt = (info.resetsAt || 0) * 1000;
      const take = x => x && x.utilization != null ? { u: Math.round(x.utilization * 100), at: (x.resetsAt || 0) * 1000 } : null;
      setUsage({ five: take(w.five_hour), week: take(w.seven_day) });
      return;
    }
    case 'system':
      if (o.subtype === 'init') {
        c.info = { model: o.model, mode: o.permissionMode, version: o.claude_code_version, skills: o.skills || [] };
        if (o.session_id && t.sessionId !== o.session_id) { t.sessionId = o.session_id; save(); }
      }
      else if (o.subtype === 'compact_boundary') { c.compacting = false; if (!past) c.ctxUsed = 0; c.items.push({ k: 'note', div: true, text: 'Conversa compactada' }); }
      else if (o.subtype === 'status') { c.compacting = o.status === 'compacting'; drawLiveSoon(t); return; }
      else return;
      break;
    case 'stream_event': return onDelta(t, c, o.event || {});
    case 'assistant': {
      c.live = null;
      if (o.uuid) c.lastUuid = o.uuid;
      const u = (o.message || {}).usage, used = u ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0) : 0;
      if (used) c.ctxUsed = used;
      for (const b of blocksOf(o.message || {})) {
        if (b.type === 'text' && b.text.trim()) { c.items.push({ k: 'text', text: b.text }); if (!past) sawPR(t, b.text); }
        else if (b.type === 'thinking' && (b.thinking || '').trim()) c.items.push({ k: 'think', text: b.thinking });
        else if (b.type === 'tool_use') { const it = { k: 'tool', id: b.id, name: b.name, input: b.input || {}, res: null }; c.items.push(it); c.tools.set(b.id, it); }
      }
      break;
    }
    case 'user': {
      if (o.isMeta) return;
      if (o.isReplay) {
        const it = [...c.items].reverse().find(x => x.k === 'user' && !x.uuid);
        if (it && o.uuid) { it.uuid = o.uuid; it.prev = c.lastUuid || null; }
        return;
      }
      const firstUser = past && blocksOf(o.message || {}).some(b => b.type === 'text' || b.type === 'image'), before = c.items.length, prevUuid = c.lastUuid;
      const data = o.tool_use_result || o.toolUseResult, pastImgs = [];
      for (const b of blocksOf(o.message || {})) {
        if (b.type === 'image' && past && b.source && b.source.data) { pastImgs.push(`data:${b.source.media_type};base64,${b.source.data}`); continue; }
        if (b.type === 'tool_result') {
          const it = c.tools.get(b.tool_use_id);
          if (it) { it.res = { text: resultText(b.content), err: !!b.is_error, data: data && typeof data === 'object' ? data : null }; if (!past && it.name === 'Bash') sawPR(t, it.res.text); }
        } else if (b.type === 'text') {
          const s = b.text || '';
          const cmd = s.match(/<command-name>([^<]*)<\/command-name>/);
          if (/^\[Request interrupted/.test(s)) { if ((c.items[c.items.length - 1] || {}).text !== 'Interrompido') c.items.push({ k: 'note', text: 'Interrompido' }); }
          // O texto de uma skill carregada vem como mensagem de usuário; quem chamou já aparece na conversa.
          else if (/^Base directory for this skill:/.test(s)) continue;
          else if (past && cmd) { const a = (s.match(/<command-args>([\s\S]*?)<\/command-args>/) || [])[1] || ''; c.items.push({ k: 'user', text: ('/' + cmd[1].replace(/^\//, '') + ' ' + a).trim() }); }
          else if (past && !/^\s*</.test(s)) c.items.push({ k: 'user', text: s });
        }
      }
      if (pastImgs.length) {
        const last = c.items[c.items.length - 1];
        if (last && last.k === 'user' && !last.imgs) last.imgs = pastImgs; else c.items.push({ k: 'user', text: '', imgs: pastImgs });
      }
      if (firstUser && c.items.length > before && c.items[c.items.length - 1].k === 'user' && o.uuid) Object.assign(c.items[c.items.length - 1], { uuid: o.uuid, prev: prevUuid || null });
      if (o.uuid && !firstUser) c.lastUuid = o.uuid;
      break;
    }
    case 'result': {
      c.live = null; c.busy = false;
      if (o.modelUsage) c.ctxWin = learnCtxWin(c, o.modelUsage) || c.ctxWin;
      if (o.total_cost_usd != null) c.cost = o.total_cost_usd;
      if (c.handoff && !past) { c.handoff = false; const it = [...c.items].reverse().find(x => x.k === 'text'); if (o.subtype === 'success' && it) setTimeout(() => handoff(t, it.text)); }
      if (c.stopping) { if ((c.items[c.items.length - 1] || {}).text !== 'Interrompido') c.items.push({ k: 'note', text: 'Interrompido' }); }
      else if ((o.subtype !== 'success' || o.is_error) && !past && limitHit(t, c, o)) {}
      else if (o.subtype !== 'success' || o.is_error) c.items.push({ k: 'note', err: true, text: String(o.result || (o.errors || []).join('\n') || 'O agente parou com erro.') });
      const stopped = c.stopping;
      c.stopping = false;
      if (t.state === 'working') setState(t, 'done', 'Sua vez');
      refreshDiffSoon(t);
      if (!past && !stopped) setTimeout(() => flushQueue(t), 0);
      break;
    }
    case 'control_request': return onChatRequest(t, o);
    case 'stderr': {
      const last = c.items[c.items.length - 1];
      if (last && last.k === 'note' && last.stderr) last.text = clip(last.text + '\n' + o.text, 3000);
      else c.items.push({ k: 'note', stderr: true, text: o.text });
      break;
    }
    default: return;
  }
  if (!past) drawChatSoon(t);
}
/* O que o subagente faz chega com parent_tool_use_id: vira a lista de passos dentro do card dele. */
function subagentStep(t, c, o) {
  const parent = c.tools.get(o.parent_tool_use_id);
  if (!parent || (o.type !== 'assistant' && o.type !== 'user')) return;
  const steps = parent.steps || (parent.steps = []);
  for (const b of blocksOf(o.message || {})) {
    if (o.type === 'assistant' && b.type === 'tool_use') steps.push({ id: b.id, name: b.name, input: b.input || {}, done: false });
    else if (b.type === 'tool_result') { const s = steps.find(x => x.id === b.tool_use_id); if (s) { s.done = true; s.err = !!b.is_error; } }
  }
  drawChatSoon(t);
}
const stepArg = inp => firstLine(inp.description || inp.command || (inp.file_path && baseName(inp.file_path)) || inp.pattern || inp.url || inp.query || '');
function subStepsHTML(it) {
  const s = it.steps || [];
  if (!s.length) return '';
  const n = `<div class="sub-n">${s.length} ${s.length === 1 ? 'ferramenta usada' : 'ferramentas usadas'}</div>`;
  if (it.res) return `<div class="sub">${n}</div>`;
  return `<div class="sub">${s.slice(-4).map(x => `<div class="sub-s ${x.done ? (x.err ? 'err' : 'ok') : 'run'}"><b>${esc(x.name)}</b><span>${esc(stepArg(x.input))}</span></div>`).join('')}${s.length > 4 ? n : ''}</div>`;
}
function onDelta(t, c, ev) {
  if (ev.type === 'content_block_start') {
    const b = ev.content_block || {};
    c.live = b.type === 'text' ? { k: 'text', text: '' } : b.type === 'tool_use' ? { k: 'tool', name: b.name, input: {}, res: null } : null;
  } else if (ev.type === 'content_block_delta' && c.live && c.live.k === 'text' && ev.delta && ev.delta.type === 'text_delta') {
    c.live.text += ev.delta.text;
  } else return;
  drawLiveSoon(t);
}

/* Pedidos de permissão: o mesmo cartão do terminal, respondido pelo stdin. */
function onChatRequest(t, o) {
  const r = o.request || {};
  if (r.subtype !== 'can_use_tool') {
    chatWrite(t, { type: 'control_response', response: { subtype: 'error', request_id: o.request_id, error: 'Não suportado pelo Dayshift' } }).catch(() => {});
    return;
  }
  const chat = { id: o.request_id, input: r.input || {} };
  if (r.tool_name === 'ExitPlanMode') {
    t.ask = { type: 'plan', real: true, chat, title: 'Plano pronto', sugg: [], rules: [] };
    setState(t, 'needs', 'Plano pronto para aprovar');
    if (cur() === t) renderMain();
    return;
  }
  if (r.tool_name === 'AskUserQuestion') {
    t.ask = { type: 'questions', real: true, chat, title: 'Pergunta', sugg: [], rules: [], qs: chat.input.questions || [], picks: {}, other: {} };
    setState(t, 'needs', 'Tem uma pergunta para você');
    if (cur() === t) renderMain();
    return;
  }
  const p = P(t.project), rules = permRules(r.permission_suggestions);
  if (rules.length && rules.every(x => (p.allow || []).includes(x))) { chatReply(t, o.request_id, { behavior: 'allow', updatedInput: r.input || {} }).catch(() => {}); return; }
  t.ask = askFor(t, { tool_name: r.tool_name, tool_input: r.input, permission_suggestions: r.permission_suggestions });
  t.ask.chat = { id: o.request_id, input: r.input || {} };
  setState(t, 'needs', 'Q' + t.ask.title.slice(agentName(t.agent).length + 2));
  if (cur() === t) renderMain();
}

async function startChat(t, { prompt, resume, images = [], ctx = '', resumeAt = null }) {
  const c = chatOf(t), has = !!(prompt || images.length);
  c.meta = false;
  t.running = true; t.paused = false; t.pausing = false;
  await loadHistory(t);
  if (has) { c.items.push({ k: 'user', text: prompt || '', imgs: images.map(imgURL) }); c.busy = true; }
  setState(t, has ? 'working' : 'done', has ? 'Pensando' : 'Sua vez');
  if (cur() === t) renderMain();
  try {
    await T.core.invoke('chat_spawn', { args: { id: t.id, cwd: t.cwd, prompt: null, resume: resume || null, perm: t.perm || null, model: t.model || null, effort: t.effort || null, resumeAt: resume && resumeAt || null } });
    if (t.thinking === false) chatControl(t, { subtype: 'set_max_thinking_tokens', max_thinking_tokens: 0 }).catch(() => {});
    if (has) await chatWrite(t, { type: 'user', message: { role: 'user', content: userContent(prompt, images, ctx) } });
  } catch (e) {
    t.running = false; c.busy = false;
    c.items.push({ k: 'note', err: true, text: String(e) });
    setState(t, 'done', 'Não iniciou');
    if (cur() === t) renderMain();
  }
}
/* Mandar uma mensagem: direto, na fila (agente ocupado) ou abrindo o agente de novo. */
function deliverMsg(t, m) {
  const c = chatOf(t);
  c.away = null;
  if (!t.running) {
    const resumeAt = t.resumeAt || null; t.resumeAt = null; save();
    startTask(t, { prompt: m.text, resume: t.sessionId || null, images: m.images || [], ctx: m.ctx || '', resumeAt });
    return;
  }
  if (c.busy) { (c.queue = c.queue || []).push(m); paintQueue(t); return; }
  c.items.push({ k: 'user', text: m.text, imgs: (m.images || []).map(imgURL) }); c.busy = true;
  setState(t, 'working', 'Pensando');
  if (cur() === t) renderChat(t, true);
  chatWrite(t, { type: 'user', message: { role: 'user', content: userContent(m.text, m.images, m.ctx) } }).catch(e => toast(String(e)));
}
function flushQueue(t) {
  const c = chatOf(t);
  if (!c.queue || !c.queue.length || c.busy || !t.running || t.ask) return;
  deliverMsg(t, c.queue.shift()); paintQueue(t);
}
function paintQueue(t) {
  if (cur() !== t) return;
  const q = chatOf(t).queue || [], el = $('cp-queue');
  el.hidden = !q.length;
  el.innerHTML = q.map((m, i) => `<div class="cq-row"><span class="cq-tag">Na fila${q.length > 1 ? ' ' + (i + 1) : ''}</span><span class="cq-text">${esc(m.text || (m.images || []).length + ' imagem(ns)')}</span><button class="cp-ib" data-act="cq-edit" data-i="${i}" title="Tirar da fila e editar" aria-label="Editar">${icon('pencil', 13)}</button><button class="cp-ib" data-act="cq-rm" data-i="${i}" title="Tirar da fila" aria-label="Tirar da fila">×</button></div>`).join('');
}

/* Voltar no tempo: os arquivos voltam pelo ponto de restauração do Claude Code e a conversa
   continua de antes da mensagem, numa cópia nova da sessão. */
function rewindPop(t, i, el, redo) {
  const it = chatOf(t).items[i];
  if (!it || !it.uuid) { toast('Esta mensagem é anterior aos pontos de restauração. Dá para voltar a partir das próximas.'); return; }
  const r = redo ? ' data-redo="1"' : '';
  openPop('rw', `<div class="menu-label">${redo ? 'Refazer o último pedido' : 'Voltar para antes desta mensagem'}</div>
    <button class="menu-item rw-item" data-act="rw-go" data-i="${i}" data-v="files"${r}><b>Conversa e arquivos</b><small>Desfaz o que o agente mudou nos arquivos daqui em diante</small></button>
    <button class="menu-item rw-item" data-act="rw-go" data-i="${i}" data-v=""${r}><b>Só a conversa</b><small>Os arquivos ficam como estão agora</small></button>`, 'x-mono menu rw-pop', redo ? above(el) : below(el));
}
const waitFor = async (fn, ms = 15000) => { for (let n = 0; n < ms / 100 && !fn(); n++) await new Promise(r => setTimeout(r, 100)); return fn(); };
async function rewindTo(t, i, files) {
  closePop();
  const c = chatOf(t), it = c.items[i];
  if (!it || !it.uuid) return;
  setState(t, 'working', 'Voltando no tempo');
  try {
    if (files) {
      if (!t.running) { startTask(t, { resume: t.sessionId || null }); await waitFor(() => t.running && chatOf(t).meta); }
      const r = await chatControl(t, { subtype: 'rewind_files', user_message_id: it.uuid });
      if (r && r.canRewind === false) toast('Os arquivos não puderam voltar' + (r.error ? ': ' + r.error : '') + '. Só a conversa voltou.');
    }
    if (t.running) { stopTask(t); await waitFor(() => !t.running, 8000); }
  } catch (e) { toast('Não deu para voltar os arquivos: ' + e); }
  c.items = c.items.slice(0, i); c.histCount = Math.min(c.histCount || 0, i); c.queue = []; c.busy = false; c.ctxUsed = 0;
  c.draft = it.text || ''; c.attach = [];
  t.resumeAt = it.prev || null;
  if (!it.prev) t.sessionId = null;
  t.ask = null; save();
  setState(t, 'done', files ? 'Voltou com os arquivos' : 'Voltou a conversa');
  if (cur() === t) { $('chat-input').dataset.task = ''; renderMain(); refreshDiff(t); const inp = $('chat-input'); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
}

/* Limite do plano: a tarefa espera e continua sozinha quando a sessão de 5 h liberar. */
function limitHit(t, c, o) {
  const txt = String(o.result || '');
  if (!(c.limitAt > Date.now() || /usage limit|hit your limit|limit reached|rate limit/i.test(txt))) return false;
  const at = c.limitAt > Date.now() ? c.limitAt : planUse && planUse.five && planUse.five.at > Date.now() ? planUse.five.at : Date.now() + 60 * 60e3;
  t.limitResume = at; c.limitAt = 0; save();
  c.items.push({ k: 'limit', at });
  setState(t, 'done', 'Limite do plano · continua ' + resetWhen(at).replace(/^volta /, ''));
  return true;
}
function continueTask(t, text = 'Continue de onde parou.') { t.limitResume = null; save(); deliverMsg(t, { text }); }
setInterval(() => { for (const t of tasks) if (t.limitResume && !t.removed && Date.now() > t.limitResume + 60e3) continueTask(t); }, 30e3);

/* Entrega: PR com título e descrição escritos pelo agente, status do CI e juntar quando passar. */
const PR_PROMPT = 'Prepare a entrega desta tarefa: faça commit de tudo o que mudou (mensagem no padrão do repositório), envie a branch e abra um pull request com `gh pr create`, com título e descrição em português dizendo o que mudou e como testar. Não faça merge. No fim, responda só com a URL do PR.';
function askPR(t) { t.prAsked = true; save(); deliverMsg(t, { text: PR_PROMPT }); paintDeliver(t); }
function sawPR(t, text) {
  if (t.prUrl || !text) return;
  const m = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/.exec(text);
  if (!m) return;
  t.prUrl = m[0]; t.pr = 'PR aberto'; save();
  setTimeout(() => pollPR(t), 3000);
}
function checksOf(list) {
  if (!list || !list.length) return 'none';
  const bad = ['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'ERROR', 'STARTUP_FAILURE'];
  if (list.some(x => bad.includes(x.conclusion) || bad.includes(x.state))) return 'fail';
  if (list.some(x => (x.status && x.status !== 'COMPLETED') || x.state === 'PENDING' || x.state === 'EXPECTED')) return 'pending';
  return 'pass';
}
async function pollPR(t) {
  if (!T || !t.prUrl || !t.cwd || !t.branch) return;
  let j;
  try { j = JSON.parse(await T.core.invoke('task_pr_status', { cwd: t.cwd, branch: t.branch })); } catch (e) { return; }
  const was = t.prState || {};
  t.prState = { n: j.number, state: j.state, checks: checksOf(j.statusCheckRollup), merge: j.mergeStateStatus, draft: j.isDraft };
  t.prUrl = j.url || t.prUrl;
  const ps = t.prState;
  if (ps.state === 'MERGED' && was.state !== 'MERGED') { t.autoMerge = false; setState(t, 'done', 'PR juntado'); }
  else if (t.autoMerge && ps.state === 'OPEN') {
    if (ps.checks === 'fail') { t.autoMerge = false; setState(t, 'needs', 'Verificações falharam no PR'); }
    // Sem verificações: espera um pouco, porque logo depois de abrir o PR o CI ainda não apareceu.
    else if ((ps.checks === 'pass' || (ps.checks === 'none' && Date.now() - (t.prFirst = t.prFirst || Date.now()) > 90e3)) && !['DIRTY', 'BLOCKED', 'BEHIND'].includes(ps.merge)) await mergePR(t);
  } else if (ps.checks === 'fail' && was.checks !== 'fail') setState(t, 'needs', 'Verificações falharam no PR');
  save();
  if (cur() === t) { paintDeliver(t); renderCompanionHead(); }
  renderSidebar();
}
async function mergePR(t) {
  try { await T.core.invoke('task_pr_merge', { cwd: t.cwd, branch: t.branch }); t.autoMerge = false; t.prState = { ...(t.prState || {}), state: 'MERGED' }; setState(t, 'done', 'PR juntado'); toast('PR juntado na ' + (t.baseRef || 'main') + '.'); }
  catch (e) { t.autoMerge = false; setState(t, 'needs', 'Não deu para juntar o PR'); toast(String(e)); }
  save(); if (cur() === t) paintDeliver(t);
}
setInterval(() => { for (const t of tasks) if (t.prUrl && !t.removed && !(t.prState && ['MERGED', 'CLOSED'].includes(t.prState.state))) pollPR(t); }, 60e3);
setTimeout(() => { for (const t of tasks) if (t.prUrl && !t.removed && !(t.prState && ['MERGED', 'CLOSED'].includes(t.prState.state))) pollPR(t); }, 4000);
const CHECKS = { pass: ['ok', 'Verificações ok'], fail: ['bad', 'Verificações falharam'], pending: ['run', 'Rodando verificações'], none: ['', 'Sem verificações'] };
function paintDeliver(t) {
  const el = $('deliver'), c = chatOf(t);
  const add = (t.files || []).reduce((n, f) => n + f[1], 0), del = (t.files || []).reduce((n, f) => n + f[2], 0);
  const ps = t.prState || {};
  let h = '';
  if (t.removed || !t.branch) h = '';
  else if (t.prUrl) {
    const [cls, label] = ps.state === 'MERGED' ? ['ok', 'Juntado na ' + (t.baseRef || 'main')] : ps.state === 'CLOSED' ? ['', 'PR fechado'] : CHECKS[ps.checks || 'none'];
    const act = ps.state === 'OPEN' ? (ps.checks === 'fail' ? `<button class="btn" data-act="pr-fix">Pedir para corrigir</button>` : t.autoMerge ? `<button class="btn" data-act="pr-auto" data-v="">Cancelar juntar</button>` : ps.checks === 'pass' || ps.checks === 'none' ? `<button class="btn primary" data-act="pr-merge">Juntar agora</button>` : `<button class="btn primary" data-act="pr-auto" data-v="1">Juntar quando passar</button>`) : '';
    h = `${icon('branch', 14)}<span class="dl-main"><b>PR${ps.n ? ' #' + ps.n : ''}</b><span class="dl-st ${cls}"><i></i>${esc(t.autoMerge && ps.state === 'OPEN' ? label + ' · junta quando passar' : label)}</span></span><span class="grow"></span><button class="btn plain" data-act="pr-open">Ver PR</button>${act}`;
  } else if ((t.files || []).length && !c.busy) {
    const merge = finishFor(t.project) === 'merge';
    h = `<span class="dl-main"><b>${t.files.length} ${t.files.length === 1 ? 'arquivo alterado' : 'arquivos alterados'}</b><span class="num"><span class="add">+${add}</span> <span class="del">−${del}</span></span></span><span class="grow"></span><button class="btn plain" data-act="dl-diff">Ver alterações</button>${merge ? `<button class="btn primary" data-act="merge">Juntar na ${esc(t.baseRef || 'main')}</button>` : `<button class="btn" data-act="pr-ask"${t.prAsked && c.busy ? ' disabled' : ''}>Só abrir PR</button><button class="btn primary" data-act="pr-ship"${t.prAsked && c.busy ? ' disabled' : ''} title="O agente faz o commit e abre o PR; o Dayshift junta na ${esc(t.baseRef || 'main')} quando as verificações passarem">Entregar</button>`}`;
  }
  el.hidden = !h; el.innerHTML = h;
}

/* Versões: o mesmo pedido em 2 ou 3 worktrees, para comparar e ficar com a melhor. */
const groupOf = t => t.group ? tasks.filter(x => x.group === t.group).sort((a, b) => a.ver - b.ver) : [];
function versionsHTML(t) {
  const g = groupOf(t);
  if (g.length < 2) return '';
  return `<div class="vers">${g.map(x => `<button class="ver-b${x === t ? ' on' : ''}" data-act="select" data-id="${x.id}"><i class="st-${x.state}"></i>v${x.ver}<small>${x.files && x.files.length ? x.files.length + ' arq.' : esc(STATE_LABEL[x.state] || '')}</small></button>`).join('')}<span class="grow"></span><button class="btn plain" data-act="ver-compare">Comparar</button></div>`;
}
async function compareVersions(t) {
  const g = groupOf(t);
  openSheet('compare');
  $('sh-head').innerHTML = `<h2>Comparar versões</h2><p class="sh-sub">${esc(t.title.replace(/ · v\d+$/, ''))}</p>`;
  $('sh-body').innerHTML = '<p class="pm-note">Carregando…</p>';
  $('sh-foot').innerHTML = '<span class="grow"></span><button class="btn primary" data-act="sheet-close">Fechar</button>';
  await Promise.all(g.map(x => Promise.all([refreshDiff(x), loadHistory(x)])));
  const last = x => { const it = [...chatOf(x).items].reverse().find(i => i.k === 'text'); return it ? it.text : ''; };
  $('sh-body').innerHTML = `<div class="cmp">${g.map(x => {
    const add = (x.files || []).reduce((n, f) => n + f[1], 0), del = (x.files || []).reduce((n, f) => n + f[2], 0);
    return `<div class="cmp-col"><div class="cmp-h"><b>v${x.ver}</b><span class="dl-st"><i class="st-${x.state}"></i>${esc(x.status || '')}</span></div>
      <div class="cmp-stat num">${(x.files || []).length} arquivos · <span class="add">+${add}</span> <span class="del">−${del}</span></div>
      <div class="cmp-files">${(x.files || []).slice(0, 12).map(f => `<div><span>${esc(f[0])}</span><span class="num"><span class="add">+${f[1]}</span> <span class="del">−${f[2]}</span></span></div>`).join('') || '<p class="pm-note">Nada alterado ainda.</p>'}</div>
      <div class="cmp-last msg-ai md-prev">${last(x) ? md(clip(last(x), 900)) : '<p class="pm-note">Sem resposta ainda.</p>'}</div>
      <div class="cmp-acts"><button class="btn" data-act="ver-open" data-id="${x.id}">Abrir</button><button class="btn primary" data-act="ver-keep" data-id="${x.id}">Ficar com esta</button></div></div>`;
  }).join('')}</div>`;
}
function keepVersion(id) {
  const t = tasks.find(x => x.id === id); if (!t) return;
  for (const x of groupOf(t)) if (x !== t) endTask(x);
  t.group = null; t.title = t.title.replace(/ · v\d+$/, ''); save();
  if (sheet.open) sheet.close(); select(t.id); toast('Ficou a v' + t.ver + '. As outras versões foram encerradas; os worktrees continuam lá até você remover.');
}

/* Receitas: pedidos prontos com modo e modelo, no ⌘K, na nova tarefa e no chat como /comando (em inglês). */
const DEFAULT_RECIPES = [
  { id: 'r1', cmd: 'fix', name: 'Corrigir bug', text: 'Investigue a causa e corrija o bug: ', perm: '' },
  { id: 'r2', cmd: 'review', name: 'Revisar a branch', text: 'Revise as mudanças desta branch contra a base e aponte problemas de correção e riscos. Não edite código.', perm: 'plan' },
  { id: 'r4', cmd: 'test', name: 'Rodar os testes', text: 'Rode os testes do projeto e corrija o que falhar.', perm: '' },
  { id: 'r5', cmd: 'ship', name: 'Entregar', text: 'Faça commit de tudo o que mudou (mensagem no padrão do repositório), envie a branch e abra um pull request com título e descrição em português dizendo o que mudou e como testar. Não faça merge.', perm: '' },
  { id: 'r6', cmd: 'explain', name: 'Explicar o projeto', text: 'Explique como este projeto está organizado e como as partes principais se conectam.', perm: 'plan' },
  { id: 'r3', cmd: 'deps', name: 'Atualizar dependências', text: 'Atualize as dependências do projeto para as versões compatíveis mais recentes, rode o build e corrija o que quebrar.', perm: 'acceptEdits' }
];
const slugOf = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
function recipes() {
  const st = settings();
  if (!st.recipes) st.recipes = DEFAULT_RECIPES.map(r => ({ ...r }));
  else if (!st.recipesCmd) {
    // Receitas de antes dos /comandos: ganham um nome de comando e entram as novas padrão.
    for (const r of st.recipes) { const d = DEFAULT_RECIPES.find(x => x.id === r.id); r.cmd = r.cmd || (d ? d.cmd : slugOf(r.name)); }
    for (const d of DEFAULT_RECIPES) if (!st.recipes.some(r => r.id === d.id || r.cmd === d.cmd)) st.recipes.push({ ...d });
  }
  st.recipesCmd = true;
  return st.recipes;
}
const recipeByCmd = name => recipes().find(r => r.cmd && r.cmd === name);
function useRecipe(r) {
  openPalette('new');
  palq.value = r.text; palState.perm = r.perm || palState.perm; palState.model = r.model || '';
  renderPalette(); palq.focus(); palq.setSelectionRange(palq.value.length, palq.value.length);
}
function saveRecipe() {
  const text = palq.value.trim(); if (!text) { toast('Escreva o pedido antes de salvar como receita.'); return; }
  const name = text.split(/\s+/).slice(0, 4).join(' ').replace(/[:,.]$/, '');
  recipes().push({ id: 'r' + Date.now().toString(36), cmd: slugOf(name), name, text, perm: palState.perm || '', model: palState.model || '' });
  save(); toast(`Receita “${name}” salva. Renomeie em Ajustes.`); renderPalette(); palq.focus();
}
function recipesPrefsHTML() {
  return recipes().map((r, i) => `<div class="pf-row rc-row" data-i="${i}"><span><span class="rc-top"><label class="rc-cmd">/<input class="rc-cmdi" value="${esc(r.cmd || '')}" placeholder="comando" spellcheck="false" autocomplete="off" aria-label="Comando no chat"></label><input class="rc-name" value="${esc(r.name)}" aria-label="Nome da receita"></span><textarea class="rc-text" rows="2" aria-label="Pedido">${esc(r.text)}</textarea></span><select class="rc-perm" aria-label="Modo">${PERM_ORDER.map(m => `<option value="${m}"${m === (r.perm || '') ? ' selected' : ''}>${esc(PERMS[m].short)}</option>`).join('')}</select><button class="cp-ib" data-act="rc-del" data-i="${i}" title="Apagar receita" aria-label="Apagar receita">${icon('close', 14)}</button></div>`).join('') + '<div class="pf-row"><span></span><button class="btn" data-act="rc-add">Nova receita</button></div>';
}
const imgURL = im => `data:${im.mediaType};base64,${im.data}`;
function userContent(text, images, ctx) {
  const content = [];
  if (ctx) content.push({ type: 'text', text: ctx });
  if (text) content.push({ type: 'text', text });
  for (const im of images || []) content.push({ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: im.data } });
  return content;
}
/* O arquivo aberto no editor vai junto como contexto, como na extensão; dá para desligar na pílula. */
function ctxFile(t) { const f = activeFile(t); return f && !f.preview ? f.path : null; }
function ctxLine(t) {
  const f = ctxFile(t), c = chatOf(t);
  return f && c.ctxOff !== f ? `<ide_opened_file>O usuário está com o arquivo ${f} aberto no editor do Dayshift. Pode ou não ter relação com o pedido.</ide_opened_file>` : '';
}
function addImage(t, im) {
  const c = chatOf(t);
  c.attach = [...(c.attach || []), im].slice(0, 8);
  paintAttach(t); paintComposer(t); $('chat-input').focus();
}
function paintAttach(t) {
  const c = chatOf(t), el = $('cp-att'), list = c.attach || [];
  el.hidden = !list.length;
  el.innerHTML = list.map((im, i) => `<span class="att"><img src="${imgURL(im)}" alt=""><button data-act="att-rm" data-i="${i}" aria-label="Tirar imagem">×</button></span>`).join('');
}
function sendChat(t) {
  const inp = $('chat-input');
  let text = inp.value.trim();
  if (!isReal(t) || !t.cwd || t.removed) return;
  const c = chatOf(t), images = c.attach || [];
  if (!text && !images.length) return;
  inp.value = ''; c.draft = ''; delete inp.dataset.hist; growInput(); closeAc();
  if (/^\/skills\s*$/.test(text)) {
    c.items.push({ k: 'skills' });
    if (!t.running) startTask(t, { resume: t.sessionId || null });
    renderChat(t, true); return;
  }
  const fm = text.match(/^\/focus(?:\s+(on|off))?\s*$/i);
  if (fm) { setFocus(t, fm[1] ? fm[1].toLowerCase() === 'on' : !t.focus); return; }
  if (/^\/model\s*$/.test(text)) { modelPop(t, above($('cp-model'))); return; }
  // /comando de um pedido salvo: vira o texto dele (o que vier depois completa) e usa o modo dele.
  const rm = text.match(/^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/), r = rm && recipeByCmd(rm[1]);
  if (r) {
    if (r.perm && (t.perm || '') !== r.perm) setPerm(t, r.perm);
    text = (r.text.trim() + (rm[2] ? ' ' + rm[2].trim() : '')).trim();
  }
  const ctx = ctxLine(t);
  c.attach = []; paintAttach(t);
  deliverMsg(t, { text, images, ctx });
}
/* /focus, como no TUI: só os seus pedidos, um resumo do que o agente fez e a resposta final de cada vez. */
function setFocus(t, on) {
  t.focus = on || null; save();
  renderChat(t, true);
  toast(on ? 'Modo foco: só seus pedidos, um resumo e a resposta' : 'Modo foco desligado');
}
function focusHTML(t, c) {
  const out = [];
  let turn = null;
  const close = () => {
    if (!turn) return;
    const n = turn.tools, f = turn.files.size;
    if (n) out.push(`<div class="tl f-sum">${n} ${n === 1 ? 'ferramenta usada' : 'ferramentas usadas'}${f ? ` · ${f} ${f === 1 ? 'arquivo alterado' : 'arquivos alterados'}` : ''}</div>`);
    if (turn.last != null) out.push(itemHTML(t, c, c.items[turn.last], turn.last));
  };
  c.items.forEach((it, i) => {
    if (it.k === 'user') { close(); out.push(itemHTML(t, c, it, i)); turn = { tools: 0, files: new Set(), last: null }; }
    else if (it.k === 'tool') {
      if (!turn) return;
      turn.tools++;
      const f = /^(Edit|MultiEdit|Write|NotebookEdit)$/.test(it.name) && ((it.input || {}).file_path || (it.input || {}).notebook_path);
      if (f) turn.files.add(f);
    } else if (it.k === 'text') { if (turn) turn.last = i; }
    else if (it.k === 'limit' || it.k === 'skills') out.push(itemHTML(t, c, it, i));
  });
  close();
  return out.join('');
}
function interruptChat(t) {
  const c = chatOf(t);
  if (!t.running || !c.busy || c.stopping) return;
  c.stopping = true;
  if (t.ask && t.ask.chat) t.ask = null;
  chatWrite(t, { type: 'control_request', request_id: 'int' + Date.now(), request: { subtype: 'interrupt' } }).catch(() => {});
  renderChat(t);
}

/* Cartões que pedem você: plano para aprovar, perguntas com opções, permissão. */
function chatAskHTML(t) {
  const a = t.ask;
  if (a.type === 'plan') return `<div class="ask" role="alertdialog" aria-label="Plano pronto"><div class="ask-h">O plano está pronto</div><p>Revise o plano acima. Como o ${esc(agentName(t.agent))} deve seguir?</p>
    <textarea class="ask-fb" id="plan-fb" placeholder="O que mudar no plano (opcional, para continuar planejando)"></textarea>
    <div class="ask-actions"><button class="btn" data-act="plan-no">Continuar planejando</button><span class="grow"></span><button class="btn" data-act="plan-ok" data-v="manual">Aprovar e perguntar antes de editar</button><button class="btn primary" id="ask-ok" data-act="plan-ok" data-v="acceptEdits">Aprovar e aceitar edições <kbd>↩</kbd></button></div></div>`;
  if (a.type === 'questions') {
    const ready = a.qs.every((q, i) => (a.picks[i] && a.picks[i].size) || (a.other[i] || '').trim());
    return `<div class="ask" role="alertdialog" aria-label="Pergunta"><div class="ask-h">${a.qs.length > 1 ? 'O ' + esc(agentName(t.agent)) + ' tem perguntas' : 'O ' + esc(agentName(t.agent)) + ' tem uma pergunta'}</div>
      ${a.qs.map((q, qi) => `<div class="q">${q.header ? `<span class="q-tag">${esc(q.header)}</span>` : ''}<p class="q-text">${esc(q.question || '')}</p><div class="q-opts">${(q.options || []).map((o, oi) => `<button class="q-opt" data-act="q-pick" data-q="${qi}" data-o="${oi}" aria-pressed="${!!(a.picks[qi] && a.picks[qi].has(oi))}"><b>${esc(o.label || '')}</b>${o.description ? `<small>${esc(o.description)}</small>` : ''}</button>`).join('')}<input class="q-other" data-q="${qi}" placeholder="Outra resposta" value="${esc(a.other[qi] || '')}" aria-label="Outra resposta"></div>${q.multiSelect ? '<p class="q-multi">Pode escolher mais de uma.</p>' : ''}</div>`).join('')}
      <div class="ask-actions"><button class="btn" data-act="deny">Pular</button><span class="grow"></span><button class="btn primary" id="ask-ok" data-act="q-send"${ready ? '' : ' disabled'}>Responder <kbd>↩</kbd></button></div></div>`;
  }
  return realAskHTML(t);
}
function answerPlan(t, mode) {
  const a = t.ask;
  if (!a || a.type !== 'plan') return;
  const fb = (($('plan-fb') || {}).value || '').trim();
  t.ask = null;
  if (mode) {
    chatReply(t, a.chat.id, { behavior: 'allow', updatedInput: a.chat.input }).catch(e => toast(String(e)));
    t.perm = mode; save();
    chatControl(t, { subtype: 'set_permission_mode', mode }).catch(() => {});
    setState(t, 'working', 'Executando o plano');
  } else {
    chatReply(t, a.chat.id, { behavior: 'deny', message: 'O usuário quer continuar planejando antes de executar.' + (fb ? ' O que ele pediu: ' + fb : '') }).catch(e => toast(String(e)));
    setState(t, 'working', 'Continuando o plano');
  }
  if (cur() === t) { renderMain(); renderTitleBar(); $('chat-input').focus(); }
}
function pickOption(t, qi, oi) {
  const a = t.ask; if (!a || a.type !== 'questions') return;
  const q = a.qs[qi], set = a.picks[qi] || new Set();
  if (q.multiSelect) set.has(oi) ? set.delete(oi) : set.add(oi);
  else { set.clear(); set.add(oi); a.other[qi] = ''; }
  a.picks[qi] = set;
  renderChat(t);
}
function answerQuestions(t) {
  const a = t.ask; if (!a || a.type !== 'questions') return;
  const answers = {};
  a.qs.forEach((q, i) => {
    const labels = [...(a.picks[i] || [])].sort().map(oi => (q.options[oi] || {}).label).filter(Boolean);
    const other = (a.other[i] || '').trim(); if (other) labels.push(other);
    if (labels.length) answers[q.question] = labels.join(', ');
  });
  t.ask = null;
  chatReply(t, a.chat.id, { behavior: 'allow', updatedInput: { ...a.chat.input, answers } }).catch(e => toast(String(e)));
  setState(t, 'working', 'Continuando');
  if (cur() === t) { renderMain(); $('chat-input').focus(); }
}
$('chat-log').addEventListener('input', e => {
  const t = cur(), el = e.target;
  if (t && el.classList.contains('sk-q')) {
    const c = chatOf(t), card = el.closest('.cc-skills'); c.skq = el.value;
    const tmp = document.createElement('div'); tmp.innerHTML = skillsHTML(t, c);
    card.querySelector('.sk-list').replaceWith(tmp.querySelector('.sk-list'));
    card.querySelector('.sk-head small').textContent = tmp.querySelector('.sk-head small').textContent;
    return;
  }
  if (!t || !t.ask || t.ask.type !== 'questions' || !el.classList.contains('q-other')) return;
  const qi = +el.dataset.q; t.ask.other[qi] = el.value;
  if (el.value.trim() && !t.ask.qs[qi].multiSelect && t.ask.picks[qi]) { t.ask.picks[qi].clear(); el.closest('.q').querySelectorAll('.q-opt').forEach(b => b.setAttribute('aria-pressed', 'false')); }
  const ready = t.ask.qs.every((q, i) => (t.ask.picks[i] && t.ask.picks[i].size) || (t.ask.other[i] || '').trim());
  const ok = $('ask-ok'); if (ok) ok.disabled = !ready;
});

/* Conversas anteriores desta pasta e conversa nova. */
async function histPop(t, el) {
  let list = [];
  try { list = await T.core.invoke('chat_sessions', { cwd: t.cwd }); } catch (e) {}
  const rows = list.length ? list.map(x => `<button class="menu-item" data-act="hist-open" data-v="${esc(x.id)}" aria-current="${x.id === t.sessionId}"><b>${esc(x.title)}</b><small>${esc(relWhen(x.modified))}</small></button>`).join('') : '<p class="pm-note">Nenhuma conversa ainda nesta pasta.</p>';
  openPop('hist', `<div class="menu-label">Conversas nesta tarefa</div>${rows}`, 'x-mono menu hist-pop', above(el));
}
async function switchSession(t, id) {
  closePop();
  if (id && id === t.sessionId) return;
  if (t.running) { stopTask(t); for (let i = 0; i < 40 && t.running; i++) await new Promise(r => setTimeout(r, 100)); }
  if (t.running) { toast('O agente não parou. Tente de novo.'); return; }
  chats.delete(t.id); t.sessionId = id || null; t.ask = null; save();
  setState(t, 'done', id ? 'Conversa retomada' : 'Conversa nova');
  if (cur() === t) { renderMain(); $('chat-input').focus(); }
}
/* Contexto quase cheio: compactar aqui ou seguir numa conversa nova levando um resumo. */
const CTX_WARN = 80;
const HANDOFF_PROMPT = 'Vou continuar este trabalho numa conversa nova. Escreva um resumo para levar: objetivo, o que já foi feito (arquivos e decisões), o que falta e qualquer detalhe que eu precise saber. Só o resumo, sem mexer em nada.';
function ctxWarnHTML(t, c) {
  if (!c.ctxUsed || c.busy || t.ask || !t.cwd || t.removed || c.handoff) return '';
  const pct = Math.round(c.ctxUsed / ctxWinOf(c) * 100);
  if (pct < CTX_WARN) return '';
  return `<div class="ctx-warn"><span>Contexto em <b>${pct}%</b>: a conversa fica mais lenta e cara.</span><span class="grow"></span><button class="qa-b" data-act="ctx-compact">Compactar</button><button class="qa-b pri" data-act="ctx-handoff">Nova com resumo</button></div>`;
}
function startHandoff(t) {
  const c = chatOf(t); c.handoff = true;
  deliverMsg(t, { text: HANDOFF_PROMPT });
}
async function handoff(t, summary) {
  await switchSession(t, null);
  if (t.sessionId) return;
  deliverMsg(t, { text: 'Continue a partir do resumo da conversa anterior.', ctx: 'Resumo da conversa anterior:\n\n' + summary });
}
const fmtTok = n => n >= 1e6 ? (n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi' : Math.round(n / 1000) + ' mil';
/* Janela de contexto por modelo, aprendida do modelUsage do result e guardada para
   a próxima sessão: antes do primeiro result (e no histórico) não há outra fonte. */
let ctxWins = (() => { try { return JSON.parse(localStorage.getItem('dayshift-ctx-win') || '{}'); } catch (e) { return {}; } })();
function mainModelId(c) {
  const v = (c.info && c.info.model) || '', m = ((ccMeta || {}).models || []).find(x => x.value === v);
  return ((m && m.resolvedModel) || v).replace(/\[1m\]$/i, '');
}
/* O modelUsage traz também modelos auxiliares (subagentes, títulos): vale o do modelo principal. */
function learnCtxWin(c, usage) {
  let best = 0;
  for (const [id, u] of Object.entries(usage)) if (u && u.contextWindow) { ctxWins[id] = u.contextWindow; best = Math.max(best, u.contextWindow); }
  try { localStorage.setItem('dayshift-ctx-win', JSON.stringify(ctxWins)); } catch (e) {}
  return ctxWins[mainModelId(c)] || best;
}
function ctxWinOf(c) {
  const m = mainModelId(c), win = ctxWins[m] || c.ctxWin || (/\[1m\]/i.test((c.info && c.info.model) || '') ? 1000000 : 200000);
  return c.ctxUsed > win ? 1000000 : win;
}
function ctxHTML(c) {
  if (!c.ctxUsed) return '';
  const win = ctxWinOf(c), pct = Math.min(100, Math.round(c.ctxUsed / win * 100)), r = 5.5, len = 2 * Math.PI * r;
  const cost = c.cost ? ` · esta sessão: US$ ${c.cost.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '';
  return `<span class="cp-ctx num" title="Contexto usado: ${fmtTok(c.ctxUsed)} de ${fmtTok(win)} tokens${cost}"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/><circle cx="7" cy="7" r="${r}" fill="none" stroke="${pct > 80 ? '#c74e39' : 'currentColor'}" stroke-width="2" stroke-dasharray="${(len * pct / 100).toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90 7 7)" stroke-linecap="round"/></svg>Contexto <b>${pct}%</b></span>`;
}
