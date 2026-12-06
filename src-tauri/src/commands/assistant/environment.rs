//! 命令环境（ZP-2026-0181 切片 8）。
//!
//! 子进程只拿到一组筛选过的环境变量。`PATH` 来自一份固定候选表里真实存在、归属可靠的
//! 目录（含用户目录下的 `~/.local/bin` 等）：不读取登录 shell 的初始化结果，也不继承宿主
//! 环境里的 provider 凭据与加载器变量。发现结果写进工作区的 `ENVIRONMENT.md`，供后续轮次
//! 与其他桌宠复用；其中只有路径，没有任何凭据。
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// 按优先级排列的候选目录；`~` 由当前用户目录替换。
const CANDIDATES: [&str; 12] = [
    "~/.local/bin",
    "~/bin",
    "~/.cargo/bin",
    "~/.npm-global/bin",
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/local/sbin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
];
/// 记录位置供复用的常用命令行工具。
const TOOLS: [&str; 16] = [
    "git", "python3", "pip3", "node", "npm", "npx", "ffmpeg", "magick", "convert", "rg", "fd",
    "jq", "zip", "unzip", "pandoc", "brew",
];
const FALLBACK: &str = "/usr/bin:/bin:/usr/sbin:/sbin";
pub(crate) const DOCUMENT_FILE: &str = "ENVIRONMENT.md";

pub(crate) struct Environment {
    /// 子进程实际使用的 `PATH`。
    pub path: String,
    directories: Vec<PathBuf>,
}

pub(crate) fn current() -> &'static Environment {
    static CURRENT: OnceLock<Environment> = OnceLock::new();
    CURRENT.get_or_init(discover)
}

fn discover() -> Environment {
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .filter(|home| home.is_absolute());
    let mut directories = Vec::new();
    for candidate in CANDIDATES {
        let Some(path) = candidate
            .strip_prefix("~/")
            .map(|rest| home.as_deref().map(|home| home.join(rest)))
            .unwrap_or_else(|| Some(PathBuf::from(candidate)))
        else {
            continue;
        };
        if trusted_directory(&path) && !directories.contains(&path) {
            directories.push(path);
        }
    }
    let path = if directories.is_empty() {
        FALLBACK.to_owned()
    } else {
        join(&directories)
    };
    Environment { path, directories }
}

fn join(directories: &[PathBuf]) -> String {
    directories
        .iter()
        .map(|directory| directory.to_string_lossy())
        .collect::<Vec<_>>()
        .join(":")
}

/// 只收真实存在、不是符号链接、属于 root 或当前用户、且不允许他人写入的目录。
fn trusted_directory(path: &Path) -> bool {
    let Ok(metadata) = std::fs::symlink_metadata(path) else {
        return false;
    };
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let uid = metadata.uid();
        if uid != 0 && uid != unsafe { libc::geteuid() } {
            return false;
        }
        if metadata.mode() & 0o022 != 0 {
            return false;
        }
    }
    true
}

impl Environment {
    /// 某个工具在当前 `PATH` 里的位置；找不到时为 `None`。
    pub(crate) fn tool(&self, name: &str) -> Option<PathBuf> {
        self.directories
            .iter()
            .map(|directory| directory.join(name))
            .find(|candidate| executable(candidate))
    }
}

fn executable(path: &Path) -> bool {
    let Ok(metadata) = std::fs::symlink_metadata(path) else {
        return false;
    };
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        return metadata.permissions().mode() & 0o111 != 0;
    }
    #[cfg(not(unix))]
    {
        true
    }
}

/// 工作区 `ENVIRONMENT.md` 的内容：命令环境的事实，只有路径。
pub(crate) fn document() -> String {
    let environment = current();
    let mut text = String::from(
        "# 本机命令环境\n\n由应用维护，环境变化时会更新；不要手改，也不要把密钥或 token 写进这里。\n\n",
    );
    text.push_str(&format!("- 命令的 `PATH`：`{}`\n", environment.path));
    text.push_str(
        "- 临时目录：`.tmp/`（命令的 `TMPDIR`，里面的内容可以随时清空）。\n\
         - 工作区的上一级目录属于应用私有数据：只能看到它本身，不能读取或列出其中的内容。命令报 `Operation not permitted` 时，说明碰到了工作区之外的路径。\n\n",
    );
    text.push_str("常用工具的位置（没有列出的表示本机未安装，或不在上述目录里）：\n\n");
    for tool in TOOLS {
        match environment.tool(tool) {
            Some(path) => text.push_str(&format!("- `{tool}` → `{}`\n", path.display())),
            None => text.push_str(&format!("- `{tool}` → 未找到\n")),
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_path_only_contains_trusted_directories_and_falls_back_to_system_tools() {
        let environment = current();
        assert!(!environment.path.is_empty());
        assert!(environment.path.len() <= 4096);
        for directory in &environment.directories {
            assert!(directory.is_absolute());
            assert!(trusted_directory(directory), "{}", directory.display());
        }
        // 系统工具目录一定在候选表里；用户目录只有真实存在时才出现。
        assert!(environment
            .directories
            .iter()
            .any(|d| d == Path::new("/usr/bin")));
        let home = std::env::var_os("HOME")
            .map(PathBuf::from)
            .filter(|home| home.is_absolute());
        if let Some(home) = &home {
            let local = home.join(".local/bin");
            assert_eq!(environment.directories.contains(&local), local.is_dir());
        }
        // 候选表之外的位置永不进入 PATH。
        assert!(!environment
            .directories
            .iter()
            .any(|d| d == Path::new("/tmp")));
    }

    #[test]
    fn the_document_lists_tool_locations_and_nothing_sensitive() {
        let text = document();
        assert!(text.contains("PATH"));
        assert!(text.contains("`.tmp/`"));
        for tool in TOOLS {
            assert!(text.contains(&format!("- `{tool}` → ")), "{tool}");
        }
        match current().tool("git") {
            Some(path) => assert!(text.contains(&format!("- `git` → `{}`", path.display()))),
            None => assert!(text.contains("- `git` → 未找到")),
        }
        // 只有路径：没有凭据赋值，也不指向凭据文件。
        assert!(!text.contains("credentials.json"));
        assert!(!text.lines().any(|line| {
            let lower = line.to_ascii_lowercase();
            ["api_key", "api-key", "secret", "password", "bearer "]
                .iter()
                .any(|word| lower.contains(word))
        }));
    }

    #[test]
    fn a_missing_tool_is_reported_instead_of_guessed() {
        assert_eq!(current().tool("definitely-not-a-real-tool-0181"), None);
    }
}
