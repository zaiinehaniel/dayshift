// Editor do Dayshift: CodeMirror 6 empacotado num arquivo só (npm run vendor gera app/vendor/editor.js).
import { EditorState, StateField, StateEffect, RangeSet, Prec, Text } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  gutter, GutterMarker, Decoration, rectangularSelection, crosshairCursor
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching, foldGutter, foldKeymap, indentUnit } from '@codemirror/language';
import { search, searchKeymap, highlightSelectionMatches, gotoLine, openSearchPanel } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { rust } from '@codemirror/lang-rust';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { yaml } from '@codemirror/lang-yaml';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { go } from '@codemirror/lang-go';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

const LANGS = {
  py: () => python(), js: () => javascript(), mjs: () => javascript(), cjs: () => javascript(),
  jsx: () => javascript({ jsx: true }), ts: () => javascript({ typescript: true }), tsx: () => javascript({ jsx: true, typescript: true }),
  rs: () => rust(), json: () => json(), md: () => markdown(), markdown: () => markdown(), yml: () => yaml(), yaml: () => yaml(),
  css: () => css(), scss: () => css(), html: () => html(), vue: () => html(), svelte: () => html(), go: () => go()
};
const extOf = path => (path.split('/').pop().split('.').pop() || '').toLowerCase();
export const isMarkdown = path => ['md', 'markdown'].includes(extOf(path));

