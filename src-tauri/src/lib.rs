use base64::Engine;
use keyring::Entry;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    path::{Component, Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::ipc::Response;
use tauri::Manager;

#[cfg(target_os = "macos")]
use objc2::MainThreadMarker;
#[cfg(target_os = "macos")]
use objc2_app_kit::NSApplication;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[derive(Serialize)]
struct CursorPosition {
    x: f64,
    y: f64,
}

#[tauri::command]
fn cursor_position(app_handle: tauri::AppHandle) -> Result<CursorPosition, String> {
    let position = app_handle
        .cursor_position()
        .map_err(|error| error.to_string())?;

    Ok(CursorPosition {
        x: position.x,
        y: position.y,
    })
}

#[tauri::command]
fn activate_native_app(_app_handle: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    _app_handle
        .run_on_main_thread(|| {
            let mtm = MainThreadMarker::new()
                .expect("run_on_main_thread should execute on the main thread");
            let app = NSApplication::sharedApplication(mtm);
            #[allow(deprecated)]
            app.activateIgnoringOtherApps(true);
        })
        .map_err(|error| error.to_string())?;

    Ok(())
}

#[tauri::command]
fn exit_app(app_handle: tauri::AppHandle) {
    app_handle.exit(0);
}

#[tauri::command]
fn read_pet_window_state(app_handle: tauri::AppHandle) -> Result<PetWindowState, String> {
    let path = pet_window_state_path(&app_handle)?;
    let state = read_pet_window_state_file(&path)?;
    sanitize_pet_window_state_for_current_desktop(&app_handle, state)
}

#[tauri::command]
fn write_pet_window_state(
    app_handle: tauri::AppHandle,
    position: Option<PetWindowPosition>,
) -> Result<(), String> {
    let path = pet_window_state_path(&app_handle)?;
    write_pet_window_state_file(&path, position)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GalleryImportItem {
    id: String,
    name: String,
    original_image_name: String,
    user_image_name: String,
    src: String,
}

const GALLERY_REIMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/素材导出";
const GANYU_SUITE_IMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/Q版甘雨-素材导出";
const FIREFLY_SUITE_IMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/Q版流萤-素材导出";
const APP_DATA_ASSET_ROOT_DIRECTORY: &str = "pet-images";
const APP_DATA_ASSET_INDEX_FILE: &str = "installed-assets.json";
const APP_DATA_ASSET_STAGING_DIRECTORY: &str = ".staging";
const PET_WINDOW_STATE_FILE: &str = "pet-window-state.json";
const MAX_APP_DATA_ASSET_FILE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_SUITE_PACKAGE_FILE_BYTES: usize = 100 * 1024 * 1024;
const AI_LOCAL_CREDENTIALS_DIRECTORY: &str = ".zpet";
const AI_LOCAL_CREDENTIALS_FILE: &str = "credentials.json";
const AI_LOCAL_CREDENTIALS_TEMP_FILE: &str = "credentials.json.tmp";
const MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES: u64 = 64 * 1024;
const AI_KEYCHAIN_SERVICE: &str = "z-pet.ai";
const AI_HTTP_USER_AGENT: &str = "z-pet/0.1.0";
const AI_PROVIDER_IDS: [&str; 6] = [
    "openai",
    "anthropic",
    "gemini",
    "openrouter",
    "openai-compatible",
    "opencode-go",
];
const AI_CONNECTION_TEST_TIMEOUT: Duration = Duration::from_secs(10);
const OPENCODE_GO_BASE_URL: &str = "https://opencode.ai/zen/go/v1";

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
struct PetWindowPosition {
    x: f64,
    y: f64,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct PetWindowState {
    #[serde(default)]
    position: Option<PetWindowPosition>,
}

#[derive(Clone, Copy, Debug)]
struct DesktopRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Clone, Copy, Debug)]
struct WindowSize {
    width: f64,
    height: f64,
}

#[derive(Clone, Deserialize, Serialize)]
struct AiTextOnlyChatMessage {
    role: String,
    content: String,
}

#[derive(Serialize)]
struct OpenAiResponsesRequest {
    model: String,
    input: Vec<AiTextOnlyChatMessage>,
    reasoning: OpenAiResponsesReasoning,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<OpenAiResponsesTool>>,
    store: bool,
    stream: bool,
}

#[derive(Serialize)]
struct OpenAiResponsesTool {
    #[serde(rename = "type")]
    tool_type: String,
    name: String,
    description: String,
    parameters: Value,
}

#[derive(Serialize)]
struct OpenAiConnectionTestResponsesRequest {
    model: String,
    input: Vec<AiTextOnlyChatMessage>,
    store: bool,
    stream: bool,
}

#[derive(Serialize)]
struct OpenAiChatCompletionsRequest {
    model: String,
    messages: Vec<AiTextOnlyChatMessage>,
    stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<OpenAiChatCompletionsTool>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_tokens: Option<u16>,
}

#[derive(Serialize)]
struct OpenAiChatCompletionsTool {
    #[serde(rename = "type")]
    tool_type: String,
    function: OpenAiChatCompletionsFunctionTool,
}

#[derive(Serialize)]
struct OpenAiChatCompletionsFunctionTool {
    name: String,
    description: String,
    parameters: Value,
}

#[derive(Serialize)]
struct OpenAiResponsesReasoning {
    effort: String,
}

#[derive(Deserialize)]
struct OpenAiResponsesResponse {
    output_text: Option<String>,
    output: Option<Vec<OpenAiResponsesOutputItem>>,
}

#[derive(Deserialize)]
struct OpenAiResponsesOutputItem {
    content: Option<Vec<OpenAiResponsesContentPart>>,
}

#[derive(Deserialize)]
struct OpenAiResponsesContentPart {
    text: Option<String>,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionsResponse {
    choices: Vec<OpenAiChatCompletionChoice>,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionChoice {
    message: OpenAiChatCompletionMessage,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionMessage {
    content: Option<String>,
    reasoning_content: Option<String>,
    tool_calls: Option<Vec<OpenAiChatCompletionToolCall>>,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionToolCall {
    function: Option<OpenAiChatCompletionFunctionCall>,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionFunctionCall {
    name: Option<String>,
    arguments: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenAiCompatibleChatResult {
    text: String,
    pet_action_suggestions: Vec<OpenAiPetActionSuggestion>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenAiPetActionSuggestion {
    action_token: Option<String>,
    emotion: Option<String>,
    intensity: Option<String>,
    duration_hint_ms: Option<u64>,
    interrupt_policy: Option<String>,
    fallback_emotion: Option<String>,
    confidence: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AiConnectionDiagnostic {
    ok: bool,
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
    endpoint_kind: String,
    credential_source: String,
    status_code: Option<u16>,
    error_kind: Option<String>,
}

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

#[tauri::command]
fn reimport_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GALLERY_REIMPORT_DIRECTORY), false)
}

#[tauri::command]
fn reimport_ganyu_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GANYU_SUITE_IMPORT_DIRECTORY), true)
}

#[tauri::command]
fn reimport_firefly_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(FIREFLY_SUITE_IMPORT_DIRECTORY), true)
}

fn import_gallery_items_from_directory(
    directory: &Path,
    webp_only: bool,
) -> Result<Vec<GalleryImportItem>, String> {
    let entries = fs::read_dir(directory).map_err(|error| error.to_string())?;
    let mut items = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();

        if !path.is_file() || !is_supported_gallery_image(&path) {
            continue;
        }

        let original_image_name = entry.file_name().to_string_lossy().into_owned();
        let bytes = fs::read(&path).map_err(|error| error.to_string())?;
        let mime_type = infer_image_mime_type(&path)
            .ok_or_else(|| format!("Unsupported image type: {}", path.display()))?;

        if webp_only && mime_type != "image/webp" {
            continue;
        }

        items.push(GalleryImportItem {
            id: format!(
                "gallery-import-{}",
                stable_gallery_id_fragment(&original_image_name)
            ),
            name: format_gallery_item_name(&original_image_name),
            original_image_name,
            user_image_name: String::new(),
            src: format!(
                "data:{};base64,{}",
                mime_type,
                base64::engine::general_purpose::STANDARD.encode(bytes)
            ),
        });
    }

    items.sort_by(|left, right| left.original_image_name.cmp(&right.original_image_name));

    Ok(items)
}

