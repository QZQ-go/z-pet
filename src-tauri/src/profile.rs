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
use std::sync::OnceLock;

pub(crate) const PROFILE_DIR_NAME: &str = ".zpet";
/// 覆盖整个 profile 根；必须是绝对路径，空值等同未设置。
pub(crate) const PROFILE_HOME_ENV: &str = "ZPET_PROFILE_HOME";
/// 单独覆盖凭据文件；必须是绝对路径，空值等同未设置。
pub(crate) const CREDENTIALS_FILE_ENV: &str = "ZPET_CREDENTIALS_FILE";
pub(crate) const CREDENTIALS_FILE_NAME: &str = "credentials.json";
/// 日常 identifier：只有它与安装版共用用户目录下的 `.zpet`。其余 identifier
/// （`dev:pet:agent*`、E2E 验收身份、QA 构建）一律使用各自的隔离 profile。
pub(crate) const DEFAULT_IDENTIFIER: &str = "com.qzq.zpet";
const ISOLATED_PROFILE_DIR_NAME: &str = "profile";

const DATA_DIR_NAME: &str = "data";
const SETTINGS_DIR_NAME: &str = "settings";
pub(crate) const SUITE_LIBRARY_DIR_NAME: &str = "suite-library";
const CONVERSATIONS_DIR_NAME: &str = "conversations";
const ASSISTANT_PRIVATE_DIR_NAME: &str = "assistant-private";
const ASSETS_DIR_NAME: &str = "assets";
const SKILLS_DIR_NAME: &str = "skills";
const CHAT_ATTACHMENT_DIR_NAME: &str = "attachments";
/// 专属工作区目录名里的稳定短 ID 长度：12 位十六进制。
const WORKSPACE_SHORT_ID_LENGTH: usize = 12;

/// AI / 应用设置文件名：前端 plugin-store 与原生读取共用同一个文件。
pub(crate) const AI_SETTINGS_FILE_NAME: &str = "ai-settings.json";

type EnvLookup<'a> = &'a dyn Fn(&str) -> Option<OsString>;

/// 由壳层在启动最前面登记的隔离 profile 根；日常 identifier 或显式
/// `ZPET_PROFILE_HOME` 存在时不登记。进程生命周期内只登记一次。
static ISOLATED_HOME: OnceLock<PathBuf> = OnceLock::new();

/// 非默认 identifier 的 profile 根：该 identifier 自己的 application support 下的
/// `profile/`，与 application support 同生命周期。日常 identifier 返回 `None`。
pub(crate) fn isolated_home_for(identifier: &str, app_data_dir: PathBuf) -> Option<PathBuf> {
    (identifier != DEFAULT_IDENTIFIER).then(|| app_data_dir.join(ISOLATED_PROFILE_DIR_NAME))
}

pub(crate) fn register_isolated_home(path: PathBuf) -> bool {
    ISOLATED_HOME.set(path).is_ok()
}

/// 用户 profile 根下的 data 目录。
pub(crate) fn data_directory(profile_home: &Path) -> PathBuf {
    profile_home.join(DATA_DIR_NAME)
}

/// 用户 data 根下的助理私有目录：每只 suite 一个 `assistant-private/<sha256(suiteId)>/`。
pub(crate) fn assistant_private_directory(data_root: &Path) -> PathBuf {
    data_root.join(ASSISTANT_PRIVATE_DIR_NAME)
}

/// 用户 data 根下的套组库目录：preferences canonical（整份 revision / CAS 信封）
/// 与导入 journal 都在这里。`data_root` 是 `Profile::data_root` 的结果。
pub(crate) fn suite_library_directory(data_root: &Path) -> PathBuf {
    data_root.join(SUITE_LIBRARY_DIR_NAME)
}

/// 已解析的用户 profile。路径已解析别名；执行时的对象身份仍由使用方固定。
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Profile {
    home: PathBuf,
    credentials_file: PathBuf,
    /// 用户目录下的 `.zpet`：日常 profile 的位置。按 identifier 隐式隔离的实例里它
    /// 不等于 `home`，此时整个日常 profile 对该实例私有。
    user_dir: PathBuf,
}

