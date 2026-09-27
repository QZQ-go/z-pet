use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

use super::routing::validate_ai_provider_id;
use super::types::{
    AI_KEYCHAIN_SERVICE, AI_LOCAL_CREDENTIALS_DIRECTORY, AI_LOCAL_CREDENTIALS_FILE,
    AI_LOCAL_CREDENTIALS_TEMP_FILE, MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES,
};

pub(crate) const HATCH_PROVIDER_EMAIL_CREDENTIAL_REF: &str = "hatch-provider:email";
pub(crate) const HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF: &str = "hatch-provider:password";
static LOCAL_CREDENTIALS_WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Deserialize, Serialize)]
struct AiLocalCredentialsFile {
    version: u8,
    providers: HashMap<String, AiLocalCredentialEntry>,
}

#[derive(Deserialize, Serialize)]
struct AiLocalCredentialEntry {
    #[serde(rename = "type")]
    credential_type: String,
    value: String,
}

pub(crate) fn validate_ai_credential_ref(credential_ref: &str) -> Result<&str, String> {
    if matches!(
        credential_ref,
        HATCH_PROVIDER_EMAIL_CREDENTIAL_REF | HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF
    ) {
        return Ok(credential_ref);
    }

    if validate_ai_provider_id(credential_ref).is_ok() {
        return Ok(credential_ref);
    }

    let Some(connection_id) = credential_ref.strip_prefix("ai-connection:") else {
        return Err("Unsupported AI credential ref".to_string());
    };

    if connection_id.is_empty() || connection_id.len() > 512 {
        return Err("Unsupported AI credential ref".to_string());
    }

    if connection_id
        .chars()
        .any(|character| character.is_control())
    {
        return Err("Unsupported AI credential ref".to_string());
    }

    Ok(credential_ref)
}

pub(crate) fn ai_get_local_credential_by_ref(
    credential_ref: &str,
) -> Result<Option<String>, String> {
    let path = local_credentials_file_path()?;
    ai_get_local_credential_by_ref_from_file(&path, credential_ref)
}

pub(crate) fn ai_get_local_credential_by_ref_from_file(
    path: &Path,
    credential_ref: &str,
) -> Result<Option<String>, String> {
    let credential_ref = validate_ai_credential_ref(credential_ref)?.to_string();
    let mut credentials = read_local_credentials_file(path)?;
    Ok(credentials.remove(&credential_ref))
}

pub(crate) fn ai_keychain_entry(provider_id: &str) -> Result<Entry, String> {
    Entry::new(AI_KEYCHAIN_SERVICE, validate_ai_provider_id(provider_id)?)
        .map_err(|error| error.to_string())
}

pub(crate) fn ai_get_credential(provider_id: String) -> Result<Option<String>, String> {
    match ai_keychain_entry(&provider_id)?.get_password() {
        Ok(credential) => Ok(Some(credential)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

pub(crate) fn ai_set_credential(provider_id: String, credential: String) -> Result<(), String> {
    let normalized = credential.trim();

    if normalized.is_empty() {
        return ai_delete_credential(provider_id);
    }

    ai_keychain_entry(&provider_id)?
        .set_password(normalized)
        .map_err(|error| error.to_string())
}

pub(crate) fn ai_delete_credential(provider_id: String) -> Result<(), String> {
    match ai_keychain_entry(&provider_id)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

pub(crate) fn local_credentials_root_path() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .ok_or_else(|| "User home directory was not found".to_string())?;

    Ok(PathBuf::from(home).join(AI_LOCAL_CREDENTIALS_DIRECTORY))
}

pub(crate) fn local_credentials_file_path() -> Result<PathBuf, String> {
    Ok(local_credentials_root_path()?.join(AI_LOCAL_CREDENTIALS_FILE))
}

#[cfg(unix)]
pub(crate) fn set_private_directory_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).map_err(|error| error.to_string())
}

#[cfg(not(unix))]
pub(crate) fn set_private_directory_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(unix)]
pub(crate) fn set_private_file_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(|error| error.to_string())
}

#[cfg(not(unix))]
pub(crate) fn set_private_file_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

pub(crate) fn reject_symlink_path(path: &Path, message: &str) -> Result<(), String> {
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err(message.to_string());
    }

    Ok(())
}

pub(crate) fn prepare_local_credentials_parent(path: &Path) -> Result<&Path, String> {
    let root = path
        .parent()
        .ok_or_else(|| "Invalid local credentials parent".to_string())?;

    if root
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Local credentials directory must not be a symlink".to_string());
    }

    fs::create_dir_all(root).map_err(|error| error.to_string())?;
    set_private_directory_permissions(root)?;
    Ok(root)
}

pub(crate) fn sanitize_ai_local_credentials(
    credentials: HashMap<String, String>,
) -> Result<HashMap<String, String>, String> {
    let mut sanitized = HashMap::new();

    for (provider_id, credential) in credentials {
        let provider_id = validate_ai_credential_ref(&provider_id)?.to_string();
        let credential = credential.trim().to_string();

        if !credential.is_empty() {
            sanitized.insert(provider_id, credential);
        }
    }

    Ok(sanitized)
}

