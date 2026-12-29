//! Portable backups keep optional AI keys inside this native encryption boundary.
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use ring::{
    aead, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs::OpenOptions,
    io::{Read, Write},
    num::NonZeroU32,
    path::{Component, Path, PathBuf},
    sync::{Mutex, OnceLock},
};
use tauri::{
    ipc::{Request, Response},
    WebviewWindow,
};
use zeroize::{Zeroize, Zeroizing};

use super::ai::credentials::{
    local_credentials_file_path, mutate_local_credentials_file, read_local_credentials_file,
    validate_ai_credential_ref,
};

const MAX_FILE_BYTES: usize = 544 * 1024 * 1024;
const MAX_ENVELOPE_BYTES: usize = 1024 * 1024;
const MAX_PLAINTEXT_BYTES: usize = 256 * 1024;
const MAX_CONNECTIONS: usize = 100;
const ITERATIONS: u32 = 600_000;
const PROVIDERS: [&str; 6] = [
    "openai",
    "anthropic",
    "gemini",
    "openrouter",
    "openai-compatible",
    "opencode-go",
];
const INVALID: &str = "backup-invalid-input";
const UNAVAILABLE: &str = "backup-credentials-unavailable";
const DECRYPT_FAILED: &str = "backup-decryption-failed";

fn is_valid_backup_file_size(bytes: u64) -> bool {
    bytes > 0 && bytes <= MAX_FILE_BYTES as u64
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct BackupConnection {
    id: String,
    provider_id: String,
    credential_ref: Option<String>,
    /// Only the OpenCode preset has a second legacy provider key fallback.
    legacy_provider_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct BackupCredentialMapping {
    id: String,
    credential_ref: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Envelope {
    version: u8,
    kdf: String,
    iterations: u32,
    cipher: String,
    salt: String,
    nonce: String,
    ciphertext: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Secrets {
    version: u8,
    connections: HashMap<String, String>,
}

impl Drop for Secrets {
    fn drop(&mut self) {
        for value in self.connections.values_mut() {
            value.zeroize();
        }
    }
}

struct CredentialTransaction {
    inserted: HashMap<String, String>,
}

impl Drop for CredentialTransaction {
    fn drop(&mut self) {
        for value in self.inserted.values_mut() {
            value.zeroize();
        }
    }
}

fn transactions() -> &'static Mutex<HashMap<String, CredentialTransaction>> {
    static TRANSACTIONS: OnceLock<Mutex<HashMap<String, CredentialTransaction>>> = OnceLock::new();
    TRANSACTIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn authorize(label: &str) -> Result<(), String> {
    if label == "pet-console" {
        Ok(())
    } else {
        Err("backup-window-not-allowed".into())
    }
}

#[tauri::command]
pub(crate) async fn backup_write_file(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<(), String> {
    authorize(window.label())?;
    let path = super::binary_write::metadata(request.headers())?.path;
    super::policy::require_selected_path(&window, Path::new(&path))?;
    let bytes = super::binary_write::bytes(request.body(), MAX_FILE_BYTES)?;
    if !is_valid_backup_file_size(bytes.len() as u64) {
        return Err("backup-invalid-size".into());
    }
    let bytes = bytes.into_owned();
    tauri::async_runtime::spawn_blocking(move || write_backup_file(&path, &bytes))
        .await
        .map_err(|_| "backup-file-unavailable".to_string())?
}

#[tauri::command]
pub(crate) async fn backup_read_file(
    window: WebviewWindow,
    path: String,
) -> Result<Response, String> {
    authorize(window.label())?;
    super::policy::require_selected_path(&window, Path::new(&path))?;
    tauri::async_runtime::spawn_blocking(move || read_backup_file(&path).map(Response::new))
        .await
        .map_err(|_| "backup-file-unavailable".to_string())?
}

#[tauri::command]
pub(crate) async fn backup_seal_credentials(
    window: WebviewWindow,
    connections: Vec<BackupConnection>,
    password: String,
    context: String,
) -> Result<String, String> {
    let password = Zeroizing::new(password);
    authorize(window.label())?;
    tauri::async_runtime::spawn_blocking(move || {
        validate_password_context(&password, &context)?;
        validate_connections(&connections)?;
        let path = local_credentials_file_path().map_err(|_| UNAVAILABLE.to_string())?;
        let mut local = read_local_credentials_file(&path).map_err(|_| UNAVAILABLE.to_string())?;
        let selected = select_credentials(&connections, &local);
        for value in local.values_mut() {
            value.zeroize();
        }
        seal(&selected?, &password, &context)
    })
    .await
    .map_err(|_| UNAVAILABLE.to_string())?
}

#[tauri::command]
pub(crate) async fn backup_restore_credentials(
    window: WebviewWindow,
    envelope: String,
    password: String,
    context: String,
    mappings: Vec<BackupCredentialMapping>,
) -> Result<String, String> {
    let password = Zeroizing::new(password);
    authorize(window.label())?;
    tauri::async_runtime::spawn_blocking(move || {
        let secrets = unseal(&envelope, &password, &context)?;
        let path = local_credentials_file_path().map_err(|_| UNAVAILABLE.to_string())?;
        let mut registry = transactions().lock().map_err(|_| UNAVAILABLE.to_string())?;
        // A failed frontend transaction must be finished before another series exhausts memory.
        if registry.len() >= 8 {
            return Err("backup-transaction-busy".into());
        }
        let id = random_token()?;
        let transaction = restore_to_file(&path, &secrets, &mappings)?;
        registry.insert(id.clone(), transaction);
        Ok(id)
    })
    .await
    .map_err(|_| UNAVAILABLE.to_string())?
}

#[tauri::command]
pub(crate) async fn backup_finish_credentials(
    window: WebviewWindow,
    transaction_id: String,
    rollback: bool,
) -> Result<(), String> {
    authorize(window.label())?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut registry = transactions().lock().map_err(|_| UNAVAILABLE.to_string())?;
        let transaction = registry
            .get(&transaction_id)
            .ok_or_else(|| "backup-transaction-not-found".to_string())?;
        if rollback {
            let path = local_credentials_file_path().map_err(|_| UNAVAILABLE.to_string())?;
            rollback_file(&path, transaction)?;
        }
        registry.remove(&transaction_id);
        Ok(())
    })
    .await
    .map_err(|_| UNAVAILABLE.to_string())?
}

fn valid_id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 512 && !value.chars().any(char::is_control)
}

fn validate_connections(connections: &[BackupConnection]) -> Result<(), String> {
    if connections.len() > MAX_CONNECTIONS {
        return Err(INVALID.into());
    }
    let mut seen = HashSet::new();
    for connection in connections {
        if !valid_id(&connection.id)
            || !seen.insert(&connection.id)
            || !PROVIDERS.contains(&connection.provider_id.as_str())
        {
            return Err(INVALID.into());
        }
        if let Some(reference) = connection.credential_ref.as_deref() {
            // Portable IDs are aliases; only the explicit source ref resolves local keys.
            // Hatch and other secret namespaces must never enter a backup.
            if (reference != connection.provider_id && !reference.starts_with("ai-connection:"))
                || validate_ai_credential_ref(reference).is_err()
            {
                return Err(INVALID.into());
            }
        }
        if connection
            .legacy_provider_id
            .as_deref()
            .is_some_and(|legacy| {
                legacy != "opencode-go" || connection.provider_id != "openai-compatible"
            })
        {
            return Err(INVALID.into());
        }
    }
    Ok(())
}

fn select_credentials(
    connections: &[BackupConnection],
    local: &HashMap<String, String>,
) -> Result<Secrets, String> {
    validate_connections(connections)?;
    let mut secrets = Secrets {
        version: 1,
        connections: HashMap::new(),
    };
    for connection in connections {
        let isolated = connection
            .credential_ref
            .as_deref()
            .is_some_and(|reference| reference.starts_with("ai-connection:backup-"));
        // A present, cleared connection entry suppresses provider fallback.
        // Filter empty entries only after resolving the exact reference.
        let value = connection
            .credential_ref
            .as_ref()
            .and_then(|reference| local.get(reference))
            .or_else(|| {
                if isolated {
                    None
                } else {
                    local.get(&connection.provider_id)
                }
            })
            .or_else(|| {
                if isolated {
                    return None;
                }
                connection
                    .legacy_provider_id
                    .as_ref()
                    .and_then(|provider| local.get(provider))
            });
        if let Some(value) = value.filter(|value| !value.trim().is_empty()) {
            if value.len() > 16 * 1024 {
                return Err(INVALID.into());
            }
            secrets
                .connections
                .insert(connection.id.clone(), value.clone());
        }
    }
    Ok(secrets)
}

fn validate_password_context(password: &str, context: &str) -> Result<(), String> {
    if !(4..=1024).contains(&password.chars().count())
        || password.len() > 4096
        || context.len() != 64
        || !context
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err(INVALID.into());
    }
    Ok(())
}

fn encryption_key(password: &str, salt: &[u8]) -> Result<aead::LessSafeKey, String> {
    let mut key = Zeroizing::new([0u8; 32]);
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(ITERATIONS).unwrap(),
        salt,
        password.as_bytes(),
        key.as_mut(),
    );
    aead::UnboundKey::new(&aead::AES_256_GCM, key.as_ref())
        .map(aead::LessSafeKey::new)
        .map_err(|_| UNAVAILABLE.to_string())
}

