//! Descriptor-pinned operations. Approval is an application policy, not an OS sandbox.
use sha2::{Digest, Sha256};
use std::fs::{self, File, Metadata};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};

pub(super) const MAX_TEXT: usize = 24 * 1024;
pub(super) const MAX_WRITE: usize = 256 * 1024;
pub(super) const MAX_FILE: usize = 4 * 1024 * 1024;
pub(super) const MAX_SCAN: usize = 1500;
pub(super) const MAX_SCAN_BYTES: usize = 4 * 1024 * 1024;
pub(super) type Result<T> = std::result::Result<T, &'static str>;

pub(super) fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub(super) fn text_path(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|v| v.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("txt" | "md" | "markdown")
    )
}
pub(super) fn absolute(path: &str, workspace: &Path) -> Result<PathBuf> {
    if path.is_empty()
        || path.len() > 4096
        || path.contains('\0')
        || (!cfg!(windows) && path.contains('\\'))
    {
        return Err("invalid-path");
    }
    let source = Path::new(path);
    #[cfg(windows)]
    platform::validate_input(source)?;
    if source
        .components()
        .any(|v| matches!(v, Component::ParentDir))
    {
        return Err("invalid-path");
    }
    let path = if source.is_absolute() {
        source.to_owned()
    } else {
        workspace.join(source)
    };
    if !path.is_absolute() {
        return Err("invalid-path");
    }
    let path: PathBuf = path
        .components()
        .filter(|v| !matches!(v, Component::CurDir))
        .collect();
    #[cfg(windows)]
    return platform::normalize(&path);
    #[cfg(not(windows))]
    Ok(path)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Identity {
    id: (u64, u64),
    pub(super) len: u64,
    modified: Option<std::time::SystemTime>,
    pub(super) directory: bool,
}
impl Identity {
    pub(super) fn same_object(&self, other: &Self) -> bool {
        self.id == other.id && self.directory == other.directory
    }
}
fn identity(metadata: &Metadata) -> Result<Identity> {
    #[cfg(unix)]
    let id = {
        use std::os::unix::fs::MetadataExt;
        if metadata.is_file() && metadata.nlink() != 1 {
            return Err("hard-link-not-supported");
        }
        (metadata.dev(), metadata.ino())
    };
    #[cfg(windows)]
    let id = {
        use std::os::windows::fs::MetadataExt;
        (metadata.creation_time(), metadata.file_attributes() as u64)
    };
    #[cfg(not(any(unix, windows)))]
    let id = (0, 0);
    if !metadata.is_file() && !metadata.is_dir() {
        return Err("unsupported-file-type");
    }
    Ok(Identity {
        id,
        len: metadata.len(),
        modified: metadata.modified().ok(),
        directory: metadata.is_dir(),
    })
}

fn file_identity(file: &File) -> Result<Identity> {
    let mut value = identity(&file.metadata().map_err(|_| "io-error")?)?;
    #[cfg(windows)]
    {
        value.id = platform::file_id(file)?;
    }
    #[cfg(not(windows))]
    let _ = &mut value;
    Ok(value)
}

pub(super) struct Directory {
    pub(super) path: PathBuf,
    file: File,
    identity: Identity,
    #[cfg(windows)]
    _ancestors: Vec<File>,
}
impl Directory {
    pub(super) fn open(path: &Path) -> Result<Self> {
        #[cfg(windows)]
        let ancestors = platform::pin_ancestors(path)?;
        let file = platform::open_directory(path)?;
        let identity = file_identity(&file)?;
        Ok(Self {
            path: path.to_owned(),
            file,
            identity,
            #[cfg(windows)]
            _ancestors: ancestors,
        })
    }
    pub(super) fn validate(&self) -> Result<()> {
        let fresh = Self::open(&self.path)?;
        if !self.identity.same_object(&fresh.identity) {
            return Err("resource-changed");
        }
        Ok(())
    }
    pub(super) fn identity(&self) -> Identity {
        self.identity.clone()
    }
    /// Atomic private-service replacement relative to the pinned directory.
    /// Unix pathname swaps cannot redirect this rename through another ancestor.
    #[cfg(unix)]
    pub(super) fn replace_temporary(&self, source: &str, target: &str) -> Result<()> {
        use std::ffi::CString;
        use std::os::fd::AsRawFd;
        self.validate()?;
        if [source, target]
            .iter()
            .any(|name| name.is_empty() || *name == "." || *name == ".." || name.contains('/'))
        {
            return Err("invalid-path");
        }
        let source = CString::new(source).map_err(|_| "invalid-path")?;
        let target = CString::new(target).map_err(|_| "invalid-path")?;
        if unsafe {
            libc::renameat(
                self.file.as_raw_fd(),
                source.as_ptr(),
                self.file.as_raw_fd(),
                target.as_ptr(),
            )
        } != 0
        {
            return Err("io-error");
        }
        self.file.sync_all().map_err(|_| "io-error")?;
        self.validate()
    }
    pub(super) fn entries(&self) -> Result<Vec<String>> {
        self.validate()?;
        platform::names(&self.file, &self.path)
    }
    fn target(&self, name: &str, write: bool) -> Result<File> {
        self.validate()?;
        let file = platform::open_file(&self.file, &self.path, name, write, false)?;
        file_identity(&file)?;
        Ok(file)
    }
    pub(super) fn create_directory(&self, name: &str) -> Result<()> {
        self.validate()?;
        platform::create_directory(&self.file, &self.path, name)?;
        self.validate()?;
        Directory::open(&self.path.join(name))?;
        Ok(())
    }
    pub(super) fn create(&self, name: &str, bytes: &[u8], cancel: impl Fn() -> bool) -> Result<()> {
        self.validate()?;
        if cancel() {
            return Err("cancelled");
        }
        let mut file = platform::open_file(&self.file, &self.path, name, true, true)?;
        let result = (|| {
            if cancel() {
                return Err("cancelled");
            }
            self.validate()?;
            file.write_all(bytes)
                .and_then(|_| file.sync_all())
                .map_err(|_| "io-error")
        })();
        if result.is_err() {
            platform::remove_created(&self.file, &self.path, name, &file);
        }
        result
    }

    /// Publish a complete file under a new name inside this pinned directory.
    pub(super) fn publish(
        &self,
        name: &str,
        bytes: &[u8],
        cancel: &dyn Fn() -> bool,
    ) -> Result<()> {
        use ring::rand::{SecureRandom, SystemRandom};
        self.validate()?;
        if cancel() {
            return Err("cancelled");
        }
        let mut nonce = [0u8; 16];
        SystemRandom::new()
            .fill(&mut nonce)
            .map_err(|_| "io-error")?;
        let temporary = format!(".material-{}.tmp", u128::from_le_bytes(nonce));
        let mut file = platform::open_file(&self.file, &self.path, &temporary, true, true)?;
        let result = (|| {
            file.write_all(bytes)
                .and_then(|_| file.sync_all())
                .map_err(|_| "io-error")?;
            self.validate()?;
            if cancel() {
                return Err("cancelled");
            }
            platform::publish(&self.file, &self.path, &file, &temporary, name)
        })();
        if result.is_err() {
            platform::remove_created(&self.file, &self.path, &temporary, &file);
        }
        result
    }
}

pub(super) fn inspect(path: &Path) -> Result<Identity> {
    if path.parent().is_none() {
        return Directory::open(path).map(|d| d.identity());
    }
    let parent = Directory::open(path.parent().ok_or("invalid-path")?)?;
    let name = path
        .file_name()
        .and_then(|v| v.to_str())
        .ok_or("invalid-path")?;
    match parent.target(name, false) {
        Ok(file) => file_identity(&file),
        Err("is-directory") => Directory::open(path).map(|d| d.identity()),
        Err(error) => Err(error),
    }
}

pub(super) fn read_expected(path: &Path, expected: Option<&Identity>) -> Result<(String, String)> {
    let (bytes, hash) = read_expected_bytes(path, expected, MAX_FILE)?;
    let text = String::from_utf8(bytes).map_err(|_| "not-utf8-text")?;
    if text.contains('\0') {
        return Err("not-utf8-text");
    }
    Ok((text, hash))
}

/// Descriptor-pinned binary read with the same identity revalidation as the
/// text path. Image reads use a separate, larger bound (ZP-2026-0159 A).
pub(super) fn read_expected_bytes(
    path: &Path,
    expected: Option<&Identity>,
    max_bytes: usize,
) -> Result<(Vec<u8>, String)> {
    let parent = Directory::open(path.parent().ok_or("invalid-path")?)?;
    let file = parent.target(
        path.file_name()
            .and_then(|v| v.to_str())
            .ok_or("invalid-path")?,
        false,
    )?;
    let before = file_identity(&file)?;
    if expected.is_some_and(|e| e != &before) {
        return Err("resource-changed");
    }
    if before.directory {
        return Err("unsupported-file-type");
    }
    if before.len > max_bytes as u64 {
        return Err("content-too-large");
    }
    let mut bytes = Vec::new();
    (&file)
        .take((max_bytes + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| "io-error")?;
    if bytes.len() > max_bytes {
        return Err("content-too-large");
    }
    if file_identity(&file)? != before {
        return Err("resource-changed");
    }
    parent.validate()?;
    let hash = hash(&bytes);
    Ok((bytes, hash))
}

/// Read-only scoped resources reuse descriptor-pinned file operations without
/// exposing an arbitrary path tool. Every intermediate directory stays pinned
/// from preparation until the final read is revalidated.
pub(crate) struct PinnedTextResource {
    path: PathBuf,
    identity: Identity,
    directories: Vec<Directory>,
}

impl PinnedTextResource {
    pub(crate) fn prepare(root: &Path, relative: &Path) -> Result<Self> {
        if !root.is_absolute()
            || relative.is_absolute()
            || relative
                .components()
                .any(|component| !matches!(component, Component::Normal(_)))
        {
            return Err("invalid-path");
        }
        let mut path = root.to_owned();
        let mut directories = vec![Directory::open(root)?];
        let parents = relative.parent().ok_or("invalid-path")?;
        for component in parents.components() {
            path.push(component);
            directories.push(Directory::open(&path)?);
        }
        path.push(relative.file_name().ok_or("invalid-path")?);
        let identity = inspect(&path)?;
        if identity.directory {
            return Err("unsupported-file-type");
        }
        Ok(Self {
            path,
            identity,
            directories,
        })
    }

    pub(crate) fn read(&self, max_bytes: u64) -> Result<Vec<u8>> {
        for directory in &self.directories {
            directory.validate().map_err(|error| match error {
                "not-found" => "resource-changed",
                other => other,
            })?;
        }
        let parent = self.directories.last().ok_or("invalid-path")?;
        let file = parent
            .target(
                self.path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .ok_or("invalid-path")?,
                false,
            )
            .map_err(|error| match error {
                "not-found" => "resource-changed",
                other => other,
            })?;
        let before = file_identity(&file)?;
        if self.identity != before {
            return Err("resource-changed");
        }
        if before.len > max_bytes {
            return Err("content-too-large");
        }
        let mut bytes = Vec::with_capacity(before.len as usize);
        (&file)
            .take(max_bytes + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "io-error")?;
        if bytes.len() as u64 > max_bytes {
            return Err("content-too-large");
        }
        let after_file = file_identity(&file).map_err(|_| "resource-changed")?;
        let after_path = inspect(&self.path).map_err(|_| "resource-changed")?;
        if after_file != before || after_path != before {
            return Err("resource-changed");
        }
        for directory in &self.directories {
            directory.validate().map_err(|error| match error {
                "not-found" => "resource-changed",
                other => other,
            })?;
        }
        Ok(bytes)
    }
}

pub(super) fn create(path: &Path, content: &str, cancel: impl Fn() -> bool) -> Result<()> {
    validate_content(path, content)?;
    Directory::open(path.parent().ok_or("invalid-path")?)?.create(
        path.file_name()
            .and_then(|v| v.to_str())
            .ok_or("invalid-path")?,
        content.as_bytes(),
        cancel,
    )
}
fn validate_content(_path: &Path, content: &str) -> Result<()> {
    if content.len() > MAX_WRITE {
        return Err("content-too-large");
    }
    if content.contains('\0') {
        return Err("not-utf8-text");
    }
    Ok(())
}

#[cfg(test)]
pub(super) fn update(
    path: &Path,
    content: &str,
    expected: &str,
    backup: &Path,
    cancel: impl Fn() -> bool,
) -> Result<()> {
    update_expected(path, content, expected, backup, None, cancel)
}
pub(super) fn update_expected(
    path: &Path,
    content: &str,
    expected: &str,
    backup: &Path,
    expected_identity: Option<&Identity>,
    cancel: impl Fn() -> bool,
) -> Result<()> {
    validate_content(path, content)?;
    let parent = Directory::open(path.parent().ok_or("invalid-path")?)?;
    let name = path
        .file_name()
        .and_then(|v| v.to_str())
        .ok_or("invalid-path")?;
    let mut file = parent.target(name, true)?;
    let before = file_identity(&file)?;
    if expected_identity.is_some_and(|e| e != &before) {
        return Err("resource-changed");
    }
    if before.directory || before.len > MAX_FILE as u64 {
        return Err("content-too-large");
    }
    let mut original = Vec::new();
    (&mut file)
        .take((MAX_FILE + 1) as u64)
        .read_to_end(&mut original)
        .map_err(|_| "io-error")?;
    if std::str::from_utf8(&original).map_or(true, |s| s.contains('\0')) {
        return Err("not-utf8-text");
    }
    if original.len() > MAX_FILE || hash(&original) != expected {
        return Err("content-conflict");
    }
    if file_identity(&file)? != before {
        return Err("resource-changed");
    }
    if cancel() {
        return Err("cancelled");
    }
    // Backup is durable before the existing inode is touched. In-place writing prevents a
    // replacement racing a rename from being overwritten, and hard links are refused.
    Directory::open(backup.parent().ok_or("invalid-path")?)?.create(
        backup
            .file_name()
            .and_then(|v| v.to_str())
            .ok_or("invalid-path")?,
        &original,
        &cancel,
    )?;
    parent.validate()?;
    if inspect(path)? != before || file_identity(&file)? != before {
        return Err("resource-changed");
    }
    if cancel() {
        return Err("cancelled");
    }
    file.seek(SeekFrom::Start(0))
        .and_then(|_| file.write_all(content.as_bytes()))
        .and_then(|_| file.set_len(content.len() as u64))
        .and_then(|_| file.sync_all())
        .map_err(|_| "write-failed-backup-retained")?;
    Ok(())
}

pub(super) fn private_directory(path: &Path) -> Result<()> {
    match fs::create_dir(path) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(_) => return Err("workspace-unavailable"),
    }
    let metadata = fs::symlink_metadata(path).map_err(|_| "workspace-unavailable")?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err("workspace-unavailable");
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        if metadata.uid() != unsafe { libc::geteuid() } {
            return Err("workspace-unavailable");
        }
        fs::set_permissions(path, fs::Permissions::from_mode(0o700))
            .map_err(|_| "workspace-unavailable")?;
    }
    Directory::open(path)?;
    Ok(())
}

