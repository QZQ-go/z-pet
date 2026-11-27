//! ZP-2026-0181：用户 profile 与 application support 的路径合同。
//!
//! 用户 profile 默认是 `~/.zpet`，由用户拥有：安装、更新或卸载应用都不会改写或
//! 删除它。profile 内按所有者与敏感度分区：
//!
//! ```text
//! <home>/workspace/                 默认共享工作区（所有桌宠）
//! <home>/workspace-<short-id>/      单宠专属工作区
//! <home>/data/settings/             AI / 应用设置，不含凭据
//! <home>/data/suite-library/        套组、可分享人格与素材引用（preferences canonical）
//! <home>/data/conversations/        聊天记录与附件
//! <home>/data/assistant-private/    每宠 MEMORY、权限选择、操作审计与备份
//! <home>/data/assets/               用户安装与创建的素材
//! <home>/data/skills/               用户导入的 Skill 与注册表
//! <home>/data/backups/              版本化导出、检查清单与恢复记录
//! <home>/credentials.json           本机凭据
//! ```
//!
//! `<home>` 整体不是工作区：通用文件工具只把当前绑定的工作区子树当作自有空间，
//! 其余子树均为私有。OS 管理的 application support（Tauri AppData / AppLocalData）
//! 不经过本模块，只承载可重建的运行状态，统一经 [`app_support`] 解析。
use sha2::{Digest, Sha256};
use std::ffi::OsString;
use std::path::{Path, PathBuf};

pub(crate) const PROFILE_DIR_NAME: &str = ".zpet";
/// 覆盖整个 profile 根；必须是绝对路径，空值等同未设置。
pub(crate) const PROFILE_HOME_ENV: &str = "ZPET_PROFILE_HOME";
/// 单独覆盖凭据文件；必须是绝对路径，空值等同未设置。
pub(crate) const CREDENTIALS_FILE_ENV: &str = "ZPET_CREDENTIALS_FILE";
pub(crate) const CREDENTIALS_FILE_NAME: &str = "credentials.json";

const DATA_DIR_NAME: &str = "data";
const SETTINGS_DIR_NAME: &str = "settings";
const SUITE_LIBRARY_DIR_NAME: &str = "suite-library";
const CONVERSATIONS_DIR_NAME: &str = "conversations";
const ASSISTANT_PRIVATE_DIR_NAME: &str = "assistant-private";
const ASSETS_DIR_NAME: &str = "assets";
const SKILLS_DIR_NAME: &str = "skills";
const BACKUPS_DIR_NAME: &str = "backups";
const SHARED_WORKSPACE_DIR_NAME: &str = "workspace";
const DEDICATED_WORKSPACE_DIR_PREFIX: &str = "workspace-";
/// 专属工作区目录名里的稳定短 ID 长度：12 位十六进制。
const WORKSPACE_SHORT_ID_LENGTH: usize = 12;

type EnvLookup<'a> = &'a dyn Fn(&str) -> Option<OsString>;

/// 已解析的用户 profile。路径保持词法形式，对象身份由使用方按需固定。
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Profile {
    home: PathBuf,
    credentials_file: PathBuf,
}

impl Profile {
    pub(crate) fn new(home: PathBuf, credentials_file: PathBuf) -> Self {
        Self {
            home,
            credentials_file,
        }
    }

    /// 凭据文件位于 `<home>/credentials.json` 的 profile，供隔离 fixture 使用。
    pub(crate) fn at(home: impl Into<PathBuf>) -> Self {
        let home = home.into();
        Self::new(home.clone(), home.join(CREDENTIALS_FILE_NAME))
    }