pub(crate) fn read_local_credentials_file(path: &Path) -> Result<HashMap<String, String>, String> {
    prepare_local_credentials_parent(path)?;

    if !path.exists() {
        return Ok(HashMap::new());
    }

    reject_symlink_path(path, "Local credentials file must not be a symlink")?;
    set_private_file_permissions(path)?;

    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES {
        return Err("Invalid local credentials file".to_string());
    }

    let text = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let parsed: AiLocalCredentialsFile =
        serde_json::from_str(&text).map_err(|error| error.to_string())?;
    let mut credentials = HashMap::new();

    for (provider_id, entry) in parsed.providers {
        if entry.credential_type != "apiKey" {
            continue;
        }

        if validate_ai_credential_ref(&provider_id).is_err() {
            continue;
        }

        let value = entry.value.trim().to_string();
        if !value.is_empty() {
            credentials.insert(provider_id, value);
        }
    }

    Ok(credentials)
}

pub(crate) fn write_local_credentials_file(
    path: &Path,
    credentials: HashMap<String, String>,
) -> Result<(), String> {
    let _guard = LOCAL_CREDENTIALS_WRITE_LOCK
        .lock()
        .map_err(|_| "credential-unavailable".to_string())?;
    write_local_credentials_file_unlocked(path, credentials)
}

/// Keep backup merge/rollback atomic relative to other application credential writes.
pub(crate) fn mutate_local_credentials_file(
    path: &Path,
    mutate: impl FnOnce(&mut HashMap<String, String>) -> Result<(), String>,
) -> Result<(), String> {
    let _guard = LOCAL_CREDENTIALS_WRITE_LOCK
        .lock()
        .map_err(|_| "credential-unavailable".to_string())?;
    let mut credentials = read_local_credentials_file(path)?;
    mutate(&mut credentials)?;
    write_local_credentials_file_unlocked(path, credentials)
}

fn write_local_credentials_file_unlocked(
    path: &Path,
    credentials: HashMap<String, String>,
) -> Result<(), String> {
    let root = prepare_local_credentials_parent(path)?;
    let temp_path = root.join(AI_LOCAL_CREDENTIALS_TEMP_FILE);
    reject_symlink_path(path, "Local credentials file must not be a symlink")?;
    reject_symlink_path(
        &temp_path,
        "Local credentials temp file must not be a symlink",
    )?;

    let providers = sanitize_ai_local_credentials(credentials)?
        .into_iter()
        .map(|(provider_id, value)| {
            (
                provider_id,
                AiLocalCredentialEntry {
                    credential_type: "apiKey".to_string(),
                    value,
                },
            )
        })
        .collect::<HashMap<_, _>>();
    let payload = AiLocalCredentialsFile {
        version: 1,
        providers,
    };
    let text = serde_json::to_string_pretty(&payload).map_err(|error| error.to_string())?;
    if text.len() as u64 + 1 > MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES {
        return Err("Invalid local credentials file size".into());
    }
    // The replacement is private before writing and is the only fallible commit step.
    // This also keeps a failed backup merge from producing an unreadable oversized store.
    let mut temporary = tempfile::NamedTempFile::new_in(root).map_err(|error| error.to_string())?;
    set_private_file_permissions(temporary.path())?;
    temporary
        .write_all(text.as_bytes())
        .and_then(|_| temporary.write_all(b"\n"))
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|error| error.to_string())?;
    temporary
        .persist(path)
        .map_err(|error| error.error.to_string())?;
    Ok(())
}

pub(crate) fn ai_read_local_credentials() -> Result<HashMap<String, String>, String> {
    let path = local_credentials_file_path()?;
    read_local_credentials_file(&path)
}

pub(crate) fn ai_write_local_credentials(
    credentials: HashMap<String, String>,
) -> Result<(), String> {
    let path = local_credentials_file_path()?;
    write_local_credentials_file(&path, credentials)
}

pub(crate) fn ai_get_local_credential_for_ref(
    credential_ref: Option<String>,
    provider_id: String,
    legacy_provider_id: Option<String>,
) -> Result<Option<String>, String> {
    let path = local_credentials_file_path()?;
    ai_get_local_credential_for_ref_from_file(
        &path,
        credential_ref,
        provider_id,
        legacy_provider_id,
    )
}

pub(crate) fn ai_get_local_credential_for_ref_from_file(
    path: &Path,
    credential_ref: Option<String>,
    provider_id: String,
    legacy_provider_id: Option<String>,
) -> Result<Option<String>, String> {
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    let mut credentials = read_local_credentials_file(path)?;
    let normalized_ref = credential_ref
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    if let Some(credential_ref) = normalized_ref {
        let credential_ref = validate_ai_credential_ref(&credential_ref)?.to_string();

        if let Some(credential) = credentials.remove(&credential_ref) {
            return Ok(Some(credential));
        }
        // A backup can contain an arbitrary endpoint. Its new connection must
        // only use an explicitly restored or entered key, never a local fallback.
        if credential_ref.starts_with("ai-connection:backup-") {
            return Ok(None);
        }
    }

    Ok(credentials.remove(&provider_id).or_else(|| {
        legacy_provider_id.and_then(|legacy_provider_id| credentials.remove(&legacy_provider_id))
    }))
}