fn aad(context: &str) -> String {
    format!("zpet-backup-credentials-v1:{context}")
}

fn seal(secrets: &Secrets, password: &str, context: &str) -> Result<String, String> {
    validate_password_context(password, context)?;
    let mut plaintext =
        Zeroizing::new(serde_json::to_vec(secrets).map_err(|_| INVALID.to_string())?);
    if plaintext.len() > MAX_PLAINTEXT_BYTES {
        return Err(INVALID.into());
    }
    let rng = SystemRandom::new();
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 12];
    rng.fill(&mut salt)
        .and_then(|_| rng.fill(&mut nonce))
        .map_err(|_| UNAVAILABLE.to_string())?;
    encryption_key(password, &salt)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(aad(context)),
            &mut *plaintext,
        )
        .map_err(|_| UNAVAILABLE.to_string())?;
    serde_json::to_string(&Envelope {
        version: 1,
        kdf: "PBKDF2-SHA256".into(),
        iterations: ITERATIONS,
        cipher: "AES-256-GCM".into(),
        salt: STANDARD.encode(salt),
        nonce: STANDARD.encode(nonce),
        ciphertext: STANDARD.encode(&*plaintext),
    })
    .map_err(|_| UNAVAILABLE.into())
}

fn unseal(envelope: &str, password: &str, context: &str) -> Result<Secrets, String> {
    validate_password_context(password, context)?;
    if envelope.len() > MAX_ENVELOPE_BYTES {
        return Err(INVALID.into());
    }
    let envelope: Envelope = serde_json::from_str(envelope).map_err(|_| INVALID.to_string())?;
    if envelope.version != 1
        || envelope.kdf != "PBKDF2-SHA256"
        || envelope.iterations != ITERATIONS
        || envelope.cipher != "AES-256-GCM"
    {
        return Err(INVALID.into());
    }
    let salt = STANDARD
        .decode(&envelope.salt)
        .map_err(|_| INVALID.to_string())?;
    let nonce: [u8; 12] = STANDARD
        .decode(&envelope.nonce)
        .map_err(|_| INVALID.to_string())?
        .try_into()
        .map_err(|_| INVALID.to_string())?;
    if salt.len() != 16 {
        return Err(INVALID.into());
    }
    let mut ciphertext = Zeroizing::new(
        STANDARD
            .decode(&envelope.ciphertext)
            .map_err(|_| INVALID.to_string())?,
    );
    if ciphertext.len() < 16 || ciphertext.len() > MAX_PLAINTEXT_BYTES + 16 {
        return Err(INVALID.into());
    }
    let key = encryption_key(password, &salt)?;
    let plaintext = key
        .open_in_place(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(aad(context)),
            &mut ciphertext,
        )
        .map_err(|_| DECRYPT_FAILED.to_string())?;
    let secrets: Secrets = serde_json::from_slice(plaintext).map_err(|_| INVALID.to_string())?;
    if secrets.version != 1
        || secrets.connections.len() > MAX_CONNECTIONS
        || secrets
            .connections
            .iter()
            .any(|(id, value)| !valid_id(id) || value.trim().is_empty() || value.len() > 16 * 1024)
    {
        return Err(INVALID.into());
    }
    Ok(secrets)
}

