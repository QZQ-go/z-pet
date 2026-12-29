//! Bind external delivery to a bounded package container. The installer owns
//! manifest versions, bundle semantics, image validation and library writes.
use super::{
    deliver, files, InboxRequest, MAX_DIRECTORY_DEPTH, MAX_DIRECTORY_FILES, MAX_PAYLOAD_BYTES,
};
use crate::commands::suite_package::{read_suite_package_directory_entries, MAX_MANIFEST_BYTES};
use std::{
    collections::HashSet,
    fs,
    io::{Cursor, Read},
    path::Path,
};

const INVALID: &str = "invalid-manifest";

fn package_entries(manifest: &[u8]) -> Result<HashSet<String>, String> {
    if manifest.len() > MAX_MANIFEST_BYTES {
        return Err(INVALID.into());
    }
    let manifest: serde_json::Value = serde_json::from_slice(manifest).map_err(|_| INVALID)?;
    if manifest["format"] != "zpet" {
        return Err(INVALID.into());
    }
    let assets = manifest["assets"].as_object().ok_or(INVALID)?;
    let mut declared = HashSet::from([
        "manifest.json".to_owned(),
        "thumbnails/preview.webp".to_owned(),
    ]);
    for asset in assets.values() {
        let path = asset["path"].as_str().ok_or(INVALID)?.trim();
        if !path.starts_with("assets/")
            || path.contains(['\\', '\0', ':'])
            || path.split('/').any(|p| matches!(p, "" | "." | ".."))
        {
            return Err(INVALID.into());
        }
        declared.insert(path.to_owned());
    }
    Ok(declared)
}

fn check_archive(bytes: &[u8]) -> Result<(), String> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| INVALID)?;
    // The canonical importer accepts both a root manifest and one wrapping directory.
    let manifest_name = zip
        .file_names()
        .find(|name| {
            *name == "manifest.json"
                || name.split_once('/').is_some_and(|(wrapper, rest)| {
                    !matches!(wrapper, "" | "." | "..")
                        && !wrapper.contains(['\\', ':', '\0'])
                        && rest == "manifest.json"
                })
        })
        .ok_or(INVALID)?
        .to_owned();
    let mut manifest = Vec::new();
    let entry = zip.by_name(&manifest_name).map_err(|_| INVALID)?;
    if entry.size() > MAX_MANIFEST_BYTES as u64 {
        return Err(INVALID.into());
    }
    entry
        .take((MAX_MANIFEST_BYTES + 1) as u64)
        .read_to_end(&mut manifest)
        .map_err(|_| INVALID)?;
    let declared = package_entries(&manifest)?;
    let prefix = manifest_name.strip_suffix("manifest.json").unwrap_or("");
    let mut total = 0u64;
    for index in 0..zip.len() {
        let entry = zip.by_index_raw(index).map_err(|_| INVALID)?;
        let name = entry.name().strip_prefix(prefix).ok_or(INVALID)?;
        if entry.is_symlink() || entry.enclosed_name().is_none() {
            return Err(INVALID.into());
        }
        if entry.is_dir() {
            if !declared.iter().any(|path| path.starts_with(name)) {
                return Err(INVALID.into());
            }
        } else if !declared.contains(name) {
            return Err(INVALID.into());
        }
        total = total.saturating_add(entry.size());
        if total > MAX_PAYLOAD_BYTES {
            return Err("payload-too-large".into());
        }
    }
    Ok(())
}

