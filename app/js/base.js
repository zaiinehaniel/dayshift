if (window.__TAURI__) document.documentElement.classList.add('native');

const I = {
  term: '<rect x="2.5" y="3.5" width="15" height="13" rx="3"/><path d="m6 8 2.5 2L6 12M10.5 12.5h3.5"/>',
  sun: '<path d="M5.5 12a4.5 4.5 0 0 1 9 0z"/><path d="M3 14.5h14M6 17h8M10 3v2M4.3 5.6l1.4 1.4M15.7 5.6l-1.4 1.4"/>',
  sidebar: '<rect x="2.5" y="3.5" width="15" height="13" rx="3"/><path d="M7.5 3.5v13"/>',
  panel: '<rect x="2.5" y="3.5" width="15" height="13" rx="3"/><path d="M12.5 3.5v13"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>',
  lines: '<path d="M3.5 6h13M6 10h8M8.5 14h3"/>',
  search: '<circle cx="9" cy="9" r="5"/><path d="m13 13 3.5 3.5"/>',
  back: '<path d="m11.5 5-5 5 5 5"/>',
  fwd: '<path d="m8.5 5 5 5-5 5"/>',
  reload: '<path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9"/><path d="M15.5 4.5v3h-3"/>',
  branch: '<circle cx="6" cy="5" r="1.75"/><circle cx="6" cy="15" r="1.75"/><circle cx="14" cy="7" r="1.75"/><path d="M6 6.75v6.5M14 8.75c0 2.6-2.2 3.3-4.6 3.5"/>',
  globe: '<circle cx="10" cy="10" r="6.5"/><path d="M3.5 10h13M10 3.5c2 2 2.6 4.2 2.6 6.5S12 14.5 10 16.5c-2-2-2.6-4.2-2.6-6.5S8 5.5 10 3.5Z"/>',
  bell: '<path d="M10 3.5A4.5 4.5 0 0 0 5.5 8c0 3-1.5 4-1.5 5h12c0-1-1.5-2-1.5-5A4.5 4.5 0 0 0 10 3.5ZM8.25 15.5a1.75 1.75 0 0 0 3.5 0"/>',
  check: '<path d="m5 10.5 3.2 3.2L15 6.8"/>',
  chip: '<rect x="5" y="5" width="10" height="10" rx="2"/><path d="M8 2.5V5M12 2.5V5M8 15v2.5M12 15v2.5M2.5 8H5M2.5 12H5M15 8h2.5M15 12h2.5"/>',
  pin: '<path d="M7.5 3.5h5l-.6 4.3 2.1 2.7H6l2.1-2.7-.6-4.3ZM10 10.5v6"/>',
  more: '<circle cx="5" cy="10" r="1.3" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1.3" fill="currentColor" stroke="none"/>',
  pencil: '<path d="m4 16 .8-3.2 8.7-8.7a1.4 1.4 0 0 1 2 0l.4.4a1.4 1.4 0 0 1 0 2l-8.7 8.7L4 16Z"/>',
  archive: '<rect x="3" y="4.5" width="14" height="3.5" rx="1"/><path d="M4.5 8v6A1.5 1.5 0 0 0 6 15.5h8a1.5 1.5 0 0 0 1.5-1.5V8M8.5 11h3"/>',
  close: '<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>',
  hash: '<path d="M8 3.5 6.5 16.5M13.5 3.5 12 16.5M4 7.5h12.5M3.5 12.5H16"/>',
  external: '<path d="M11.5 3.5h5v5M16.5 3.5l-7 7"/><path d="M14.5 11.5v4a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h4"/>',
  file: '<path d="M5.5 3h6l3.5 3.5V16a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M11.5 3v3.5H15"/>',
  folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h3l1.5 1.5h6.5A1.5 1.5 0 0 1 17 8v6a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14V6.5Z"/>'
};
const icon = (n, s = 16) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
document.querySelectorAll('[data-ic]').forEach(el => { el.innerHTML = icon(el.dataset.ic); });

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hesc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const $ = id => document.getElementById(id);

