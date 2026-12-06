#!/usr/bin/env node
// Instala, atualiza e abre o Dayshift.app a partir da última versão publicada no GitHub.
// Baixado por aqui (e não pelo navegador), o app não ganha a quarentena do macOS e abre sem aviso.
import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, arch } from 'node:os';
import { join } from 'node:path';

const LATEST = process.env.DAYSHIFT_LATEST || 'https://github.com/zaiinehaniel/dayshift/releases/latest/download/latest.json';
const APP = 'Dayshift.app';
const PLATFORM = arch() === 'arm64' ? 'darwin-aarch64' : 'darwin-x86_64';

function appDir() {
  if (process.env.DAYSHIFT_DIR) return process.env.DAYSHIFT_DIR;
  try { accessSync('/Applications', constants.W_OK); return '/Applications'; } catch { return join(homedir(), 'Applications'); }
}
function installedAt() {
  const dirs = process.env.DAYSHIFT_DIR ? [process.env.DAYSHIFT_DIR] : ['/Applications', join(homedir(), 'Applications')];
  return dirs.map(d => join(d, APP)).find(existsSync);
}
function installedVersion(app) {
  try { return execFileSync('/usr/bin/defaults', ['read', join(app, 'Contents/Info'), 'CFBundleShortVersionString'], { encoding: 'utf8' }).trim(); } catch { return null; }
}
async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'dayshift-installer' } });
  if (!res.ok) throw new Error(`${res.status} ao baixar ${url}`);
  return res;
}
async function install({ force = false } = {}) {
  if (process.platform !== 'darwin') throw new Error('O Dayshift ainda é só para macOS.');
  const latest = await (await get(LATEST)).json();
  const entry = latest.platforms && latest.platforms[PLATFORM];
  if (!entry) throw new Error(`A versão ${latest.version} não tem build para ${PLATFORM}.`);
  const current = installedAt();
  if (current && !force && installedVersion(current) === latest.version) {
    console.log(`Dayshift ${latest.version} já está instalado em ${current}.`);
    return current;
  }
  console.log(`Baixando o Dayshift ${latest.version}…`);
  const tmp = mkdtempSync(join(tmpdir(), 'dayshift-'));
  try {
    const file = join(tmp, 'Dayshift.app.tar.gz');
    writeFileSync(file, Buffer.from(await (await get(entry.url)).arrayBuffer()));
    execFileSync('/usr/bin/tar', ['-xzf', file, '-C', tmp]);
    const dir = appDir();
    mkdirSync(dir, { recursive: true });
    const target = join(dir, APP);
    rmSync(target, { recursive: true, force: true });
    execFileSync('/usr/bin/ditto', [join(tmp, APP), target]);
    console.log(`Pronto: ${target}`);
    return target;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
function open(app) { spawnSync('/usr/bin/open', [app], { stdio: 'inherit' }); }
// `dayshift .` e `dayshift . texto da tarefa`: repassa para o comando que vem dentro do app.
async function cli(args) {
  let app = installedAt() || await install();
  let sh = join(app, 'Contents/Resources/dayshift');
  if (!existsSync(sh)) { app = await install({ force: true }); sh = join(app, 'Contents/Resources/dayshift'); }
  process.exitCode = spawnSync(sh, args, { stdio: 'inherit' }).status ?? 1;
}

const HELP = `Dayshift: seus agentes de código num só lugar.

  dayshift              instala (se faltar) e abre o app
  dayshift .            abre o projeto desta pasta, para criar uma tarefa
  dayshift . <tarefa>   cria a tarefa direto (--na-pasta: sem branch)
  dayshift update       baixa a versão mais nova
  dayshift uninstall    remove o app (suas tarefas e ajustes ficam)
  dayshift --version    versão instalada`;

const cmd = process.argv[2];
try {
  if (cmd === '-h' || cmd === '--help' || cmd === 'help') console.log(HELP);
  else if (cmd === '-v' || cmd === '--version') { const app = installedAt(); console.log(app ? installedVersion(app) : 'não instalado'); }
  else if (cmd === 'update' || cmd === 'install') await install({ force: cmd === 'update' && process.argv.includes('--force') });
  else if (cmd === 'uninstall') { const app = installedAt(); if (app) { rmSync(app, { recursive: true, force: true }); console.log(`Removido: ${app}`); } else console.log('O Dayshift não está instalado.'); }
  else if (!cmd) open(installedAt() || await install());
  else await cli(process.argv.slice(2));
} catch (e) {
  console.error('Não deu certo: ' + e.message);
  process.exit(1);
}