fn restore_to_file(
    path: &Path,
    secrets: &Secrets,
    mappings: &[BackupCredentialMapping],
) -> Result<CredentialTransaction, String> {
    if mappings.len() > MAX_CONNECTIONS {
        return Err(INVALID.into());
    }
    let mut by_id = HashMap::new();
    let mut destinations = HashSet::new();
    for mapping in mappings {
        if !valid_id(&mapping.id)
            || !mapping.credential_ref.starts_with("ai-connection:")
            || validate_ai_credential_ref(&mapping.credential_ref).is_err()
            || by_id
                .insert(mapping.id.as_str(), mapping.credential_ref.as_str())
                .is_some()
            || !destinations.insert(mapping.credential_ref.as_str())
        {
            return Err(INVALID.into());
        }
    }
    let mut transaction = CredentialTransaction {
        inserted: HashMap::new(),
    };
    for (id, value) in &secrets.connections {
        let reference = by_id.get(id.as_str()).ok_or_else(|| INVALID.to_string())?;
        transaction
            .inserted
            .insert((*reference).to_string(), value.clone());
    }
    mutate_local_credentials_file(path, |local| {
        if destinations
            .iter()
            .any(|reference| local.contains_key(*reference))
        {
            return Err("backup-credential-conflict".into());
        }
        local.extend(transaction.inserted.clone());
        Ok(())
    })
    .map_err(|error| {
        if error == "backup-credential-conflict" {
            error
        } else {
            UNAVAILABLE.into()
        }
    })?;
    Ok(transaction)
}