#[tauri::command]
fn read_app_data_asset_index(app_handle: tauri::AppHandle) -> Result<Option<String>, String> {
    let index_path = app_data_asset_index_path(&app_handle)?;

    if !index_path.exists() {
        return Ok(None);
    }

    fs::read_to_string(index_path)
        .map(Some)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn write_app_data_asset_index(app_handle: tauri::AppHandle, json: String) -> Result<(), String> {
    let root = app_data_asset_root(&app_handle)?;
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    fs::write(root.join(APP_DATA_ASSET_INDEX_FILE), json).map_err(|error| error.to_string())
}

#[tauri::command]
fn write_app_data_asset_file(
    app_handle: tauri::AppHandle,
    path: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    if bytes.is_empty()
        || bytes.len() as u64 > MAX_APP_DATA_ASSET_FILE_BYTES
        || !is_safe_app_data_asset_path(&path)
    {
        return Err("Invalid app data asset path or empty asset payload".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = resolve_app_data_asset_write_path(&root, &path)?;
    let parent = asset_path
        .parent()
        .ok_or_else(|| "Invalid app data asset parent".to_string())?;

    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    fs::write(&asset_path, bytes).map_err(|error| error.to_string())?;

    Ok(asset_path.to_string_lossy().into_owned())
}

#[tauri::command]
fn create_app_data_asset_staging_directory(app_handle: tauri::AppHandle) -> Result<String, String> {
    let root = app_data_asset_root(&app_handle)?;
    let staging_parent = ensure_app_data_asset_staging_parent(&root)?;

    for attempt in 0..100 {
        let staging_id = create_app_data_asset_staging_id(attempt);
        let staging_path = staging_parent.join(&staging_id);

        match fs::create_dir(&staging_path) {
            Ok(()) => return Ok(staging_id),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    }

    Err("Could not create app data asset staging directory".to_string())
}

#[tauri::command]
fn write_app_data_staged_asset_file(
    app_handle: tauri::AppHandle,
    staging_id: String,
    path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    if bytes.is_empty()
        || bytes.len() as u64 > MAX_APP_DATA_ASSET_FILE_BYTES
        || !is_safe_app_data_asset_path(&path)
        || !is_safe_app_data_asset_staging_id(&staging_id)
    {
        return Err("Invalid app data staged asset path or empty asset payload".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let staged_path = resolve_app_data_staged_asset_write_path(&root, &staging_id, &path)?;
    fs::write(&staged_path, bytes).map_err(|error| error.to_string())
}

#[tauri::command]
fn commit_app_data_staged_asset_file(
    app_handle: tauri::AppHandle,
    staging_id: String,
    path: String,
) -> Result<String, String> {
    if !is_safe_app_data_asset_path(&path) || !is_safe_app_data_asset_staging_id(&staging_id) {
        return Err("Invalid app data staged asset path".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = commit_app_data_staged_asset_path(&root, &staging_id, &path)?;

    Ok(asset_path.to_string_lossy().into_owned())
}

#[tauri::command]
fn delete_app_data_asset_staging_directory(
    app_handle: tauri::AppHandle,
    staging_id: String,
) -> Result<(), String> {
    if !is_safe_app_data_asset_staging_id(&staging_id) {
        return Err("Invalid app data asset staging id".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let staging_path = root
        .join(APP_DATA_ASSET_STAGING_DIRECTORY)
        .join(&staging_id);
    ensure_app_data_asset_staging_parent(&root)?;

    if staging_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("App data asset staging directory must not be a symlink".to_string());
    }

    if staging_path.exists() {
        fs::remove_dir_all(&staging_path).map_err(|error| error.to_string())?;
    }
    remove_empty_app_data_asset_parent_dirs(&root, staging_path.parent());

    Ok(())
}

#[tauri::command]
fn delete_app_data_asset_file(app_handle: tauri::AppHandle, path: String) -> Result<(), String> {
    if !is_safe_app_data_asset_path(&path) {
        return Err("Invalid app data asset path".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = resolve_app_data_asset_delete_path(&root, &path)?;

    if let Some(asset_path) = asset_path {
        fs::remove_file(&asset_path).map_err(|error| error.to_string())?;
        remove_empty_app_data_asset_parent_dirs(&root, asset_path.parent());
    }

    Ok(())
}

#[tauri::command]
fn read_app_data_asset_file(
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<Response, String> {
    if !is_safe_app_data_asset_path(&path) {
        return Err("Invalid app data asset path".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = resolve_app_data_asset_read_path(&root, &path)?;

    let bytes = fs::read(asset_path).map_err(|error| error.to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn resolve_app_data_asset_file_path(
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<String, String> {
    if !is_safe_app_data_asset_path(&path) {
        return Err("Invalid app data asset path".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = resolve_app_data_asset_read_path(&root, &path)?;
    Ok(asset_path.to_string_lossy().into_owned())
}

#[tauri::command]
fn write_suite_package_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    let package_path = resolve_suite_package_write_path(&path, bytes.len())?;
    fs::write(package_path, bytes).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_suite_package_file(path: String) -> Result<Response, String> {
    let package_path = resolve_suite_package_read_path(&path)?;
    let bytes = fs::read(package_path).map_err(|error| error.to_string())?;
    Ok(Response::new(bytes))
}

fn validate_ai_provider_id(provider_id: &str) -> Result<&str, String> {
    if AI_PROVIDER_IDS.contains(&provider_id) {
        Ok(provider_id)
    } else {
        Err("Unsupported AI provider".to_string())
    }
}

fn ai_keychain_entry(provider_id: &str) -> Result<Entry, String> {
    Entry::new(AI_KEYCHAIN_SERVICE, validate_ai_provider_id(provider_id)?)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn ai_get_credential(provider_id: String) -> Result<Option<String>, String> {
    match ai_keychain_entry(&provider_id)?.get_password() {
        Ok(credential) => Ok(Some(credential)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn ai_set_credential(provider_id: String, credential: String) -> Result<(), String> {
    let normalized = credential.trim();

    if normalized.is_empty() {
        return ai_delete_credential(provider_id);
    }

    ai_keychain_entry(&provider_id)?
        .set_password(normalized)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn ai_delete_credential(provider_id: String) -> Result<(), String> {
    match ai_keychain_entry(&provider_id)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn local_credentials_root_path() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .ok_or_else(|| "User home directory was not found".to_string())?;

    Ok(PathBuf::from(home).join(AI_LOCAL_CREDENTIALS_DIRECTORY))
}

fn local_credentials_file_path() -> Result<PathBuf, String> {
    Ok(local_credentials_root_path()?.join(AI_LOCAL_CREDENTIALS_FILE))
}

#[cfg(unix)]
fn set_private_directory_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o700))
        .map_err(|error| error.to_string())
}

#[cfg(not(unix))]
fn set_private_directory_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(unix)]
fn set_private_file_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o600))
        .map_err(|error| error.to_string())
}

#[cfg(not(unix))]
fn set_private_file_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

fn reject_symlink_path(path: &Path, message: &str) -> Result<(), String> {
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err(message.to_string());
    }

    Ok(())
}

fn prepare_local_credentials_parent(path: &Path) -> Result<&Path, String> {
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

fn sanitize_ai_local_credentials(
    credentials: HashMap<String, String>,
) -> Result<HashMap<String, String>, String> {
    let mut sanitized = HashMap::new();

    for (provider_id, credential) in credentials {
        let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
        let credential = credential.trim().to_string();

        if !credential.is_empty() {
            sanitized.insert(provider_id, credential);
        }
    }

    Ok(sanitized)
}

fn read_local_credentials_file(path: &Path) -> Result<HashMap<String, String>, String> {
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

        if validate_ai_provider_id(&provider_id).is_err() {
            continue;
        }

        let value = entry.value.trim().to_string();
        if !value.is_empty() {
            credentials.insert(provider_id, value);
        }
    }

    Ok(credentials)
}

fn write_local_credentials_file(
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

    fs::write(&temp_path, format!("{}\n", text)).map_err(|error| error.to_string())?;
    set_private_file_permissions(&temp_path)?;
    fs::rename(&temp_path, path).map_err(|error| error.to_string())?;
    set_private_file_permissions(path)?;
    Ok(())
}

#[tauri::command]
fn ai_read_local_credentials() -> Result<HashMap<String, String>, String> {
    let path = local_credentials_file_path()?;
    read_local_credentials_file(&path)
}

#[tauri::command]
fn ai_write_local_credentials(credentials: HashMap<String, String>) -> Result<(), String> {
    let path = local_credentials_file_path()?;
    write_local_credentials_file(&path, credentials)
}

fn ai_get_local_credential(provider_id: String) -> Result<Option<String>, String> {
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    Ok(ai_read_local_credentials()?.remove(&provider_id))
}

fn map_ai_http_status(status: reqwest::StatusCode, body: &str) -> String {
    let normalized_body = body.to_lowercase();
    let mentions_invalid_credential = normalized_body.contains("api key")
        || normalized_body.contains("credential")
        || normalized_body.contains("authorization")
        || body.contains("无效")
        || body.contains("停用");
    let mentions_model =
        body.contains("模型") || body.contains("暂未开放") || normalized_body.contains("model");
    let mentions_unsupported_tools = normalized_body.contains("unsupported parameter: tools")
        || normalized_body.contains("unsupported parameter tools")
        || normalized_body.contains("does not support tools")
        || normalized_body.contains("do not support tools")
        || normalized_body.contains("not support tools")
        || normalized_body.contains("tools are not supported")
        || normalized_body.contains("tool calling")
        || normalized_body.contains("function calling");

    match status.as_u16() {
        400 => {
            if mentions_unsupported_tools {
                "unsupported-capability".to_string()
            } else if mentions_invalid_credential {
                "invalid-credential".to_string()
            } else if mentions_model {
                "model-unavailable".to_string()
            } else {
                "unsupported-capability".to_string()
            }
        }
        401 => "invalid-credential".to_string(),
        403 => {
            if mentions_model {
                "model-unavailable".to_string()
            } else if mentions_invalid_credential {
                "invalid-credential".to_string()
            } else {
                "provider-unavailable".to_string()
            }
        }
        404 => "model-unavailable".to_string(),
        408 => "request-timeout".to_string(),
        429 => "rate-limited".to_string(),
        _ => "provider-unavailable".to_string(),
    }
}

fn map_ai_transport_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "request-timeout".to_string()
    } else {
        "provider-unavailable".to_string()
    }
}

fn normalize_openai_compatible_base_url(base_url: Option<String>) -> String {
    base_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("https://api.wecodemaster.com/v1")
        .trim_end_matches('/')
        .to_string()
}

fn redact_url_origin(url: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .map(|url| url.origin().ascii_serialization())
        .ok()
}

fn redact_ai_connection_base_url(base_url: Option<String>) -> Option<String> {
    redact_url_origin(&normalize_openai_compatible_base_url(base_url))
}

fn redact_opencode_go_base_url() -> Option<String> {
    redact_url_origin(OPENCODE_GO_BASE_URL)
}

fn is_openai_responses_stream_complete(body: &str) -> bool {
    body.contains("response.completed") || body.lines().any(|line| line.trim() == "data: [DONE]")
}

async fn read_openai_responses_body(response: reqwest::Response) -> Result<String, String> {
    let is_event_stream = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.to_ascii_lowercase().contains("text/event-stream"))
        .unwrap_or(false);

    if !is_event_stream {
        return response.text().await.map_err(map_ai_transport_error);
    }

    let mut response = response;
    let mut body = String::new();

    while let Some(chunk) = response.chunk().await.map_err(map_ai_transport_error)? {
        body.push_str(&String::from_utf8_lossy(&chunk));

        if is_openai_responses_stream_complete(&body) {
            break;
        }
    }

    Ok(body)
}

fn wecode_model_candidates(model_id: &str) -> Vec<String> {
    let normalized = model_id.trim();

    if normalized == "openai/gpt-5.5" {
        return vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()];
    }

    if normalized == "gpt-5.5" {
        return vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()];
    }

    vec![normalized.to_string()]
}

#[tauri::command]
async fn ai_complete_text_chat(
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<OpenAiCompatibleChatResult, String> {
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();

    if model_id.trim().is_empty() || messages.is_empty() {
        return Err("unsupported-capability".to_string());
    }

    let credentials = ai_get_local_credential(provider_id.clone())?
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .into_iter()
        .collect::<Vec<_>>();

    if provider_id == "openai-compatible" {
        return complete_openai_compatible_text_chat_with_credentials(
            credentials,
            model_id,
            base_url,
            messages,
        )
        .await;
    }

    if provider_id == "opencode-go" {
        return complete_opencode_go_text_chat_with_credentials(credentials, model_id, messages)
            .await;
    }

    Err("unsupported-capability".to_string())
}

#[tauri::command]
async fn ai_test_connection(
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
) -> Result<AiConnectionDiagnostic, String> {
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    let endpoint_kind = if provider_id == "opencode-go" {
        "chat-completions"
    } else {
        "responses"
    };
    let redacted_base_url = if provider_id == "opencode-go" {
        redact_opencode_go_base_url()
    } else {
        redact_ai_connection_base_url(base_url.clone())
    };

    if provider_id != "openai-compatible" && provider_id != "opencode-go" {
        return Ok(AiConnectionDiagnostic {
            ok: false,
            provider_id,
            model_id,
            base_url: redacted_base_url,
            endpoint_kind: "sdk-adapter".to_string(),
            credential_source: "missing".to_string(),
            status_code: None,
            error_kind: Some("unsupported-capability".to_string()),
        });
    }

    if model_id.trim().is_empty() {
        return Ok(AiConnectionDiagnostic {
            ok: false,
            provider_id,
            model_id,
            base_url: redacted_base_url,
            endpoint_kind: endpoint_kind.to_string(),
            credential_source: "z-pet-local-file".to_string(),
            status_code: None,
            error_kind: Some("unsupported-capability".to_string()),
        });
    }

    let credential = ai_get_local_credential(provider_id.clone())?
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    let Some(api_key) = credential else {
        return Ok(AiConnectionDiagnostic {
            ok: false,
            provider_id,
            model_id,
            base_url: redacted_base_url,
            endpoint_kind: endpoint_kind.to_string(),
            credential_source: "missing".to_string(),
            status_code: None,
            error_kind: Some("missing-credential".to_string()),
        });
    };

    if provider_id == "opencode-go" {
        return Ok(test_opencode_go_connection(api_key, provider_id, model_id).await);
    }

    Ok(test_openai_compatible_connection(api_key, provider_id, model_id, base_url).await)
}

async fn test_opencode_go_connection(
    api_key: String,
    provider_id: String,
    model_id: String,
) -> AiConnectionDiagnostic {
    test_opencode_go_connection_at_base_url(api_key, provider_id, model_id, OPENCODE_GO_BASE_URL)
        .await
}

async fn test_opencode_go_connection_at_base_url(
    api_key: String,
    provider_id: String,
    model_id: String,
    base_url: &str,
) -> AiConnectionDiagnostic {
    let redacted_base_url = redact_url_origin(base_url);
    let client = match reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .timeout(AI_CONNECTION_TEST_TIMEOUT)
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url.clone(),
                endpoint_kind: "chat-completions".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: None,
                error_kind: Some("provider-unavailable".to_string()),
            };
        }
    };

    let request_body = OpenAiChatCompletionsRequest {
        model: model_id.clone(),
        messages: vec![AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "z-pet connection test".to_string(),
        }],
        stream: false,
        tools: None,
        max_tokens: Some(16),
    };

    let response = match client
        .post(opencode_go_chat_completions_url(base_url))
        .bearer_auth(&api_key)
        .json(&request_body)
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url.clone(),
                endpoint_kind: "chat-completions".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: None,
                error_kind: Some(map_ai_transport_error(error)),
            };
        }
    };

    let status = response.status();
    if status.is_success() {
        return AiConnectionDiagnostic {
            ok: true,
            provider_id,
            model_id,
            base_url: redacted_base_url.clone(),
            endpoint_kind: "chat-completions".to_string(),
            credential_source: "z-pet-local-file".to_string(),
            status_code: Some(status.as_u16()),
            error_kind: None,
        };
    }

    let response_body = response.text().await.unwrap_or_default();
    AiConnectionDiagnostic {
        ok: false,
        provider_id,
        model_id,
        base_url: redacted_base_url.clone(),
        endpoint_kind: "chat-completions".to_string(),
        credential_source: "z-pet-local-file".to_string(),
        status_code: Some(status.as_u16()),
        error_kind: Some(map_ai_http_status(status, &response_body)),
    }
}

async fn test_openai_compatible_connection(
    api_key: String,
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
) -> AiConnectionDiagnostic {
    let request_url = format!(
        "{}/responses",
        normalize_openai_compatible_base_url(base_url.clone())
    );
    let client = match reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .timeout(AI_CONNECTION_TEST_TIMEOUT)
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redact_ai_connection_base_url(base_url),
                endpoint_kind: "responses".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: None,
                error_kind: Some("provider-unavailable".to_string()),
            };
        }
    };
    let mut last_status_code = None;
    let mut last_error_kind = Some("model-unavailable".to_string());

    for candidate_model_id in wecode_model_candidates(&model_id).iter() {
        let request_body = OpenAiConnectionTestResponsesRequest {
            model: candidate_model_id.to_string(),
            input: vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "z-pet connection test".to_string(),
            }],
            store: false,
            stream: false,
        };

        let response = match client
            .post(&request_url)
            .bearer_auth(&api_key)
            .json(&request_body)
            .send()
            .await
        {
            Ok(response) => response,
            Err(error) => {
                return AiConnectionDiagnostic {
                    ok: false,
                    provider_id,
                    model_id,
                    base_url: redact_ai_connection_base_url(base_url),
                    endpoint_kind: "responses".to_string(),
                    credential_source: "z-pet-local-file".to_string(),
                    status_code: None,
                    error_kind: Some(map_ai_transport_error(error)),
                };
            }
        };

        let status = response.status();
        if status.is_success() {
            return AiConnectionDiagnostic {
                ok: true,
                provider_id,
                model_id,
                base_url: redact_ai_connection_base_url(base_url),
                endpoint_kind: "responses".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: Some(status.as_u16()),
                error_kind: None,
            };
        }

        let response_body = response.text().await.unwrap_or_default();
        let error_kind = map_ai_http_status(status, &response_body);
        last_status_code = Some(status.as_u16());
        last_error_kind = Some(error_kind.clone());

        if error_kind != "model-unavailable" {
            break;
        }
    }

    AiConnectionDiagnostic {
        ok: false,
        provider_id,
        model_id,
        base_url: redact_ai_connection_base_url(base_url),
        endpoint_kind: "responses".to_string(),
        credential_source: "z-pet-local-file".to_string(),
        status_code: last_status_code,
        error_kind: last_error_kind,
    }
}