/* Cores vêm das variáveis CSS do app, então claro e escuro seguem o tema sozinhos. */
const highlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword, t.modifier, t.self, t.null, t.bool], color: 'var(--syn-k)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.character], color: 'var(--syn-s)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment, t.meta], color: 'var(--syn-c)', fontStyle: 'italic' },
  { tag: [t.number, t.integer, t.float, t.atom], color: 'var(--syn-n)' },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: 'var(--syn-t)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: 'var(--syn-f)' },
  { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: 'var(--syn-d)' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--syn-p)' },
  { tag: [t.tagName], color: 'var(--syn-k)' },
  { tag: t.heading, fontWeight: '700', color: 'var(--text)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '700' },
  { tag: [t.link, t.url], color: 'var(--accent-text)', textDecoration: 'underline' },
  { tag: t.invalid, color: 'var(--red-text)' }
]);

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--text)', backgroundColor: 'transparent', fontSize: '12.5px' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.62' },
  '.cm-content': { padding: '12px 0', caretColor: 'var(--text)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)', borderLeftWidth: '1.5px' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent)' },
  '.cm-activeLine': { backgroundColor: 'var(--fill)' },
  '.cm-gutters': { backgroundColor: 'var(--bg-window)', color: 'var(--text2)', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px', minWidth: '4ch', fontVariantNumeric: 'tabular-nums' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 4px', color: 'var(--text2)', opacity: '0', transition: 'opacity .15s' },
  '.cm-gutters:hover .cm-foldGutter .cm-gutterElement': { opacity: '1' },
  '.cm-matchingBracket': { backgroundColor: 'var(--fill2)', outline: 'none' },
  '.cm-selectionMatch': { backgroundColor: 'var(--fill2)' },
  '.cm-content .cm-line .cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--orange) 28%, transparent)', borderRadius: '2px' },
  '.cm-content .cm-line .cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--orange) 60%, transparent)' },
  '.cm-panels': { backgroundColor: 'var(--bg-window)', color: 'var(--text)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--line)' },
  '.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
  '.cm-panel.cm-search, .cm-panel.cm-goto-line': { padding: '8px 10px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', fontFamily: 'var(--font)', fontSize: '12px' },
  '.cm-panel.cm-goto-line form': { flex: '1', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text2)' },
  '.cm-panel.cm-goto-line label': { fontSize: '12px' },
  '.cm-panel.cm-goto-line input': { width: '90px', flex: 'none' },
  '.cm-panel input[type=text], .cm-textfield': { height: '26px', padding: '0 9px', border: 'none', borderRadius: '7px', background: 'var(--fill)', color: 'var(--text)', font: '12.5px var(--font)', margin: '0' },
  '.cm-panel input[type=text]:focus, .cm-textfield:focus': { outline: '2px solid color-mix(in srgb, var(--accent) 60%, transparent)' },
  '.cm-panel button, .cm-button': { height: '26px', padding: '0 10px', border: 'none', borderRadius: '7px', background: 'var(--fill2)', backgroundImage: 'none', color: 'var(--text)', font: '500 12px var(--font)', margin: '0', cursor: 'default' },
  '.cm-panel.cm-search input[name=search]': { order: '1', flex: '1 1 140px', minWidth: '0' },
  '.cm-panel.cm-search button[name=prev]': { order: '2' }, '.cm-panel.cm-search button[name=next]': { order: '3' },
  '.cm-panel.cm-search label': { order: '4' },
  '.cm-panel.cm-search button[name=close]': { order: '5' },
  '.cm-panel.cm-search br': { order: '6', flexBasis: '100%', height: '0' },
  '.cm-panel.cm-search input[name=replace]': { order: '7', flex: '1 1 140px', minWidth: '0' },
  '.cm-panel.cm-search button[name=replace]': { order: '8' }, '.cm-panel.cm-search button[name=replaceAll]': { order: '9' },
  '.cm-panel.cm-search button[name=select]': { display: 'none' },
  '.cm-panel.cm-search button[name=prev], .cm-panel.cm-search button[name=next], .cm-panel.cm-search button[name=close], .cm-panel.cm-goto-line .cm-dialog-close': { top: 'auto', right: 'auto', font: 'inherit',  position: 'relative', width: '26px', padding: '0', fontSize: '0', background: 'none' },
  '.cm-panel.cm-search button[name=prev]:hover, .cm-panel.cm-search button[name=next]:hover, .cm-panel.cm-search button[name=close]:hover': { background: 'var(--fill2)' },
  '.cm-panel.cm-search button[name=prev]::before, .cm-panel.cm-search button[name=next]::before, .cm-panel.cm-search button[name=close]::before, .cm-panel.cm-goto-line .cm-dialog-close::before': { content: '""', position: 'absolute', inset: '0', background: 'var(--text2)', mask: 'var(--m) center / 15px no-repeat', WebkitMask: 'var(--m) center / 15px no-repeat' },
  '.cm-panel.cm-search button[name=prev]': { order: '2', '--m': 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 20 20\' fill=\'none\' stroke=\'black\' stroke-width=\'1.7\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'m5 12 5-5 5 5\'/%3E%3C/svg%3E")' },
  '.cm-panel.cm-search button[name=next]': { order: '3', '--m': 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 20 20\' fill=\'none\' stroke=\'black\' stroke-width=\'1.7\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'m5 8 5 5 5-5\'/%3E%3C/svg%3E")' },
  '.cm-panel.cm-goto-line .cm-dialog-close': { marginLeft: 'auto', '--m': 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 20 20\' fill=\'none\' stroke=\'black\' stroke-width=\'1.7\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'m5.5 5.5 9 9M14.5 5.5l-9 9\'/%3E%3C/svg%3E")' },
  '.cm-panel.cm-search button[name=close]': { order: '5', '--m': 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 20 20\' fill=\'none\' stroke=\'black\' stroke-width=\'1.7\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'m5.5 5.5 9 9M14.5 5.5l-9 9\'/%3E%3C/svg%3E")', marginLeft: '2px' },
  '.cm-panel.cm-search label': { order: '4', position: 'relative', display: 'inline-flex', alignItems: 'center', height: '26px', padding: '0 8px', whiteSpace: 'nowrap', borderRadius: '7px', color: 'var(--text2)', font: '600 12px var(--mono)', margin: '0' },
  '.cm-panel.cm-search label:hover': { background: 'var(--fill)' },
  '.cm-panel.cm-search label:has(input:checked)': { background: 'color-mix(in srgb, var(--accent) 22%, transparent)', color: 'var(--accent-text)' },
  '.cm-panel.cm-search label input': { position: 'absolute', inset: '0', margin: '0', opacity: '0' },
  '.cm-ds-changes': { width: '4px', paddingLeft: '2px' },
  '.cm-ds-changes .cm-gutterElement': { padding: '0' },
  '.cm-ds-mark': { width: '3px', height: '100%', borderRadius: '2px' },
  '.cm-ds-mark.add': { backgroundColor: 'var(--green-text)' },
  '.cm-ds-mark.mod': { backgroundColor: 'var(--accent)' },
  '.cm-ds-mark.del': { height: '0', width: '0', borderTop: '4px solid transparent', borderBottom: '4px solid transparent', borderLeft: '5px solid var(--red-text)', borderRadius: '0', marginTop: '-4px' },
  '.cm-ds-line-add': { backgroundColor: 'var(--add-bg)' },
  '.cm-ds-line-mod': { backgroundColor: 'color-mix(in srgb, var(--accent) 9%, transparent)' }
});

const phrases = EditorState.phrases.of({
  'Find': 'Buscar', 'Replace': 'Substituir', 'next': 'próximo', 'previous': 'anterior', 'all': 'todos',
  'match case': 'Aa', 'regexp': '.*', 'by word': 'Palavra', 'replace': 'Substituir',
  'replace all': 'Todos', 'close': 'fechar', 'Go to line': 'Ir para a linha', 'go': 'Ir',
  'current match': 'resultado atual', 'on line': 'na linha', 'replaced match on line $': 'substituído na linha $',
  'replaced $ matches': '$ substituições', 'Folded lines': 'Linhas recolhidas', 'Unfolded lines': 'Linhas expandidas',
  'Fold line': 'Recolher', 'Unfold line': 'Expandir'
});