#[cfg(unix)]
mod platform {
    use super::*;
    use std::ffi::{CStr, CString};
    use std::os::fd::{AsRawFd, FromRawFd};
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::fs::MetadataExt;
    fn cstr(bytes: &[u8]) -> Result<CString> {
        CString::new(bytes).map_err(|_| "invalid-path")
    }
    fn map_error() -> &'static str {
        match std::io::Error::last_os_error().raw_os_error() {
            Some(libc::ENOENT) => "not-found",
            Some(libc::EEXIST) => "already-exists",
            Some(libc::ELOOP) | Some(libc::ENOTDIR) => "symlink-or-invalid-directory",
            Some(libc::EACCES) | Some(libc::EPERM) => "os-permission-denied",
            _ => "io-error",
        }
    }
    pub(super) fn open_directory(path: &Path) -> Result<File> {
        if !path.is_absolute() {
            return Err("invalid-path");
        }
        let fd = unsafe {
            libc::open(
                cstr(b"/")?.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            )
        };
        if fd < 0 {
            return Err(map_error());
        }
        let mut directory = unsafe { File::from_raw_fd(fd) };
        for component in path.components() {
            match component {
                Component::RootDir => {}
                Component::Normal(name) => {
                    let fd = unsafe {
                        libc::openat(
                            directory.as_raw_fd(),
                            cstr(name.as_bytes())?.as_ptr(),
                            libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                        )
                    };
                    if fd < 0 {
                        return Err(map_error());
                    }
                    directory = unsafe { File::from_raw_fd(fd) };
                }
                _ => return Err("invalid-path"),
            }
        }
        Ok(directory)
    }
    pub(super) fn open_file(
        parent: &File,
        _path: &Path,
        name: &str,
        write: bool,
        create: bool,
    ) -> Result<File> {
        if name.is_empty() || name == "." || name == ".." || name.contains('/') {
            return Err("invalid-path");
        }
        let flags = if write { libc::O_RDWR } else { libc::O_RDONLY };
        let flags = flags
            | libc::O_NOFOLLOW
            | libc::O_CLOEXEC
            | libc::O_NONBLOCK
            | if create {
                libc::O_CREAT | libc::O_EXCL
            } else {
                0
            };
        let fd = unsafe {
            libc::openat(
                parent.as_raw_fd(),
                cstr(name.as_bytes())?.as_ptr(),
                flags,
                0o600,
            )
        };
        if fd < 0 {
            return Err(map_error());
        }
        let file = unsafe { File::from_raw_fd(fd) };
        let metadata = file.metadata().map_err(|_| "io-error")?;
        if metadata.is_dir() {
            return Err("is-directory");
        }
        if !metadata.is_file() {
            return Err("unsupported-file-type");
        }
        if metadata.nlink() != 1 {
            return Err("hard-link-not-supported");
        }
        Ok(file)
    }
    pub(super) fn create_directory(parent: &File, _path: &Path, name: &str) -> Result<()> {
        let name = cstr(name.as_bytes())?;
        if unsafe { libc::mkdirat(parent.as_raw_fd(), name.as_ptr(), 0o700) } != 0 {
            if std::io::Error::last_os_error().raw_os_error() != Some(libc::EEXIST) {
                return Err(map_error());
            }
        }
        Ok(())
    }
    pub(super) fn publish(
        parent: &File,
        _path: &Path,
        file: &File,
        source: &str,
        target: &str,
    ) -> Result<()> {
        if target.is_empty() || target == "." || target == ".." || target.contains('/') {
            return Err("invalid-path");
        }
        let current = open_file(parent, Path::new(""), source, false, false)?;
        let original = file.metadata().map_err(|_| "io-error")?;
        let actual = current.metadata().map_err(|_| "io-error")?;
        if (original.dev(), original.ino()) != (actual.dev(), actual.ino()) {
            return Err("resource-changed");
        }
        let parent = parent.as_raw_fd();
        let source = cstr(source.as_bytes())?;
        let target = cstr(target.as_bytes())?;
        #[cfg(target_os = "macos")]
        let renamed = unsafe {
            libc::renameatx_np(
                parent,
                source.as_ptr(),
                parent,
                target.as_ptr(),
                libc::RENAME_EXCL,
            )
        };
        #[cfg(target_os = "linux")]
        let renamed = unsafe {
            libc::renameat2(
                parent,
                source.as_ptr(),
                parent,
                target.as_ptr(),
                libc::RENAME_NOREPLACE,
            )
        };
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        let renamed = unsafe {
            let linked = libc::linkat(parent, source.as_ptr(), parent, target.as_ptr(), 0);
            if linked == 0 {
                libc::unlinkat(parent, source.as_ptr(), 0);
            }
            linked
        };
        if renamed != 0 {
            return Err(map_error());
        }
        Ok(())
    }
    pub(super) fn names(file: &File, _path: &Path) -> Result<Vec<String>> {
        let fd = unsafe {
            libc::openat(
                file.as_raw_fd(),
                cstr(b".")?.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_CLOEXEC,
            )
        };
        if fd < 0 {
            return Err(map_error());
        }
        let dir = unsafe { libc::fdopendir(fd) };
        if dir.is_null() {
            unsafe { libc::close(fd) };
            return Err("io-error");
        }
        let mut names = Vec::new();
        loop {
            let entry = unsafe { libc::readdir(dir) };
            if entry.is_null() {
                break;
            }
            let name = unsafe { CStr::from_ptr((*entry).d_name.as_ptr()) }
                .to_string_lossy()
                .into_owned();
            if name != "." && name != ".." {
                names.push(name);
                if names.len() > MAX_SCAN {
                    unsafe { libc::closedir(dir) };
                    return Err("scan-budget-exceeded");
                }
            }
        }
        unsafe { libc::closedir(dir) };
        names.sort();
        Ok(names)
    }
    pub(super) fn remove_created(parent: &File, _path: &Path, name: &str, file: &File) {
        let Ok(current) = open_file(parent, Path::new(""), name, false, false) else {
            return;
        };
        if current
            .metadata()
            .ok()
            .zip(file.metadata().ok())
            .is_some_and(|(a, b)| a.dev() == b.dev() && a.ino() == b.ino())
        {
            if let Ok(name) = cstr(name.as_bytes()) {
                unsafe { libc::unlinkat(parent.as_raw_fd(), name.as_ptr(), 0) };
            }
        }
    }
}