/* Logos encontradas nas pastas reais dos projetos (o app faz essa busca ao adicionar a pasta). */
const LOGOS = {"mesa": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTQiIGZpbGw9IiMxYzFjMWYiLz48Y2lyY2xlIGN4PSIzMiIgY3k9IjMyIiByPSIxNSIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmY3YTQ1IiBzdHJva2Utd2lkdGg9IjYiLz48Y2lyY2xlIGN4PSIzMiIgY3k9IjMyIiByPSI0LjUiIGZpbGw9IiNmZjdhNDUiLz48L3N2Zz4=", "atlas": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTQiIGZpbGw9IiMwZjNkMmUiLz48cGF0aCBkPSJNMTQgNDcgMzIgMTVsMTggMzJ6IiBmaWxsPSIjMzRkMzk5Ii8+PHBhdGggZD0iTTI1IDQ3IDMyIDM0bDcgMTN6IiBmaWxsPSIjMGYzZDJlIi8+PC9zdmc+", "ripple": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTQiIGZpbGw9IiMwYjI1MzAiLz48Y2lyY2xlIGN4PSIzMiIgY3k9IjMyIiByPSIxOSIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMjJkM2VlIiBzdHJva2Utd2lkdGg9IjQiLz48Y2lyY2xlIGN4PSIzMiIgY3k9IjMyIiByPSI5IiBmaWxsPSIjMjJkM2VlIi8+PC9zdmc+", "canteiro": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTQiIGZpbGw9IiNmZmZmZmYiLz48cGF0aCBkPSJNMjEgMzBWMTloMjJ2MTEiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2UwMjYxYiIgc3Ryb2tlLXdpZHRoPSI1IiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+PHJlY3QgeD0iMTMiIHk9IjMwIiB3aWR0aD0iMzgiIGhlaWdodD0iMTgiIHJ4PSI0IiBmaWxsPSIjZTAyNjFiIi8+PC9zdmc+"};
const baseProjects = window.__TAURI__ ? [] : [
  { id: 'mesa', name: 'Mesa', path: '~/dev/Mesa', color: '#e2603a', logo: LOGOS.mesa, logoSrc: 'public/favicon.svg', mode: 'auto', agent: 'claude' },
  { id: 'atlas', name: 'Atlas', path: '~/dev/Atlas', color: '#10936b', logo: LOGOS.atlas, logoSrc: 'apps/web/app/icon.svg', mode: 'auto', agent: 'claude' },
  { id: 'ripple', name: 'Ripple', path: '~/dev/ripple', color: '#22d3ee', logo: LOGOS.ripple, logoSrc: 'apps/web/app/icon.svg', mode: 'auto', agent: 'claude' },
  { id: 'canteiro', name: 'Canteiro', path: '~/dev/canteiro', color: '#e0261b', logo: LOGOS['canteiro'], logoSrc: 'src/app/icon.png', mode: 'auto', agent: 'claude' }
];


/* Agentes que o Dayshift sabe iniciar, com a marca oficial de cada um (desenhos do Simple Icons e do Lobe Icons).
   Cada camada é um path; as marcadas com extra somem na versão de uma cor só (a lista de tarefas). */