async fn complete_opencode_go_text_chat_with_credentials(
    credentials: Vec<String>,
    model_id: String,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<OpenAiCompatibleChatResult, String> {
    if credentials.is_empty() {
        return Err("missing-credential".to_string());
    }

    let mut last_error = "invalid-credential".to_string();

    for credential in credentials.iter() {
        match complete_opencode_go_text_chat(
            credential.to_string(),
            model_id.clone(),
            messages.clone(),
        )
        .await
        {
            Ok(result) => return Ok(result),
            Err(error) if error == "invalid-credential" => {
                last_error = error;
            }
            Err(error) => return Err(error),
        }
    }

    Err(last_error)
}

async fn complete_opencode_go_text_chat(
    api_key: String,
    model_id: String,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<OpenAiCompatibleChatResult, String> {
    complete_opencode_go_text_chat_at_base_url(api_key, model_id, messages, OPENCODE_GO_BASE_URL)
        .await
}

async fn complete_opencode_go_text_chat_at_base_url(
    api_key: String,
    model_id: String,
    messages: Vec<AiTextOnlyChatMessage>,
    base_url: &str,
) -> Result<OpenAiCompatibleChatResult, String> {
    let client = reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| "provider-unavailable".to_string())?;
    let mut include_tools = supports_opencode_go_pet_action_tools(&model_id);

    loop {
        let request_body = OpenAiChatCompletionsRequest {
            model: model_id.clone(),
            messages: messages.clone(),
            stream: false,
            tools: if include_tools {
                Some(vec![create_suggest_pet_action_chat_completions_tool()])
            } else {
                None
            },
            max_tokens: None,
        };
        let response = client
            .post(opencode_go_chat_completions_url(base_url))
            .bearer_auth(&api_key)
            .json(&request_body)
            .send()
            .await
            .map_err(|_| "provider-unavailable".to_string())?;
        let status = response.status();
        let body = response.text().await.map_err(map_ai_transport_error)?;

        if !status.is_success() {
            let status_error = map_ai_http_status(status, &body);
            if include_tools && status_error == "unsupported-capability" {
                include_tools = false;
                continue;
            }

            return Err(status_error);
        }

        let response = serde_json::from_str::<OpenAiChatCompletionsResponse>(&body)
            .map_err(|_| "provider-unavailable".to_string())?;
        let pet_action_suggestions = if include_tools {
            extract_openai_chat_completions_pet_action_suggestions(&response)
        } else {
            Vec::new()
        };
        let text = extract_openai_chat_completions_text(response);

        if text.trim().is_empty() && pet_action_suggestions.is_empty() {
            return Err("provider-unavailable".to_string());
        }

        return Ok(OpenAiCompatibleChatResult {
            text,
            pet_action_suggestions,
        });
    }
}

fn opencode_go_chat_completions_url(base_url: &str) -> String {
    format!("{}/chat/completions", base_url.trim_end_matches('/'))
}

fn supports_opencode_go_pet_action_tools(model_id: &str) -> bool {
    matches!(
        model_id.trim().to_lowercase().as_str(),
        "glm-5"
            | "glm-5.1"
            | "kimi-k2.5"
            | "kimi-k2.6"
            | "mimo-v2-pro"
            | "mimo-v2-omni"
            | "mimo-v2.5-pro"
            | "mimo-v2.5"
            | "deepseek-v4-pro"
            | "deepseek-v4-flash"
    )
}

fn extract_openai_chat_completions_text(response: OpenAiChatCompletionsResponse) -> String {
    response
        .choices
        .into_iter()
        .filter_map(|choice| {
            choice
                .message
                .content
                .filter(|text| !text.trim().is_empty())
                .or_else(|| {
                    choice
                        .message
                        .reasoning_content
                        .filter(|text| !text.trim().is_empty())
                })
        })
        .collect::<Vec<_>>()
        .join("")
}

fn extract_openai_chat_completions_pet_action_suggestions(
    response: &OpenAiChatCompletionsResponse,
) -> Vec<OpenAiPetActionSuggestion> {
    response
        .choices
        .iter()
        .flat_map(|choice| {
            choice
                .message
                .tool_calls
                .iter()
                .flat_map(|tool_calls| tool_calls.iter())
        })
        .filter_map(|tool_call| {
            let function = tool_call.function.as_ref()?;
            if function.name.as_deref() != Some("suggest_pet_action") {
                return None;
            }

            parse_openai_pet_action_suggestion_arguments(function.arguments.as_deref()?)
        })
        .collect()
}

async fn complete_openai_compatible_text_chat_with_credentials(
    credentials: Vec<String>,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<OpenAiCompatibleChatResult, String> {
    if credentials.is_empty() {
        return Err("missing-credential".to_string());
    }

    let mut last_error = "invalid-credential".to_string();

    for credential in credentials.iter() {
        match complete_openai_compatible_text_chat(
            credential.to_string(),
            model_id.clone(),
            base_url.clone(),
            messages.clone(),
        )
        .await
        {
            Ok(text) => return Ok(text),
            Err(error) if error == "invalid-credential" => {
                last_error = error;
            }
            Err(error) => return Err(error),
        }
    }

    Err(last_error)
}

async fn complete_openai_compatible_text_chat(
    api_key: String,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<OpenAiCompatibleChatResult, String> {
    let request_url = format!(
        "{}/responses",
        normalize_openai_compatible_base_url(base_url)
    );
    let client = reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| "provider-unavailable".to_string())?;
    let candidates = wecode_model_candidates(&model_id);
    let mut last_status_error = "model-unavailable".to_string();

    for candidate_model_id in candidates.iter() {
        let mut include_tools = true;

        loop {
            let request_body = OpenAiResponsesRequest {
                model: candidate_model_id.to_string(),
                input: messages.clone(),
                reasoning: OpenAiResponsesReasoning {
                    effort: "high".to_string(),
                },
                tools: if include_tools {
                    Some(vec![create_suggest_pet_action_tool()])
                } else {
                    None
                },
                store: false,
                stream: true,
            };
            let response = client
                .post(&request_url)
                .bearer_auth(&api_key)
                .json(&request_body)
                .send()
                .await
                .map_err(|_| "provider-unavailable".to_string())?;

            if response.status().is_success() {
                let body = read_openai_responses_body(response).await?;
                let text = extract_openai_responses_stream_text(&body).or_else(|| {
                    serde_json::from_str::<OpenAiResponsesResponse>(&body)
                        .ok()
                        .map(extract_openai_responses_text)
                        .filter(|text| !text.trim().is_empty())
                });
                let pet_action_suggestions = if include_tools {
                    extract_openai_pet_action_suggestions(&body)
                } else {
                    Vec::new()
                };

                if let Some(text) = text {
                    return Ok(OpenAiCompatibleChatResult {
                        text,
                        pet_action_suggestions,
                    });
                }

                if !pet_action_suggestions.is_empty() {
                    return Ok(OpenAiCompatibleChatResult {
                        text: String::new(),
                        pet_action_suggestions,
                    });
                }

                return Err("provider-unavailable".to_string());
            }

            let status = response.status();
            let response_body = response.text().await.unwrap_or_default();
            let status_error = map_ai_http_status(status, &response_body);
            last_status_error = status_error.clone();

            if include_tools && status_error == "unsupported-capability" {
                include_tools = false;
                continue;
            }

            if status_error != "model-unavailable" {
                return Err(status_error);
            }

            break;
        }
    }

    Err(last_status_error)
}

fn extract_openai_responses_text(response: OpenAiResponsesResponse) -> String {
    if let Some(output_text) = response.output_text.filter(|text| !text.is_empty()) {
        return output_text;
    }

    response
        .output
        .unwrap_or_default()
        .into_iter()
        .flat_map(|item| item.content.unwrap_or_default())
        .filter_map(|part| part.text)
        .collect::<Vec<_>>()
        .join("")
}

fn create_suggest_pet_action_tool() -> OpenAiResponsesTool {
    OpenAiResponsesTool {
        tool_type: "function".to_string(),
        name: "suggest_pet_action".to_string(),
        description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
            .to_string(),
        parameters: create_suggest_pet_action_parameters(),
    }
}

fn create_suggest_pet_action_chat_completions_tool() -> OpenAiChatCompletionsTool {
    OpenAiChatCompletionsTool {
        tool_type: "function".to_string(),
        function: OpenAiChatCompletionsFunctionTool {
            name: "suggest_pet_action".to_string(),
            description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
                .to_string(),
            parameters: create_suggest_pet_action_parameters(),
        },
    }
}

fn create_suggest_pet_action_parameters() -> Value {
    serde_json::json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["actionToken"],
        "properties": {
            "actionToken": {
                "type": "string",
                "enum": [
                    "feedback-head-pat",
                    "feedback-shy",
                    "rest-phone",
                    "rest-tiptoe",
                    "rest-popsicle",
                    "rest-looking",
                    "expression",
                    "expression-singing",
                    "expression-crying",
                    "expression-angry"
                ],
                "description": "Controlled semantic pet action token for a safe, visible desktop pet expression or action group."
            },
            "emotion": {
                "type": "string",
                "enum": ["happy", "sad", "shy", "confused", "sleepy", "neutral"]
            },
            "intensity": {
                "type": "string",
                "enum": ["low", "medium", "high"]
            },
            "durationHintMs": {
                "type": "integer",
                "minimum": 1,
                "maximum": 30000
            },
            "interruptPolicy": {
                "type": "string",
                "enum": ["never", "if-idle", "if-lower-priority"]
            },
            "fallbackEmotion": {
                "type": "string",
                "enum": ["happy", "sad", "shy", "confused", "sleepy", "neutral"]
            },
            "confidence": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
            }
        }
    })
}