impl Profile {
    pub(crate) fn new(home: PathBuf, credentials_file: PathBuf) -> Self {
        Self {
            home,
            credentials_file,
            user_dir: PathBuf::new(),
        }
        .with_user_dir_default()
    }

    fn with_user_dir_default(self) -> Self {
        let home = self.home.clone();
        let user_dir = if self.credentials_file.starts_with(&home) {
            home
        } else {
            self.credentials_file
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_default()
        };
        Self { user_dir, ..self }
    }

    /// 凭据文件位于 `<home>/credentials.json` 的 profile，供隔离 fixture 使用。
    #[cfg(test)]
    pub(crate) fn at(home: impl Into<PathBuf>) -> Self {
        let home = home.into();
        Self::new(home.clone(), home.join(CREDENTIALS_FILE_NAME))
    }

    /// 按进程环境解析：显式覆盖优先，其次是壳层为非默认 identifier 登记的隔离根，
    /// 否则是用户目录下的 `.zpet`。返回的路径已解析符号链接别名（见
    /// [`resolve_aliases`]），各 store 因此只有一种真实拼写。
    pub(crate) fn detect() -> Result<Self, &'static str> {
        Self::detect_with(&|name| std::env::var_os(name))
    }

    fn detect_with(get: EnvLookup<'_>) -> Result<Self, &'static str> {
        Self::detect_in(get, ISOLATED_HOME.get().map(PathBuf::as_path))
    }

    /// profile 根：显式 `ZPET_PROFILE_HOME` > 壳层登记的隔离根 > `<用户目录>/.zpet`。
    ///
    /// 凭据文件的默认值分两种情况：显式迁移 profile 根时凭据随整个 profile 移动；
    /// 按 identifier 隐式隔离时只隔离用户数据，凭据留在用户目录下的 `.zpet`——QA
    /// 构建与 E2E 沿用真实凭据的既有行为不变，需要完全隔离时显式提供
    /// `ZPET_CREDENTIALS_FILE`。返回的路径已解析符号链接别名（见
    /// [`resolve_aliases`]），各 store 因此只有一种真实拼写。
    fn detect_in(get: EnvLookup<'_>, isolated_home: Option<&Path>) -> Result<Self, &'static str> {
        let user_profile_dir = {
            let base = get("HOME")
                .or_else(|| get("USERPROFILE"))
                .filter(|value| !value.is_empty())
                .ok_or("profile-home-unavailable")?;
            PathBuf::from(base).join(PROFILE_DIR_NAME)
        };
        let (home, default_credentials) = match override_path(get, PROFILE_HOME_ENV)? {
            Some(home) => {
                let home = resolve_aliases(home);
                let credentials = home.join(CREDENTIALS_FILE_NAME);
                (home, credentials)
            }
            None => match isolated_home {
                Some(home) => (
                    resolve_aliases(home.to_path_buf()),
                    resolve_aliases(user_profile_dir.join(CREDENTIALS_FILE_NAME)),
                ),
                None => {
                    let home = resolve_aliases(user_profile_dir.clone());
                    let credentials = home.join(CREDENTIALS_FILE_NAME);
                    (home, credentials)
                }
            },
        };
        let credentials_file = match override_path(get, CREDENTIALS_FILE_ENV)? {
            Some(file) => resolve_aliases(file),
            None => default_credentials,
        };
        Ok(Self {
            user_dir: resolve_aliases(user_profile_dir),
            ..Self::new(home, credentials_file)
        })
    }

    /// profile 根。除当前绑定的工作区外，整棵子树对文件工具私有。
    pub(crate) fn home(&self) -> &Path {
        &self.home
    }

    pub(crate) fn credentials_file(&self) -> &Path {
        &self.credentials_file
    }

    /// 用户目录下的 `.zpet`。隔离实例的 `home` 与它不同，日常 profile 因此可被整体设为私有。
    pub(crate) fn user_dir(&self) -> &Path {
        &self.user_dir
    }

    /// `data/`：用户拥有、随备份导出与恢复的 canonical data。
    pub(crate) fn data_root(&self) -> PathBuf {
        self.home.join(DATA_DIR_NAME)
    }

    pub(crate) fn settings_root(&self) -> PathBuf {
        self.data_root().join(SETTINGS_DIR_NAME)
    }

    /// `<home>/data/settings/ai-settings.json`：用户 AI / 应用设置，不含凭据。
    pub(crate) fn settings_store_file(&self) -> PathBuf {
        self.settings_root().join(AI_SETTINGS_FILE_NAME)
    }

    pub(crate) fn conversations_root(&self) -> PathBuf {
        self.data_root().join(CONVERSATIONS_DIR_NAME)
    }

    /// 聊天附件目录：asset protocol 对会话数据唯一需要放行的子树。
    pub(crate) fn chat_attachments_root(&self) -> PathBuf {
        self.conversations_root().join(CHAT_ATTACHMENT_DIR_NAME)
    }

    pub(crate) fn assets_root(&self) -> PathBuf {
        self.data_root().join(ASSETS_DIR_NAME)
    }

    pub(crate) fn skills_root(&self) -> PathBuf {
        self.data_root().join(SKILLS_DIR_NAME)
    }
}

/// 默认共享工作区；所有未绑定专属工作区的桌宠都解析到这里。
pub(crate) fn shared_workspace_directory(profile_home: &Path) -> PathBuf {
    profile_home.join(SHARED_WORKSPACE_DIR_NAME)
}

/// `<home>/workspace-<short-id>`：绑定只取决于本机 suite ID，改名不影响。
pub(crate) fn dedicated_workspace_directory(profile_home: &Path, suite_id: &str) -> PathBuf {
    dedicated_workspace_directory_for_short_id(profile_home, &workspace_short_id(suite_id))
}

/// 已知短 ID 的专属工作区目录（空间投影按目录名反查时使用）。
pub(crate) fn dedicated_workspace_directory_for_short_id(
    profile_home: &Path,
    short_id: &str,
) -> PathBuf {
    profile_home.join(format!("{DEDICATED_WORKSPACE_DIR_PREFIX}{short_id}"))
}

const SHARED_WORKSPACE_DIR_NAME: &str = "workspace";
const DEDICATED_WORKSPACE_DIR_PREFIX: &str = "workspace-";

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
    name.strip_prefix(DEDICATED_WORKSPACE_DIR_PREFIX)
        .is_some_and(|id| {
            id.len() == WORKSPACE_SHORT_ID_LENGTH
                && id
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        })
}

