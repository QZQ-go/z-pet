use serde_json::{json, Value};
use std::path::Path;

const MAX_ATTEMPTS: u8 = 3;
const MAX_CONTENT_BYTES: usize = 16 * 1024;
#[cfg(target_os = "macos")]
const DIRECTORY_NAME: &str = "z-pet-pi-test";

pub(super) struct FileToolBroker {
    attempts: u8,
    #[cfg(target_os = "macos")]
    directory: restricted_directory::Directory,
}

fn failure(code: &'static str) -> Value {
    json!({ "ok": false, "error": code })
}

fn arguments(value: &Value) -> Result<(&str, &str), &'static str> {
    let object = value.as_object().ok_or("invalid-arguments")?;
    if object.len() != 2 {
        return Err("invalid-arguments");
    }
    let filename = object
        .get("filename")
        .and_then(Value::as_str)
        .ok_or("invalid-arguments")?;
    let content = object
        .get("content")
        .and_then(Value::as_str)
        .ok_or("invalid-arguments")?;
    let stem = filename.strip_suffix(".txt").ok_or("invalid-arguments")?;
    if filename.len() > 80
        || stem.is_empty()
        || !stem
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    {
        return Err("invalid-arguments");
    }
    if content.len() > MAX_CONTENT_BYTES {
        return Err("content-too-large");
    }
    Ok((filename, content))
}

impl FileToolBroker {
    pub(super) fn new(desktop: &Path) -> Result<Self, &'static str> {
        #[cfg(target_os = "macos")]
        {
            Ok(Self {
                attempts: 0,
                directory: restricted_directory::Directory::new(desktop)?,
            })
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = desktop;
            Err("unsupported-platform")
        }
    }

    pub(super) fn execute(&mut self, value: &Value, cancelled: impl Fn() -> bool) -> Value {
        if self.attempts >= MAX_ATTEMPTS {
            return failure("tool-budget-exceeded");
        }
        self.attempts += 1;
        if cancelled() {
            return failure("cancelled");
        }
        let (filename, content) = match arguments(value) {
            Ok(arguments) => arguments,
            Err(code) => return failure(code),
        };
        #[cfg(target_os = "macos")]
        {
            match self.directory.create(filename, content, cancelled) {
                Ok(()) => json!({ "ok": true, "filename": filename, "bytes": content.len() }),
                Err(code) => failure(code),
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (filename, content);
            failure("unsupported-platform")
        }
    }
}

#[cfg(target_os = "macos")]
mod restricted_directory {
    use super::DIRECTORY_NAME;
    use std::ffi::{CStr, CString};
    use std::fs::{File, Metadata};
    use std::io::Write;
    use std::os::fd::{AsRawFd, FromRawFd, RawFd};
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::fs::MetadataExt;
    use std::path::{Component, Path, PathBuf};

    pub(super) struct Directory {
        desktop_path: PathBuf,
        desktop: File,
        root: File,
    }