fn extract_openai_pet_action_suggestions(body: &str) -> Vec<OpenAiPetActionSuggestion> {
    let Ok(value) = serde_json::from_str::<Value>(body) else {
        return extract_openai_pet_action_suggestions_from_stream(body);
    };

    let mut suggestions = Vec::new();
    collect_openai_pet_action_suggestions_from_value(&value, &mut suggestions);
    suggestions
}

fn extract_openai_pet_action_suggestions_from_stream(body: &str) -> Vec<OpenAiPetActionSuggestion> {
    let mut suggestions = Vec::new();

    for line in body.lines() {
        let Some(data) = line.strip_prefix("data: ") else {
            continue;
        };
        let Ok(event) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        collect_openai_pet_action_suggestions_from_value(&event, &mut suggestions);
    }

    suggestions
}

fn collect_openai_pet_action_suggestions_from_value(
    value: &Value,
    suggestions: &mut Vec<OpenAiPetActionSuggestion>,
) {
    match value {
        Value::Array(items) => {
            for item in items {
                collect_openai_pet_action_suggestions_from_value(item, suggestions);
            }
        }
        Value::Object(object) => {
            if object
                .get("name")
                .and_then(Value::as_str)
                .is_some_and(|name| name == "suggest_pet_action")
            {
                if let Some(arguments) = object.get("arguments").and_then(Value::as_str) {
                    if let Some(suggestion) =
                        parse_openai_pet_action_suggestion_arguments(arguments)
                    {
                        suggestions.push(suggestion);
                    }
                }
            }

            for nested in object.values() {
                collect_openai_pet_action_suggestions_from_value(nested, suggestions);
            }
        }
        _ => {}
    }
}

fn parse_openai_pet_action_suggestion_arguments(
    arguments: &str,
) -> Option<OpenAiPetActionSuggestion> {
    let Ok(value) = serde_json::from_str::<Value>(arguments) else {
        return None;
    };
    let object = value.as_object()?;

    let action_token = object
        .get("actionToken")
        .and_then(Value::as_str)
        .map(str::to_string);
    let emotion = object
        .get("emotion")
        .and_then(Value::as_str)
        .filter(|value| is_pet_emotion(value))
        .map(str::to_string);
    let intensity = object
        .get("intensity")
        .and_then(Value::as_str)
        .filter(|value| is_pet_intensity(value))
        .map(str::to_string);
    let duration_hint_ms = object.get("durationHintMs").and_then(Value::as_u64);
    let interrupt_policy = object
        .get("interruptPolicy")
        .and_then(Value::as_str)
        .filter(|value| is_pet_interrupt_policy(value))
        .map(str::to_string);
    let fallback_emotion = object
        .get("fallbackEmotion")
        .and_then(Value::as_str)
        .filter(|value| is_pet_emotion(value))
        .map(str::to_string);
    let confidence = object
        .get("confidence")
        .and_then(Value::as_f64)
        .filter(|value| (0.0..=1.0).contains(value));

    if action_token.is_none()
        && emotion.is_none()
        && intensity.is_none()
        && duration_hint_ms.is_none()
        && interrupt_policy.is_none()
        && fallback_emotion.is_none()
        && confidence.is_none()
    {
        return None;
    }

    Some(OpenAiPetActionSuggestion {
        action_token,
        emotion,
        intensity,
        duration_hint_ms,
        interrupt_policy,
        fallback_emotion,
        confidence,
    })
}

fn is_pet_emotion(value: &str) -> bool {
    matches!(
        value,
        "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
    )
}

fn is_pet_intensity(value: &str) -> bool {
    matches!(value, "low" | "medium" | "high")
}

fn is_pet_interrupt_policy(value: &str) -> bool {
    matches!(value, "never" | "if-idle" | "if-lower-priority")
}

fn extract_openai_responses_stream_text(body: &str) -> Option<String> {
    let mut deltas = Vec::new();
    let mut done_text: Option<String> = None;

    for line in body.lines() {
        let Some(data) = line.strip_prefix("data: ") else {
            continue;
        };
        let Ok(event) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        let event_type = event.get("type").and_then(Value::as_str);

        if event_type == Some("response.output_text.delta") {
            if let Some(delta) = event.get("delta").and_then(Value::as_str) {
                deltas.push(delta.to_string());
            }
            continue;
        }

        if event_type == Some("response.output_text.done") {
            done_text = event
                .get("text")
                .and_then(Value::as_str)
                .map(str::to_string);
        }
    }

    let text = if deltas.is_empty() {
        done_text.unwrap_or_default()
    } else {
        deltas.join("")
    };

    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

fn resolve_suite_package_write_path(path: &str, byte_len: usize) -> Result<PathBuf, String> {
    if path.is_empty()
        || path.contains('\0')
        || byte_len == 0
        || byte_len > MAX_SUITE_PACKAGE_FILE_BYTES
    {
        return Err("Invalid suite package export path or payload".to_string());
    }

    let package_path = Path::new(path);
    if !matches!(
        package_path
            .extension()
            .and_then(|extension| extension.to_str()),
        Some("zpet")
    ) {
        return Err("Suite package export path must end with .zpet".to_string());
    }

    let parent = package_path
        .parent()
        .ok_or_else(|| "Invalid suite package export parent".to_string())?;
    let canonical_parent = parent.canonicalize().map_err(|error| error.to_string())?;
    if !canonical_parent.is_dir() {
        return Err("Suite package export parent was not found".to_string());
    }

    if package_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Suite package export path must not be a symlink".to_string());
    }

    let file_name = package_path
        .file_name()
        .ok_or_else(|| "Invalid suite package export file name".to_string())?;
    Ok(canonical_parent.join(file_name))
}

