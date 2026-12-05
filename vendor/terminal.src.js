// Terminal do Dayshift: xterm.js empacotado num arquivo só (npm run vendor gera app/vendor/terminal.js).
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';

export function createTerminal({ theme, fontSize = 12.5, onLink }) {
  const term = new Terminal({
    allowProposedApi: true,
    fontFamily: '"SF Mono", Menlo, Monaco, monospace',
    fontSize,
    lineHeight: 1.25,
    cursorBlink: true,
    cursorStyle: 'bar',
    macOptionIsMeta: true,
    scrollback: 20000,
    theme
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  term.loadAddon(new WebLinksAddon((e, uri) => { e.preventDefault(); onLink && onLink(uri); }));
  let opened = false;
  return {
    term, fit,
    open(el) {
      if (opened) return;
      opened = true;
      term.open(el);
      try {
        const gl = new WebglAddon();
        gl.onContextLoss(() => gl.dispose());
        term.loadAddon(gl);
      } catch (e) { /* sem WebGL, o xterm desenha no DOM */ }
    }
  };
}