    /// 按进程环境解析：显式覆盖优先，否则为用户目录下的 `.zpet`。
    pub(crate) fn detect() -> Result<Self, &'static str> {
        Self::detect_with(&|name| std::env::var_os(name))
    }

    fn detect_with(get: EnvLookup<'_>) -> Result<Self, &'static str> {
        let home = match override_path(get, PROFILE_HOME_ENV)? {
            Some(home) => home,
            None => {
                let base = get("HOME")
                    .or_else(|| get("USERPROFILE"))
                    .filter(|value| !value.is_empty())
                    .ok_or("profile-home-unavailable")?;
                PathBuf::from(base).join(PROFILE_DIR_NAME)
            }
        };
        let credentials_file = match override_path(get, CREDENTIALS_FILE_ENV)? {
            Some(file) => file,
            None => home.join(CREDENTIALS_FILE_NAME),
        };
        Ok(Self::new(home, credentials_file))
    }

    /// profile 根。除当前绑定的工作区外，整棵子树对文件工具私有。
    pub(crate) fn home(&self) -> &Path {
        &self.home
    }

    pub(crate) fn credentials_file(&self) -> &Path {
        &self.credentials_file
    }

    /// `data/`：用户拥有、随备份导出与恢复的 canonical data。
    pub(crate) fn data_root(&self) -> PathBuf {
        self.home.join(DATA_DIR_NAME)
    }

    pub(crate) fn settings_root(&self) -> PathBuf {
        self.data_root().join(SETTINGS_DIR_NAME)
    }

    pub(crate) fn suite_library_root(&self) -> PathBuf {
        self.data_root().join(SUITE_LIBRARY_DIR_NAME)
    }

    pub(crate) fn conversations_root(&self) -> PathBuf {
        self.data_root().join(CONVERSATIONS_DIR_NAME)
    }

    pub(crate) fn assistant_private_root(&self) -> PathBuf {
        self.data_root().join(ASSISTANT_PRIVATE_DIR_NAME)
    }

    pub(crate) fn assets_root(&self) -> PathBuf {
        self.data_root().join(ASSETS_DIR_NAME)
    }

    pub(crate) fn skills_root(&self) -> PathBuf {
        self.data_root().join(SKILLS_DIR_NAME)
    }

    pub(crate) fn backups_root(&self) -> PathBuf {
        self.data_root().join(BACKUPS_DIR_NAME)
    }

    /// 默认共享工作区；所有未绑定专属工作区的桌宠都解析到这里。
    pub(crate) fn shared_workspace(&self) -> PathBuf {
        self.home.join(SHARED_WORKSPACE_DIR_NAME)
    }

    /// `<home>/workspace-<short-id>`：绑定只取决于本机 suite ID，改名不影响。
    pub(crate) fn dedicated_workspace(&self, suite_id: &str) -> PathBuf {
        self.home.join(format!(
            "{DEDICATED_WORKSPACE_DIR_PREFIX}{}",
            workspace_short_id(suite_id)
        ))
    }

    /// 词法判断：`path` 是否为 profile 根自身或其子树（不解析链接或别名）。
    pub(crate) fn contains(&self, path: &Path) -> bool {
        path.starts_with(&self.home)
    }
}

fn override_path(get: EnvLookup<'_>, name: &'static str) -> Result<Option<PathBuf>, &'static str> {
    let Some(value) = get(name).filter(|value| !value.to_string_lossy().trim().is_empty()) else {
        return Ok(None);
    };
    let path = PathBuf::from(value);
    if !path.is_absolute() || path.parent().is_none() {
        return Err(match name {
            PROFILE_HOME_ENV => "profile-home-override-invalid",
            _ => "credentials-file-override-invalid",
        });
    }
    Ok(Some(path))
}

/// suite 私有目录名：suite ID 的完整 SHA-256。只在磁盘上出现，不进入分享包。
pub(crate) fn suite_directory_id(suite_id: &str) -> String {
    format!("{:x}", Sha256::digest(suite_id.as_bytes()))
}

/// 专属工作区目录名里的稳定短 ID：同一 suite ID 的哈希前缀，只含小写十六进制。
pub(crate) fn workspace_short_id(suite_id: &str) -> String {
    suite_directory_id(suite_id)[..WORKSPACE_SHORT_ID_LENGTH].to_owned()
}

/// 专属工作区目录名是否为宿主生成的合法形式。
pub(crate) fn is_dedicated_workspace_name(name: &str) -> bool {
    name.strip_prefix(DEDICATED_WORKSPACE_DIR_PREFIX).is_some_and(|id| {
        id.len() == WORKSPACE_SHORT_ID_LENGTH
            && id
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    })
}