#[cfg(not(unix))]
mod platform {
    use super::*;
    #[cfg(windows)]
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    fn map_error(error: std::io::Error) -> &'static str {
        match error.kind() {
            std::io::ErrorKind::AlreadyExists => "already-exists",
            std::io::ErrorKind::NotFound => "not-found",
            std::io::ErrorKind::NotADirectory => "symlink-or-invalid-directory",
            std::io::ErrorKind::PermissionDenied => "os-permission-denied",
            _ => "io-error",
        }
    }
    #[cfg(windows)]
    fn validate_name(name: &std::ffi::OsStr) -> Result<()> {
        let name = name.to_str().ok_or("invalid-path")?;
        if name.is_empty()
            || name.ends_with([' ', '.'])
            || name.chars().any(|c| {
                c < ' ' || matches!(c, ':' | '<' | '>' | '"' | '|' | '?' | '*' | '/' | '\\')
            })
        {
            return Err("invalid-path");
        }
        let stem = name
            .split('.')
            .next()
            .unwrap_or("")
            .trim_end()
            .to_uppercase();
        if matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        ) || stem
            .strip_prefix("COM")
            .or_else(|| stem.strip_prefix("LPT"))
            .is_some_and(|suffix| {
                matches!(
                    suffix,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
        {
            return Err("invalid-path");
        }
        Ok(())
    }
    #[cfg(windows)]
    pub(super) fn validate_input(path: &Path) -> Result<()> {
        use std::path::Prefix;
        // Drive-relative and rooted-without-drive paths depend on process-global cwd.
        // Only ordinary fully qualified disk / UNC paths and workspace-relative names
        // are accepted; device namespaces and alternate data streams are not files.
        if !path.is_absolute()
            && (path.has_root() || matches!(path.components().next(), Some(Component::Prefix(_))))
        {
            return Err("invalid-path");
        }
        for component in path.components() {
            match component {
                Component::Prefix(prefix) => match prefix.kind() {
                    Prefix::Disk(_) | Prefix::VerbatimDisk(_) => {}
                    Prefix::UNC(server, share) | Prefix::VerbatimUNC(server, share) => {
                        validate_name(server)?;
                        validate_name(share)?;
                    }
                    _ => return Err("invalid-path"),
                },
                Component::Normal(name) => validate_name(name)?,
                Component::RootDir | Component::CurDir => {}
                Component::ParentDir => return Err("invalid-path"),
            }
        }
        Ok(())
    }
    #[cfg(windows)]
    pub(super) fn normalize(path: &Path) -> Result<PathBuf> {
        // Inspect before canonicalizing so junctions and symlinks never become an
        // accepted canonical target. Existing names also normalize case, 8.3 aliases
        // and the extended-length prefix used by the app's canonical workspace.
        let mut missing = Vec::new();
        let mut ancestor = path;
        loop {
            match inspect(ancestor) {
                Ok(_) => {
                    let mut normalized = ancestor.canonicalize().map_err(map_error)?;
                    for name in missing.into_iter().rev() {
                        normalized.push(name);
                    }
                    return Ok(normalized);
                }
                Err("not-found") => {
                    missing.push(ancestor.file_name().ok_or("invalid-path")?.to_owned());
                    ancestor = ancestor.parent().ok_or("invalid-path")?;
                }
                Err(error) => return Err(error),
            }
        }
    }
    fn validate(path: &Path) -> Result<()> {
        if !path.is_absolute() {
            return Err("invalid-path");
        }
        #[cfg(windows)]
        validate_input(path)?;
        let mut cursor = PathBuf::new();
        for part in path.components() {
            cursor.push(part);
            if matches!(part, Component::Prefix(_)) {
                continue;
            }
            let m = fs::symlink_metadata(&cursor).map_err(map_error)?;
            #[cfg(windows)]
            if m.file_attributes() & 0x400 != 0 {
                return Err("symlink-or-invalid-directory");
            }
            if m.file_type().is_symlink() {
                return Err("symlink-or-invalid-directory");
            }
        }
        Ok(())
    }
    #[cfg(windows)]
    pub(super) fn pin_ancestors(path: &Path) -> Result<Vec<File>> {
        let mut cursor = PathBuf::new();
        let mut handles = Vec::new();
        for part in path.components() {
            cursor.push(part);
            if matches!(part, Component::Prefix(_)) {
                continue;
            }
            handles.push(open_directory(&cursor)?);
        }
        Ok(handles)
    }
    #[cfg(windows)]
    pub(super) fn file_id(file: &File) -> Result<(u64, u64)> {
        use std::os::windows::io::AsRawHandle;
        #[repr(C)]
        struct Info {
            attributes: u32,
            creation: [u32; 2],
            access: [u32; 2],
            write: [u32; 2],
            volume: u32,
            size_high: u32,
            size_low: u32,
            links: u32,
            index_high: u32,
            index_low: u32,
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn GetFileInformationByHandle(
                handle: *mut std::ffi::c_void,
                information: *mut Info,
            ) -> i32;
        }
        let mut info = std::mem::MaybeUninit::<Info>::uninit();
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr()) } == 0 {
            return Err("io-error");
        }
        let info = unsafe { info.assume_init() };
        if info.attributes & 0x400 != 0 {
            return Err("symlink-or-invalid-directory");
        }
        if info.attributes & 0x10 == 0 && info.links != 1 {
            return Err("hard-link-not-supported");
        }
        Ok((
            info.volume as u64,
            ((info.index_high as u64) << 32) | info.index_low as u64,
        ))
    }
    pub(super) fn create_directory(_parent: &File, path: &Path, name: &str) -> Result<()> {
        validate(path)?;
        #[cfg(windows)]
        validate_name(std::ffi::OsStr::new(name))?;
        match fs::create_dir(path.join(name)) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
            Err(error) => Err(map_error(error)),
        }
    }

    #[cfg(windows)]
    pub(super) fn publish(
        _parent: &File,
        path: &Path,
        file: &File,
        _source: &str,
        target: &str,
    ) -> Result<()> {
        use std::os::windows::ffi::OsStrExt;
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            FileRenameInfo, SetFileInformationByHandle, FILE_RENAME_INFO,
        };
        validate_name(std::ffi::OsStr::new(target))?;
        // Rename the opened file, with no replacement, while the directory
        // handles (opened without FILE_SHARE_DELETE) pin the absolute target.
        let wide = path
            .join(target)
            .as_os_str()
            .encode_wide()
            .collect::<Vec<_>>();
        let bytes = std::mem::offset_of!(FILE_RENAME_INFO, FileName) + wide.len() * 2;
        let mut storage = vec![0usize; bytes.div_ceil(std::mem::size_of::<usize>())];
        let info = storage.as_mut_ptr().cast::<FILE_RENAME_INFO>();
        unsafe {
            (*info).FileNameLength = (wide.len() * 2) as u32;
            std::ptr::copy_nonoverlapping(
                wide.as_ptr(),
                std::ptr::addr_of_mut!((*info).FileName).cast::<u16>(),
                wide.len(),
            );
            if SetFileInformationByHandle(
                file.as_raw_handle(),
                FileRenameInfo,
                info.cast(),
                bytes as u32,
            ) == 0
            {
                return Err(map_error(std::io::Error::last_os_error()));
            }
        }
        Ok(())
    }

    #[cfg(not(windows))]
    pub(super) fn publish(
        _parent: &File,
        path: &Path,
        _file: &File,
        source: &str,
        target: &str,
    ) -> Result<()> {
        let source = path.join(source);
        fs::hard_link(&source, path.join(target)).map_err(map_error)?;
        fs::remove_file(source).map_err(map_error)
    }
    pub(super) fn open_directory(path: &Path) -> Result<File> {
        validate(path)?;
        let mut opts = fs::OpenOptions::new();
        opts.read(true);
        #[cfg(windows)]
        opts.custom_flags(0x02000000 | 0x00200000).share_mode(1 | 2);
        let file = opts.open(path).map_err(map_error)?;
        #[cfg(windows)]
        file_id(&file)?;
        if !file.metadata().map_err(map_error)?.is_dir() {
            return Err("symlink-or-invalid-directory");
        }
        Ok(file)
    }
    pub(super) fn open_file(
        _parent: &File,
        path: &Path,
        name: &str,
        write: bool,
        create: bool,
    ) -> Result<File> {
        validate(path)?;
        #[cfg(windows)]
        validate_name(std::ffi::OsStr::new(name))?;
        let target = path.join(name);
        if !create {
            validate(&target)?;
        }
        let mut opts = fs::OpenOptions::new();
        opts.read(true).write(write).create_new(create);
        #[cfg(windows)]
        {
            // BACKUP_SEMANTICS lets inspect identify directories; OPEN_REPARSE_POINT
            // prevents following a target swapped after the lexical validation.
            opts.custom_flags(0x02000000 | 0x00200000)
                .share_mode(if write { 1 } else { 1 | 2 });
            if create {
                // DELETE access permits removing this exact newly created object on
                // cancellation while its no-delete-sharing handle still pins it.
                opts.access_mode(0x80000000 | 0x40000000 | 0x00010000);
            }
        }
        let file = opts.open(target).map_err(map_error)?;
        #[cfg(windows)]
        file_id(&file)?;
        if file.metadata().map_err(|_| "io-error")?.is_dir() {
            return Err("is-directory");
        }
        Ok(file)
    }
    pub(super) fn names(_file: &File, path: &Path) -> Result<Vec<String>> {
        validate(path)?;
        let mut names = Vec::new();
        for entry in fs::read_dir(path).map_err(|_| "io-error")? {
            names.push(
                entry
                    .map_err(|_| "io-error")?
                    .file_name()
                    .to_string_lossy()
                    .into_owned(),
            );
            if names.len() > MAX_SCAN {
                return Err("scan-budget-exceeded");
            }
        }
        names.sort();
        Ok(names)
    }
    #[cfg(windows)]
    pub(super) fn remove_created(_parent: &File, _path: &Path, _name: &str, file: &File) {
        use std::os::windows::io::AsRawHandle;
        #[link(name = "kernel32")]
        extern "system" {
            fn SetFileInformationByHandle(
                handle: *mut std::ffi::c_void,
                class: i32,
                information: *const std::ffi::c_void,
                size: u32,
            ) -> i32;
        }
        // FILE_DISPOSITION_INFO uses a Win32 BOOLEAN. Deletion takes effect when the
        // caller drops the file, without a path-based delete / replacement race.
        let delete: u8 = 1;
        unsafe {
            SetFileInformationByHandle(
                file.as_raw_handle(),
                4,
                (&delete as *const u8).cast(),
                std::mem::size_of_val(&delete) as u32,
            )
        };
    }
    #[cfg(not(windows))]
    pub(super) fn remove_created(_parent: &File, path: &Path, name: &str, _file: &File) {
        let _ = fs::remove_file(path.join(name));
    }
}