/* O que o agente mudou: marca na margem e fundo leve na linha. */
class ChangeMark extends GutterMarker {
  constructor(kind) { super(); this.kind = kind; }
  eq(other) { return other.kind === this.kind; }
  toDOM() { const d = document.createElement('div'); d.className = 'cm-ds-mark ' + this.kind; return d; }
}
const MARKS = { add: new ChangeMark('add'), mod: new ChangeMark('mod'), del: new ChangeMark('del') };
const LINE_DECO = { add: Decoration.line({ class: 'cm-ds-line-add' }), mod: Decoration.line({ class: 'cm-ds-line-mod' }) };
const setChanges = StateEffect.define();
function buildChanges(doc, changes) {
  const gut = [], deco = [];
  for (const c of changes || []) {
    if (c.type === 'del') {
      const line = doc.line(Math.min(Math.max(c.line + 1, 1), doc.lines));
      gut.push(MARKS.del.range(line.from));
      continue;
    }
    for (let n = Math.max(c.from, 1); n <= Math.min(c.to, doc.lines); n++) {
      const line = doc.line(n);
      gut.push(MARKS[c.type].range(line.from));
      deco.push(LINE_DECO[c.type].range(line.from));
    }
  }
  return { gut: RangeSet.of(gut, true), deco: Decoration.set(deco, true) };
}
const changesField = StateField.define({
  create: () => ({ gut: RangeSet.empty, deco: Decoration.none }),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setChanges)) return buildChanges(tr.state.doc, e.value);
    return tr.docChanged ? { gut: value.gut.map(tr.changes), deco: value.deco.map(tr.changes) } : value;
  },
  provide: f => EditorView.decorations.from(f, v => v.deco)
});
const changesGutter = gutter({ class: 'cm-ds-changes', markers: v => v.state.field(changesField).gut });

export function createEditor(host, { onDirty, onSave }) {
  const docs = new Map();
  let current = null;
  const view = new EditorView({ parent: host });

  function makeState(key, { text, path, start = 1, changes }) {
    const lang = LANGS[extOf(path)];
    const state = EditorState.create({
      doc: text,
      extensions: [
        phrases,
        lineNumbers({ formatNumber: n => String(n + start - 1) }),
        changesGutter, changesField,
        foldGutter({ openText: '⌄', closedText: '›' }),
        highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), rectangularSelection(), crosshairCursor(),
        history(), indentOnInput(), bracketMatching(), highlightSelectionMatches(),
        search({ top: true }),
        EditorState.tabSize.of(4), indentUnit.of('    '),
        syntaxHighlighting(highlightStyle), theme,
        lang ? lang() : [],
        Prec.highest(keymap.of([
          { key: 'Mod-s', run: () => { onSave(key); return true; } },
          { key: 'Mod-l', run: gotoLine },
          { key: 'Mod-f', run: openSearchPanel }
        ])),
        keymap.of([...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab, ...defaultKeymap]),
        EditorView.updateListener.of(u => {
          if (u.docChanged && current === key) onDirty(key, !u.state.doc.eq(docs.get(key).saved));
        })
      ]
    });
    return changes && changes.length ? state.update({ effects: setChanges.of(changes) }).state : state;
  }

  return {
    dom: view.dom,
    has: key => docs.has(key),
    show(key, doc) {
      if (key === current && docs.has(key)) { view.requestMeasure(); return; }
      if (current && docs.has(current)) docs.get(current).state = view.state;
      if (!docs.has(key)) docs.set(key, { state: makeState(key, doc), saved: Text.of(doc.text.split('\n')) });
      current = key;
      view.setState(docs.get(key).state);
      view.requestMeasure();
    },
    text: key => (key === current ? view.state : docs.get(key).state).doc.toString(),
    markSaved(key) {
      const d = docs.get(key); if (!d) return;
      d.saved = (key === current ? view.state : d.state).doc;
      if (key === current) onDirty(key, false);
    },
    close(key) { docs.delete(key); if (current === key) current = null; },
    focus: () => view.focus(),
    find: () => { view.focus(); openSearchPanel(view); },
    gotoLine: () => { view.focus(); gotoLine(view); },
    currentLine: () => view.state.doc.lineAt(view.state.selection.main.head).number,
    reveal(line, from = 0, to = 0) {
      const doc = view.state.doc, l = doc.line(Math.min(Math.max(line, 1), doc.lines));
      const a = Math.min(l.from + from, l.to), b = Math.min(l.from + to, l.to);
      view.dispatch({ selection: { anchor: a, head: b }, effects: EditorView.scrollIntoView(a, { y: 'center' }) });
      view.focus();
    },
    measure: () => view.requestMeasure()
  };
}

export function renderMarkdown(text) {
  return DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: false }), { FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'] });
}