/// OS 管理的 application support。Tauri 的 AppData / AppLocalData 只承载可重建的
/// 运行状态（诊断、队列、窗口状态、WebView profile、临时文件），不得用于 canonical
/// 用户数据；全仓库只有本模块直接调用 Tauri 的 data root 解析。
pub(crate) mod app_support {
    use std::path::{Path, PathBuf};
    use tauri::{Manager, Runtime};

    const TEMP_DIR_NAME: &str = "temp";

    pub(crate) fn data_dir<R: Runtime, M: Manager<R>>(app: &M) -> Result<PathBuf, String> {
        app.path()
            .app_data_dir()
            .map_err(|_| "app-support-dir-unavailable".to_owned())
    }

    pub(crate) fn local_data_dir<R: Runtime, M: Manager<R>>(app: &M) -> Result<PathBuf, String> {
        app.path()
            .app_local_data_dir()
            .map_err(|_| "app-support-dir-unavailable".to_owned())
    }

    /// 可重建的临时目录根；每个 suite 在其下取得自己的子目录。
    pub(crate) fn temp_root(local_data_dir: &Path) -> PathBuf {
        local_data_dir.join(TEMP_DIR_NAME)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::fs;

    fn detect(pairs: &[(&'static str, &'static str)]) -> Result<Profile, &'static str> {
        Profile::detect_with(&|name| {
            pairs
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| OsString::from(value))
        })
    }

    #[test]
    fn default_profile_is_a_dot_directory_in_the_user_home() {
        let profile = detect(&[("HOME", "/users/example")]).unwrap();
        assert_eq!(profile.home(), Path::new("/users/example/.zpet"));
        assert_eq!(profile, Profile::at("/users/example/.zpet"));
        assert_eq!(
            profile.credentials_file(),
            Path::new("/users/example/.zpet/credentials.json")
        );
    }

    #[test]
    fn user_profile_directory_falls_back_when_home_is_unset() {
        let profile = detect(&[("USERPROFILE", "/users/example")]).unwrap();
        assert_eq!(profile.home(), Path::new("/users/example/.zpet"));
        assert_eq!(
            detect(&[("HOME", "/users/first"), ("USERPROFILE", "/users/second")])
                .unwrap()
                .home(),
            Path::new("/users/first/.zpet")
        );
        #[cfg(windows)]
        {
            let profile = detect(&[("USERPROFILE", r"C:\Users\example")]).unwrap();
            assert_eq!(
                profile.home().to_string_lossy(),
                r"C:\Users\example\.zpet"
            );
        }
    }

    #[test]
    fn canonical_data_workspaces_and_credentials_are_disjoint_partitions() {
        let profile = Profile::at("/users/example/.zpet");
        let data = [
            profile.settings_root(),
            profile.suite_library_root(),
            profile.conversations_root(),
            profile.assistant_private_root(),
            profile.assets_root(),
            profile.skills_root(),
            profile.backups_root(),
        ];
        for path in &data {
            assert_eq!(path.parent(), Some(profile.data_root().as_path()));
            assert!(profile.contains(path));
        }
        let shared = profile.shared_workspace();
        assert_eq!(shared, Path::new("/users/example/.zpet/workspace"));
        assert_eq!(shared.parent(), Some(profile.home()));
        assert!(!profile.contains(Path::new("/users/example/other")));
        let private: Vec<&Path> = data
            .iter()
            .map(PathBuf::as_path)
            .chain(std::iter::once(profile.credentials_file()))
            .collect();
        for path in private {
            assert!(!path.starts_with(&shared), "{} leaks into the workspace", path.display());
            assert!(!shared.starts_with(path), "workspace nests inside {}", path.display());
        }
    }

    #[test]
    fn profile_home_and_credential_overrides_are_absolute_and_independent() {
        let profile = detect(&[
            ("HOME", "/users/example"),
            (PROFILE_HOME_ENV, "/tmp/agent-profile"),
            (CREDENTIALS_FILE_ENV, "/secrets/credentials.json"),
        ])
        .unwrap();
        assert_eq!(profile.home(), Path::new("/tmp/agent-profile"));
        assert_eq!(profile.shared_workspace(), Path::new("/tmp/agent-profile/workspace"));
        assert_eq!(profile.data_root(), Path::new("/tmp/agent-profile/data"));
        assert_eq!(profile.credentials_file(), Path::new("/secrets/credentials.json"));

        let home_only = detect(&[
            ("HOME", "/users/example"),
            (PROFILE_HOME_ENV, "/tmp/agent-profile"),
        ])
        .unwrap();
        assert_eq!(
            home_only.credentials_file(),
            Path::new("/tmp/agent-profile/credentials.json")
        );

        let credentials_only = detect(&[
            ("HOME", "/users/example"),
            (CREDENTIALS_FILE_ENV, "/secrets/credentials.json"),
        ])
        .unwrap();
        assert_eq!(credentials_only.home(), Path::new("/users/example/.zpet"));
    }

    #[test]
    fn isolated_profiles_never_share_a_root_with_the_daily_profile() {
        let daily = detect(&[("HOME", "/users/example")]).unwrap();
        let agent = detect(&[
            ("HOME", "/users/example"),
            (
                PROFILE_HOME_ENV,
                "/users/example/Library/Application Support/com.qzq.zpet.agent.x/profile",
            ),
            (CREDENTIALS_FILE_ENV, "/users/example/.zpet/credentials.json"),
        ])
        .unwrap();
        let other = detect(&[
            ("HOME", "/users/example"),
            (PROFILE_HOME_ENV, "/tmp/agent-2"),
        ])
        .unwrap();
        for root in [agent.shared_workspace(), agent.data_root()] {
            assert!(!daily.contains(&root));
            assert!(!other.contains(&root));
        }
        assert_ne!(agent.shared_workspace(), other.shared_workspace());
        assert_ne!(agent.data_root(), other.data_root());
        // 用户数据根隔离后，凭据文件可以按需继续指向日常 profile。
        assert_eq!(agent.credentials_file(), daily.credentials_file());
        assert!(!other.contains(agent.credentials_file()));
    }

    #[test]
    fn blank_overrides_fall_back_and_invalid_ones_are_rejected() {
        assert_eq!(
            detect(&[("HOME", "/users/example"), (PROFILE_HOME_ENV, "   ")])
                .unwrap()
                .home(),
            Path::new("/users/example/.zpet")
        );
        assert_eq!(
            detect(&[
                ("HOME", "/users/example"),
                (PROFILE_HOME_ENV, "relative/profile"),
            ]),
            Err("profile-home-override-invalid")
        );
        assert_eq!(
            detect(&[("HOME", "/users/example"), (PROFILE_HOME_ENV, "/")]),
            Err("profile-home-override-invalid")
        );
        assert_eq!(
            detect(&[
                ("HOME", "/users/example"),
                (CREDENTIALS_FILE_ENV, "credentials.json"),
            ]),
            Err("credentials-file-override-invalid")
        );
        assert_eq!(detect(&[]), Err("profile-home-unavailable"));
        assert_eq!(detect(&[("HOME", "")]), Err("profile-home-unavailable"));
    }

    #[test]
    fn suite_directory_id_is_the_full_lowercase_sha256_of_the_suite_id() {
        assert_eq!(
            suite_directory_id("suite-550e8400-e29b-41d4-a716-446655440000"),
            "01c550b5d11257e44888aad6e98005e38f5e64ff30af986ac7f26e61e5be96eb"
        );
    }

    #[test]
    fn dedicated_workspace_is_a_stable_sibling_named_by_a_short_hash() {
        let profile = Profile::at("/users/example/.zpet");
        let suite_id = "suite-550e8400-e29b-41d4-a716-446655440000";
        assert_eq!(workspace_short_id(suite_id), "01c550b5d112");
        let dedicated = profile.dedicated_workspace(suite_id);
        assert_eq!(dedicated, Path::new("/users/example/.zpet/workspace-01c550b5d112"));
        assert_eq!(dedicated.parent(), profile.shared_workspace().parent());
        assert!(!dedicated.starts_with(profile.shared_workspace()));
        assert!(!dedicated.starts_with(profile.data_root()));
        // 绑定只取决于 suite ID：改名不产生新目录，不同 suite 不共用目录。
        assert_eq!(profile.dedicated_workspace(suite_id), dedicated);
        assert_ne!(
            profile.dedicated_workspace("suite-550e8400-e29b-41d4-a716-446655440001"),
            dedicated
        );
        assert!(is_dedicated_workspace_name("workspace-01c550b5d112"));
        for rejected in [
            "workspace",
            "workspace-",
            "workspace-01c550b5d11",
            "workspace-01C550B5D112",
            "workspace-01c550b5d112/child",
            "workspace-01c550b5d112x",
            "other-01c550b5d112",
        ] {
            assert!(!is_dedicated_workspace_name(rejected), "{rejected}");
        }
    }

    #[test]
    fn app_support_temp_root_is_a_child_of_the_local_data_root() {
        let local = Path::new("/support/com.qzq.zpet");
        assert_eq!(
            app_support::temp_root(local),
            Path::new("/support/com.qzq.zpet/temp")
        );
    }

    /// 尚未迁移到 resolver 的调用点逐文件登记在这里（文件, local, data）；迁移一处
    /// 就删除一条，新代码不得直接调用 Tauri data root。最终只剩本模块。
    const PENDING_MIGRATION: &[(&str, usize, usize)] = &[
        ("lib.rs", 1, 1),
        ("commands/ai/chat_diagnostics.rs", 1, 0),
        ("commands/app_data_assets.rs", 1, 0),
        ("commands/app_update.rs", 2, 0),
        ("commands/assistant/memory.rs", 1, 1),
        ("commands/assistant/memory_backup.rs", 2, 2),
        ("commands/assistant/spaces.rs", 2, 0),
        ("commands/chat_database/connection.rs", 1, 0),
        ("commands/diagnostics_database/connection.rs", 1, 0),
        ("commands/hatch_tasks.rs", 0, 2),
        ("commands/hatch_tasks/task_root.rs", 1, 0),
        ("commands/install_jobs.rs", 4, 0),
        ("commands/pet_management.rs", 4, 1),
        ("commands/skills.rs", 1, 0),
        ("commands/window.rs", 1, 0),
        ("commands/preferences.rs", 1, 1),
        ("commands/assistant/mod.rs", 3, 1),
    ];

    #[test]
    fn tauri_data_roots_are_resolved_only_through_app_support() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut sources = Vec::new();
        collect_rust_sources(&root, &mut sources);
        assert!(sources.len() > 100, "source scan looked incomplete");

        let mut actual: BTreeMap<String, (usize, usize)> = BTreeMap::new();
        for source in sources {
            let relative = source
                .strip_prefix(&root)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/");
            if relative == "profile.rs" {
                continue;
            }
            let text = fs::read_to_string(&source).unwrap();
            // 只数方法调用（带前导 `.`），文档里的字面提及不算。
            let local = text.matches(".app_local_data_dir(").count();
            let data = text.matches(".app_data_dir(").count();
            let other = [".app_config_dir(", ".app_cache_dir(", ".app_log_dir("]
                .iter()
                .map(|call| text.matches(call).count())
                .sum::<usize>();
            assert_eq!(other, 0, "{relative} resolves a Tauri root outside app_support");
            if local > 0 || data > 0 {
                actual.insert(relative, (local, data));
            }
        }
        let expected: BTreeMap<String, (usize, usize)> = PENDING_MIGRATION
            .iter()
            .map(|(file, local, data)| ((*file).to_owned(), (*local, *data)))
            .collect();
        assert_eq!(
            actual, expected,
            "Tauri data root call sites changed: migrate through profile::app_support and update PENDING_MIGRATION"
        );
    }

    fn collect_rust_sources(dir: &Path, out: &mut Vec<PathBuf>) {
        let mut children: Vec<_> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        children.sort();
        for child in children {
            if child.is_dir() {
                collect_rust_sources(&child, out);
            } else if child.extension().is_some_and(|extension| extension == "rs") {
                out.push(child);
            }
        }
    }
}
