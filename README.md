<p align="center"><img src="assets/icon.png" width="128" alt=""></p>

<h1 align="center">Dayshift</h1>

<p align="center">Um lugar só para orquestrar o Claude Code. Nativo para macOS, leve e 100% open source.</p>

Cada tarefa é um pedido para o Claude Code. O Dayshift cria um worktree e uma branch só para ela, roda o
Claude Code lá dentro como um chat e avisa quando ele precisa de você.

## Instalar

Precisa de macOS 13 ou mais novo e do [Claude Code](https://claude.com/claude-code) instalado.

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
- **Claude Code como chat**: a conversa no visual da extensão do Claude Code, com skills e comandos no `/`,
  arquivos no `@`, imagens coladas (⌘V) ou arrastadas, troca de modelo e de modo, e o Claude no Chrome ligado.
- **Estado de cada tarefa**: precisa de você, trabalhando ou pronta, com notificação do macOS. ⌘J pula para a
  próxima que precisa de você.
- **Aprovações com botões**: permissões, planos e perguntas do Claude viram cartões, e dá para aprovar direto
  pela barra lateral, sem abrir a tarefa.
- **Voltar no tempo**: em qualquer mensagem sua, volte a conversa e os arquivos para antes dela.
- **Fila**: mande o próximo pedido enquanto o agente trabalha; ele pega quando terminar.
- **Versões**: rode o mesmo pedido em 2 ou 3 worktrees, compare e fique com a melhor.
- **Receitas**: pedidos prontos com modo, no ⌘K e na nova tarefa.
- **Uso do plano**: sessão de 5 h e semana do Claude na barra lateral; se o limite bater, a tarefa continua
  sozinha quando liberar.
- **Terminal da tarefa** (⌃\`) na pasta dela, embaixo do chat.
- **Leve**: agentes parados em Pronto são pausados depois de um tempo
  (ajustável) e retomam a mesma conversa; editor, terminal e navegador só carregam quando usados.
- **Jeito de Mac**: barra de menus completa, Ajustes (⌘,), número de pendências no Dock, ícone na barra de menus
  com quem precisa de você, e fechar a janela não para os agentes.
- **Alterações e entrega**: o `git diff` da tarefa, arquivo por arquivo; o PR escrito pelo próprio agente, o
  status do CI e juntar quando passar (`gh`).
- **Editor embutido** (CodeMirror 6): ⌘P abre qualquer arquivo, ⇧⌘F busca no projeto, ⌘F e ⌘L, abas, prévia de
  Markdown, linhas mudadas marcadas na margem e ⌥⌘O para abrir no Cursor ou no VS Code.
- **Navegador embutido** com a sessão do seu navegador padrão (Chrome, Brave, Edge, Arc ou Vivaldi): os cookies
  de cada site são importados na primeira visita, com a sua permissão no Keychain.
- **Sessões retomáveis**: ao reabrir o app, as tarefas voltam pausadas e retomam a conversa do agente.
- Claro e escuro, logo por projeto, renomear, fixar, arquivar e agrupar tarefas.

## Rodando a partir do código

Precisa de Node 20+, Rust estável e o Xcode Command Line Tools.

```bash
npm install
npm run dev      # abre o app em modo de desenvolvimento
npm run build    # gera o .app e o .dmg em src-tauri/target/release/bundle
```

A interface fica em `app/`, sem build: `index.html` (a estrutura), `styles.css` e `js/`, um arquivo por área,
carregados em ordem como scripts comuns (compartilham o escopo global):

| Arquivo | O que tem |
|---|---|
| `js/base.js` | dados, agentes, projetos, salvar e carregar |
| `js/sidebar.js` | barra lateral, seletor de projeto, uso do plano |
| `js/workspace.js` | terminal, painel de apoio, editor, busca |
| `js/tasks.js` | tarefas reais, ganchos, tamanho do texto |
| `js/chat.js` | protocolo do Claude Code: mensagens, permissões, entrega, receitas, contexto |
| `js/chat-view.js` | desenho do chat, caixa de mensagem, autocompletar |
| `js/agent.js` | permissões, worktree, fila entre tarefas, diff, juntar, navegador, atualizações |
| `js/shell.js` | primeira abertura, Ajustes, menus, arrastar e colar, ações de tarefa |
| `js/palette.js` | paleta de comandos e nova tarefa |
| `js/events.js` | teclado, cliques e inicialização |

Código que roda ao carregar só pode usar o que veio antes; funções chamadas depois (cliques, eventos) usam qualquer arquivo.
`npm run vendor` empacota o editor e o terminal em `app/vendor/`.
O lado nativo fica em `src-tauri/src/`.

## Licença

[MIT](LICENSE).