/// Create missing parents one component at a time with no-follow directory handles.
pub(super) fn create_parents(path: &Path, cancel: impl Fn() -> bool) -> Result<()> {
    let parent = path.parent().ok_or("invalid-path")?;
    let mut missing = Vec::new();
    let mut existing = parent;
    loop {
        match Directory::open(existing) {
            Ok(_) => break,
            Err("not-found") => {
                missing.push(
                    existing
                        .file_name()
                        .and_then(|n| n.to_str())
                        .ok_or("invalid-path")?
                        .to_owned(),
                );
                existing = existing.parent().ok_or("invalid-path")?;
            }
            Err(error) => return Err(error),
        }
    }
    let mut current = existing.to_owned();
    for name in missing.into_iter().rev() {
        if cancel() {
            return Err("cancelled");
        }
        Directory::open(&current)?.create_directory(&name)?;
        current.push(name);
    }
    Ok(())
}

pub(super) fn existing_ancestor(path: &Path) -> Result<PathBuf> {
    let mut current = path;
    loop {
        match inspect(current) {
            Ok(_) => return Ok(current.to_owned()),
            Err("not-found") => current = current.parent().ok_or("invalid-path")?,
            Err(error) => return Err(error),
        }
    }
}

pub(super) fn safe_to_open(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "txt"
            | "md"
            | "markdown"
            | "json"
            | "csv"
            | "tsv"
            | "log"
            | "yaml"
            | "yml"
            | "toml"
            | "xml"
            | "pdf"
            | "png"
            | "jpg"
            | "jpeg"
            | "webp"
            | "gif"
            | "bmp"
            | "mp3"
            | "mp4"
            | "wav"
            | "docx"
            | "xlsx"
            | "pptx"
            | "odt"
            | "ods"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reference_fixture() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let temp = tempfile::tempdir().expect("tempdir");
        let root = temp.path().canonicalize().expect("canonical root");
        let path = root.join("references/nested/notes.md");
        fs::create_dir_all(path.parent().unwrap()).expect("reference directories");
        fs::write(&path, b"original").expect("reference");
        (temp, root, path)
    }

    #[test]
    fn pinned_text_resource_rejects_file_replacement_after_prepare() {
        let (_temp, root, path) = reference_fixture();
        let modified = fs::metadata(&path).unwrap().modified().unwrap();
        let resource = PinnedTextResource::prepare(&root, Path::new("references/nested/notes.md"))
            .expect("prepare");
        assert_eq!(resource.read(64).unwrap(), b"original");
        fs::rename(&path, path.with_extension("old")).expect("move original");
        fs::write(&path, b"original").expect("replacement with the same content");
        fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        assert_eq!(resource.read(64), Err("resource-changed"));
    }

    #[test]
    fn pinned_text_resource_rejects_intermediate_directory_replacement() {
        let (_temp, root, path) = reference_fixture();
        let resource = PinnedTextResource::prepare(&root, Path::new("references/nested/notes.md"))
            .expect("prepare");
        let nested = path.parent().unwrap();
        let moved = root.join("references/moved");
        #[cfg(windows)]
        {
            assert!(
                fs::rename(nested, moved).is_err(),
                "pinned directory cannot be moved"
            );
            assert_eq!(resource.read(64).unwrap(), b"original");
        }
        #[cfg(not(windows))]
        {
            fs::rename(nested, moved).expect("move intermediate directory");
            fs::create_dir(nested).expect("replacement directory");
            fs::write(&path, b"original").expect("replacement reference");
            assert_eq!(resource.read(64), Err("resource-changed"));
        }
    }
}