/// 解析路径的符号链接别名：已存在则规范化，尚不存在时规范化最近的已存在祖先再
/// 接回余下分量。`/var` → `/private/var` 这类别名不会让固定描述符读取、路径身份
/// 比较或 asset scope 匹配落空。找不到任何已存在的祖先时保留原路径。
pub(crate) fn resolve_aliases(path: PathBuf) -> PathBuf {
    let mut missing = Vec::new();
    let mut current = path.clone();
    while !current.exists() {
        let Some(name) = current.file_name().map(std::ffi::OsStr::to_owned) else {
            break;
        };
        let Some(parent) = current.parent().filter(|p| !p.as_os_str().is_empty()) else {
            break;
        };
        missing.push(name);
        current = parent.to_path_buf();
    }
    let Ok(mut resolved) = current.canonicalize() else {
        return path;
    };
    for name in missing.into_iter().rev() {
        resolved.push(name);
    }
    resolved
}

/// 未打包的开发可执行文件在 macOS 上按可执行文件名存放 WebView 数据（例如
/// `~/Library/WebKit/z-pet`），与 identifier 无关：不同 identifier 的开发实例会共用同一份
/// WebKit 存储。非默认 identifier 的实例因此使用按 identifier 派生的数据存储标识
/// （macOS 14+ 的自定义 `WKWebsiteDataStore`）；默认 identifier 沿用系统默认库，安装版的
/// 数据位置不变。
pub(crate) fn webview_data_store_identifier(identifier: &str) -> [u8; 16] {
    let digest = Sha256::digest(identifier.as_bytes());
    let mut bytes = [0u8; 16];
    bytes.copy_from_slice(&digest[..16]);
    // RFC 4122 的版本与变体位：只是形式合法的 UUID，不引入随机性。
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    bytes
}