const AGENTS = {
  claude: { name: 'Claude Code', cmd: 'claude', art: [{ d: "m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z", fill: '#d97757' }] },
};
const AGENT_ORDER = ['claude'];
/* Quanto o agente pode fazer sozinho. Vazio: o que já está configurado no próprio agente. */
const PERMS = {
  '': { name: 'Padrão do agente', short: 'Padrão', desc: 'Usa a configuração que você já tem no agente.' },
  manual: { name: 'Perguntar', short: 'Perguntar', desc: 'Pede sua permissão antes de editar arquivos e rodar comandos.' },
  acceptEdits: { name: 'Aceitar edições', short: 'Edições', desc: 'Edita arquivos sozinho e pergunta antes de rodar comandos.' },
  auto: { name: 'Automático', short: 'Automático', desc: 'O agente decide o que é seguro e só pergunta o arriscado.' },
  plan: { name: 'Só planejar', short: 'Planejar', desc: 'Lê o código e propõe um plano, sem mudar nada.' },
  bypassPermissions: { name: 'Sem perguntas', short: 'Sem perguntas', desc: 'Faz tudo sem pedir. Use só quando confiar na tarefa.' }
};
const PERM_ORDER = ['', 'manual', 'acceptEdits', 'auto', 'plan', 'bypassPermissions'];
const hasPerms = agent => agent === 'claude';
const permFor = pid => { const p = P(pid); return p && p.perm != null ? p.perm : ((ui.settings || {}).perm || ''); };
/* No navegador o protótipo finge o que foi encontrado nesta máquina; no app, detect_agents responde. */
let installed = { claude: '~/.local/bin/claude' };
const isInstalled = id => !!installed[id];
const firstInstalled = () => AGENT_ORDER.find(isInstalled) || null;
const agentName = id => (AGENTS[id] || { name: id }).name;
function agentMark(id, s = 14, mono = false) {
  const a = AGENTS[id];
  if (!a) return `<svg class="am" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="6" fill="currentColor" opacity=".18"/><text x="12" y="16.5" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor" font-family="-apple-system, sans-serif">${esc(String(id)[0] || '?')}</text></svg>`;
  const paths = a.art.filter(l => !(mono && l.extra)).map(l => `<path d="${l.d}" fill="${mono ? 'currentColor' : l.fill}"${l.evenodd ? ' fill-rule="evenodd"' : ''}${l.opacity ? ` opacity="${l.opacity}"` : ''}/>`).join('');
  return `<svg class="am" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
}

/* Arquivos com conteúdo de exemplo para o editor embutido. */
const FILES = {
  'apps/custos/services/cmv.py': { start: 109, text: `def calcular_custo_entrada(entrada):
    """Custo da entrada com o frete já rateado entre os itens."""
    frete = entrada.frete_rateado()
    entrada.custo_frete_rateado = frete
    entrada.custo_com_frete = entrada.custo_total + frete
    return entrada.custo_com_frete


def consolidar_cmv(restaurante, periodo):
    entradas = Entrada.objects.do_periodo(restaurante, periodo)
    total = sum(e.custo_com_frete for e in entradas)
    return ResultadoCMV(
        periodo=periodo,
        valor=total,
    )`, changes: [{ type: 'add', from: 4, to: 4 }, { type: 'mod', from: 5, to: 5 }, { type: 'mod', from: 11, to: 11 }] },
  'apps/custos/models/entrada.py': { start: 41, text: `class Entrada(models.Model):
    restaurante = models.ForeignKey(Restaurante, on_delete=models.CASCADE)
    fornecedor = models.ForeignKey(Fornecedor, on_delete=models.PROTECT)
    data = models.DateField()
    custo_total = models.DecimalField(max_digits=12, decimal_places=2)
    frete = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # Frete já dividido entre os itens; gravado ao calcular o custo.
    custo_frete_rateado = models.DecimalField(
        max_digits=10, decimal_places=2, default=0
    )

    objects = EntradaQuerySet.as_manager()`, changes: [{ type: 'add', from: 7, to: 10 }] },
  'README.md': { start: 1, text: `# Mesa

Custo, ficha técnica, estoque, vendas e financeiro de restaurantes.

## Rodando local

Tudo sobe no Docker:

\`\`\`bash
docker compose up -d
docker compose exec api python manage.py migrate
\`\`\`

O front fica em \`localhost:3000\` e a API em \`localhost:8000\`.

## Pastas

| Pasta | O que tem |
| --- | --- |
| \`apps/custos\` | CMV, rateio de frete, fechamento do mês |
| \`apps/estoque\` | Entradas, NF-e, inventário |
| \`mesa-web\` | Angular |

> O CMV oficial é o do fechamento. Não recalcule a partir dos dados brutos.` }
};