fn resolve_suite_package_read_path(path: &str) -> Result<PathBuf, String> {
    if path.is_empty() || path.contains('\0') {
        return Err("Invalid suite package import path".to_string());
    }

    let package_path = Path::new(path);
    if !matches!(
        package_path
            .extension()
            .and_then(|extension| extension.to_str()),
        Some("zpet")
    ) {
        return Err("Suite package import path must end with .zpet".to_string());
    }

    let metadata = package_path.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file()
        || metadata.len() == 0
        || metadata.len() as usize > MAX_SUITE_PACKAGE_FILE_BYTES
    {
        return Err("Invalid suite package import file".to_string());
    }

    if package_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Suite package import path must not be a symlink".to_string());
    }

    package_path
        .canonicalize()
        .map_err(|error| error.to_string())
}

fn app_data_asset_index_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_asset_root(app_handle)?.join(APP_DATA_ASSET_INDEX_FILE))
}

fn app_data_asset_root(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join(APP_DATA_ASSET_ROOT_DIRECTORY))
}

fn pet_window_state_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join(PET_WINDOW_STATE_FILE))
}

fn sanitize_pet_window_position(position: PetWindowPosition) -> Option<PetWindowPosition> {
    if !position.x.is_finite()
        || !position.y.is_finite()
        || position.x.abs() > 100_000.0
        || position.y.abs() > 100_000.0
    {
        return None;
    }

    Some(PetWindowPosition {
        x: position.x.round(),
        y: position.y.round(),
    })
}

fn read_pet_window_state_file(path: &Path) -> Result<PetWindowState, String> {
    if !path.exists() {
        return Ok(PetWindowState::default());
    }

    let content = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let mut state: PetWindowState =
        serde_json::from_str(&content).map_err(|error| error.to_string())?;
    state.position = state.position.and_then(sanitize_pet_window_position);

    Ok(state)
}

fn is_pet_window_position_visible(
    position: PetWindowPosition,
    window_size: WindowSize,
    desktop_areas: &[DesktopRect],
) -> bool {
    if window_size.width <= 0.0 || window_size.height <= 0.0 || desktop_areas.is_empty() {
        return true;
    }

    let window_left = position.x;
    let window_top = position.y;
    let window_right = position.x + window_size.width;
    let window_bottom = position.y + window_size.height;

    desktop_areas.iter().any(|area| {
        let area_left = area.x;
        let area_top = area.y;
        let area_right = area.x + area.width;
        let area_bottom = area.y + area.height;

        window_left >= area_left
            && window_top >= area_top
            && window_right <= area_right
            && window_bottom <= area_bottom
    })
}

fn resolve_main_window_size(app_handle: &tauri::AppHandle) -> WindowSize {
    app_handle
        .get_webview_window("main")
        .and_then(|window| window.outer_size().ok())
        .map(|size| WindowSize {
            width: size.width as f64,
            height: size.height as f64,
        })
        .unwrap_or(WindowSize {
            width: 360.0,
            height: 480.0,
        })
}

fn resolve_desktop_work_areas(app_handle: &tauri::AppHandle) -> Result<Vec<DesktopRect>, String> {
    Ok(app_handle
        .available_monitors()
        .map_err(|error| error.to_string())?
        .into_iter()
        .map(|monitor| {
            let work_area = monitor.work_area();
            DesktopRect {
                x: work_area.position.x as f64,
                y: work_area.position.y as f64,
                width: work_area.size.width as f64,
                height: work_area.size.height as f64,
            }
        })
        .collect())
}

fn sanitize_pet_window_state_for_current_desktop(
    app_handle: &tauri::AppHandle,
    mut state: PetWindowState,
) -> Result<PetWindowState, String> {
    let Some(position) = state.position else {
        return Ok(state);
    };
    let window_size = resolve_main_window_size(app_handle);
    let desktop_areas = resolve_desktop_work_areas(app_handle)?;

    if !is_pet_window_position_visible(position, window_size, &desktop_areas) {
        state.position = None;
    }

    Ok(state)
}

fn write_pet_window_state_file(
    path: &Path,
    position: Option<PetWindowPosition>,
) -> Result<(), String> {
    let state = PetWindowState {
        position: position.and_then(sanitize_pet_window_position),
    };
    let parent = path
        .parent()
        .ok_or_else(|| "Invalid pet window state path".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let json = serde_json::to_string_pretty(&state).map_err(|error| error.to_string())?;
    fs::write(path, json).map_err(|error| error.to_string())
}

fn restore_main_window_position(app: &mut tauri::App) -> Result<(), String> {
    let state = read_pet_window_state(app.handle().clone())?;
    let Some(position) = state.position else {
        return Ok(());
    };
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };

    window
        .set_position(tauri::PhysicalPosition::new(
            position.x as i32,
            position.y as i32,
        ))
        .map_err(|error| error.to_string())
}

fn is_safe_app_data_asset_path(path: &str) -> bool {
    if path.is_empty() || path.len() > 512 || path.contains('\0') {
        return false;
    }

    let candidate = Path::new(path);
    if candidate.is_absolute() {
        return false;
    }

    let mut has_components = false;
    for component in candidate.components() {
        match component {
            Component::Normal(_) => {
                has_components = true;
            }
            _ => return false,
        }
    }

    has_components
        && matches!(
            candidate
                .extension()
                .and_then(|extension| extension.to_str()),
            Some("png" | "webp")
        )
}

fn create_app_data_asset_staging_id(attempt: u8) -> String {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);

    format!("stage-{}-{}-{}", timestamp, std::process::id(), attempt)
}

fn is_safe_app_data_asset_staging_id(staging_id: &str) -> bool {
    !staging_id.is_empty()
        && staging_id.len() <= 128
        && staging_id.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '~' | '-')
        })
        && !staging_id.contains("..")
}

fn ensure_app_data_asset_staging_parent(root: &Path) -> Result<PathBuf, String> {
    fs::create_dir_all(root).map_err(|error| error.to_string())?;

    let staging_parent = root.join(APP_DATA_ASSET_STAGING_DIRECTORY);
    match staging_parent.symlink_metadata() {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err("App data asset staging directory must not be a symlink".to_string());
        }
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => return Err("App data asset staging path must be a directory".to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir(&staging_parent).map_err(|error| error.to_string())?;
        }
        Err(error) => return Err(error.to_string()),
    }

    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let canonical_staging_parent = staging_parent
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !canonical_staging_parent.starts_with(&canonical_root) {
        return Err("App data asset staging directory escaped the asset root".to_string());
    }

    Ok(staging_parent)
}

fn ensure_app_data_asset_staging_root(root: &Path, staging_id: &str) -> Result<PathBuf, String> {
    if !is_safe_app_data_asset_staging_id(staging_id) {
        return Err("Invalid app data asset staging id".to_string());
    }

    let staging_parent = ensure_app_data_asset_staging_parent(root)?;
    let staging_root = staging_parent.join(staging_id);

    match staging_root.symlink_metadata() {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err("App data asset staging directory must not be a symlink".to_string());
        }
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => return Err("App data asset staging path must be a directory".to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir(&staging_root).map_err(|error| error.to_string())?;
        }
        Err(error) => return Err(error.to_string()),
    }

    let canonical_staging_parent = staging_parent
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let canonical_staging_root = staging_root
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !canonical_staging_root.starts_with(&canonical_staging_parent) {
        return Err("App data asset staging directory escaped the staging root".to_string());
    }

    Ok(staging_root)
}

fn resolve_app_data_asset_write_path(root: &Path, path: &str) -> Result<PathBuf, String> {
    let asset_path = root.join(path);
    let parent = asset_path
        .parent()
        .ok_or_else(|| "Invalid app data asset parent".to_string())?;

    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let canonical_parent = parent.canonicalize().map_err(|error| error.to_string())?;
    if !canonical_parent.starts_with(&canonical_root) {
        return Err("App data asset path escaped the asset root".to_string());
    }

    if asset_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("App data asset path must not be a symlink".to_string());
    }

    Ok(asset_path)
}

fn resolve_app_data_staged_asset_write_path(
    root: &Path,
    staging_id: &str,
    path: &str,
) -> Result<PathBuf, String> {
    if !is_safe_app_data_asset_staging_id(staging_id) || !is_safe_app_data_asset_path(path) {
        return Err("Invalid app data staged asset path".to_string());
    }

    let staging_root = ensure_app_data_asset_staging_root(root, staging_id)?;
    let staged_path = staging_root.join(path);
    let parent = staged_path
        .parent()
        .ok_or_else(|| "Invalid app data staged asset parent".to_string())?;

    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let canonical_staging_root = staging_root
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let canonical_parent = parent.canonicalize().map_err(|error| error.to_string())?;
    if !canonical_parent.starts_with(&canonical_staging_root) {
        return Err("App data staged asset path escaped the staging root".to_string());
    }

    if staged_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("App data staged asset path must not be a symlink".to_string());
    }

    Ok(staged_path)
}

fn commit_app_data_staged_asset_path(
    root: &Path,
    staging_id: &str,
    path: &str,
) -> Result<PathBuf, String> {
    if !is_safe_app_data_asset_staging_id(staging_id) || !is_safe_app_data_asset_path(path) {
        return Err("Invalid app data staged asset path".to_string());
    }

    let staging_root = ensure_app_data_asset_staging_root(root, staging_id)?;
    let staged_path = staging_root.join(path);

    match staged_path.symlink_metadata() {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err("App data staged asset path must not be a symlink".to_string());
        }
        Ok(metadata) if metadata.is_file() => {}
        Ok(_) => return Err("App data staged asset file was not found".to_string()),
        Err(error) => return Err(error.to_string()),
    }

    let canonical_staging_root = staging_root
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let canonical_staged_path = staged_path
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !canonical_staged_path.starts_with(&canonical_staging_root) {
        return Err("App data staged asset path escaped the staging root".to_string());
    }

    let asset_path = resolve_app_data_asset_write_path(root, path)?;
    fs::rename(&staged_path, &asset_path).map_err(|error| error.to_string())?;
    if staging_root.exists() {
        fs::remove_dir_all(&staging_root).map_err(|error| error.to_string())?;
    }
    remove_empty_app_data_asset_parent_dirs(root, staging_root.parent());

    Ok(asset_path)
}

