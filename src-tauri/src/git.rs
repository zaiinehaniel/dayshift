//! Worktree e branch por tarefa, as alterações dela e o PR.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .env("PATH", crate::login_path())
        .output()
        .map_err(|e| format!("git: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim_end().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskPlace {
    /// Pasta onde o agente roda.
    cwd: String,
    /// Raiz do repositório principal (para remover o worktree depois).
    repo: Option<String>,
    branch: Option<String>,
    /// Commit de onde a tarefa saiu: as alterações são contadas a partir dele.
    base: Option<String>,
    /// Branch de onde saiu, alvo do PR.
    base_ref: Option<String>,
    /// Por que a tarefa foi para a pasta do projeto em vez de um worktree, quando foi.
    note: Option<String>,
}

/// Cria `<repo>/.worktrees/<slug>` numa branch `tarefa/<slug>` nova. Com `in_place`, ou fora de um
/// repositório git, a tarefa roda direto na pasta do projeto, sem branch.
#[tauri::command]
pub async fn task_create(root: String, slug: String, in_place: Option<bool>) -> Result<TaskPlace, String> {
    let root = crate::expand_home(&root);
    let in_folder = |base: Option<String>, base_ref: Option<String>, note: Option<&str>| TaskPlace {
        cwd: root.to_string_lossy().into(),
        repo: None,
        branch: None,
        base,
        base_ref,
        note: note.filter(|_| !in_place.unwrap_or(false)).map(String::from),
    };
    let Ok(top) = git(&root, &["rev-parse", "--show-toplevel"]) else {
        return Ok(in_folder(None, None, Some("A pasta não é um repositório git, então a tarefa roda direto nela, sem branch.")));
    };
    let top = PathBuf::from(top);
    let base = git(&top, &["rev-parse", "HEAD"]).ok();
    let base_ref = git(&top, &["rev-parse", "--abbrev-ref", "HEAD"]).ok().filter(|b| b != "HEAD");
    // Na pasta, as alterações continuam contadas a partir do commit atual, mas não há branch nem PR.
    // Sem commit não há de onde tirar um worktree: a tarefa roda na pasta até o primeiro commit.
    let (true, Some(base)) = (!in_place.unwrap_or(false), base.clone()) else {
        return Ok(in_folder(base, base_ref, Some("O repositório ainda não tem nenhum commit, então a tarefa roda direto na pasta, sem branch.")));
    };

    // .worktrees/ fica fora do git só nesta máquina, sem mexer no .gitignore do projeto.
    if let Ok(common) = git(&top, &["rev-parse", "--git-common-dir"]) {
        let common = if Path::new(&common).is_absolute() { PathBuf::from(common) } else { top.join(common) };
        let exclude = common.join("info").join("exclude");
        let current = fs::read_to_string(&exclude).unwrap_or_default();
        if !current.lines().any(|l| l.trim() == ".worktrees/") {
            let _ = fs::create_dir_all(exclude.parent().unwrap());
            let _ = fs::write(&exclude, format!("{}{}.worktrees/\n", current, if current.is_empty() || current.ends_with('\n') { "" } else { "\n" }));
        }
    }

    let slug: String = slug.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    let slug = if slug.is_empty() { "tarefa".to_string() } else { slug };
    let (mut path, mut branch) = (PathBuf::new(), String::new());
    for n in 1..100 {
        let name = if n == 1 { slug.clone() } else { format!("{slug}-{n}") };
        path = top.join(".worktrees").join(&name);
        branch = format!("tarefa/{name}");
        if !path.exists() && git(&top, &["show-ref", "--verify", "--quiet", &format!("refs/heads/{branch}")]).is_err() {
            break;
        }
    }
    git(&top, &["worktree", "add", "-b", &branch, &path.to_string_lossy(), "HEAD"])?;

    // Arquivos de ambiente não vão para o git, mas o projeto não roda sem eles.
    for name in [".env", ".env.local", ".env.development", ".env.development.local"] {
        let (from, to) = (top.join(name), path.join(name));
        if from.is_file() && !to.exists() {
            let _ = fs::copy(&from, &to);
        }
    }
    // Se o projeto é uma subpasta do repositório, o agente roda na mesma subpasta dentro do worktree.
    let cwd = match root.canonicalize().ok().and_then(|r| r.strip_prefix(top.canonicalize().ok()?).ok().map(Path::to_path_buf)) {
        Some(rel) if !rel.as_os_str().is_empty() => path.join(rel),
        _ => path.clone(),
    };
    Ok(TaskPlace {
        cwd: cwd.to_string_lossy().into(),
        repo: Some(top.to_string_lossy().into()),
        branch: Some(branch),
        base: Some(base),
        base_ref,
        note: None,
    })
}

#[derive(Serialize)]
pub struct FileStat {
    path: String,
    add: u64,
    del: u64,
    new: bool,
}

/// Arquivos que a tarefa mudou desde o commit de onde saiu, com ou sem commit, inclusive os novos.
#[tauri::command]
pub async fn task_diff(cwd: String, base: String) -> Result<Vec<FileStat>, String> {
    let cwd = crate::expand_home(&cwd);
    let top = PathBuf::from(git(&cwd, &["rev-parse", "--show-toplevel"])?);
    let mut files = Vec::new();
    for line in git(&top, &["diff", "--numstat", &base, "--"])?.lines() {
        let mut it = line.splitn(3, '\t');
        let (a, d, p) = (it.next().unwrap_or("0"), it.next().unwrap_or("0"), it.next().unwrap_or(""));
        files.push(FileStat { path: p.to_string(), add: a.parse().unwrap_or(0), del: d.parse().unwrap_or(0), new: false });
    }
    for p in git(&top, &["ls-files", "--others", "--exclude-standard"])?.lines().take(500) {
        let add = fs::read_to_string(top.join(p)).map(|t| t.lines().count() as u64).unwrap_or(0);
        files.push(FileStat { path: p.to_string(), add, del: 0, new: true });
    }
    Ok(files)
}

/// Diff unificado de um arquivo da tarefa.
#[tauri::command]
pub async fn task_file_diff(cwd: String, base: String, path: String) -> Result<String, String> {
    let cwd = crate::expand_home(&cwd);
    let top = PathBuf::from(git(&cwd, &["rev-parse", "--show-toplevel"])?);
    let tracked = git(&top, &["ls-files", "--error-unmatch", "--", &path]).is_ok()
        || git(&top, &["cat-file", "-e", &format!("{base}:{path}")]).is_ok();
    if tracked {
        return git(&top, &["diff", "--no-color", "--no-ext-diff", &base, "--", &path]);
    }
    let text = fs::read_to_string(top.join(&path)).map_err(|_| "arquivo novo que não é texto".to_string())?;
    let n = text.lines().count();
    Ok(format!("@@ -0,0 +1,{n} @@\n{}", text.lines().map(|l| format!("+{l}\n")).collect::<String>()))
}

/// Envia a branch e abre o PR com o gh. Recusa se houver alteração sem commit, para o PR não sair vazio.
#[tauri::command]
pub async fn task_pr(cwd: String, branch: String, base_ref: Option<String>) -> Result<String, String> {
    let cwd = crate::expand_home(&cwd);
    if !git(&cwd, &["status", "--porcelain"])?.is_empty() {
        return Err("Há alterações sem commit. Peça ao agente para commitar antes de abrir o PR.".into());
    }
    git(&cwd, &["push", "-u", "origin", &branch])?;
    let mut cmd = Command::new("gh");
    cmd.current_dir(&cwd).env("PATH", crate::login_path()).args(["pr", "create", "--fill", "--head", &branch]);
    if let Some(b) = &base_ref {
        cmd.args(["--base", b]);
    }
    let out = cmd.output().map_err(|e| format!("gh: {e}. Instale com brew install gh."))?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if out.status.success() {
        Ok(text.lines().last().unwrap_or("").to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn gh(cwd: &std::path::Path, args: &[&str]) -> Result<String, String> {
    let out = Command::new("gh")
        .current_dir(cwd)
        .env("PATH", crate::login_path())
        .args(args)
        .output()
        .map_err(|e| format!("gh: {e}. Instale com brew install gh."))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

/// Estado do PR da branch (aberto, juntado, verificações) como o JSON do `gh pr view`.
#[tauri::command]
pub async fn task_pr_status(cwd: String, branch: String) -> Result<String, String> {
    gh(&crate::expand_home(&cwd), &["pr", "view", &branch, "--json", "number,url,state,isDraft,mergeStateStatus,statusCheckRollup"])
}

/// Junta o PR da branch com squash (o pedido parte do botão "Juntar" do Dayshift).
#[tauri::command]
pub async fn task_pr_merge(cwd: String, branch: String) -> Result<String, String> {
    gh(&crate::expand_home(&cwd), &["pr", "merge", &branch, "--squash"]).map(|o| if o.is_empty() { "PR juntado.".into() } else { o })
}

/// Remove o worktree; apaga a branch só se ela já foi juntada (git branch -d).
#[tauri::command]
pub async fn task_remove(repo: String, cwd: String, branch: Option<String>) -> Result<String, String> {
    let repo = PathBuf::from(repo);
    let cwd = crate::expand_home(&cwd);
    let wt = PathBuf::from(git(&cwd, &["rev-parse", "--show-toplevel"]).unwrap_or_else(|_| cwd.to_string_lossy().into()));
    git(&repo, &["worktree", "remove", &wt.to_string_lossy()])
        .map_err(|e| if e.contains("modified or untracked") { "O worktree tem alterações que não estão em nenhum commit.".into() } else { e })?;
    match branch {
        Some(b) => match git(&repo, &["branch", "-d", &b]) {
            Ok(_) => Ok(format!("Worktree e branch {b} removidos.")),
            Err(_) => Ok(format!("Worktree removido. A branch {b} ficou, porque ainda não foi juntada.")),
        },
        None => Ok("Worktree removido.".into()),
    }
}

/// Junta a tarefa na branch de onde ela saiu, aqui na máquina e sem PR: um commit só (squash) com a
/// mensagem dada, na pasta principal do projeto. Depois remove o worktree e a branch da tarefa.
#[tauri::command]
pub async fn task_merge(repo: String, cwd: String, branch: String, base_ref: Option<String>, message: String) -> Result<String, String> {
    let repo = PathBuf::from(repo);
    let cwd = crate::expand_home(&cwd);
    let target = base_ref.ok_or("Não sei de qual branch esta tarefa saiu, então não dá para juntar. Use um PR.")?;
    if !git(&cwd, &["status", "--porcelain"])?.is_empty() {
        return Err("Há alterações sem commit na tarefa. Peça ao agente para commitar antes de juntar.".into());
    }
    let here = git(&repo, &["rev-parse", "--abbrev-ref", "HEAD"])?;
    if here != target {
        return Err(format!("A pasta principal do projeto está na branch {here}. Volte para {target} e tente de novo."));
    }
    // Algo já preparado (staged) na pasta principal entraria junto no commit da tarefa.
    if git(&repo, &["diff", "--cached", "--quiet"]).is_err() {
        return Err(format!("A pasta principal tem alterações preparadas para commit na {target}. Faça o commit delas ou desfaça antes de juntar."));
    }
    if git(&repo, &["rev-list", "--count", &format!("{target}..{branch}")])? == "0" {
        return Err("A tarefa não tem nenhum commit novo para juntar.".into());
    }
    if git(&repo, &["merge", "--squash", &branch]).is_err() {
        let _ = git(&repo, &["reset", "--merge"]);
        return Err(format!("A tarefa conflita com a {target}. Peça ao agente para atualizar a branch com a {target} (git rebase {target}) e tente de novo."));
    }
    if let Err(e) = git(&repo, &["commit", "-m", &message]) {
        let _ = git(&repo, &["reset", "--merge"]);
        return Err(format!("O commit na {target} falhou: {e}"));
    }
    let wt = git(&cwd, &["rev-parse", "--show-toplevel"]).unwrap_or_else(|_| cwd.to_string_lossy().into());
    let cleaned = git(&repo, &["worktree", "remove", &wt]).is_ok() && git(&repo, &["branch", "-D", &branch]).is_ok();
    Ok(if cleaned {
        format!("Juntada na {target} em um commit. Worktree e branch removidos.")
    } else {
        format!("Juntada na {target} em um commit. O worktree ou a branch {branch} não saiu; remova pelo menu da tarefa.")
    })
}
