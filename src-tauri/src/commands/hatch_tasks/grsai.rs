//! Public Grsai image adapter. Credentials stay native; uncertain submissions
//! are never repeated. A persisted provider ID is polled after restart.
use super::{
    generation_plan, markers::hatch_task_cancel_requested, read_required_run_json,
    task_root::resolve_required_run_file, write_hatch_run_json,
};
use base64::Engine;
use image::{ImageFormat, ImageReader, Limits};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Cursor,
    path::Path,
    time::{Duration, Instant},
};

const MAX_RESPONSE: usize = 2 * 1024 * 1024;
const MAX_IMAGE: usize = 32 * 1024 * 1024;
fn error(code: &str) -> String {
    format!("hatch-image-{code}")
}
fn data(value: Value) -> Result<Value, String> {
    if value.get("data").is_some() {
        if !matches!(value["code"].as_i64(), Some(0) | None) {
            return Err(error("provider-rejected"));
        }
        if !value["data"].is_object() {
            return Err(error("invalid-response"));
        }
        Ok(value["data"].clone())
    } else if value.is_object() {
        Ok(value)
    } else {
        Err(error("invalid-response"))
    }
}
async fn bytes(mut response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    if !response.status().is_success() {
        return Err(error("http-failed"));
    }
    if response
        .content_length()
        .is_some_and(|length| length > limit as u64)
    {
        return Err(error("response-too-large"));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error("response-failed"))?
    {
        if bytes.len() + chunk.len() > limit {
            return Err(error("response-too-large"));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}
async fn response(response: reqwest::Response) -> Result<Value, String> {
    data(
        serde_json::from_slice(&bytes(response, MAX_RESPONSE).await?)
            .map_err(|_| error("invalid-response"))?,
    )
}
pub(super) fn decode(bytes: &[u8]) -> Result<image::DynamicImage, String> {
    if bytes.is_empty() || bytes.len() > MAX_IMAGE {
        return Err(error("asset-too-large"));
    }
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| error("invalid-asset"))?;
    if reader.format() != Some(ImageFormat::Png) {
        return Err(error("invalid-asset-format"));
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(3840);
    limits.max_image_height = Some(3840);
    limits.max_alloc = Some(192 * 1024 * 1024);
    reader.limits(limits);
    reader.decode().map_err(|_| error("invalid-asset"))
}
fn atomic_bytes(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if path.symlink_metadata().is_ok() {
        return Err(error("output-exists"));
    }
    let parent = path.parent().ok_or_else(|| error("invalid-job"))?;
    super::task_root::reject_symlink_path(parent, "Hatch output parent must not be a symlink")?;
    // A previous process may have died before publication. Give each write
    // its own same-directory temporary file so stale partials cannot block
    // recovery, and publish without replacing a concurrently completed file.
    let mut temporary = tempfile::Builder::new()
        .prefix(".hatch-image-")
        .suffix(".pending")
        .tempfile_in(parent)
        .map_err(|_| error("write-failed"))?;
    use std::io::Write;
    temporary
        .write_all(bytes)
        .and_then(|_| temporary.as_file_mut().sync_all())
        .map_err(|_| error("write-failed"))?;
    temporary
        .persist_noclobber(path)
        .map_err(|_| error("write-failed"))?;
    Ok(())
}
// A crash may leave a fully written image before its manifest update. Reuse
// only exactly identical bytes; never replace an unrelated completed file.
fn persist_image(path: &Path, bytes: &[u8]) -> Result<(), String> {
    super::task_root::reject_symlink_path(
        path.parent().ok_or_else(|| error("invalid-job"))?,
        "Hatch output parent must not be a symlink",
    )?;
    match path.symlink_metadata() {
        Ok(metadata)
            if metadata.is_file()
                && !metadata.file_type().is_symlink()
                && metadata.len() == bytes.len() as u64 =>
        {
            if fs::read(path).map_err(|_| error("read-failed"))? == bytes {
                return Ok(());
            }
            Err(error("output-exists"))
        }
        Ok(_) => Err(error("output-exists")),
        Err(failure) if failure.kind() == std::io::ErrorKind::NotFound => atomic_bytes(path, bytes),
        Err(_) => Err(error("read-failed")),
    }
}
pub(super) fn payload(plan: &Value, output: &Value, run_dir: &Path) -> Result<Value, String> {
    let mut payload = json!({"model":plan["provider"]["model"],"prompt":output["prompt"],"aspectRatio":plan["parameters"]["dimensions"],"quality":plan["parameters"]["quality"],"background":plan["parameters"]["background"],"outputFormat":plan["parameters"]["outputFormat"],"replyType":"async"});
    let mut images = Vec::new();
    for reference in plan["references"]
        .as_array()
        .ok_or_else(|| error("invalid-plan"))?
    {
        let path = resolve_required_run_file(
            run_dir,
            reference["path"]
                .as_str()
                .ok_or_else(|| error("invalid-plan"))?,
        )?;
        let bytes = fs::read(path).map_err(|_| error("reference-missing"))?;
        // MIME decode is bounded independently from source byte budget.
        if bytes.len() > 20 * 1024 * 1024 {
            return Err(error("reference-too-large"));
        }
        let mut reader = ImageReader::new(Cursor::new(&bytes))
            .with_guessed_format()
            .map_err(|_| error("invalid-reference"))?;
        let mut limits = Limits::default();
        limits.max_image_width = Some(8192);
        limits.max_image_height = Some(8192);
        limits.max_alloc = Some(192 * 1024 * 1024);
        reader.limits(limits);
        reader.decode().map_err(|_| error("invalid-reference"))?;
        images.push(base64::engine::general_purpose::STANDARD.encode(bytes));
    }
    if !images.is_empty() {
        payload["images"] = json!(images);
    }
    Ok(payload)
}

pub(super) fn generate(
    task_dir: &Path,
    run_dir: &Path,
    settings_path: Option<&Path>,
) -> Result<(), String> {
    let request = read_required_run_json(run_dir, "zpet_request.json")?;
    super::reference::validate_persisted_idle_motion_style(&request)?;
    let credential = request["generationPlan"]["provider"]["credentialRef"]
        .as_str()
        .ok_or_else(|| error("invalid-plan"))?;
    let settings_path = settings_path.ok_or_else(|| error("provider-settings-unavailable"))?;
    let credentials_path = crate::commands::ai::credentials::local_credentials_file_path()?;
    let key = credential_from_files(settings_path, &credentials_path, credential)?;
    tauri::async_runtime::block_on(generate_with_key(task_dir, run_dir, &key))
}

fn credential_from_files(
    settings_path: &Path,
    credentials_path: &Path,
    credential_ref: &str,
) -> Result<String, String> {
    generation_plan::validate_grsai_credential_binding(settings_path, credential_ref)?;
    crate::commands::ai::credentials::ai_get_local_credential_by_ref_from_file(
        credentials_path,
        credential_ref,
    )?
    .filter(|key| !key.trim().is_empty())
    .ok_or_else(|| error("credential-unavailable"))
}

pub(super) async fn generate_with_key(
    task_dir: &Path,
    run_dir: &Path,
    key: &str,
) -> Result<(), String> {
    generate_with_key_at_endpoint(task_dir, run_dir, key, None, false).await
}

async fn generate_with_key_at_endpoint(
    task_dir: &Path,
    run_dir: &Path,
    key: &str,
    endpoint_override: Option<&str>,
    allow_loopback_http_asset: bool,
) -> Result<(), String> {
    let request = read_required_run_json(run_dir, "zpet_request.json")?;
    generation_plan::validate_run(run_dir, &request)?;
    let plan = &request["generationPlan"];
    if plan["provider"]["id"] != "grsai" {
        return Err(error("provider-unsupported"));
    }
    let endpoint = endpoint_override
        .or_else(|| plan["provider"]["endpoint"].as_str())
        .ok_or_else(|| error("invalid-plan"))?
        .trim_end_matches('/');
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| error("client-failed"))?;
    let mut manifest = read_required_run_json(run_dir, "jobs.json")?;
    let resume_only = super::pipeline::is_resume_submission(run_dir)?;
    for index in super::pipeline::generation_job_indices(run_dir, &manifest)? {
        if hatch_task_cancel_requested(task_dir)? {
            return Err(error("cancelled"));
        }
        let job = &manifest["jobs"][index];
        if job["status"] == "completed" {
            continue;
        }
        if matches!(
            job["submission_state"].as_str(),
            Some("uncertain" | "submitting")
        ) && job["provider_job_id"].as_str().is_none()
        {
            return Err(error("submission-uncertain"));
        }
        let group = job["group_id"]
            .as_str()
            .ok_or_else(|| error("invalid-job"))?;
        let material = job["material_id"]
            .as_str()
            .ok_or_else(|| error("invalid-job"))?;
        let output = plan["outputs"]
            .as_array()
            .ok_or_else(|| error("invalid-plan"))?
            .iter()
            .find(|output| output["groupId"] == group && output["materialId"] == material)
            .ok_or_else(|| error("invalid-plan"))?;
        let mut provider_id = job["provider_job_id"].as_str().map(str::to_owned);
        if resume_only
            && (job["submission_state"] != "submitted"
                || !provider_id.as_deref().is_some_and(|id| {
                    !id.is_empty() && id.len() <= 256 && !id.chars().any(char::is_control)
                }))
        {
            return Err(error("resume-job-unavailable"));
        }
        if provider_id.is_none() {
            if resume_only {
                return Err(error("resume-job-unavailable"));
            }
            let consumed: u64 = manifest["jobs"]
                .as_array()
                .unwrap()
                .iter()
                .map(|job| job["attempts"].as_u64().unwrap_or(0))
                .sum();
            let attempts = job["attempts"].as_u64().unwrap_or(0);
            if consumed >= plan["budget"]["maxRequests"].as_u64().unwrap_or(0)
                || attempts >= plan["budget"]["maxAttemptsPerOutput"].as_u64().unwrap_or(0)
            {
                return Err(error("budget-exhausted"));
            }
            let body = payload(plan, output, run_dir)?;
            // Persist exact intent before the network side effect. Plan has
            // full prompt/parameters and ordered reference fingerprints.
            manifest["jobs"][index]["attempts"] = json!(attempts + 1);
            manifest["jobs"][index]["status"] = json!("running");
            manifest["jobs"][index]["submission_state"] = json!("submitting");
            manifest["jobs"][index]["request_sha256"] = json!(format!(
                "{:x}",
                Sha256::digest(serde_json::to_vec(&body).map_err(|_| error("invalid-plan"))?)
            ));
            write_hatch_run_json(&run_dir.join("jobs.json"), &manifest)?;
            let submitted = match client
                .post(format!("{endpoint}/v1/api/generate"))
                .bearer_auth(key)
                .json(&body)
                .send()
                .await
            {
                Ok(result) => response(result).await,
                Err(_) => Err(error("submission-uncertain")),
            };
            let submitted = match submitted {
                Ok(value) => value,
                Err(err) => {
                    manifest["jobs"][index]["submission_state"] = json!("uncertain");
                    write_hatch_run_json(&run_dir.join("jobs.json"), &manifest)?;
                    return Err(err);
                }
            };
            provider_id = ["id", "taskId", "task_id"]
                .iter()
                .find_map(|field| submitted[*field].as_str())
                .filter(|id| !id.is_empty() && id.len() <= 256 && !id.chars().any(char::is_control))
                .map(str::to_owned);
            let Some(id) = &provider_id else {
                return Err(error("submission-uncertain"));
            };
            manifest["jobs"][index]["provider_job_id"] = json!(id);
            manifest["jobs"][index]["submission_state"] = json!("submitted");
            write_hatch_run_json(&run_dir.join("jobs.json"), &manifest)?;
        }
        let id = provider_id.unwrap();
        let started = Instant::now();
        loop {
            if hatch_task_cancel_requested(task_dir)? {
                return Err(error("cancelled"));
            }
            if started.elapsed() > Duration::from_secs(900) {
                return Err(error("poll-timeout"));
            }
            let result = response(
                client
                    .get(format!("{endpoint}/v1/api/result"))
                    .query(&[("id", &id)])
                    .bearer_auth(key)
                    .send()
                    .await
                    .map_err(|_| error("poll-failed"))?,
            )
            .await?;
            match result["status"].as_str() {
                Some("running" | "pending" | "queued" | "processing") => {
                    tokio::time::sleep(Duration::from_secs(3)).await
                }
                Some("succeeded" | "success" | "completed" | "done") => {
                    let first = &result["results"][0];
                    let url = first
                        .as_str()
                        .or_else(|| first["url"].as_str())
                        .or_else(|| first["imageUrl"].as_str())
                        .ok_or_else(|| error("invalid-result"))?;
                    let url = reqwest::Url::parse(url).map_err(|_| error("invalid-result"))?;
                    let loopback_http_asset = allow_loopback_http_asset
                        && url.scheme() == "http"
                        && matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
                    if (url.scheme() != "https" && !loopback_http_asset)
                        || url.host_str().is_none()
                        || !url.username().is_empty()
                        || url.password().is_some()
                    {
                        return Err(error("invalid-result"));
                    }
                    // Download without Authorization; a temporary URL is never
                    // recorded in public snapshots or job history.
                    let image = bytes(
                        client.get(url).send().await.map_err(|failure| {
                            error(if failure.is_timeout() {
                                "download-timeout"
                            } else if failure.is_connect() {
                                "download-connect-failed"
                            } else {
                                "download-failed"
                            })
                        })?,
                        MAX_IMAGE,
                    )
                    .await?;
                    let decoded = decode(&image)?;
                    let raw = manifest["jobs"][index]["raw_output_path"]
                        .as_str()
                        .ok_or_else(|| error("invalid-job"))?;
                    if !raw.starts_with("raw/") || raw.contains("..") || raw.contains('\\') {
                        return Err(error("invalid-job"));
                    }
                    persist_image(&run_dir.join(raw), &image)?;
                    manifest["jobs"][index]["status"] = json!("completed");
                    manifest["jobs"][index]["raw_exists"] = json!(true);
                    manifest["jobs"][index]["submission_state"] = json!("succeeded");
                    manifest["jobs"][index]["raw_sha256"] =
                        json!(format!("{:x}", Sha256::digest(&image)));
                    manifest["jobs"][index]["raw_width"] = json!(decoded.width());
                    manifest["jobs"][index]["raw_height"] = json!(decoded.height());
                    manifest["jobs"][index]["repair"] =
                        json!({"suggested_action":"bgremove","last_error":""});
                    write_hatch_run_json(&run_dir.join("jobs.json"), &manifest)?;
                    break;
                }
                Some(
                    "failed" | "failure" | "error" | "violation" | "input_moderation"
                    | "output_moderation",
                ) => {
                    manifest["jobs"][index]["status"] = json!("failed");
                    manifest["jobs"][index]["submission_state"] = json!("failed");
                    manifest["jobs"][index]["repair"] =
                        json!({"suggested_action":"review","last_error":"provider-failed"});
                    write_hatch_run_json(&run_dir.join("jobs.json"), &manifest)?;
                    return Err(error("provider-failed"));
                }
                _ => return Err(error("unknown-status")),
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::{TcpListener, TcpStream},
        path::{Path, PathBuf},
        thread,
    };

    fn resumable_task(root: &Path) -> (PathBuf, PathBuf) {
        let action = super::super::action_plan::neutral_minimal_plan();
        let material = &action["groups"][0]["visual"]["materials"][0];
        let plan = json!({"format":"z-pet-generation-plan","version":1,"packageVersion":"1.0.0","provider":{"id":"grsai","model":"gpt-image-2.5-sunburst","endpoint":"https://grsai.dakka.com.cn","credentialRef":"ai-connection:fixture"},"parameters":{"quality":"xhigh","dimensions":"2880x2880","background":"transparent","outputFormat":"png"},"references":[],"outputs":[{"groupId":action["groups"][0]["id"],"materialId":material["id"],"prompt":material["prompt"]}],"budget":{"maxRequests":1,"maxAttemptsPerOutput":1}});
        let created = super::super::create_hatch_task_in_root(
            root,
            &json!({"petName":"已提交任务恢复","actionPlan":action,"generationPlan":plan}),
        )
        .unwrap();
        let task = root
            .join(created["taskId"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let run = task.join("run");
        (task, run)
    }

    fn png_fixture() -> Vec<u8> {
        let mut png = Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(16, 16)
            .write_to(&mut png, ImageFormat::Png)
            .unwrap();
        png.into_inner()
    }

    #[test]
    fn grsai_credential_lookup_rejects_other_providers_before_returning_a_key() {
        let root = tempfile::tempdir().unwrap();
        let root = root.path().canonicalize().unwrap();
        let settings_path = root.join("ai-settings.json");
        let credentials_path = root.join("credentials.json");
        fs::write(
            &settings_path,
            br#"{"state":{"configurations":[{"id":"image-connection","credentialRef":"ai-connection:image-connection","providerId":"anthropic","servicePresetId":"anthropic","baseURL":"https://api.anthropic.com/v1"}]}}"#,
        )
        .unwrap();
        fs::write(
            &credentials_path,
            br#"{"version":1,"providers":{"ai-connection:image-connection":{"type":"apiKey","value":"fixture-only"}}}"#,
        )
        .unwrap();

        assert_eq!(
            credential_from_files(
                &settings_path,
                &credentials_path,
                "ai-connection:image-connection"
            )
            .unwrap_err(),
            "hatch-image-credential-provider-mismatch"
        );
    }

    fn serve_mock_gets(listener: TcpListener, png: Vec<u8>) -> thread::JoinHandle<Vec<String>> {
        thread::spawn(move || {
            let mut requests = Vec::new();
            let address = listener.local_addr().unwrap();
            let asset_url = format!("http://127.0.0.1:{}/image.png", address.port());
            for _ in 0..2 {
                let mut stream = accept_mock_connection(&listener);
                let request = read_mock_request(&mut stream);
                let first_line = request.lines().next().unwrap_or_default().to_owned();
                requests.push(format!("{first_line}\n{request}"));
                let body = if first_line.contains("/v1/api/result?") {
                    serde_json::to_vec(&json!({"status":"succeeded","results":[{"url":asset_url}]}))
                        .unwrap()
                } else {
                    png.clone()
                };
                let content_type = if first_line.contains("/v1/api/result?") {
                    "application/json"
                } else {
                    "image/png"
                };
                write_mock_response(&mut stream, content_type, &body);
            }
            requests
        })
    }

    fn serve_mock_generation(
        listener: TcpListener,
        png: Vec<u8>,
    ) -> thread::JoinHandle<Vec<String>> {
        thread::spawn(move || {
            let address = listener.local_addr().unwrap();
            let asset_url = format!("http://127.0.0.1:{}/image.png", address.port());
            let mut requests = Vec::new();
            for _ in 0..3 {
                let mut stream = accept_mock_connection(&listener);
                let request = read_mock_request(&mut stream);
                let first_line = request.lines().next().unwrap_or_default().to_owned();
                let (content_type, body) = if first_line.starts_with("POST /v1/api/generate ") {
                    ("application/json", br#"{"id":"fixture-job-1"}"#.to_vec())
                } else if first_line.starts_with("GET /v1/api/result?") {
                    (
                        "application/json",
                        serde_json::to_vec(&json!({
                            "status": "succeeded",
                            "results": [{"url": asset_url}],
                        }))
                        .unwrap(),
                    )
                } else if first_line.starts_with("GET /image.png ") {
                    ("image/png", png.clone())
                } else {
                    panic!("unexpected mock request: {first_line}");
                };
                requests.push(request);
                write_mock_response(&mut stream, content_type, &body);
            }
            requests
        })
    }

    fn accept_mock_connection(listener: &TcpListener) -> TcpStream {
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            match listener.accept() {
                Ok((stream, _)) => return stream,
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    assert!(Instant::now() < deadline, "mock server timed out");
                    thread::sleep(Duration::from_millis(5));
                }
                Err(error) => panic!("mock server accept failed: {error}"),
            }
        }
    }

    fn read_mock_request(stream: &mut TcpStream) -> String {
        let mut request = Vec::new();
        let mut buffer = [0u8; 1024];
        let expected_length = loop {
            if let Some(header_end) = request.windows(4).position(|window| window == b"\r\n\r\n") {
                let header_end = header_end + 4;
                let headers = String::from_utf8_lossy(&request[..header_end]);
                let content_length = headers
                    .lines()
                    .find_map(|line| {
                        let (name, value) = line.split_once(':')?;
                        name.eq_ignore_ascii_case("content-length")
                            .then(|| value.trim().parse::<usize>().ok())
                            .flatten()
                    })
                    .unwrap_or(0);
                break header_end + content_length;
            }
            let count = stream.read(&mut buffer).unwrap();
            assert!(count > 0, "mock request ended before headers");
            request.extend_from_slice(&buffer[..count]);
            assert!(request.len() <= 16 * 1024, "mock request header too large");
        };
        while request.len() < expected_length {
            let count = stream.read(&mut buffer).unwrap();
            assert!(count > 0, "mock request ended before its body");
            request.extend_from_slice(&buffer[..count]);
            assert!(request.len() <= 128 * 1024, "mock request body too large");
        }
        String::from_utf8(request).unwrap()
    }

    fn write_mock_response(stream: &mut TcpStream, content_type: &str, body: &[u8]) {
        write!(
            stream,
            "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        )
        .unwrap();
        stream.write_all(body).unwrap();
    }

    #[test]
    fn approved_generation_plan_sends_one_request_to_the_selected_mock_recipient() {
        let root = tempfile::tempdir().unwrap();
        let (task, run) = resumable_task(root.path());
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let endpoint_port = listener.local_addr().unwrap().port();
        let endpoint = format!("http://127.0.0.1:{endpoint_port}");
        let server = serve_mock_generation(listener, png_fixture());
        let runtime = tokio::runtime::Runtime::new().unwrap();
        runtime
            .block_on(generate_with_key_at_endpoint(
                &task,
                &run,
                "fixture-only-key",
                Some(&endpoint),
                true,
            ))
            .unwrap();

        let requests = server.join().unwrap();
        let posts: Vec<_> = requests
            .iter()
            .filter(|request| request.starts_with("POST /v1/api/generate "))
            .collect();
        let polls: Vec<_> = requests
            .iter()
            .filter(|request| request.starts_with("GET /v1/api/result?"))
            .collect();
        let downloads: Vec<_> = requests
            .iter()
            .filter(|request| request.starts_with("GET /image.png "))
            .collect();
        assert_eq!(posts.len(), 1);
        assert_eq!(polls.len(), 1);
        assert_eq!(downloads.len(), 1);
        assert!(posts[0]
            .to_ascii_lowercase()
            .contains(&format!("host: 127.0.0.1:{endpoint_port}")));
        assert!(posts[0]
            .to_ascii_lowercase()
            .contains("authorization: bearer fixture-only-key"));
        let body = posts[0].split_once("\r\n\r\n").unwrap().1;
        let payload: Value = serde_json::from_str(body).unwrap();
        assert_eq!(payload["model"], "gpt-image-2.5-sunburst");
        let request = read_required_run_json(&run, "zpet_request.json").unwrap();
        assert_eq!(
            payload["prompt"],
            request["generationPlan"]["outputs"][0]["prompt"]
        );
        assert!(payload.get("credentialRef").is_none());
        assert!(!body.contains("fixture-only-key"));
    }

    #[test]
    fn cancelled_submitted_job_resumes_same_id_with_gets_only_at_exhausted_budget() {
        let root = tempfile::tempdir().unwrap();
        let (task, run) = resumable_task(root.path());
        let slot_id;
        let provider_job_id = "existing-provider-job-42";
        let mut jobs = read_required_run_json(&run, "jobs.json").unwrap();
        slot_id = jobs["jobs"][0]["slot_id"].as_str().unwrap().to_owned();
        jobs["jobs"][0]["status"] = json!("running");
        jobs["jobs"][0]["attempts"] = json!(1);
        jobs["jobs"][0]["submission_state"] = json!("submitted");
        jobs["jobs"][0]["provider_job_id"] = json!(provider_job_id);
        write_hatch_run_json(&run.join("jobs.json"), &jobs).unwrap();
        super::super::markers::write_hatch_task_cancel_marker(&task).unwrap();
        assert!(super::super::markers::hatch_task_cancel_requested(&task).unwrap());

        super::super::cleanup::retry_hatch_task_from_resolved_run(
            &run,
            super::super::cleanup::RetryHatchTaskRequest {
                slot_id: Some(&slot_id),
                retry_kind: Some("resume-submission"),
                package_output: None,
            },
        )
        .unwrap();
        assert!(!super::super::markers::hatch_task_cancel_requested(&task).unwrap());
        let pipeline_request = read_required_run_json(&run, "pipeline-request.json").unwrap();
        assert_eq!(pipeline_request["startStage"], "generate");
        assert_eq!(pipeline_request["slotId"], slot_id);
        assert_eq!(pipeline_request["resumeOnly"], true);
        assert!(pipeline_request.get("providerJobId").is_none());

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let endpoint = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let server = serve_mock_gets(listener, png_fixture());
        let runtime = tokio::runtime::Runtime::new().unwrap();
        runtime
            .block_on(generate_with_key_at_endpoint(
                &task,
                &run,
                "local-test-credential",
                Some(&endpoint),
                true,
            ))
            .unwrap();
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[0].starts_with("GET /v1/api/result?id=existing-provider-job-42 HTTP/1.1"));
        assert!(requests[1].starts_with("GET /image.png HTTP/1.1"));
        assert!(requests.iter().all(|request| request.starts_with("GET ")));
        assert!(!requests[1].to_ascii_lowercase().contains("authorization:"));

        let resumed = read_required_run_json(&run, "jobs.json").unwrap();
        assert_eq!(resumed["jobs"][0]["provider_job_id"], provider_job_id);
        assert_eq!(resumed["jobs"][0]["attempts"], 1);
        assert_eq!(resumed["jobs"][0]["status"], "completed");
        assert_eq!(resumed["jobs"][0]["submission_state"], "succeeded");
        assert!(run
            .join(resumed["jobs"][0]["raw_output_path"].as_str().unwrap())
            .is_file());
    }

    #[test]
    fn uncertain_submission_without_id_keeps_cancel_and_resume_mode_never_connects() {
        let root = tempfile::tempdir().unwrap();
        let (task, run) = resumable_task(root.path());
        let slot_id;
        let mut jobs = read_required_run_json(&run, "jobs.json").unwrap();
        slot_id = jobs["jobs"][0]["slot_id"].as_str().unwrap().to_owned();
        jobs["jobs"][0]["status"] = json!("running");
        jobs["jobs"][0]["attempts"] = json!(1);
        jobs["jobs"][0]["submission_state"] = json!("uncertain");
        write_hatch_run_json(&run.join("jobs.json"), &jobs).unwrap();
        super::super::markers::write_hatch_task_cancel_marker(&task).unwrap();

        assert_eq!(
            super::super::cleanup::retry_hatch_task_from_resolved_run(
                &run,
                super::super::cleanup::RetryHatchTaskRequest {
                    slot_id: Some(&slot_id),
                    retry_kind: Some("resume-submission"),
                    package_output: None,
                },
            )
            .unwrap_err(),
            "hatch-generation-submission-unresolved"
        );
        assert!(super::super::markers::hatch_task_cancel_requested(&task).unwrap());
        assert!(read_required_run_json(&run, "pipeline-request.json").is_err());

        // Even a corrupted/stale resume marker cannot turn a missing provider
        // ID into a POST after restart.
        fs::remove_file(task.join(super::super::constants::HATCH_TASK_CANCEL_FILE_NAME)).unwrap();
        jobs["jobs"][0]["submission_state"] = json!("submitted");
        write_hatch_run_json(&run.join("jobs.json"), &jobs).unwrap();
        super::super::pipeline::set_pipeline_resume_submission(&run, &slot_id).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let endpoint = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let runtime = tokio::runtime::Runtime::new().unwrap();
        assert_eq!(
            runtime
                .block_on(generate_with_key_at_endpoint(
                    &task,
                    &run,
                    "local-test-credential",
                    Some(&endpoint),
                    true,
                ))
                .unwrap_err(),
            "hatch-image-resume-job-unavailable"
        );
        assert!(matches!(
            listener.accept().unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        ));
        let after = read_required_run_json(&run, "jobs.json").unwrap();
        assert_eq!(after["jobs"][0]["attempts"], 1);
        assert!(after["jobs"][0].get("provider_job_id").is_none());
    }

    #[test]
    fn interrupted_image_temporary_files_do_not_block_publication_or_replace_outputs() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("raw.png");
        let legacy_partial = path.with_extension("pending");
        let random_partial = root.path().join(".hatch-image-interrupted.pending");
        fs::write(&legacy_partial, b"partial legacy bytes").unwrap();
        fs::write(&random_partial, b"partial current bytes").unwrap();
        persist_image(&path, b"complete image").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"complete image");
        assert_eq!(fs::read(&legacy_partial).unwrap(), b"partial legacy bytes");
        assert_eq!(fs::read(&random_partial).unwrap(), b"partial current bytes");
        persist_image(&path, b"complete image").unwrap();
        assert!(persist_image(&path, b"different image").is_err());
        assert_eq!(fs::read(&path).unwrap(), b"complete image");

        let concurrent = root.path().join("concurrent.png");
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let writes: Vec<_> = [b"first".to_vec(), b"second".to_vec()]
            .into_iter()
            .map(|bytes| {
                let path = concurrent.clone();
                let barrier = barrier.clone();
                std::thread::spawn(move || {
                    barrier.wait();
                    atomic_bytes(&path, &bytes)
                })
            })
            .collect();
        let succeeded = writes
            .into_iter()
            .map(|writer| writer.join().unwrap())
            .filter(Result::is_ok)
            .count();
        assert_eq!(succeeded, 1);
        assert!([b"first".to_vec(), b"second".to_vec()].contains(&fs::read(concurrent).unwrap()));
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 4);
    }

    #[test]
    fn grsai_payload_keeps_exact_model_prompt_parameters_and_reference_order() {
        let root = tempfile::tempdir().unwrap();
        let run = root.path().canonicalize().unwrap();
        fs::create_dir(run.join("reference")).unwrap();
        let mut a = Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(2, 2)
            .write_to(&mut a, ImageFormat::Png)
            .unwrap();
        let mut b = Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(3, 2)
            .write_to(&mut b, ImageFormat::Png)
            .unwrap();
        fs::write(run.join("reference/a.png"), a.get_ref()).unwrap();
        fs::write(run.join("reference/b.png"), b.get_ref()).unwrap();
        let plan = json!({"provider":{"model":"gpt-image-2.5-sunburst"},"parameters":{"quality":"xhigh","dimensions":"2880x2880","background":"transparent","outputFormat":"png"},"references":[{"role":"identity","path":"reference/a.png"},{"role":"style","path":"reference/b.png"}]});
        let output = json!({"prompt":"Entire director prompt\nKeep exact whitespace."});
        let result = payload(&plan, &output, &run).unwrap();
        assert_eq!(result["prompt"], output["prompt"]);
        assert_eq!(result["model"], "gpt-image-2.5-sunburst");
        assert_eq!(result["quality"], "xhigh");
        assert_eq!(result["aspectRatio"], "2880x2880");
        assert_eq!(result["background"], "transparent");
        assert_eq!(result["replyType"], "async");
        assert_eq!(
            result["images"][0],
            base64::engine::general_purpose::STANDARD.encode(a.get_ref())
        );
        assert_eq!(
            result["images"][1],
            base64::engine::general_purpose::STANDARD.encode(b.get_ref())
        );
        assert!(result.get("credentialRef").is_none());
    }

    #[test]
    fn grsai_transparent_fixture_reaches_canonical_package_without_external_cli() {
        use std::io::Read;

        if crate::commands::authoring_component::fact().status != "ready"
            || crate::commands::python_runtime::executable().is_err()
        {
            return;
        }
        let root = tempfile::tempdir().unwrap();
        let action: Value = serde_json::from_str(include_str!(
            "../../../../contracts/hatch-action-plan-expression-pool.v1.json"
        ))
        .unwrap();
        let mut outputs = Vec::new();
        for group in action["groups"].as_array().unwrap() {
            for material in group["visual"]["materials"].as_array().unwrap() {
                outputs.push(json!({
                    "groupId": group["id"],
                    "materialId": material["id"],
                    "prompt": material["prompt"],
                }));
            }
        }
        let plan = json!({
            "format": "z-pet-generation-plan",
            "version": 1,
            "packageVersion": "1.0.0",
            "provider": {
                "id": "grsai", "model": "gpt-image-2.5-sunburst",
                "endpoint": "https://grsai.dakka.com.cn", "credentialRef": "ai-connection:fixture"
            },
            "parameters": {
                "quality": "xhigh", "dimensions": "2880x2880",
                "background": "transparent", "outputFormat": "png"
            },
            "references": [],
            "outputs": outputs,
            "budget": {"maxRequests": 20, "maxAttemptsPerOutput": 1}
        });
        let snapshot = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"petName":"组件闭环验收","actionPlan":action,"generationPlan":plan}),
        )
        .unwrap();
        let task = root
            .path()
            .join(snapshot["taskId"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let run = task.join("run");
        let mut manifest = read_required_run_json(&run, "jobs.json").unwrap();
        let jobs = manifest["jobs"].as_array_mut().unwrap();
        assert_eq!(jobs.len(), 20);
        for (index, (job, expected)) in jobs.iter_mut().zip(&outputs).enumerate() {
            assert_eq!(job["group_id"], expected["groupId"]);
            assert_eq!(job["material_id"], expected["materialId"]);
            assert_eq!(
                fs::read_to_string(run.join(job["prompt_path"].as_str().unwrap()))
                    .unwrap()
                    .trim_end(),
                expected["prompt"]
            );
            let mut rgba = image::RgbaImage::new(128, 128);
            for x in 32..96 {
                for y in 32..96 {
                    rgba.put_pixel(x, y, image::Rgba([20 + 10 * index as u8, 120, 100, 255]));
                }
            }
            let mut bytes = Cursor::new(Vec::new());
            image::DynamicImage::ImageRgba8(rgba)
                .write_to(&mut bytes, ImageFormat::Png)
                .unwrap();
            fs::write(
                run.join(job["raw_output_path"].as_str().unwrap()),
                bytes.into_inner(),
            )
            .unwrap();
            job["status"] = json!("completed");
        }
        write_hatch_run_json(&run.join("jobs.json"), &manifest).unwrap();
        normalize(&task, &run).unwrap();
        qa(&run).unwrap();
        let package_path = task.join("package.zpet");
        package(&run, &package_path).unwrap();
        let mut archive = zip::ZipArchive::new(fs::File::open(package_path).unwrap()).unwrap();
        let mut manifest = String::new();
        archive
            .by_name("manifest.json")
            .unwrap()
            .read_to_string(&mut manifest)
            .unwrap();
        let manifest: Value = serde_json::from_str(&manifest).unwrap();
        let groups = manifest["suite"]["actionGroups"]["groups"].as_array().unwrap();
        assert_eq!(groups.len(), 2);
        let expression_group = groups
            .iter()
            .find(|group| group["id"] == "expressions")
            .unwrap();
        let materials = expression_group["visual"]["materialPool"]["materials"]
            .as_array()
            .unwrap();
        assert_eq!(materials.len(), 19);
        for (material, expected) in materials.iter().zip(&outputs[1..]) {
            assert_eq!(material["id"], expected["materialId"]);
        }
        assert_eq!(manifest["assets"].as_object().unwrap().len(), 20);
        let status = super::super::get_hatch_task_status_from_resolved_task_dir(&task).unwrap();
        assert_eq!(status["status"], "needs-review");
        let resumed = super::super::pipeline::start_hatch_task_pipeline_from_resolved_task_dir(
            &task,
            status["taskId"].as_str().unwrap(),
            None,
        )
        .unwrap();
        assert_eq!(resumed["status"], "needs-review");
        assert!(!super::super::pipeline::is_pipeline_active(
            status["taskId"].as_str().unwrap()
        ));
    }

    #[test]
    fn normalization_keeps_completed_outputs_when_a_later_output_requires_review() {
        let root = tempfile::tempdir().unwrap();
        let action=super::super::action_plan::validate_action_plan(&json!({"format":"z-pet-action-plan","version":1,"groups":[{"id":"rest","behavior":{"stateGroupId":"idle"},"visual":{"slotRef":"idle","materials":[{"id":"a","prompt":"Rest A"},{"id":"b","prompt":"Rest B"}]}}]})).unwrap();
        let outputs:Vec<_>=action["groups"][0]["visual"]["materials"].as_array().unwrap().iter().map(|material|json!({"groupId":"rest","materialId":material["id"],"prompt":material["prompt"]})).collect();
        let plan = json!({"format":"z-pet-generation-plan","version":1,"packageVersion":"1.0.0","provider":{"id":"grsai","model":"gpt-image-2.5-sunburst","endpoint":"https://grsai.dakka.com.cn","credentialRef":"ai-connection:fixture"},"parameters":{"quality":"xhigh","dimensions":"2880x2880","background":"transparent","outputFormat":"png"},"references":[],"outputs":outputs,"budget":{"maxRequests":4,"maxAttemptsPerOutput":2}});
        let snapshot = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"petName":"部分成功验收","actionPlan":action,"generationPlan":plan}),
        )
        .unwrap();
        let task = root
            .path()
            .join(snapshot["taskId"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let run = task.join("run");
        let mut manifest = read_required_run_json(&run, "jobs.json").unwrap();
        let mut rgba = image::RgbaImage::new(128, 128);
        for x in 32..96 {
            for y in 32..96 {
                rgba.put_pixel(x, y, image::Rgba([20, 120, 100, 255]));
            }
        }
        let mut bytes = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(rgba)
            .write_to(&mut bytes, ImageFormat::Png)
            .unwrap();
        let mut opaque = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
            128,
            128,
            image::Rgba([20, 120, 100, 255]),
        ))
        .write_to(&mut opaque, ImageFormat::Png)
        .unwrap();
        for (index, job) in manifest["jobs"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .enumerate()
        {
            fs::write(
                run.join(job["raw_output_path"].as_str().unwrap()),
                if index == 0 {
                    bytes.get_ref()
                } else {
                    opaque.get_ref()
                },
            )
            .unwrap();
            job["status"] = json!("completed");
        }
        write_hatch_run_json(&run.join("jobs.json"), &manifest).unwrap();
        assert_eq!(
            normalize(&task, &run).unwrap_err(),
            "hatch-image-alpha-review-required"
        );
        let partial = read_required_run_json(&run, "jobs.json").unwrap();
        assert_eq!(partial["jobs"][0]["final_exists"], true);
        assert_ne!(partial["jobs"][1]["final_exists"], true);
        let first =
            fs::read(run.join(partial["jobs"][0]["final_output_path"].as_str().unwrap())).unwrap();
        // Simulate interruption after the atomic image write but before the
        // manifest flush. Exact bytes are reusable on restart.
        let mut interrupted = partial.clone();
        interrupted["jobs"][0]["final_exists"] = json!(false);
        write_hatch_run_json(&run.join("jobs.json"), &interrupted).unwrap();
        fs::write(
            run.join(partial["jobs"][1]["raw_output_path"].as_str().unwrap()),
            bytes.get_ref(),
        )
        .unwrap();
        normalize(&task, &run).unwrap();
        assert_eq!(
            fs::read(run.join(partial["jobs"][0]["final_output_path"].as_str().unwrap())).unwrap(),
            first
        );
        let final_jobs = read_required_run_json(&run, "jobs.json").unwrap();
        assert_eq!(final_jobs["jobs"][1]["final_exists"], true);
        let mut unresolved = final_jobs;
        unresolved["jobs"][0]["submission_state"] = json!("uncertain");
        unresolved["jobs"][0]["attempts"] = json!(1);
        write_hatch_run_json(&run.join("jobs.json"), &unresolved).unwrap();
        assert_eq!(
            super::super::cleanup::retry_hatch_task_from_resolved_run(
                &run,
                super::super::cleanup::RetryHatchTaskRequest {
                    slot_id: Some("rest:a"),
                    retry_kind: Some("retry-slot"),
                    package_output: None
                }
            )
            .unwrap_err(),
            "hatch-generation-submission-unresolved"
        );
    }

    /// Explicit two-request acceptance. The caller prepares the isolated plan
    /// and key file outside the repo and owns the media trace audit wrapper.
    #[test]
    #[ignore = "acceptance: sends exactly two authorized provider image requests"]
    fn grsai_real_two_image_acceptance() {
        let input = std::env::var_os("ZPET_IMAGE_ACCEPTANCE_INPUT").expect("acceptance input file");
        let value: Value = serde_json::from_slice(&fs::read(input).unwrap()).unwrap();
        let key = fs::read_to_string(value["keyFile"].as_str().unwrap()).unwrap();
        let root = Path::new(value["taskRoot"].as_str().unwrap());
        fs::create_dir_all(root).unwrap();
        let snapshot = match value["resumeTaskId"].as_str() {
            Some(task_id) => {
                super::super::get_hatch_task_status_from_resolved_task_dir(&root.join(task_id))
                    .unwrap()
            }
            None => super::super::create_hatch_task_in_root(root, &value["request"]).unwrap(),
        };
        let task = root
            .join(snapshot["taskId"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let run = task.join("run");
        let runtime = tokio::runtime::Runtime::new().unwrap();
        if value["resumeSecondOnly"] == true {
            let before = read_required_run_json(&run, "jobs.json").unwrap();
            assert_eq!(before["jobs"][0]["attempts"], 2);
            assert!(before["jobs"][0]["provider_job_id"].as_str().is_some());
            runtime
                .block_on(generate_with_key(&task, &run, key.trim()))
                .unwrap();
            normalize(&task, &run).unwrap();
            qa(&run).unwrap();
            package(&run, &task.join("package.zpet")).unwrap();
            let after = read_required_run_json(&run, "jobs.json").unwrap();
            let job = &after["jobs"][0];
            println!(
                "GRSAI_ACCEPTANCE_SECOND {}",
                json!({"taskId":snapshot["taskId"],"imagePath":run.join(job["raw_output_path"].as_str().unwrap()),"sha256":job["raw_sha256"],"jobId":job["provider_job_id"],"width":job["raw_width"],"height":job["raw_height"]})
            );
            assert!(super::super::cleanup::retry_hatch_task_from_resolved_run(
                &run,
                super::super::cleanup::RetryHatchTaskRequest {
                    slot_id: job["slot_id"].as_str(),
                    retry_kind: Some("retry-slot"),
                    package_output: None
                }
            )
            .is_err());
            return;
        }
        runtime
            .block_on(generate_with_key(&task, &run, key.trim()))
            .unwrap();
        normalize(&task, &run).unwrap();
        qa(&run).unwrap();
        package(&run, &task.join("package.zpet")).unwrap();
        let first = read_required_run_json(&run, "jobs.json").unwrap();
        let job = &first["jobs"][0];
        let first_path = run.join(job["raw_output_path"].as_str().unwrap());
        let first_sha = job["raw_sha256"].clone();
        println!(
            "GRSAI_ACCEPTANCE_FIRST {}",
            json!({"taskId":snapshot["taskId"],"imagePath":first_path,"sha256":first_sha,"jobId":job["provider_job_id"],"width":job["raw_width"],"height":job["raw_height"]})
        );
        // Retain initial output and request exact target-only regeneration.
        super::super::cleanup::retry_hatch_task_from_resolved_run(
            &run,
            super::super::cleanup::RetryHatchTaskRequest {
                slot_id: job["slot_id"].as_str(),
                retry_kind: Some("retry-slot"),
                package_output: None,
            },
        )
        .unwrap();
        runtime
            .block_on(generate_with_key(&task, &run, key.trim()))
            .unwrap();
        normalize(&task, &run).unwrap();
        qa(&run).unwrap();
        package(&run, &task.join("package.zpet")).unwrap();
        let second = read_required_run_json(&run, "jobs.json").unwrap();
        let job = &second["jobs"][0];
        assert_eq!(job["attempts"], 2);
        assert_eq!(job["status"], "completed");
        assert_ne!(first_sha, job["raw_sha256"]);
        println!(
            "GRSAI_ACCEPTANCE_SECOND {}",
            json!({"taskId":snapshot["taskId"],"imagePath":run.join(job["raw_output_path"].as_str().unwrap()),"sha256":job["raw_sha256"],"jobId":job["provider_job_id"],"width":job["raw_width"],"height":job["raw_height"]})
        );
        assert!(super::super::cleanup::retry_hatch_task_from_resolved_run(
            &run,
            super::super::cleanup::RetryHatchTaskRequest {
                slot_id: job["slot_id"].as_str(),
                retry_kind: Some("retry-slot"),
                package_output: None
            }
        )
        .is_err());
    }
}

/// This route requests alpha from the image service. Preserve transparent
/// pixels; an opaque result requires review and is never silently cut out.
pub(super) fn normalize(task_dir: &Path, run_dir: &Path) -> Result<(), String> {
    let request = read_required_run_json(run_dir, "zpet_request.json")?;
    generation_plan::validate_run(run_dir, &request)?;
    let mut manifest = read_required_run_json(run_dir, "jobs.json")?;
    for index in super::pipeline::normalization_job_indices(run_dir, &manifest)? {
        let job = &mut manifest["jobs"][index];
        if hatch_task_cancel_requested(task_dir)? {
            return Err(error("cancelled"));
        }
        if job["final_exists"] == true {
            continue;
        }
        let raw = resolve_required_run_file(
            run_dir,
            job["raw_output_path"]
                .as_str()
                .ok_or_else(|| error("invalid-job"))?,
        )?;
        let image = decode(&fs::read(raw).map_err(|_| error("read-failed"))?)?;
        let rgba = image.to_rgba8();
        let mut visible = 0usize;
        let mut transparent = 0usize;
        for pixel in rgba.pixels() {
            if pixel[3] > 8 {
                visible += 1;
            } else {
                transparent += 1;
            }
        }
        if visible == 0 || transparent == 0 {
            return Err(error("alpha-review-required"));
        }
        let path = job["final_output_path"]
            .as_str()
            .ok_or_else(|| error("invalid-job"))?;
        if !path.starts_with("final/") || path.contains("..") || path.contains('\\') {
            return Err(error("invalid-job"));
        }
        // Keep <=2K final runtime assets; the unmodified 4K raw remains history.
        let image = image.resize(2048, 2048, image::imageops::FilterType::Lanczos3);
        let mut rgba = image.to_rgba8();
        for pixel in rgba.pixels_mut() {
            if pixel[3] <= 8 {
                *pixel = image::Rgba([0, 0, 0, 0]);
            }
        }
        let mut out = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(rgba)
            .write_to(&mut out, ImageFormat::WebP)
            .map_err(|_| error("encode-failed"))?;
        persist_image(&run_dir.join(path), out.get_ref())?;
        job["final_exists"] = json!(true);
        job["final_width"] = json!(image.width());
        job["final_height"] = json!(image.height());
        job["final_size_bytes"] = json!(out.get_ref().len());
        job["final_format"] = json!("webp");
        job["repair"] = json!({"suggested_action":"qa","last_error":""});
        write_hatch_run_json(&run_dir.join("jobs.json"), &manifest)?;
    }
    Ok(())
}

pub(super) fn qa(run_dir: &Path) -> Result<(), String> {
    let manifest = read_required_run_json(run_dir, "jobs.json")?;
    let jobs = manifest["jobs"]
        .as_array()
        .ok_or_else(|| error("invalid-jobs"))?;
    let required = jobs.iter().filter(|job| job["required"] == true).count();
    let mut covered = 0usize;
    let mut slots = Vec::new();
    for job in jobs {
        let final_path = resolve_required_run_file(
            run_dir,
            job["final_output_path"]
                .as_str()
                .ok_or_else(|| error("invalid-job"))?,
        )?;
        let bytes = fs::read(final_path).map_err(|_| error("read-failed"))?;
        let mut reader = ImageReader::new(Cursor::new(bytes))
            .with_guessed_format()
            .map_err(|_| error("invalid-asset"))?;
        let mut limits = Limits::default();
        limits.max_image_width = Some(2048);
        limits.max_image_height = Some(2048);
        limits.max_alloc = Some(64 * 1024 * 1024);
        reader.limits(limits);
        reader.decode().map_err(|_| error("invalid-asset"))?;
        if job["required"] == true {
            covered += 1;
        }
        slots.push(json!({"slot_id":job["slot_id"],"required":job["required"],"covered":true}));
    }
    write_hatch_run_json(
        &run_dir.join("qa/slot-coverage.json"),
        &json!({"required_total":required,"required_covered":covered,"slots":slots}),
    )?;
    write_hatch_run_json(
        &run_dir.join("qa/run-summary.json"),
        &json!({"status":"pass","asset_total":jobs.len(),"asset_ok":jobs.len(),"required_total":required,"required_covered":covered,"blocking_asset_failed":0}),
    )
}

pub(super) fn package(run_dir: &Path, output: &Path) -> Result<(), String> {
    qa(run_dir)?;
    let request = read_required_run_json(run_dir, "zpet_request.json")?;
    super::reference::validate_persisted_idle_motion_style(&request)?;
    generation_plan::validate_run(run_dir, &request)?;
    let jobs = read_required_run_json(run_dir, "jobs.json")?;
    let mut assets = serde_json::Map::new();
    let mut groups = request["actionPlan"]["groups"].clone();
    for group in groups.as_array_mut().ok_or_else(|| error("invalid-plan"))? {
        let group_id = group["id"].clone();
        for material in group["visual"]["materials"]
            .as_array_mut()
            .ok_or_else(|| error("invalid-plan"))?
        {
            let job = jobs["jobs"]
                .as_array()
                .unwrap()
                .iter()
                .find(|job| job["group_id"] == group_id && job["material_id"] == material["id"])
                .ok_or_else(|| error("invalid-job"))?;
            let id = format!("asset-{}", assets.len());
            assets.insert(id.clone(), job["final_output_path"].clone());
            *material = json!({"id":material["id"],"assetId":id,"label":material["promptTitle"],"enabled":true});
        }
    }
    let mut config = json!({"format":"zpet-authoring-config","version":1,"metadata":{"name":request["pet"]["name"],"version":request["generationPlan"]["packageVersion"],"description":request["pet"]["description"]},"assets":assets,"actionGroups":groups,"actionRoutes":request["actionPlan"]["routes"]});
    if let Some(interaction) = request["pet"].get("interaction") {
        config["interaction"] = interaction.clone();
    }
    if let Some(idle_motion_style) = request["pet"].get("idleMotionStyle") {
        config["idleMotionStyle"] = idle_motion_style.clone();
    }
    write_hatch_run_json(&run_dir.join("authoring.json"), &config)?;
    let python = crate::commands::python_runtime::executable().map_err(str::to_owned)?;
    let component =
        crate::commands::authoring_component::root().ok_or_else(|| error("component-missing"))?;
    if crate::commands::authoring_component::fact().status != "ready" {
        return Err(error("component-invalid"));
    }
    let validator = crate::commands::authoring_component::canonical_validator()
        .ok_or_else(|| error("validator-missing"))?;
    let node = tauri::async_runtime::block_on(crate::commands::ai::authoring_node_executable())?;
    let source="import sys; from pathlib import Path; sys.path.insert(0,sys.argv[1]); from bgremove.zpet_v2 import AssembleOptions,assemble_run; assemble_run(AssembleOptions(config_path=Path(sys.argv[2]),output=Path(sys.argv[3]),canonical_validator=Path(sys.argv[4]),node=sys.argv[5]))";
    let mut command = std::process::Command::new(python);
    command.env_clear();
    // Windows Node needs SystemRoot to initialize the OS cryptographic RNG.
    // The canonical validator inherits this through the managed Python child.
    #[cfg(windows)]
    if let Some(system_root) = std::env::var_os("SystemRoot") {
        command.env("SystemRoot", system_root);
    }
    let status = command
        .args(["-E", "-s", "-B", "-X", "utf8", "-c", source])
        .arg(component.join("python"))
        .arg(run_dir.join("authoring.json"))
        .arg(output)
        .arg(validator)
        .arg(node)
        .current_dir(run_dir)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map_err(|_| error("assembly-failed"))?;
    if !status.success() {
        return Err(error("assembly-failed"));
    }
    Ok(())
}