const tasks = [
  {
    id: 'cmv', title: 'Corrigir cálculo do CMV', project: 'mesa', state: 'needs', status: 'Quer rodar a migração', when: '2 min',
    agent: 'claude', branch: 'tarefa/cmv-rateio', mem: 412, ports: [[3000, 'web'], [8000, 'api']], url: 'localhost:3000/cmv?mes=2026-11', page: 'cmv',
    lines: [
      ['user', 'O CMV de novembro está somando o rateio de frete duas vezes. Corrige e confere com o fechamento.'],
      ['say', 'Vou localizar onde o rateio de frete entra no cálculo.'],
      ['tool', 'Search', 'pattern: "rateio_frete", path: "apps/custos"'], ['out', '4 arquivos'],
      ['tool', 'Read', 'apps/custos/services/cmv.py'], ['out', '212 linhas'],
      ['say', 'O frete é somado em calcular_custo_entrada() e de novo em consolidar_cmv(). Vou remover a segunda soma e gravar o valor já rateado na entrada.'],
      ['tool', 'Update', 'apps/custos/services/cmv.py'], ['out', '+9 −14'],
      ['tool', 'Update', 'apps/custos/models/entrada.py'], ['out', '+6 −0'],
      ['tool', 'Write', 'apps/custos/migrations/0042_entrada_custo_frete_rateado.py'], ['out', '+18 −0'],
      ['tool', 'Update', 'apps/custos/tests/test_cmv.py'], ['out', '+21 −3'],
      ['tool', 'Bash', 'docker compose exec api pytest apps/custos -q'], ['out', '32 passed in 8.41s'],
      ['say', 'Os testes passam. Falta criar a coluna no banco de desenvolvimento.']
    ],
    ask: { type: 'permission', title: 'Claude Code quer rodar um comando', command: 'docker compose exec api python manage.py migrate custos', why: 'Cria a coluna custo_frete_rateado no banco de desenvolvimento.' },
    after: { status: 'Conferindo o CMV no navegador', cursor: true, lines: [
      ['tool', 'Bash', 'docker compose exec api python manage.py migrate custos'], ['out', 'Applying custos.0042_entrada_custo_frete_rateado... OK'],
      ['say', 'Coluna criada. Vou conferir o total de novembro na tela.'],
      ['run', 'Lendo localhost:3000/cmv', 'esc para interromper']
    ] },
    files: [
      ['apps/custos/services/cmv.py', 9, 14], ['apps/custos/models/entrada.py', 6, 0],
      ['apps/custos/migrations/0042_entrada_custo_frete_rateado.py', 18, 0], ['apps/custos/tests/test_cmv.py', 21, 3]
    ],
    hunk: [
      ['hd', '@@ -118,11 +118,6 @@ def consolidar_cmv(restaurante, periodo):'],
      ['ctx', 118, '    entradas = Entrada.objects.do_periodo(restaurante, periodo)'],
      ['del', 119, '    custo = sum(e.custo_total for e in entradas)'],
      ['del', 120, '    frete = sum(e.frete_rateado() for e in entradas)'],
      ['del', 121, '    total = custo + frete'],
      ['add', 119, '    total = sum(e.custo_com_frete for e in entradas)'],
      ['ctx', 120, '    return ResultadoCMV('],
      ['ctx', 121, '        periodo=periodo,'],
      ['ctx', 122, '        valor=total,'],
      ['ctx', 123, '    )']
    ]
  },
  {
    id: 'passkey', title: 'Login com passkey', project: 'atlas', state: 'needs', status: 'Pergunta: manter senha?', when: '9 min',
    agent: 'claude', branch: 'tarefa/login-passkey', mem: 388, ports: [[5173, 'web']], url: null,
    lines: [
      ['user', 'Adiciona login com passkey na tela de entrada.'],
      ['say', 'Vou usar WebAuthn sobre o backend que já existe em contas/.'],
      ['tool', 'Read', 'web/src/app/login/login.component.ts'], ['out', '148 linhas'],
      ['tool', 'Update', 'web/src/app/login/login.component.ts'], ['out', '+42 −6'],
      ['tool', 'Write', 'api/contas/views/passkey.py'], ['out', '+58 −0'],
      ['say', 'Cadastro e entrada com passkey funcionam no ambiente local. Antes de remover qualquer coisa, preciso de uma decisão.']
    ],
    ask: { type: 'question', title: 'Claude Code tem uma pergunta', text: 'Mantenho o login por senha como alternativa para quem ainda não tem passkey?', options: ['Só passkey', 'Manter senha'] },
    after: { status: 'Ajustando a tela de entrada', lines: [['say', 'Entendido. Ajustando a tela de entrada.'], ['run', 'Editando login.component.html', 'esc para interromper']] },
    files: [['web/src/app/login/login.component.ts', 42, 6], ['api/contas/views/passkey.py', 58, 0]]
  },
  {
    id: 'nfe', title: 'Importar notas fiscais por XML', project: 'mesa', state: 'working', status: 'Rodando testes, 14 de 32', when: '',
    agent: 'claude', branch: 'tarefa/importar-nfe-xml', mem: 356, ports: [[3001, 'web'], [8001, 'api']], url: null,
    lines: [
      ['user', 'Permite importar notas fiscais por XML e criar as entradas de estoque.'],
      ['tool', 'Read', 'apps/estoque/importadores/nfe.py'], ['out', '96 linhas'],
      ['tool', 'Update', 'apps/estoque/importadores/nfe.py'], ['out', '+121 −18'],
      ['tool', 'Write', 'apps/estoque/tests/test_importar_nfe.py'], ['out', '+74 −0'],
      ['tool', 'Bash', 'docker compose exec api pytest apps/estoque -q'],
      ['run', 'Rodando testes, 14 de 32', 'esc para interromper']
    ],
    files: [['apps/estoque/importadores/nfe.py', 121, 18], ['apps/estoque/tests/test_importar_nfe.py', 74, 0]]
  },
  {
    id: 'fila', title: 'Refatorar fila de e-mails', project: 'ripple', state: 'working', status: 'Editando worker.py', when: '',
    agent: 'claude', branch: 'tarefa/fila-emails', mem: 301, ports: [], url: null,
    lines: [
      ['user', 'Separa o envio de e-mails em uma fila com nova tentativa automática.'],
      ['say', 'Vou extrair o envio para um worker e registrar cada tentativa.'],
      ['tool', 'Read', 'app/emails/sender.py'], ['out', '184 linhas'],
      ['run', 'Editando app/emails/worker.py', 'esc para interromper']
    ],
    files: []
  },
  {
    id: 'pdf', title: 'Relatório de obra em PDF', project: 'canteiro', state: 'working', status: 'Lendo 12 arquivos', when: '',
    agent: 'claude', branch: 'tarefa/relatorio-pdf', mem: 274, ports: [], url: null,
    lines: [
      ['user', 'Gera o relatório semanal da obra em PDF com fotos e medições.'],
      ['tool', 'Search', 'pattern: "medicao", path: "src"'], ['out', '12 arquivos'],
      ['run', 'Lendo 12 arquivos', 'esc para interromper']
    ],
    files: []
  },
  {
    id: 'pag', title: 'Paginação na lista de insumos', project: 'mesa', state: 'done', status: 'PR #214 aberto · +86 −12', when: '1 h',
    agent: 'claude', branch: 'tarefa/paginacao-insumos', mem: 0, ports: [], url: null, pr: 'PR #214 · verificações aprovadas',
    lines: [
      ['user', 'A lista de insumos trava com mais de 2 mil itens. Coloca paginação.'],
      ['tool', 'Update', 'apps/insumos/views.py'], ['out', '+31 −8'],
      ['tool', 'Update', 'web/src/app/insumos/lista.component.ts'], ['out', '+55 −4'],
      ['tool', 'Bash', 'docker compose exec api pytest apps/insumos -q'], ['out', '18 passed in 3.02s'],
      ['say', 'Paginação de 50 itens por página no backend e na tela. Abri o PR #214.'],
      ['prompt']
    ],
    files: [['apps/insumos/views.py', 31, 8], ['web/src/app/insumos/lista.component.ts', 55, 4]]
  },
  {
    id: 'deps', title: 'Atualizar dependências', project: 'atlas', state: 'done', status: 'Para revisar · +41 −38', when: '3 h',
    agent: 'claude', branch: 'tarefa/atualizar-deps', mem: 0, ports: [], url: null,
    lines: [
      ['user', 'Atualiza as dependências com correção de segurança.'],
      ['tool', 'Bash', 'npm audit fix'], ['out', '7 pacotes atualizados'],
      ['tool', 'Bash', 'npm test'], ['out', '214 passed'],
      ['say', 'Sete pacotes atualizados, sem mudança de versão principal. Pronto para você revisar.'],
      ['prompt']
    ],
    files: [['package.json', 7, 7], ['package-lock.json', 34, 31]]
  }
];