fn resolve_app_data_asset_read_path(root: &Path, path: &str) -> Result<PathBuf, String> {
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let asset_path = root.join(path);
    let canonical_asset_path = asset_path
        .canonicalize()
        .map_err(|error| error.to_string())?;

    if !canonical_asset_path.starts_with(&canonical_root) {
        return Err("App data asset path escaped the asset root".to_string());
    }

    let metadata = fs::metadata(&canonical_asset_path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("App data asset file was not found".to_string());
    }

    if metadata.len() > MAX_APP_DATA_ASSET_FILE_BYTES {
        return Err("App data asset file is too large".to_string());
    }

    Ok(canonical_asset_path)
}

fn resolve_app_data_asset_delete_path(root: &Path, path: &str) -> Result<Option<PathBuf>, String> {
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let asset_path = root.join(path);

    match asset_path.symlink_metadata() {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err("App data asset path must not be a symlink".to_string());
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(None);
        }
        Err(error) => return Err(error.to_string()),
    }

    let canonical_asset_path = asset_path
        .canonicalize()
        .map_err(|error| error.to_string())?;

    if !canonical_asset_path.starts_with(&canonical_root) {
        return Err("App data asset path escaped the asset root".to_string());
    }

    let metadata = fs::metadata(&canonical_asset_path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("App data asset file was not found".to_string());
    }

    Ok(Some(canonical_asset_path))
}