pub(in super::super) fn deliver_external(
    workspace: &Path,
    source: &Path,
    private_dir: &Path,
) -> Result<InboxRequest, String> {
    let identity = files::inspect(source).map_err(str::to_owned)?;
    let staging = tempfile::tempdir_in(private_dir).map_err(|_| "io-error")?;
    let snapshot = if identity.directory {
        let root = files::Directory::open(source).map_err(str::to_owned)?;
        if !identity.same_object(&root.identity()) {
            return Err("resource-changed".into());
        }
        let canonical = source.canonicalize().map_err(|_| INVALID)?;
        let entries = read_suite_package_directory_entries(&canonical).map_err(|_| INVALID)?;
        root.validate().map_err(str::to_owned)?;
        let manifest = entries
            .iter()
            .find(|entry| entry.path == "manifest.json")
            .ok_or(INVALID)?;
        let declared = package_entries(&manifest.bytes)?;
        if entries.len() > MAX_DIRECTORY_FILES
            || entries
                .iter()
                .map(|entry| entry.bytes.len() as u64)
                .sum::<u64>()
                > MAX_PAYLOAD_BYTES
        {
            return Err("payload-too-large".into());
        }
        let dir = staging.path().join("package");
        for entry in entries {
            if !declared.contains(&entry.path)
                || entry.path.split('/').count() > MAX_DIRECTORY_DEPTH + 1
            {
                return Err(INVALID.into());
            }
            let target = dir.join(entry.path);
            fs::create_dir_all(target.parent().ok_or(INVALID)?).map_err(|_| "io-error")?;
            fs::write(target, entry.bytes).map_err(|_| "io-error")?;
        }
        dir
    } else {
        let extension = source
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !matches!(extension.as_str(), "zpet" | "zip") {
            return Err("invalid-extension".into());
        }
        let (bytes, _) =
            files::read_expected_bytes(source, Some(&identity), MAX_PAYLOAD_BYTES as usize)
                .map_err(str::to_owned)?;
        check_archive(&bytes)?;
        let path = staging.path().join(format!("package.{extension}"));
        fs::write(&path, bytes).map_err(|_| "io-error")?;
        path
    };
    deliver(workspace, &snapshot)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn archive(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in entries {
            writer
                .start_file(
                    *name,
                    zip::write::SimpleFileOptions::default()
                        .compression_method(zip::CompressionMethod::Deflated),
                )
                .unwrap();
            writer.write_all(bytes).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn accepts_large_clip_manifests_with_room_for_all_pages() {
        let mut manifest = br#"{"format":"zpet","version":4,"assets":{}}"#.to_vec();
        manifest.resize(2 * 1024 * 1024, b' ');
        assert!(check_archive(&archive(&[("manifest.json", &manifest)])).is_ok());
        manifest.push(b' ');
        assert!(package_entries(&manifest).is_err());
        assert!(MAX_DIRECTORY_FILES >= 2048 + 2);
    }

    #[test]
    fn external_delivery_publishes_only_package_inputs() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let workspace = root.join("workspace");
        let private = root.join("private");
        fs::create_dir(&workspace).unwrap();
        fs::create_dir(&private).unwrap();
        let source = root.join("pet.zip");
        let manifest = br#"{"format":"zpet","version":3,"assets":{}}"#;
        for bytes in [
            b"not a package".to_vec(),
            archive(&[("notes.txt", b"notes")]),
            archive(&[
                ("manifest.json", manifest),
                ("assets/extra.txt", b"unrelated"),
            ]),
        ] {
            fs::write(&source, bytes).unwrap();
            assert_eq!(
                deliver_external(&workspace, &source, &private).unwrap_err(),
                INVALID
            );
        }
        let package_dir = root.join("pet");
        fs::create_dir(&package_dir).unwrap();
        fs::write(package_dir.join("manifest.json"), manifest).unwrap();
        fs::write(package_dir.join("unrelated.txt"), b"notes").unwrap();
        assert!(deliver_external(&workspace, &package_dir, &private).is_err());
        fs::remove_file(package_dir.join("unrelated.txt")).unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&source, package_dir.join("assets")).unwrap();
            assert!(deliver_external(&workspace, &package_dir, &private).is_err());
            fs::remove_file(package_dir.join("assets")).unwrap();
        }
        assert!(!workspace.join("inbox").exists());
        assert_eq!(fs::read_dir(&private).unwrap().count(), 0);
        for (ext, name) in [("zpet", "manifest.json"), ("zip", "MyPet/manifest.json")] {
            let file = source.with_extension(ext);
            let bytes = archive(&[(name, manifest)]);
            fs::write(&file, &bytes).unwrap();
            let request = deliver_external(&workspace, &file, &private).unwrap();
            assert_eq!(request.source_kind, ext);
            assert_eq!(request.payload_sha256, files::hash(&bytes));
        }
        let request = deliver_external(&workspace, &package_dir, &private).unwrap();
        assert_eq!(request.source_kind, "directory");
        assert_eq!(fs::read_dir(&private).unwrap().count(), 0);
    }
}