const STORE = 'dayshift-proto-v2';
const REAL_KEYS = ['id', 'title', 'project', 'agent', 'perm', 'branch', 'cwd', 'repo', 'base', 'baseRef', 'sessionId', 'model', 'state', 'status', 'changedAt', 'pinned', 'archived', 'removed', 'pr', 'prUrl', 'url', 'files', 'focus', 'effort', 'thinking', 'queued'];
const stateGroups = [['needs', 'Precisa de você', 'Nada esperando por você.'], ['working', 'Trabalhando', 'Nenhum agente trabalhando.'], ['queued', 'Na fila', ''], ['done', 'Pronto', 'Nada pronto ainda.']];
const stateOrder = { needs: 0, working: 1, done: 2 };
/* Cor só do ícone de letra, para projetos sem logo. */
const swatches = ['#ff453a', '#ff9f0a', '#30d158', '#40c8e0', '#0a84ff', '#bf5af2', '#8e8e93'];
const mqMid = matchMedia('(max-width: 1080px)');
const mqSmall = matchMedia('(max-width: 720px)');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const ui = { sel: 'cmv', tab: 'browser', file: 0, filter: null, sidebar: !mqSmall.matches, companion: false,
  group: 'state', collapsed: {}, showArchived: false, lastAgent: null, recent: {}, extEditor: null, editing: null, editWhere: null, popKey: null, popProj: null };
