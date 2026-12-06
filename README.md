<p align="center"><img src="assets/icon.png" width="128" alt=""></p>

<h1 align="center">Dayshift</h1>

<p align="center">Um lugar só para os seus agentes de código. Nativo para macOS, leve e 100% open source.</p>

Cada tarefa é um pedido para o seu agente (Claude Code, Codex, Gemini CLI ou OpenCode). O Dayshift cria um
worktree e uma branch só para ela, abre o agente lá dentro e avisa quando ele precisa de você.

## Instalar

Precisa de macOS 13 ou mais novo e de pelo menos um agente instalado (Claude Code, Codex, Gemini CLI ou OpenCode).

```bash
brew install --cask zaiinehaniel/tap/dayshift   # Homebrew
npx dayshift                                    # npm (instala e abre)
curl -fsSL https://raw.githubusercontent.com/zaiinehaniel/dayshift/main/install.sh | bash
```

Depois disso ele se atualiza sozinho.

## No terminal

```bash
dayshift .                      # abre o projeto desta pasta (adiciona se for novo)
dayshift . corrige o login      # cria a tarefa direto, com o agente e o modo do projeto
dayshift --na-pasta . …         # a tarefa roda na pasta do projeto, sem branch
```

Cada tarefa roda numa cópia do projeto, num branch só dela. Ao terminar, o Dayshift abre um PR ou, se você escolher isso no projeto, junta direto na main desta máquina em um commit.

## O que ele faz

- **Tarefas em paralelo**: cada uma no próprio worktree `.worktrees/<tarefa>` e na branch `tarefa/<tarefa>`,
  com os arquivos `.env` copiados do projeto.
- **Estado de cada agente**: precisa de você, trabalhando ou pronta, com notificação do macOS. ⌘J pula para a
  próxima que precisa de você. O Claude Code informa pelos próprios ganchos (sem mexer na sua configuração); o
  Codex, pelo `notify`.
- **Terminal de verdade** (xterm.js) para conversar com o agente como sempre.
- **Aprovações com botões**: quando o Claude Code pede permissão, o pedido aparece num cartão (Permitir, Negar,
  Sempre permitir no projeto) em vez de só no terminal.
- **Terminal da tarefa** (⌃\`) na pasta dela, embaixo do agente. Arraste arquivos ou cole prints (⌘V) para o agente.
- **Leve**: só a tarefa aberta desenha um terminal; agentes parados em Pronto são pausados depois de um tempo
  (ajustável) e retomam a mesma conversa; editor, terminal e navegador só carregam quando usados.
- **Jeito de Mac**: barra de menus completa, Ajustes (⌘,), número de pendências no Dock, ícone na barra de menus
  com quem precisa de você, e fechar a janela não para os agentes.
- **Alterações**: o `git diff` da tarefa, arquivo por arquivo, e o PR com um clique (`gh`).
- **Editor embutido** (CodeMirror 6): ⌘P abre qualquer arquivo, ⇧⌘F busca no projeto, ⌘F e ⌘L, abas, prévia de
  Markdown, linhas mudadas marcadas na margem e ⌥⌘O para abrir no Cursor ou no VS Code.
- **Navegador embutido** com a sessão do seu navegador padrão (Chrome, Brave, Edge, Arc ou Vivaldi): os cookies
  de cada site são importados na primeira visita, com a sua permissão no Keychain.
- **Sessões retomáveis**: ao reabrir o app, as tarefas voltam pausadas e retomam a conversa do agente.
- Claro e escuro, logo e agente por projeto, renomear, fixar, arquivar e agrupar tarefas.

## Rodando a partir do código

Precisa de Node 20+, Rust estável e o Xcode Command Line Tools.

```bash
npm install
npm run dev      # abre o app em modo de desenvolvimento
npm run build    # gera o .app e o .dmg em src-tauri/target/release/bundle
```

`app/index.html` é a interface inteira; `npm run vendor` empacota o editor e o terminal em `app/vendor/`.
O lado nativo fica em `src-tauri/src/`.

## Licença

[MIT](LICENSE).