fn remove_empty_app_data_asset_parent_dirs(root: &Path, parent: Option<&Path>) {
    let Ok(canonical_root) = root.canonicalize() else {
        return;
    };
    let mut current_parent = parent.map(Path::to_path_buf);

    while let Some(directory) = current_parent {
        if directory == canonical_root || !directory.starts_with(&canonical_root) {
            break;
        }

        match fs::remove_dir(&directory) {
            Ok(()) => {
                current_parent = directory.parent().map(Path::to_path_buf);
            }
            Err(_) => break,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::mpsc;
    use std::thread;
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);
    fn create_test_root() -> PathBuf {
        let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
        let unique_name = format!(
            "z-pet-test-{}-{}-{}",
            std::process::id(),
            counter,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("system time should be after unix epoch")
                .as_nanos()
        );
        let root = std::env::temp_dir().join(unique_name);
        fs::create_dir_all(&root).expect("test root should be created");
        root
    }

    #[test]
    fn local_credentials_file_round_trips_sanitized_provider_keys() {
        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        let mut credentials = HashMap::new();
        credentials.insert("openai".to_string(), " stored-openai-key ".to_string());
        credentials.insert("anthropic".to_string(), "   ".to_string());

        write_local_credentials_file(&path, credentials).expect("credentials should be written");

        let stored = fs::read_to_string(&path).expect("credentials file should exist");
        assert!(stored.contains("\"version\": 1"));
        assert!(stored.contains("\"providers\""));
        assert!(stored.contains("stored-openai-key"));
        assert!(!stored.contains(" stored-openai-key "));
        assert_eq!(
            read_local_credentials_file(&path).expect("credentials should be read"),
            HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn local_credentials_file_round_trips_opencode_go_provider_keys() {
        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        let mut credentials = HashMap::new();
        credentials.insert(
            "opencode-go".to_string(),
            " stored-opencode-go-key ".to_string(),
        );

        write_local_credentials_file(&path, credentials).expect("credentials should be written");

        assert_eq!(
            read_local_credentials_file(&path).expect("credentials should be read"),
            HashMap::from([(
                "opencode-go".to_string(),
                "stored-opencode-go-key".to_string()
            )])
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn local_credentials_file_ignores_unknown_blank_and_non_api_key_entries() {
        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        fs::write(
            &path,
            r#"{
  "version": 1,
  "providers": {
    "openai": { "type": "apiKey", "value": " stored-openai-key " },
    "anthropic": { "type": "apiKey", "value": "   " },
    "gemini": { "type": "oauth", "value": "ignored-token" },
    "unknown": { "type": "apiKey", "value": "ignored-key" }
  }
}
"#,
        )
        .expect("credentials fixture should be written");

        assert_eq!(
            read_local_credentials_file(&path).expect("credentials should be read"),
            HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn local_credentials_read_rejects_symlinked_parent_directory() {
        let root = create_test_root();
        let real_credentials_root = root.join("real-zpet");
        fs::create_dir_all(&real_credentials_root).expect("real credentials dir should exist");
        let symlink_credentials_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);

        #[cfg(unix)]
        std::os::unix::fs::symlink(&real_credentials_root, &symlink_credentials_root)
            .expect("credentials dir symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(&real_credentials_root, &symlink_credentials_root)
            .expect("credentials dir symlink should be created");

        let path = symlink_credentials_root.join(AI_LOCAL_CREDENTIALS_FILE);
        fs::write(
            real_credentials_root.join(AI_LOCAL_CREDENTIALS_FILE),
            r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"stored-openai-key"}}}"#,
        )
        .expect("credentials fixture should be written through real directory");

        assert!(read_local_credentials_file(&path).is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn local_credentials_read_tightens_existing_file_and_directory_permissions() {
        use std::os::unix::fs::PermissionsExt;

        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        fs::write(
            &path,
            r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"stored-openai-key"}}}"#,
        )
        .expect("credentials fixture should be written");
        fs::set_permissions(&root, fs::Permissions::from_mode(0o755))
            .expect("wide directory permissions should be set");
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644))
            .expect("wide file permissions should be set");

        let credentials = read_local_credentials_file(&path).expect("credentials should be read");

        assert_eq!(
            credentials,
            HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
        );
        assert_eq!(
            fs::metadata(&root)
                .expect("directory metadata should be readable")
                .permissions()
                .mode()
                & 0o777,
            0o700,
        );
        assert_eq!(
            fs::metadata(&path)
                .expect("file metadata should be readable")
                .permissions()
                .mode()
                & 0o777,
            0o600,
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn wecode_model_candidates_try_prefixed_and_direct_model_ids() {
        assert_eq!(
            wecode_model_candidates("openai/gpt-5.5"),
            vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()]
        );
        assert_eq!(
            wecode_model_candidates("gpt-5.5"),
            vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()]
        );
        assert_eq!(
            wecode_model_candidates("custom-model"),
            vec!["custom-model".to_string()]
        );
    }

    #[test]
    fn http_400_errors_are_classified_by_body_instead_of_provider_availability() {
        assert_eq!(
            map_ai_http_status(
                reqwest::StatusCode::BAD_REQUEST,
                "{\"error\":\"model gpt-5.5 does not exist\"}"
            ),
            "model-unavailable"
        );
        assert_eq!(
            map_ai_http_status(
                reqwest::StatusCode::BAD_REQUEST,
                "{\"error\":\"unsupported parameter reasoning\"}"
            ),
            "unsupported-capability"
        );
    }

    #[test]
    fn http_500_errors_remain_provider_unavailable_even_when_body_mentions_model() {
        assert_eq!(
            map_ai_http_status(
                reqwest::StatusCode::INTERNAL_SERVER_ERROR,
                "{\"error\":\"upstream model worker crashed\"}"
            ),
            "provider-unavailable"
        );
    }

    #[test]
    fn openai_compatible_chat_uses_responses_api_and_retries_prefixed_model_after_404() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                404,
                "{\"error\":\"missing model\"}",
                &request_sender,
            );
            respond_to_chat_request(
                &listener,
                200,
                "{\"output\":[{\"content\":[{\"type\":\"output_text\",\"text\":\"fallback works\"}]}]}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "openai/gpt-5.5".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
            }],
        ));

        assert_eq!(
            result.expect("fallback request should succeed").text,
            "fallback works"
        );
        let first_request = request_receiver
            .recv()
            .expect("first request should be captured");
        let second_request = request_receiver
            .recv()
            .expect("second request should be captured");
        assert_eq!(first_request.path, "/v1/responses");
        assert_eq!(second_request.path, "/v1/responses");
        assert!(first_request.headers.contains("user-agent: z-pet/0.1.0"));
        assert_eq!(first_request.body["model"], "gpt-5.5");
        assert_eq!(second_request.body["model"], "openai/gpt-5.5");
        assert_eq!(second_request.body["input"][0]["role"], "user");
        assert_eq!(second_request.body["input"][0]["content"], "hello");
        assert_eq!(second_request.body["reasoning"]["effort"], "high");
        assert_eq!(second_request.body["store"], false);
        assert_eq!(second_request.body["stream"], true);
        assert_eq!(second_request.body["tools"][0]["type"], "function");
        assert_eq!(
            second_request.body["tools"][0]["name"],
            "suggest_pet_action"
        );
        assert!(second_request.body.get("messages").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_extracts_pet_action_tool_calls_from_response_output() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "{\"output\":[{\"type\":\"function_call\",\"name\":\"suggest_pet_action\",\"arguments\":\"{\\\"actionToken\\\":\\\"expression\\\",\\\"emotion\\\":\\\"happy\\\",\\\"intensity\\\":\\\"medium\\\",\\\"fallbackEmotion\\\":\\\"happy\\\",\\\"confidence\\\":0.9,\\\"tool_call_id\\\":\\\"provider-call-1\\\"}\"},{\"content\":[{\"type\":\"output_text\",\"text\":\"可以呀\"}]}]}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "gpt-5.5".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "播放动作".to_string(),
            }],
        ))
        .expect("tool call response should succeed");

        assert_eq!(result.text, "可以呀");
        assert_eq!(result.pet_action_suggestions.len(), 1);
        assert_eq!(
            result.pet_action_suggestions[0].action_token,
            Some("expression".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].emotion,
            Some("happy".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].intensity,
            Some("medium".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].fallback_emotion,
            Some("happy".to_string())
        );
        assert_eq!(result.pet_action_suggestions[0].confidence, Some(0.9));
        assert!(!serde_json::to_string(&result)
            .expect("result should serialize")
            .contains("tool_call_id"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.body["tools"][0]["name"], "suggest_pet_action");
        assert!(request.body["tools"][0]["description"]
            .as_str()
            .expect("tool description should be a string")
            .contains("only when the user explicitly asks"));
        assert!(request.body["tools"][0]["description"]
            .as_str()
            .expect("tool description should be a string")
            .contains("Do not call this tool for follow-up questions"));
        assert_eq!(
            request.body["tools"][0]["parameters"]["required"],
            serde_json::json!(["actionToken"])
        );
        assert_eq!(
            request.body["tools"][0]["parameters"]["properties"]["actionToken"]["enum"],
            serde_json::json!([
                "feedback-head-pat",
                "feedback-shy",
                "rest-phone",
                "rest-tiptoe",
                "rest-popsicle",
                "rest-looking",
                "expression",
                "expression-singing",
                "expression-crying",
                "expression-angry"
            ])
        );
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_accepts_tool_only_pet_action_response() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "{\"output\":[{\"type\":\"function_call\",\"name\":\"suggest_pet_action\",\"arguments\":\"{\\\"actionToken\\\":\\\"expression\\\",\\\"emotion\\\":\\\"happy\\\",\\\"intensity\\\":\\\"medium\\\",\\\"fallbackEmotion\\\":\\\"happy\\\",\\\"confidence\\\":0.9}\"}]}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "gpt-5.5".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "播放一个表情动作".to_string(),
            }],
        ))
        .expect("tool-only action response should not be treated as provider unavailable");

        assert_eq!(result.text, "");
        assert_eq!(result.pet_action_suggestions.len(), 1);
        assert_eq!(
            result.pet_action_suggestions[0].action_token,
            Some("expression".to_string())
        );
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.body["tools"][0]["name"], "suggest_pet_action");
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_retries_without_tools_when_endpoint_rejects_tool_parameters() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                400,
                "{\"error\":\"unsupported parameter: tools\"}",
                &request_sender,
            );
            respond_to_chat_request(
                &listener,
                200,
                "{\"output_text\":\"fallback without tools works\"}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "custom-model".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
            }],
        ))
        .expect("request should retry without tools");

        assert_eq!(result.text, "fallback without tools works");
        assert!(result.pet_action_suggestions.is_empty());
        let first_request = request_receiver
            .recv()
            .expect("first request should be captured");
        let second_request = request_receiver
            .recv()
            .expect("second request should be captured");
        assert_eq!(first_request.body["tools"][0]["name"], "suggest_pet_action");
        assert!(second_request.body.get("tools").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_retries_without_tools_when_model_rejects_tool_calling() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                400,
                "{\"error\":\"this model does not support tools\"}",
                &request_sender,
            );
            respond_to_chat_request(
                &listener,
                200,
                "{\"output_text\":\"model fallback without tools works\"}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "custom-model".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
            }],
        ))
        .expect("model tool rejection should retry without tools");

        assert_eq!(result.text, "model fallback without tools works");
        let first_request = request_receiver
            .recv()
            .expect("first request should be captured");
        let second_request = request_receiver
            .recv()
            .expect("second request should be captured");
        assert_eq!(first_request.body["tools"][0]["name"], "suggest_pet_action");
        assert!(second_request.body.get("tools").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_collects_responses_stream_text_events() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"你\"}\n\nevent: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"好\"}\n\nevent: response.completed\ndata: {\"type\":\"response.completed\"}\n\n",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "gpt-5.5".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
            }],
        ));

        assert_eq!(
            result.expect("stream text should be collected").text,
            "你好"
        );
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/responses");
        assert_eq!(request.body["stream"], true);
        server.join().expect("test server should finish");
    }

    #[test]
    fn opencode_go_chat_uses_native_chat_completions_payload_with_pet_action_tool() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/zen/go/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"native opencode works"}}]}"#,
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_opencode_go_text_chat_at_base_url(
            "test-key".to_string(),
            "deepseek-v4-flash".to_string(),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
            }],
            &base_url,
        ));

        assert_eq!(
            result.expect("OpenCode Go chat should succeed").text,
            "native opencode works"
        );
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/zen/go/v1/chat/completions");
        assert!(request.headers.contains("user-agent: z-pet/0.1.0"));
        assert_eq!(request.body["model"], "deepseek-v4-flash");
        assert_eq!(request.body["messages"][0]["role"], "user");
        assert_eq!(request.body["messages"][0]["content"], "hello");
        assert_eq!(request.body["stream"], false);
        assert!(request.body.get("input").is_none());
        assert_eq!(request.body["tools"][0]["type"], "function");
        assert_eq!(
            request.body["tools"][0]["function"]["name"],
            "suggest_pet_action"
        );
        assert_eq!(
            request.body["tools"][0]["function"]["parameters"]["required"],
            serde_json::json!(["actionToken"])
        );
        assert!(request.body.get("max_tokens").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn opencode_go_chat_extracts_pet_action_tool_calls_from_chat_completions() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/zen/go/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"可以呀","tool_calls":[{"id":"call-1","type":"function","function":{"name":"suggest_pet_action","arguments":"{\"actionToken\":\"expression\",\"emotion\":\"happy\",\"intensity\":\"medium\",\"fallbackEmotion\":\"happy\",\"confidence\":0.9,\"tool_call_id\":\"provider-call-1\"}"}}]}}]}"#,
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_opencode_go_text_chat_at_base_url(
            "test-key".to_string(),
            "deepseek-v4-flash".to_string(),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "播放动作".to_string(),
            }],
            &base_url,
        ))
        .expect("OpenCode Go tool call response should succeed");

        assert_eq!(result.text, "可以呀");
        assert_eq!(result.pet_action_suggestions.len(), 1);
        assert_eq!(
            result.pet_action_suggestions[0].action_token,
            Some("expression".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].emotion,
            Some("happy".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].intensity,
            Some("medium".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].fallback_emotion,
            Some("happy".to_string())
        );
        assert_eq!(result.pet_action_suggestions[0].confidence, Some(0.9));
        assert!(!serde_json::to_string(&result)
            .expect("result should serialize")
            .contains("tool_call_id"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request.body["tools"][0]["function"]["name"],
            "suggest_pet_action"
        );
        server.join().expect("test server should finish");
    }

    #[test]
    fn opencode_go_chat_falls_back_to_reasoning_content_when_text_is_empty() {
        let response: OpenAiChatCompletionsResponse = serde_json::from_str(
            r#"{"choices":[{"message":{"role":"assistant","content":"","reasoning_content":"reasoning only"}}]}"#,
        )
        .expect("fixture should parse");

        assert_eq!(
            extract_openai_chat_completions_text(response),
            "reasoning only"
        );
    }

    #[test]
    fn opencode_go_connection_test_uses_minimal_chat_completions_payload() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/zen/go/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
                &request_sender,
            );
        });

        let diagnostic = tauri::async_runtime::block_on(test_opencode_go_connection_at_base_url(
            "test-key".to_string(),
            "opencode-go".to_string(),
            "deepseek-v4-flash".to_string(),
            &base_url,
        ));

        assert!(diagnostic.ok);
        assert_eq!(diagnostic.provider_id, "opencode-go");
        assert_eq!(diagnostic.endpoint_kind, "chat-completions");
        assert_eq!(diagnostic.credential_source, "z-pet-local-file");
        assert!(diagnostic
            .base_url
            .as_deref()
            .unwrap_or_default()
            .starts_with("http://127.0.0.1:"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/zen/go/v1/chat/completions");
        assert_eq!(request.body["model"], "deepseek-v4-flash");
        assert_eq!(request.body["messages"][0]["role"], "user");
        assert_eq!(
            request.body["messages"][0]["content"],
            "z-pet connection test"
        );
        assert_eq!(request.body["stream"], false);
        assert_eq!(request.body["max_tokens"], 16);
        assert!(request.body.get("input").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_connection_test_uses_minimal_responses_payload() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(&listener, 200, "{\"output_text\":\"ok\"}", &request_sender);
        });

        let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "custom-model".to_string(),
            Some(base_url),
        ));

        assert!(diagnostic.ok);
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/responses");
        assert!(request.headers.contains("user-agent: z-pet/0.1.0"));
        assert_eq!(request.body["model"], "custom-model");
        assert_eq!(request.body["input"][0]["role"], "user");
        assert_eq!(request.body["input"][0]["content"], "z-pet connection test");
        assert_eq!(request.body["store"], false);
        assert_eq!(request.body["stream"], false);
        assert!(request.body.get("reasoning").is_none());
        assert!(request.body.get("messages").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_responses_stream_completion_detects_completed_and_done_markers() {
        assert!(is_openai_responses_stream_complete(
            "event: response.completed\ndata: {\"type\":\"response.completed\"}\n\n"
        ));
        assert!(is_openai_responses_stream_complete("data: [DONE]\n\n"));
        assert!(!is_openai_responses_stream_complete(
            "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"你\"}\n\n"
        ));
    }

    #[test]
    fn openai_compatible_connection_test_reports_unavailable_model_without_blaming_credentials() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                403,
                "{\"error\":\"该模型暂未开放\"}",
                &request_sender,
            );
        });

        let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "custom-model".to_string(),
            Some(base_url),
        ));

        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.status_code, Some(403));
        assert_eq!(diagnostic.error_kind, Some("model-unavailable".to_string()));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/responses");
        server.join().expect("test server should finish");
    }

    struct CapturedRequest {
        path: String,
        headers: String,
        body: Value,
    }

    fn respond_to_chat_request(
        listener: &TcpListener,
        status: u16,
        body: &str,
        request_sender: &mpsc::Sender<CapturedRequest>,
    ) {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let request = read_http_request(&mut stream);
        let request_json: Value =
            serde_json::from_str(&request.body).expect("request should be JSON");
        request_sender
            .send(CapturedRequest {
                path: request.path,
                headers: request.headers,
                body: request_json,
            })
            .expect("request should send to test");
        let status_text = if status == 200 { "OK" } else { "Not Found" };
        let response = format!(
            "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            status,
            status_text,
            body.len(),
            body
        );
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    }

    struct RawHttpRequest {
        path: String,
        headers: String,
        body: String,
    }

    fn read_http_request(stream: &mut TcpStream) -> RawHttpRequest {
        let mut buffer = Vec::new();
        let mut chunk = [0_u8; 1024];

        loop {
            let bytes_read = stream.read(&mut chunk).expect("request should be readable");
            if bytes_read == 0 {
                break;
            }
            buffer.extend_from_slice(&chunk[..bytes_read]);

            if let Some(header_end) = find_header_end(&buffer) {
                let headers = String::from_utf8_lossy(&buffer[..header_end]).to_string();
                let path = headers
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .expect("request path should exist")
                    .to_string();
                let content_length = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .or_else(|| {
                        headers
                            .lines()
                            .find_map(|line| line.strip_prefix("Content-Length: "))
                    })
                    .and_then(|value| value.trim().parse::<usize>().ok())
                    .expect("request should include content-length");
                let body_start = header_end + 4;
                while buffer.len() < body_start + content_length {
                    let bytes_read = stream.read(&mut chunk).expect("body should be readable");
                    if bytes_read == 0 {
                        break;
                    }
                    buffer.extend_from_slice(&chunk[..bytes_read]);
                }
                return RawHttpRequest {
                    path,
                    headers: headers.to_ascii_lowercase(),
                    body: String::from_utf8(
                        buffer[body_start..body_start + content_length].to_vec(),
                    )
                    .expect("body should be utf8"),
                };
            }
        }

        panic!("request was not found")
    }

    fn find_header_end(buffer: &[u8]) -> Option<usize> {
        buffer.windows(4).position(|window| window == b"\r\n\r\n")
    }

    #[test]
    fn pet_window_state_round_trips_sanitized_position() {
        let root = create_test_root();
        let path = root.join(PET_WINDOW_STATE_FILE);

        write_pet_window_state_file(&path, Some(PetWindowPosition { x: 120.6, y: -88.4 }))
            .expect("window state should be written");
        let state = read_pet_window_state_file(&path).expect("window state should be read");

        assert_eq!(state.position, Some(PetWindowPosition { x: 121.0, y: -88.0 }));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn pet_window_state_ignores_invalid_positions() {
        let root = create_test_root();
        let path = root.join(PET_WINDOW_STATE_FILE);
        fs::write(&path, r#"{"position":{"x":999999,"y":10}}"#)
            .expect("invalid state should be written");

        let state = read_pet_window_state_file(&path).expect("window state should be read");

        assert_eq!(state.position, None);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn pet_window_position_requires_full_fit_with_current_desktop() {
        let desktop_areas = [DesktopRect {
            x: 0.0,
            y: 0.0,
            width: 1440.0,
            height: 900.0,
        }];
        let window_size = WindowSize {
            width: 464.0,
            height: 584.0,
        };

        assert!(is_pet_window_position_visible(
            PetWindowPosition { x: 488.0, y: 158.0 },
            window_size,
            &desktop_areas,
        ));
        assert!(!is_pet_window_position_visible(
            PetWindowPosition { x: 1184.0, y: 256.0 },
            window_size,
            &desktop_areas,
        ));
        assert!(!is_pet_window_position_visible(
            PetWindowPosition { x: 1184.0, y: 2566.0 },
            window_size,
            &desktop_areas,
        ));
    }

    #[test]
    fn app_data_asset_read_path_rejects_symlink_escape() {
        let root = create_test_root();
        let outside_file = root.with_file_name("z-pet-outside-secret.webp");
        fs::write(&outside_file, b"secret").expect("outside file should be written");
        let uploads = root.join("uploads");
        fs::create_dir_all(&uploads).expect("uploads directory should be created");
        let symlink_path = uploads.join("idle.webp");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        let result = resolve_app_data_asset_read_path(&root, "uploads/idle.webp");

        assert!(result.is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_read_path_rejects_oversized_files() {
        let root = create_test_root();
        let uploads = root.join("uploads");
        fs::create_dir_all(&uploads).expect("uploads directory should be created");
        fs::write(
            uploads.join("idle.webp"),
            vec![0; (MAX_APP_DATA_ASSET_FILE_BYTES + 1) as usize],
        )
        .expect("oversized file should be written");

        let result = resolve_app_data_asset_read_path(&root, "uploads/idle.webp");

        assert!(result.is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_delete_path_accepts_files_inside_root_and_cleans_empty_parents() {
        let root = create_test_root();
        let package_dir = root.join("imported").join("pkg-1");
        fs::create_dir_all(&package_dir).expect("package directory should be created");
        let asset_path = package_dir.join("idle.webp");
        fs::write(&asset_path, b"asset").expect("asset should be written");

        let resolved = resolve_app_data_asset_delete_path(&root, "imported/pkg-1/idle.webp")
            .expect("delete path should resolve")
            .expect("asset should exist");

        assert_eq!(
            resolved,
            asset_path
                .canonicalize()
                .expect("asset should canonicalize before deletion")
        );

        fs::remove_file(&resolved).expect("asset should be deleted");
        remove_empty_app_data_asset_parent_dirs(&root, resolved.parent());

        assert!(!package_dir.exists());
        assert!(!root.join("imported").exists());
        assert!(root.exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_delete_path_ignores_missing_files() {
        let root = create_test_root();

        let resolved = resolve_app_data_asset_delete_path(&root, "uploads/missing.webp")
            .expect("missing asset should not fail path resolution");

        assert!(resolved.is_none());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_delete_path_rejects_symlink_escape() {
        let root = create_test_root();
        let outside_file = root.with_file_name("z-pet-outside-delete-secret.webp");
        fs::write(&outside_file, b"secret").expect("outside file should be written");
        let uploads = root.join("uploads");
        fs::create_dir_all(&uploads).expect("uploads directory should be created");
        let symlink_path = uploads.join("idle.webp");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        let result = resolve_app_data_asset_delete_path(&root, "uploads/idle.webp");

        assert!(result.is_err());
        assert!(outside_file.exists());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_staging_commit_moves_file_inside_root_and_cleans_staging() {
        let root = create_test_root();
        let staged_path =
            resolve_app_data_staged_asset_write_path(&root, "stage-1", "imported/pkg-1/idle.webp")
                .expect("staged asset path should resolve");
        fs::write(&staged_path, b"asset").expect("staged asset should be written");

        let committed_path =
            commit_app_data_staged_asset_path(&root, "stage-1", "imported/pkg-1/idle.webp")
                .expect("staged asset should commit");
        let final_path = root.join("imported").join("pkg-1").join("idle.webp");

        assert_eq!(committed_path, final_path);
        assert_eq!(
            fs::read(&final_path).expect("final asset should be readable"),
            b"asset"
        );
        assert!(!staged_path.exists());
        assert!(!root.join(".staging").join("stage-1").exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_staging_commit_rejects_symlink_escape() {
        let root = create_test_root();
        let outside_file = root.with_file_name("z-pet-outside-staging-secret.webp");
        fs::write(&outside_file, b"secret").expect("outside file should be written");
        let staged_dir = root.join(".staging").join("stage-1").join("uploads");
        fs::create_dir_all(&staged_dir).expect("staged directory should be created");
        let symlink_path = staged_dir.join("idle.webp");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        let result = commit_app_data_staged_asset_path(&root, "stage-1", "uploads/idle.webp");

        assert!(result.is_err());
        assert!(outside_file.exists());
        assert!(!root.join("uploads").join("idle.webp").exists());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_staging_write_rejects_symlinked_staging_root() {
        let root = create_test_root();
        let outside_dir = root.with_file_name("z-pet-outside-staging-root");
        fs::create_dir_all(&outside_dir).expect("outside staging root should be created");
        let staging_parent = root.join(".staging");
        fs::create_dir_all(&staging_parent).expect("staging parent should be created");
        let staging_symlink = staging_parent.join("stage-1");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_dir, &staging_symlink)
            .expect("staging symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(&outside_dir, &staging_symlink)
            .expect("staging symlink should be created");

        let result =
            resolve_app_data_staged_asset_write_path(&root, "stage-1", "uploads/idle.webp");

        assert!(result.is_err());
        assert!(!outside_dir.join("uploads").join("idle.webp").exists());

        let _ = fs::remove_dir_all(outside_dir);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_write_path_accepts_zpet_files_in_existing_directories() {
        let root = create_test_root();
        let package_path = root.join("Default Pet.zpet");

        let result = resolve_suite_package_write_path(
            package_path
                .to_str()
                .expect("test path should be valid unicode"),
            3,
        )
        .expect("zpet export path should resolve");

        assert_eq!(
            result.parent(),
            Some(
                root.canonicalize()
                    .expect("test root should canonicalize")
                    .as_path()
            )
        );
        assert_eq!(result.file_name(), package_path.file_name());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_write_path_rejects_missing_extension_and_symlink() {
        let root = create_test_root();
        let missing_extension_path = root.join("Default Pet");
        assert!(resolve_suite_package_write_path(
            missing_extension_path
                .to_str()
                .expect("test path should be valid unicode"),
            3,
        )
        .is_err());

        let outside_file = root.with_file_name("z-pet-outside-export.zpet");
        fs::write(&outside_file, b"outside").expect("outside file should be written");
        let symlink_path = root.join("linked.zpet");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        assert!(resolve_suite_package_write_path(
            symlink_path
                .to_str()
                .expect("test path should be valid unicode"),
            3,
        )
        .is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_read_path_accepts_existing_zpet_file() {
        let root = create_test_root();
        let package_path = root.join("pet.zpet");
        fs::write(&package_path, b"package").expect("package file should be written");

        let resolved = resolve_suite_package_read_path(
            package_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .expect("valid zpet package should resolve");

        assert_eq!(
            resolved,
            package_path
                .canonicalize()
                .expect("package should canonicalize")
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_read_path_rejects_invalid_import_targets() {
        let root = create_test_root();
        let missing_extension_path = root.join("pet");
        fs::write(&missing_extension_path, b"package").expect("package file should be written");

        assert!(resolve_suite_package_read_path(
            missing_extension_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let empty_path = root.join("empty.zpet");
        fs::write(&empty_path, b"").expect("empty package file should be written");
        assert!(resolve_suite_package_read_path(
            empty_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let outside_file = root.with_file_name("z-pet-outside-import.zpet");
        fs::write(&outside_file, b"outside").expect("outside file should be written");
        let symlink_path = root.join("linked-import.zpet");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        assert!(resolve_suite_package_read_path(
            symlink_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }
}

fn format_gallery_item_name(file_name: &str) -> String {
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("Uploaded image");

    stem.to_string()
}

fn infer_image_mime_type(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();

    match extension.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn is_supported_gallery_image(path: &Path) -> bool {
    infer_image_mime_type(path).is_some()
}

fn stable_gallery_id_fragment(file_name: &str) -> String {
    let mut value = String::new();

    for character in file_name.chars() {
        if character.is_ascii_alphanumeric() {
            value.push(character.to_ascii_lowercase());
        } else if !value.ends_with('-') {
            value.push('-');
        }
    }

    value.trim_matches('-').to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Err(error) = restore_main_window_position(app) {
                eprintln!("Failed to restore main window position: {error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            cursor_position,
            activate_native_app,
            exit_app,
            read_pet_window_state,
            write_pet_window_state,
            reimport_gallery_items,
            reimport_ganyu_gallery_items,
            reimport_firefly_gallery_items,
            read_app_data_asset_index,
            write_app_data_asset_index,
            write_app_data_asset_file,
            create_app_data_asset_staging_directory,
            write_app_data_staged_asset_file,
            commit_app_data_staged_asset_file,
            delete_app_data_asset_staging_directory,
            delete_app_data_asset_file,
            read_app_data_asset_file,
            resolve_app_data_asset_file_path,
            write_suite_package_file,
            read_suite_package_file,
            ai_get_credential,
            ai_set_credential,
            ai_delete_credential,
            ai_read_local_credentials,
            ai_write_local_credentials,
            ai_test_connection,
            ai_complete_text_chat
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