/// 隔离实例的 WebView 数据存储标识；日常 identifier 返回 `None`。
pub(crate) fn isolated_webview_data_store(identifier: &str) -> Option<[u8; 16]> {
    (identifier != DEFAULT_IDENTIFIER).then(|| webview_data_store_identifier(identifier))
}

/// OS 管理的 application support。Tauri 的 AppData / AppLocalData 只承载可重建的
/// 运行状态（诊断、队列、窗口状态、WebView profile、临时文件），不得用于 canonical
/// 用户数据；全仓库只有本模块直接调用 Tauri 的 data root 解析。
pub(crate) mod app_support {
    use std::path::PathBuf;
    use tauri::{Manager, Runtime};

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
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    // 夹具路径一律放在 /nonexistent 下：大小写不敏感或带符号链接的宿主上，
    // “看起来不存在”的路径仍可能解析到真实位置。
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
        let profile = detect(&[("HOME", "/nonexistent/users/example")]).unwrap();
        assert_eq!(
            profile.home(),
            Path::new("/nonexistent/users/example/.zpet")
        );
        assert_eq!(profile, Profile::at("/nonexistent/users/example/.zpet"));
        assert_eq!(
            profile.credentials_file(),
            Path::new("/nonexistent/users/example/.zpet/credentials.json")
        );
    }

    #[test]
    fn user_profile_directory_falls_back_when_home_is_unset() {
        let profile = detect(&[("USERPROFILE", "/nonexistent/users/example")]).unwrap();
        assert_eq!(
            profile.home(),
            Path::new("/nonexistent/users/example/.zpet")
        );
        assert_eq!(
            detect(&[
                ("HOME", "/nonexistent/users/first"),
                ("USERPROFILE", "/nonexistent/users/second")
            ])
            .unwrap()
            .home(),
            Path::new("/nonexistent/users/first/.zpet")
        );
        #[cfg(windows)]
        {
            let profile = detect(&[("USERPROFILE", r"C:\Users\example")]).unwrap();
            assert_eq!(profile.home().to_string_lossy(), r"C:\Users\example\.zpet");
        }
    }

    #[cfg(unix)]
    #[test]
    fn resolve_aliases_uses_the_real_spelling_even_when_the_leaf_does_not_exist_yet() {
        let temporary = tempfile::tempdir().unwrap();
        let real = temporary.path().join("real-home");
        std::fs::create_dir(&real).unwrap();
        let alias = temporary.path().join("alias-home");
        std::os::unix::fs::symlink(&real, &alias).unwrap();

        // 已存在的目录：规范化为真实拼写。
        assert_eq!(
            super::resolve_aliases(alias.clone()),
            real.canonicalize().unwrap()
        );
        // 尚不存在的末级：规范化最近的已存在祖先，再接回余下分量，不丢弃任何一级。
        let missing = alias.join(".zpet").join("data").join("settings");
        let resolved = super::resolve_aliases(missing);
        let mut expected = real.canonicalize().unwrap();
        expected.push(".zpet");
        expected.push("data");
        expected.push("settings");
        assert_eq!(resolved, expected);
        assert!(!resolved.exists());
    }

    #[cfg(unix)]
    #[test]
    fn detect_returns_one_real_spelling_for_every_profile_root() {
        let temporary = tempfile::tempdir().unwrap();
        let base = temporary.path().canonicalize().unwrap();
        let real = base.join("home");
        std::fs::create_dir(&real).unwrap();
        let alias = base.join("home-link");
        std::os::unix::fs::symlink(&real, &alias).unwrap();
        let lookup = |get: &dyn Fn(&str) -> Option<OsString>| Profile::detect_with(get).unwrap();

        // HOME 经符号链接别名给出：所有根都落到真实拼写。
        let alias_home = alias.to_string_lossy().into_owned();
        let profile = lookup(&|name| (name == "HOME").then(|| OsString::from(&alias_home)));
        assert_eq!(profile.home(), real.join(".zpet"));
        assert_eq!(
            profile.credentials_file(),
            real.join(".zpet").join("credentials.json")
        );
        // 显式覆盖同样解析别名；不同拼写的入口得到同一个 profile。
        let alias_profile_home = alias.join(".zpet").to_string_lossy().into_owned();
        let explicit = lookup(&|name| match name {
            "HOME" => Some(OsString::from(&alias_home)),
            PROFILE_HOME_ENV => Some(OsString::from(&alias_profile_home)),
            _ => None,
        });
        assert_eq!(explicit.home(), profile.home());
        assert_eq!(explicit.credentials_file(), profile.credentials_file());
    }

    #[test]
    fn canonical_data_workspaces_and_credentials_are_disjoint_partitions() {
        let profile = Profile::at("/nonexistent/users/example/.zpet");
        let data = [
            profile.settings_root(),
            suite_library_directory(&profile.data_root()),
            profile.conversations_root(),
            assistant_private_directory(&profile.data_root()),
            profile.assets_root(),
            profile.skills_root(),
        ];
        for path in &data {
            assert_eq!(path.parent(), Some(profile.data_root().as_path()));
            assert!(path.starts_with(profile.home()));
        }
        let shared = shared_workspace_directory(profile.home());
        assert_eq!(
            shared,
            PathBuf::from("/nonexistent/users/example/.zpet/workspace")
        );
        assert_eq!(shared.parent(), Some(profile.home()));
        assert!(!Path::new("/nonexistent/users/example/other").starts_with(profile.home()));
        let private: Vec<&Path> = data
            .iter()
            .map(PathBuf::as_path)
            .chain(std::iter::once(profile.credentials_file()))
            .collect();
        for path in private {
            assert!(
                !path.starts_with(&shared),
                "{} leaks into the workspace",
                path.display()
            );
            assert!(
                !shared.starts_with(path),
                "workspace nests inside {}",
                path.display()
            );
        }
    }

    #[test]
    fn profile_home_and_credential_overrides_are_absolute_and_independent() {
        let profile = detect(&[
            ("HOME", "/nonexistent/users/example"),
            (PROFILE_HOME_ENV, "/nonexistent/agent-profile"),
            (
                CREDENTIALS_FILE_ENV,
                "/nonexistent/secrets/credentials.json",
            ),
        ])
        .unwrap();
        assert_eq!(profile.home(), Path::new("/nonexistent/agent-profile"));
        assert_eq!(
            shared_workspace_directory(profile.home()),
            Path::new("/nonexistent/agent-profile/workspace")
        );
        assert_eq!(
            profile.data_root(),
            Path::new("/nonexistent/agent-profile/data")
        );
        assert_eq!(
            profile.credentials_file(),
            Path::new("/nonexistent/secrets/credentials.json")
        );

        let home_only = detect(&[
            ("HOME", "/nonexistent/users/example"),
            (PROFILE_HOME_ENV, "/nonexistent/agent-profile"),
        ])
        .unwrap();
        assert_eq!(
            home_only.credentials_file(),
            Path::new("/nonexistent/agent-profile/credentials.json")
        );

        let credentials_only = detect(&[
            ("HOME", "/nonexistent/users/example"),
            (
                CREDENTIALS_FILE_ENV,
                "/nonexistent/secrets/credentials.json",
            ),
        ])
        .unwrap();
        assert_eq!(
            credentials_only.home(),
            Path::new("/nonexistent/users/example/.zpet")
        );
    }

    #[test]
    fn isolated_profiles_never_share_a_root_with_the_daily_profile() {
        let daily = detect(&[("HOME", "/nonexistent/users/example")]).unwrap();
        let agent = detect(&[
            ("HOME", "/nonexistent/users/example"),
            (
                PROFILE_HOME_ENV,
                "/nonexistent/users/example/Library/Application Support/com.qzq.zpet.agent.x/profile",
            ),
            (CREDENTIALS_FILE_ENV, "/nonexistent/users/example/.zpet/credentials.json"),
        ])
        .unwrap();
        let other = detect(&[
            ("HOME", "/nonexistent/users/example"),
            (PROFILE_HOME_ENV, "/nonexistent/agent-2"),
        ])
        .unwrap();
        for root in [shared_workspace_directory(agent.home()), agent.data_root()] {
            assert!(!root.starts_with(daily.home()));
            assert!(!root.starts_with(other.home()));
        }
        assert_ne!(
            shared_workspace_directory(agent.home()),
            shared_workspace_directory(other.home())
        );
        assert_ne!(agent.data_root(), other.data_root());
        // 用户数据根隔离后，凭据文件可以按需继续指向日常 profile。
        assert_eq!(agent.credentials_file(), daily.credentials_file());
        assert!(!agent.credentials_file().starts_with(other.home()));
    }

    fn detect_isolated(
        pairs: &[(&'static str, &'static str)],
        isolated_home: &Path,
    ) -> Result<Profile, &'static str> {
        Profile::detect_in(
            &|name| {
                pairs
                    .iter()
                    .find(|(key, _)| *key == name)
                    .map(|(_, value)| OsString::from(value))
            },
            Some(isolated_home),
        )
    }

    #[test]
    fn only_the_daily_identifier_shares_the_user_profile() {
        let app_data = PathBuf::from("/nonexistent/support/com.qzq.zpet.agent.x");
        assert_eq!(
            super::isolated_home_for(super::DEFAULT_IDENTIFIER, app_data.clone()),
            None
        );
        assert_eq!(
            super::isolated_home_for("com.qzq.zpet.agent.x", app_data.clone()),
            Some(app_data.join("profile"))
        );
        // 任何非默认 identifier 都隔离，包括 QA / E2E 的一次性身份。
        for identifier in [
            "com.qzq.zpet.ci",
            "com.qzq.zpet.history-1732",
            "com.qzq.zpet.promo-20261110.53441d718b",
        ] {
            assert!(
                super::isolated_home_for(identifier, app_data.clone())
                    .is_some_and(|home| home == app_data.join("profile")),
                "{identifier}"
            );
        }
    }

    #[test]
    fn an_isolated_identifier_never_writes_user_data_into_the_daily_profile() {
        let isolated = Path::new("/nonexistent/support/com.qzq.zpet.agent.x/profile");
        let profile = detect_isolated(&[("HOME", "/nonexistent/users/example")], isolated).unwrap();
        let daily = detect(&[("HOME", "/nonexistent/users/example")]).unwrap();

        assert_eq!(profile.home(), isolated);
        assert_eq!(profile.data_root(), isolated.join("data"));
        assert_eq!(
            shared_workspace_directory(profile.home()),
            isolated.join("workspace")
        );
        for root in [
            profile.data_root(),
            shared_workspace_directory(profile.home()),
        ] {
            assert!(!root.starts_with(daily.home()), "{}", root.display());
        }
        // 隐式隔离只隔离用户数据：凭据留在用户目录下的 .zpet。
        assert_eq!(profile.credentials_file(), daily.credentials_file());
    }

    #[test]
    fn an_explicit_profile_home_wins_over_identifier_isolation_and_takes_credentials_along() {
        let isolated = Path::new("/nonexistent/support/com.qzq.zpet.agent.x/profile");
        let explicit = detect_isolated(
            &[
                ("HOME", "/nonexistent/users/example"),
                (PROFILE_HOME_ENV, "/nonexistent/relocated-profile"),
            ],
            isolated,
        )
        .unwrap();
        assert_eq!(explicit.home(), Path::new("/nonexistent/relocated-profile"));
        assert_eq!(
            explicit.credentials_file(),
            Path::new("/nonexistent/relocated-profile/credentials.json")
        );
        let credentials_override = detect_isolated(
            &[
                ("HOME", "/nonexistent/users/example"),
                (
                    CREDENTIALS_FILE_ENV,
                    "/nonexistent/secrets/credentials.json",
                ),
            ],
            isolated,
        )
        .unwrap();
        assert_eq!(credentials_override.home(), isolated);
        assert_eq!(
            credentials_override.credentials_file(),
            Path::new("/nonexistent/secrets/credentials.json")
        );
    }

    #[test]
    fn blank_overrides_fall_back_and_invalid_ones_are_rejected() {
        assert_eq!(
            detect(&[
                ("HOME", "/nonexistent/users/example"),
                (PROFILE_HOME_ENV, "   ")
            ])
            .unwrap()
            .home(),
            Path::new("/nonexistent/users/example/.zpet")
        );
        assert_eq!(
            detect(&[
                ("HOME", "/nonexistent/users/example"),
                (PROFILE_HOME_ENV, "relative/profile"),
            ]),
            Err("profile-home-override-invalid")
        );
        assert_eq!(
            detect(&[
                ("HOME", "/nonexistent/users/example"),
                (PROFILE_HOME_ENV, "/")
            ]),
            Err("profile-home-override-invalid")
        );
        assert_eq!(
            detect(&[
                ("HOME", "/nonexistent/users/example"),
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
        let profile = Profile::at("/nonexistent/users/example/.zpet");
        let suite_id = "suite-550e8400-e29b-41d4-a716-446655440000";
        assert_eq!(workspace_short_id(suite_id), "01c550b5d112");
        let dedicated = dedicated_workspace_directory(profile.home(), suite_id);
        assert_eq!(
            dedicated,
            Path::new("/nonexistent/users/example/.zpet/workspace-01c550b5d112")
        );
        assert_eq!(
            dedicated.parent(),
            shared_workspace_directory(profile.home()).parent()
        );
        assert!(!dedicated.starts_with(shared_workspace_directory(profile.home())));
        assert!(!dedicated.starts_with(profile.data_root()));
        // 绑定只取决于 suite ID：改名不产生新目录，不同 suite 不共用目录。
        assert_eq!(
            dedicated_workspace_directory(profile.home(), suite_id),
            dedicated
        );
        assert_ne!(
            dedicated_workspace_directory(
                profile.home(),
                "suite-550e8400-e29b-41d4-a716-446655440001"
            ),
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
    fn tauri_data_roots_are_resolved_only_through_app_support() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut sources = Vec::new();
        collect_rust_sources(&root, &mut sources);
        assert!(sources.len() > 100, "source scan looked incomplete");

        let mut offenders: Vec<String> = Vec::new();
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
            for call in [
                ".app_local_data_dir(",
                ".app_data_dir(",
                ".app_config_dir(",
                ".app_cache_dir(",
                ".app_log_dir(",
            ] {
                if text.contains(call) {
                    offenders.push(format!("{relative}: {call}"));
                }
            }
        }
        assert!(
            offenders.is_empty(),
            "Tauri data roots must be resolved through profile::app_support: {offenders:#?}"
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

    #[test]
    fn isolated_instances_get_their_own_webview_data_store() {
        // 日常 identifier 沿用系统默认库；其余按 identifier 派生，稳定且互不相同。
        assert_eq!(isolated_webview_data_store(DEFAULT_IDENTIFIER), None);
        let first = webview_data_store_identifier("com.qzq.zpet.agent.0749495a79");
        let second = webview_data_store_identifier("com.qzq.zpet.agent.27695dbf49");
        assert_ne!(first, second);
        assert_eq!(
            first,
            webview_data_store_identifier("com.qzq.zpet.agent.0749495a79")
        );
        assert_eq!(first[6] >> 4, 4, "UUID 版本位");
        assert_eq!(first[8] & 0xc0, 0x80, "UUID 变体位");
        assert_eq!(
            isolated_webview_data_store("com.qzq.zpet.agent.0749495a79"),
            Some(first)
        );
    }
}