fn rollback_file(path: &Path, transaction: &CredentialTransaction) -> Result<(), String> {
    mutate_local_credentials_file(path, |local| {
        for (reference, imported) in &transaction.inserted {
            if local.get(reference) == Some(imported) {
                local.remove(reference);
            }
        }
        Ok(())
    })
    .map_err(|_| UNAVAILABLE.into())
}

fn random_token() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| UNAVAILABLE.to_string())?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn resolve_path(path: &str) -> Result<PathBuf, String> {
    let path = Path::new(path);
    if !path.is_absolute()
        || path.as_os_str().is_empty()
        || path
            .components()
            .any(|component| matches!(component, Component::ParentDir))
        || path.extension().and_then(|value| value.to_str()) != Some("zpetbackup")
    {
        return Err("backup-invalid-path".into());
    }
    let parent = path
        .parent()
        .ok_or_else(|| "backup-invalid-path".to_string())?
        .canonicalize()
        .map_err(|_| "backup-invalid-path".to_string())?;
    if !parent.is_dir() {
        return Err("backup-invalid-path".into());
    }
    let resolved = parent.join(
        path.file_name()
            .ok_or_else(|| "backup-invalid-path".to_string())?,
    );
    match resolved.symlink_metadata() {
        Ok(metadata) if !metadata.is_file() || metadata.file_type().is_symlink() => {
            Err("backup-invalid-path".into())
        }
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            Err("backup-invalid-path".into())
        }
        _ => Ok(resolved),
    }
}