let projects = baseProjects.map(p => ({ ...p }));

/* Personalizações ficam salvas neste navegador. */
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!s) return;
    projects = s.projects.map(sp => ({ ...(baseProjects.find(b => b.id === sp.id) || { logo: null, logoSrc: null }), ...sp }));
    for (const b of baseProjects) if (!projects.some(p => p.id === b.id)) projects.push({ ...b });
    for (const c of s.created || []) if (!tasks.some(t => t.id === c.id)) tasks.push(newTask(c));
    // Tarefas reais voltam pausadas: o agente só reabre quando você pedir.
    for (const r of s.real || []) if (!tasks.some(t => t.id === r.id)) {
      const live = r.state === 'working' || r.state === 'needs';
      tasks.push({ ...r, real: true, running: false, mem: 0, ports: [], lines: [], files: r.files || [], state: live ? 'done' : r.state, status: live ? 'Pausada' : r.status });
    }
    for (const t of tasks) if (s.tasks && s.tasks[t.id]) Object.assign(t, s.tasks[t.id]);
    Object.assign(ui, s.ui || {});
  } catch (e) {}
}
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({
      projects: projects.map(p => ({ id: p.id, name: p.name, color: p.color, mode: p.mode, custom: p.custom, agent: p.agent, allow: p.allow, perm: p.perm, finish: p.finish,
        ...(baseProjects.some(b => b.id === p.id) ? {} : { path: p.path, logo: p.logo, logoSrc: p.logoSrc }) })),
      tasks: Object.fromEntries(tasks.map(t => [t.id, { title: t.title, project: t.project, pinned: !!t.pinned, archived: !!t.archived }])),
      real: tasks.filter(t => t.real).map(t => Object.fromEntries(REAL_KEYS.filter(k => t[k] != null).map(k => [k, t[k]]))),
      created: tasks.filter(t => t.created && !t.real).map(({ id, title, project, agent, branch }) => ({ id, title, project, agent, branch })),
      ui: { group: ui.group, collapsed: ui.collapsed, showArchived: ui.showArchived, lastAgent: ui.lastAgent, recent: ui.recent, extEditor: ui.extEditor, settings: ui.settings, onboarded: ui.onboarded, shellH: ui.shellH, companion: ui.companion }
    }));
  } catch (e) {}
}

/* Sem nenhum projeto (primeira abertura ou todos removidos), um provisório evita quebrar a tela. */
const P = id => projects.find(p => p.id === id) || projects[0] || { id: '', name: 'Sem projeto', color: swatches[6], mode: 'mono' };
/* Agente de uma tarefa nova: o do projeto; senão o último usado; senão o primeiro instalado. */
const agentFor = pid => { const p = P(pid); return [p.agent, ui.lastAgent].find(a => a && AGENT_ORDER.includes(a) && isInstalled(a)) || firstInstalled(); };
const cur = () => tasks.find(t => t.id === ui.sel) || tasks[0];
const pending = () => tasks.filter(t => t.state === 'needs' && !t.archived);
const vt = fn => (document.startViewTransition && !reduce.matches) ? document.startViewTransition(fn) : fn();

function textOn(hex) {
  const n = parseInt(hex.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return (.2126 * c[0] + .7152 * c[1] + .0722 * c[2]) > .36 ? '#1d1d1f' : '#fff';
}
function projIcon(p, s) {
  const img = p.mode === 'custom' ? p.custom : p.mode === 'auto' ? p.logo : null;
  if (img) return `<span class="pic" style="width:${s}px;height:${s}px"><img src="${img}" alt=""></span>`;
  return `<span class="pic" style="width:${s}px;height:${s}px;font-size:${Math.round(s * .56)}px;background:${p.color};color:${textOn(p.color)}">${esc((p.name.trim()[0] || '?').toUpperCase())}</span>`;
}