    fn cstring(bytes: &[u8]) -> Result<CString, &'static str> {
        CString::new(bytes).map_err(|_| "workspace-unavailable")
    }

    fn open_directory(parent: RawFd, name: &CStr) -> Result<File, &'static str> {
        // Every path component is opened separately, so O_NOFOLLOW also covers ancestors.
        let fd = unsafe {
            libc::openat(
                parent,
                name.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            )
        };
        if fd < 0 {
            return Err("workspace-unavailable");
        }
        Ok(unsafe { File::from_raw_fd(fd) })
    }

    fn open_desktop(path: &Path) -> Result<File, &'static str> {
        if !path.is_absolute() {
            return Err("workspace-unavailable");
        }
        let mut directory = open_directory(libc::AT_FDCWD, &cstring(b"/")?)?;
        for component in path.components() {
            match component {
                Component::RootDir => {}
                Component::Normal(name) => {
                    directory = open_directory(directory.as_raw_fd(), &cstring(name.as_bytes())?)?;
                }
                _ => return Err("workspace-unavailable"),
            }
        }
        Ok(directory)
    }

    fn same_file(left: &Metadata, right: &Metadata) -> bool {
        left.dev() == right.dev() && left.ino() == right.ino()
    }

    fn same_directory(left: &File, right: &File) -> bool {
        match (left.metadata(), right.metadata()) {
            (Ok(left), Ok(right)) => same_file(&left, &right),
            _ => false,
        }
    }

    fn private_root(root: &File) -> bool {
        root.metadata().is_ok_and(|metadata| {
            metadata.is_dir()
                && metadata.uid() == unsafe { libc::geteuid() }
                && metadata.mode() & 0o077 == 0
        })
    }

    impl Directory {
        pub(super) fn new(desktop_path: &Path) -> Result<Self, &'static str> {
            let desktop = open_desktop(desktop_path)?;
            let name = cstring(DIRECTORY_NAME.as_bytes())?;
            let result = unsafe { libc::mkdirat(desktop.as_raw_fd(), name.as_ptr(), 0o700) };
            if result < 0 && std::io::Error::last_os_error().raw_os_error() != Some(libc::EEXIST) {
                return Err("workspace-unavailable");
            }
            let root = open_directory(desktop.as_raw_fd(), &name)?;
            if !private_root(&root) {
                return Err("workspace-unavailable");
            }
            let directory = Self {
                desktop_path: desktop_path.to_owned(),
                desktop,
                root,
            };
            directory.validate()?;
            Ok(directory)
        }

        fn validate(&self) -> Result<(), &'static str> {
            let desktop = open_desktop(&self.desktop_path)?;
            let root = open_directory(desktop.as_raw_fd(), &cstring(DIRECTORY_NAME.as_bytes())?)?;
            if !same_directory(&desktop, &self.desktop)
                || !same_directory(&root, &self.root)
                || !private_root(&root)
            {
                return Err("workspace-unavailable");
            }
            Ok(())
        }

        pub(super) fn create(
            &self,
            filename: &str,
            content: &str,
            cancelled: impl Fn() -> bool,
        ) -> Result<(), &'static str> {
            self.validate()?;
            let name = cstring(filename.as_bytes())?;
            if cancelled() {
                return Err("cancelled");
            }
            let fd = unsafe {
                libc::openat(
                    self.root.as_raw_fd(),
                    name.as_ptr(),
                    libc::O_WRONLY
                        | libc::O_CREAT
                        | libc::O_EXCL
                        | libc::O_NOFOLLOW
                        | libc::O_CLOEXEC,
                    0o600,
                )
            };
            if fd < 0 {
                return Err(match std::io::Error::last_os_error().raw_os_error() {
                    Some(libc::EEXIST) | Some(libc::ELOOP) => "file-exists",
                    _ => "file-io-error",
                });
            }
            let mut pending = PendingFile {
                file: unsafe { File::from_raw_fd(fd) },
                directory: self.root.as_raw_fd(),
                name,
                committed: false,
            };
            if cancelled() {
                return Err("cancelled");
            }
            self.validate()?;
            if !pending.is_current() {
                return Err("workspace-unavailable");
            }
            pending
                .file
                .write_all(content.as_bytes())
                .and_then(|_| pending.file.sync_all())
                .map_err(|_| "file-io-error")?;
            self.validate()?;
            if !pending.is_current() {
                return Err("workspace-unavailable");
            }
            // A completed write is committed; a subsequent cancellation is not a rollback.
            pending.committed = true;
            Ok(())
        }
    }

    struct PendingFile {
        file: File,
        directory: RawFd,
        name: CString,
        committed: bool,
    }

    impl PendingFile {
        fn is_current(&self) -> bool {
            let Ok(metadata) = self.file.metadata() else {
                return false;
            };
            let mut stat = std::mem::MaybeUninit::<libc::stat>::uninit();
            let result = unsafe {
                libc::fstatat(
                    self.directory,
                    self.name.as_ptr(),
                    stat.as_mut_ptr(),
                    libc::AT_SYMLINK_NOFOLLOW,
                )
            };
            if result != 0 {
                return false;
            }
            let stat = unsafe { stat.assume_init() };
            metadata.is_file()
                && metadata.dev() == stat.st_dev as u64
                && metadata.ino() == stat.st_ino
                && stat.st_mode & libc::S_IFMT == libc::S_IFREG
        }
    }

    impl Drop for PendingFile {
        fn drop(&mut self) {
            // Best-effort cleanup never follows a link or knowingly removes a replacement.
            if !self.committed && self.is_current() {
                unsafe { libc::unlinkat(self.directory, self.name.as_ptr(), 0) };
            }
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::fs;
    use std::os::unix::fs::{symlink, MetadataExt, PermissionsExt};
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            static NEXT_ID: AtomicU64 = AtomicU64::new(0);
            let base = std::env::temp_dir().canonicalize().unwrap();
            for _ in 0..100 {
                let path = base.join(format!(
                    "zpet-pi-file-test-{}-{}",
                    std::process::id(),
                    NEXT_ID.fetch_add(1, Ordering::Relaxed)
                ));
                match fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(error) => panic!("could not create test directory: {error}"),
                }
            }
            panic!("test directory budget exhausted");
        }

        fn root(&self) -> PathBuf {
            self.0.join(DIRECTORY_NAME)
        }

        fn broker(&self) -> FileToolBroker {
            FileToolBroker::new(&self.0).unwrap()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    fn request(filename: &str, content: &str) -> Value {
        json!({ "filename": filename, "content": content })
    }

    #[test]
    fn creates_private_file_and_returns_only_safe_metadata() {
        let fixture = Fixture::new();
        let mut broker = fixture.broker();
        let content = "hello\n\u{732b}";
        assert_eq!(
            broker.execute(&request("hello-1_ok.txt", content), || false),
            json!({ "ok": true, "filename": "hello-1_ok.txt", "bytes": content.len() })
        );
        let path = fixture.root().join("hello-1_ok.txt");
        assert_eq!(fs::read_to_string(&path).unwrap(), content);
        assert_eq!(fs::metadata(path).unwrap().mode() & 0o777, 0o600);
        assert_eq!(fs::metadata(fixture.root()).unwrap().mode() & 0o777, 0o700);
    }

    #[test]
    fn rejects_overwrites_and_target_symlinks() {
        let fixture = Fixture::new();
        let mut broker = fixture.broker();
        fs::write(fixture.root().join("existing.txt"), "keep").unwrap();
        fs::write(fixture.0.join("outside.txt"), "outside").unwrap();
        symlink(
            fixture.0.join("outside.txt"),
            fixture.root().join("link.txt"),
        )
        .unwrap();
        for name in ["existing.txt", "link.txt"] {
            assert_eq!(
                broker.execute(&request(name, "overwrite"), || false),
                failure("file-exists")
            );
        }
        assert_eq!(
            fs::read_to_string(fixture.root().join("existing.txt")).unwrap(),
            "keep"
        );
        assert_eq!(
            fs::read_to_string(fixture.0.join("outside.txt")).unwrap(),
            "outside"
        );
    }

    #[test]
    fn rejects_paths_and_non_text_basenames() {
        let fixture = Fixture::new();
        for filename in [
            "/tmp/file.txt",
            "../file.txt",
            "nested/file.txt",
            "nested\\file.txt",
            ".txt",
            "..txt",
            "a.b.txt",
            "file.TXT",
            "a\0.txt",
            "\u{732b}.txt",
            "file.txt ",
        ] {
            assert_eq!(
                fixture.broker().execute(&request(filename, "x"), || false),
                failure("invalid-arguments")
            );
        }
        assert_eq!(fs::read_dir(fixture.root()).unwrap().count(), 0);
    }

    #[test]
    fn validates_exact_argument_shape_and_byte_limits() {
        let fixture = Fixture::new();
        for value in [
            json!(null),
            json!([]),
            json!({"filename":"x.txt"}),
            json!({"filename":"x.txt", "content": 2}),
            json!({"filename":"x.txt", "content":"x", "path":"/tmp"}),
            request(&format!("{}.txt", "x".repeat(77)), "x"),
        ] {
            assert_eq!(
                fixture.broker().execute(&value, || false),
                failure("invalid-arguments")
            );
        }
        assert_eq!(
            fixture
                .broker()
                .execute(&request("large.txt", &"\u{732b}".repeat(5462)), || false),
            failure("content-too-large")
        );
        assert_eq!(
            fixture
                .broker()
                .execute(&request("max.txt", &"x".repeat(MAX_CONTENT_BYTES)), || {
                    false
                })["ok"],
            true
        );
    }

    #[test]
    fn counts_invalid_attempts_toward_budget() {
        let fixture = Fixture::new();
        let mut broker = fixture.broker();
        for _ in 0..MAX_ATTEMPTS {
            assert_eq!(
                broker.execute(&json!(null), || false),
                failure("invalid-arguments")
            );
        }
        assert_eq!(
            broker.execute(&request("x.txt", "x"), || false),
            failure("tool-budget-exceeded")
        );
        assert!(!fixture.root().join("x.txt").exists());
    }

    #[test]
    fn pre_cancel_and_cancel_before_write_leave_no_file() {
        let fixture = Fixture::new();
        for cancel_at in [1, 2, 3] {
            let count = Cell::new(0);
            let result = fixture.broker().execute(&request("cancel.txt", "x"), || {
                count.set(count.get() + 1);
                count.get() >= cancel_at
            });
            assert_eq!(result, failure("cancelled"));
            assert!(!fixture.root().join("cancel.txt").exists());
        }
    }

    #[test]
    fn cancelled_cleanup_preserves_replacement_file() {
        let fixture = Fixture::new();
        let count = Cell::new(0);
        let path = fixture.root().join("cancel.txt");
        let result = fixture.broker().execute(&request("cancel.txt", "x"), || {
            count.set(count.get() + 1);
            if count.get() == 3 {
                fs::rename(&path, fixture.root().join("moved.txt")).unwrap();
                fs::write(&path, "replacement").unwrap();
                true
            } else {
                false
            }
        });
        assert_eq!(result, failure("cancelled"));
        assert_eq!(fs::read_to_string(path).unwrap(), "replacement");
        assert_eq!(
            fs::read_to_string(fixture.root().join("moved.txt")).unwrap(),
            ""
        );
    }

    #[test]
    fn creation_io_failure_has_a_fixed_redacted_error() {
        let fixture = Fixture::new();
        let mut broker = fixture.broker();
        let count = Cell::new(0);
        let result = broker.execute(&request("x.txt", "private content"), || {
            count.set(count.get() + 1);
            if count.get() == 2 {
                fs::remove_dir(fixture.root()).unwrap();
            }
            false
        });
        assert_eq!(result, failure("file-io-error"));
        assert_eq!(fs::read_dir(&fixture.0).unwrap().count(), 0);
    }

    #[test]
    fn rejects_symlink_in_any_ancestor_and_workspace_root() {
        let fixture = Fixture::new();
        fs::create_dir(fixture.0.join("real")).unwrap();
        fs::create_dir(fixture.0.join("real/Desktop")).unwrap();
        symlink(fixture.0.join("real"), fixture.0.join("alias")).unwrap();
        assert!(matches!(
            FileToolBroker::new(&fixture.0.join("alias/Desktop")),
            Err("workspace-unavailable")
        ));
        symlink(fixture.0.join("real/Desktop"), fixture.root()).unwrap();
        assert!(matches!(
            FileToolBroker::new(&fixture.0),
            Err("workspace-unavailable")
        ));
        assert!(!fixture.0.join("real/Desktop").join(DIRECTORY_NAME).exists());
    }

    #[test]
    fn rejects_root_replacement_before_or_during_create() {
        for replace_at in [0, 3] {
            let fixture = Fixture::new();
            let mut broker = fixture.broker();
            let moved = fixture.0.join("moved-root");
            let replace = || {
                fs::rename(fixture.root(), &moved).unwrap();
                fs::create_dir(fixture.root()).unwrap();
                fs::set_permissions(fixture.root(), fs::Permissions::from_mode(0o700)).unwrap();
            };
            if replace_at == 0 {
                replace();
            }
            let count = Cell::new(0);
            let result = broker.execute(&request("x.txt", "x"), || {
                count.set(count.get() + 1);
                if count.get() == replace_at {
                    replace();
                }
                false
            });
            assert_eq!(result, failure("workspace-unavailable"));
            assert!(!fixture.root().join("x.txt").exists());
            assert!(!moved.join("x.txt").exists());
            assert!(!result
                .to_string()
                .contains(&fixture.0.to_string_lossy().to_string()));
        }
    }

    #[test]
    fn rejects_non_private_existing_workspace() {
        let fixture = Fixture::new();
        fs::create_dir(fixture.root()).unwrap();
        fs::set_permissions(fixture.root(), fs::Permissions::from_mode(0o755)).unwrap();
        assert!(matches!(
            FileToolBroker::new(&fixture.0),
            Err("workspace-unavailable")
        ));
        assert_eq!(fs::metadata(fixture.root()).unwrap().mode() & 0o777, 0o755);
    }
}