fn write_backup_file(path: &str, bytes: &[u8]) -> Result<(), String> {
    if !is_valid_backup_file_size(bytes.len() as u64) {
        return Err("backup-invalid-size".into());
    }
    let path = resolve_path(path)?;
    let mut temporary = tempfile::NamedTempFile::new_in(path.parent().unwrap())
        .map_err(|_| "backup-file-unavailable".to_string())?;
    temporary
        .write_all(bytes)
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|_| "backup-file-unavailable".to_string())?;
    temporary
        .persist(path)
        .map_err(|_| "backup-file-unavailable".to_string())?;
    Ok(())
}

fn read_backup_file(path: &str) -> Result<Vec<u8>, String> {
    let path = resolve_path(path)?;
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x00200000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    let file = options
        .open(&path)
        .map_err(|_| "backup-file-unavailable".to_string())?;
    let metadata = file
        .metadata()
        .map_err(|_| "backup-file-unavailable".to_string())?;
    if !metadata.is_file()
        || metadata.file_type().is_symlink()
        || !is_valid_backup_file_size(metadata.len())
    {
        return Err("backup-invalid-size".into());
    }
    let mut bytes = Vec::new();
    file.take(MAX_FILE_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "backup-file-unavailable".to_string())?;
    if !is_valid_backup_file_size(bytes.len() as u64) {
        return Err("backup-invalid-size".into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::super::ai::credentials::write_local_credentials_file;
    use super::*;
    use std::fs;
    const CONTEXT: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const PASSWORD: &str = "1234";

    fn secrets() -> Secrets {
        Secrets {
            version: 1,
            connections: HashMap::from([("source".into(), "fixture-value".into())]),
        }
    }

    #[test]
    fn crypto_roundtrip_randomness_wrong_password_tamper_and_context_binding() {
        let envelope = seal(&secrets(), PASSWORD, CONTEXT).unwrap();
        assert!(!envelope.contains("fixture-value"));
        assert_ne!(seal(&secrets(), PASSWORD, CONTEXT).unwrap(), envelope);
        assert_eq!(
            unseal(&envelope, PASSWORD, CONTEXT).unwrap().connections,
            secrets().connections
        );
        assert_eq!(
            unseal(&envelope, "incorrect-password", CONTEXT)
                .err()
                .as_deref(),
            Some(DECRYPT_FAILED)
        );
        assert_eq!(
            unseal(&envelope, PASSWORD, &"b".repeat(64))
                .err()
                .as_deref(),
            Some(DECRYPT_FAILED)
        );
        let mut parsed: Envelope = serde_json::from_str(&envelope).unwrap();
        let mut bytes = STANDARD.decode(&parsed.ciphertext).unwrap();
        bytes[0] ^= 1;
        parsed.ciphertext = STANDARD.encode(bytes);
        assert_eq!(
            unseal(&serde_json::to_string(&parsed).unwrap(), PASSWORD, CONTEXT)
                .err()
                .as_deref(),
            Some(DECRYPT_FAILED)
        );
        parsed.iterations = u32::MAX;
        assert_eq!(
            unseal(&serde_json::to_string(&parsed).unwrap(), PASSWORD, CONTEXT)
                .err()
                .as_deref(),
            Some(INVALID)
        );
    }

    #[test]
    fn malformed_crypto_inputs_are_bounded_and_redacted() {
        assert_eq!(
            seal(&secrets(), "123", CONTEXT).err().as_deref(),
            Some(INVALID)
        );
        assert_eq!(
            seal(&secrets(), &"x".repeat(1025), CONTEXT)
                .err()
                .as_deref(),
            Some(INVALID)
        );
        assert_eq!(
            seal(&secrets(), PASSWORD, "bad-context").err().as_deref(),
            Some(INVALID)
        );
        assert_eq!(
            unseal(&"x".repeat(MAX_ENVELOPE_BYTES + 1), PASSWORD, CONTEXT)
                .err()
                .as_deref(),
            Some(INVALID)
        );
        assert_eq!(
            unseal("private-malformed-content", PASSWORD, CONTEXT)
                .err()
                .as_deref(),
            Some(INVALID)
        );
    }

    fn connection(id: &str, provider: &str) -> BackupConnection {
        BackupConnection {
            id: id.into(),
            provider_id: provider.into(),
            credential_ref: Some(format!("ai-connection:{id}")),
            legacy_provider_id: None,
        }
    }

    #[test]
    fn export_selects_only_selected_connections_with_legacy_fallback() {
        let local = HashMap::from([
            ("ai-connection:selected".into(), "connection-fixture".into()),
            ("openai".into(), "legacy-fixture".into()),
            ("opencode-go".into(), "go-fixture".into()),
            ("ai-connection:other".into(), "unselected-fixture".into()),
            ("ai-connection:cleared".into(), String::new()),
            ("hatch-provider:password".into(), "hatch-fixture".into()),
        ]);
        let mut go = connection("go", "openai-compatible");
        go.legacy_provider_id = Some("opencode-go".into());
        let mut aliased = connection("connection-0", "openai");
        aliased.credential_ref = Some("ai-connection:selected".into());
        let selected = select_credentials(
            &[
                aliased,
                connection("selected", "openai"),
                connection("legacy", "openai"),
                connection("cleared", "openai"),
                go,
                connection("missing", "gemini"),
                connection("backup-missing", "openai"),
            ],
            &local,
        )
        .unwrap();
        assert_eq!(
            selected.connections,
            HashMap::from([
                ("connection-0".into(), "connection-fixture".into()),
                ("selected".into(), "connection-fixture".into()),
                ("legacy".into(), "legacy-fixture".into()),
                ("go".into(), "go-fixture".into()),
            ])
        );
        let mut unsafe_connection = connection("selected", "openai");
        unsafe_connection.credential_ref = Some("hatch-provider:password".into());
        assert!(select_credentials(&[unsafe_connection], &local).is_err());
        assert!(select_credentials(
            &[
                connection("selected", "openai"),
                connection("selected", "openai")
            ],
            &local
        )
        .is_err());
    }

    fn mapping(id: &str, destination: &str) -> BackupCredentialMapping {
        BackupCredentialMapping {
            id: id.into(),
            credential_ref: format!("ai-connection:{destination}"),
        }
    }

    #[test]
    fn restore_merges_and_rollback_preserves_unrelated_and_concurrent_changes() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("credentials.json");
        let original = HashMap::from([
            ("openai".into(), "existing-fixture".into()),
            ("hatch-provider:password".into(), "hatch-fixture".into()),
        ]);
        write_local_credentials_file(&path, original.clone()).unwrap();
        let transaction =
            restore_to_file(&path, &secrets(), &[mapping("source", "fresh")]).unwrap();
        let stored = read_local_credentials_file(&path).unwrap();
        assert_eq!(
            stored.get("ai-connection:fresh").map(String::as_str),
            Some("fixture-value")
        );
        assert!(restore_to_file(&path, &secrets(), &[mapping("source", "fresh")]).is_err());
        assert_eq!(read_local_credentials_file(&path).unwrap(), stored);
        rollback_file(&path, &transaction).unwrap();
        assert_eq!(read_local_credentials_file(&path).unwrap(), original);

        let transaction =
            restore_to_file(&path, &secrets(), &[mapping("source", "fresh")]).unwrap();
        mutate_local_credentials_file(&path, |local| {
            local.insert("ai-connection:fresh".into(), "user-edited-fixture".into());
            local.insert(
                "ai-connection:concurrent".into(),
                "concurrent-fixture".into(),
            );
            Ok(())
        })
        .unwrap();
        let concurrent = read_local_credentials_file(&path).unwrap();
        rollback_file(&path, &transaction).unwrap();
        assert_eq!(read_local_credentials_file(&path).unwrap(), concurrent);
    }

    #[test]
    fn invalid_mappings_do_not_mutate_credentials() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("credentials.json");
        assert!(restore_to_file(&path, &secrets(), &[]).is_err());
        assert!(restore_to_file(
            &path,
            &secrets(),
            &[mapping("source", "a"), mapping("other", "a")]
        )
        .is_err());
        assert!(restore_to_file(
            &path,
            &secrets(),
            &[BackupCredentialMapping {
                id: "source".into(),
                credential_ref: "hatch-provider:password".into()
            }]
        )
        .is_err());
        assert!(!path.exists());
    }

    #[test]
    fn restore_rejects_a_merge_that_would_exceed_the_credential_store_limit() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("credentials.json");
        let original = HashMap::from([("openai".into(), "x".repeat(60 * 1024))]);
        write_local_credentials_file(&path, original.clone()).unwrap();
        let large = Secrets {
            version: 1,
            connections: HashMap::from([("source".into(), "x".repeat(8 * 1024))]),
        };
        assert!(restore_to_file(&path, &large, &[mapping("source", "fresh")]).is_err());
        assert_eq!(read_local_credentials_file(&path).unwrap(), original);
    }

    #[test]
    fn files_roundtrip_and_reject_invalid_paths_and_sizes() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("backup.zpetbackup");
        let name = path.to_str().unwrap();
        write_backup_file(name, b"first").unwrap();
        write_backup_file(name, b"replacement").unwrap();
        assert_eq!(read_backup_file(name).unwrap(), b"replacement");
        assert!(write_backup_file(name, &[]).is_err());
        assert!(resolve_path("relative.zpetbackup").is_err());
        assert!(resolve_path(temp.path().join("backup.zip").to_str().unwrap()).is_err());
        assert!(resolve_path(temp.path().join("../backup.zpetbackup").to_str().unwrap()).is_err());
        OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(MAX_FILE_BYTES as u64 + 1)
            .unwrap();
        assert_eq!(
            read_backup_file(name).err().as_deref(),
            Some("backup-invalid-size")
        );
    }

    #[test]
    fn backup_file_limit_covers_a_maximum_suite_archive_with_overhead() {
        assert_eq!(MAX_FILE_BYTES, 544 * 1024 * 1024);
        assert!(is_valid_backup_file_size(520 * 1024 * 1024));
        assert!(is_valid_backup_file_size(MAX_FILE_BYTES as u64));
        assert!(!is_valid_backup_file_size(MAX_FILE_BYTES as u64 + 1));
        assert!(!is_valid_backup_file_size(0));
    }

    #[cfg(unix)]
    #[test]
    fn files_reject_symlinks_and_keep_exports_private() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("backup.zpetbackup");
        let target = temp.path().join("target");
        fs::write(&target, b"do-not-overwrite").unwrap();
        symlink(&target, &path).unwrap();
        assert!(read_backup_file(path.to_str().unwrap()).is_err());
        assert!(write_backup_file(path.to_str().unwrap(), b"other").is_err());
        assert_eq!(fs::read(&target).unwrap(), b"do-not-overwrite");
        let regular = temp.path().join("regular.zpetbackup");
        write_backup_file(regular.to_str().unwrap(), b"content").unwrap();
        assert_eq!(
            fs::metadata(regular).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }

    #[test]
    fn only_console_can_use_backup_commands() {
        assert!(authorize("pet-console").is_ok());
        for label in [
            "main",
            "pet-chat",
            "pet-story",
            "pet-assistant-space",
            "remote",
        ] {
            assert!(authorize(label).is_err());
        }
    }
}
