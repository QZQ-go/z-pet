use super::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;

pub(crate) struct Server {
    pub(crate) endpoint: String,
    stop: Option<std::sync::mpsc::Sender<()>>,
    thread: Option<std::thread::JoinHandle<usize>>,
}

impl Server {
    pub(crate) fn start(responses: Vec<Vec<u8>>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let (stop, stopped) = std::sync::mpsc::channel();
        let thread = std::thread::spawn(move || {
            let mut calls = 0;
            for bytes in responses {
                let mut socket = loop {
                    match listener.accept() {
                        Ok((socket, _)) => break socket,
                        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                            if !matches!(
                                stopped.recv_timeout(Duration::from_millis(5)),
                                Err(std::sync::mpsc::RecvTimeoutError::Timeout)
                            ) {
                                return calls;
                            }
                        }
                        Err(error) => panic!("fixture accept: {error}"),
                    }
                };
                socket.set_nonblocking(false).unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                socket
                    .set_write_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let reader = BufReader::new(&mut socket);
                let mut reader = reader.take(16 * 1024);
                let mut line = Vec::new();
                loop {
                    let count = reader
                        .read_until(b'\n', &mut line)
                        .expect("fixture request headers");
                    assert_ne!(count, 0, "incomplete fixture request");
                    if line == b"\r\n" {
                        break;
                    }
                    line.clear();
                }
                calls += 1;
                // Validation and truncation can close the client before every
                // fixture byte is read.
                let _ = socket.write_all(&bytes);
                let _ = socket.shutdown(std::net::Shutdown::Write);
            }
            calls
        });
        Self {
            endpoint,
            stop: Some(stop),
            thread: Some(thread),
        }
    }

    pub(crate) fn finish(mut self, expected_calls: usize) {
        assert_eq!(self.stop_and_join().unwrap(), expected_calls);
    }

    fn stop_and_join(&mut self) -> std::thread::Result<usize> {
        self.stop.take();
        self.thread.take().map_or(Ok(0), |thread| thread.join())
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.stop_and_join();
    }
}

pub(crate) fn response(mime: &str, body: &[u8]) -> Vec<u8> {
    let mut response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    ).into_bytes();
    response.extend_from_slice(body);
    response
}

pub(crate) fn redirect(location: &str) -> Vec<u8> {
    format!("HTTP/1.1 302 Found\r\nLocation: {location}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").into_bytes()
}

fn task(temp: &tempfile::TempDir, owner: &str) -> TaskGuard {
    super::super::begin_task_at(temp.path(), "pet-web", "web-test", owner, "寻找参考立绘").unwrap()
}

async fn approved_fetch(
    task: &mut TaskGuard,
    input: Value,
    cancel: &mut watch::Receiver<bool>,
    allow: bool,
) -> Result<PreparedPublicRequest, Value> {
    let state = task.state.clone();
    let authorization = task.authorize_web_fetch(&input, cancel);
    let answer = async {
        let approval = tokio::time::timeout(Duration::from_secs(1), async {
            loop {
                let pending = state
                    .lock()
                    .unwrap()
                    .tasks
                    .last()
                    .and_then(|task| task.approval.clone());
                if let Some(approval) = pending {
                    break approval;
                }
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        assert_eq!(approval.operation, "fetch");
        assert_eq!(approval.path, input["url"].as_str().unwrap());
        super::super::resolve(&state, &approval.task_id, &approval.id, allow, "pet-chat").unwrap();
    };
    tokio::join!(authorization, answer).0
}

#[test]
fn rejects_non_public_schemes_credentials_addrs_and_ports() {
    for url in [
        "file:///etc/hosts",
        "https://user:password@docs.example/",
        "http://docs.example:8080/",
        "http://127.1/",
        "http://2130706433/",
        "http://10.0.0.1/",
        "http://100.100.100.100/",
        "http://169.254.169.254/",
        "http://192.0.0.2/",
        "http://224.0.20.0/",
        "http://[::ffff:127.0.0.1]/",
        "http://[2002:7f00:1::]/",
        "http://[64:ff9b::7f00:1]/",
        "http://[fe80::1]/",
        "http://[fc00::1]/",
        "http://machine/",
        "http://host.local./",
    ] {
        assert!(public_url(url).is_err(), "{url}");
    }
    assert_eq!(
        public_url("https://docs.example/path#heading")
            .unwrap()
            .as_str(),
        "https://docs.example/path"
    );
    assert!(public_url("https://[2606:4700::1111]/").is_ok());
}

#[tokio::test]
async fn fetches_a_redirected_page_through_one_approval_and_pins_its_candidates_to_task() {
    let server = Server::start(vec![
        redirect("/final/page.html"),
        response(
            "text/html; charset=utf-8",
            br#"<!doctype html><html><head><title>Fixture &amp; evidence</title>
          <meta property="og:image" content="/reference.png"></head><body>
          <h1>Public reference</h1><p>Paper &amp; ink</p><script>hidden()</script>
          <p hidden>Secret CSS text</p>
          <img alt="Figure 1" src="detail.webp#photo"><img src="http://127.1/secret.png">
          &nbsp;</body></html>"#,
        ),
    ]);
    let temp = tempfile::tempdir().unwrap();
    let mut task = task(&temp, "pet-chat");
    task.set_test_public_endpoint(server.endpoint.clone());
    let (_sender, mut cancel) = watch::channel(false);
    let prepared = approved_fetch(
        &mut task,
        json!({"url":"http://zpet-fixture.example/entry"}),
        &mut cancel,
        true,
    )
    .await
    .unwrap();
    let receipt = prepared.execute(&mut cancel).await;
    assert!(valid_result(&receipt), "{receipt}");
    assert_eq!(receipt["title"], "Fixture & evidence");
    assert_eq!(receipt["requestedUrl"], "http://zpet-fixture.example/entry");
    assert_eq!(
        receipt["url"],
        "http://zpet-fixture.example/final/page.html"
    );
    assert_eq!(receipt["content"], "Public reference\n\nPaper & ink");
    assert_eq!(
        receipt["images"],
        json!([
            {"url":"http://zpet-fixture.example/reference.png","alt":""},
            {"url":"http://zpet-fixture.example/final/detail.webp","alt":"Figure 1"},
        ])
    );
    assert!(task.public_image_candidate(
        &public_url(receipt["url"].as_str().unwrap()).unwrap(),
        &public_url(receipt["images"][1]["url"].as_str().unwrap()).unwrap(),
    ));
    let state = task.state.lock().unwrap();
    let operation = state.tasks.last().unwrap().operations.last().unwrap();
    assert_eq!(operation.path, "http://zpet-fixture.example");
    assert_eq!(operation.tool, "web_fetch");
    assert_eq!(operation.summary.as_ref().unwrap().item_count, Some(2));
    assert_eq!(operation.code, "ok");
    server.finish(2);
}

#[tokio::test]
async fn denial_is_preserved_when_permissions_switch_to_full() {
    let server = Server::start(vec![redirect("/declined")]);
    let temp = tempfile::tempdir().unwrap();
    let mut task = task(&temp, "pet-chat");
    task.set_test_public_endpoint(server.endpoint.clone());
    let args = json!({"url":"http://zpet-fixture.example/declined"});
    let (_sender, mut cancel) = watch::channel(false);
    assert_eq!(
        approved_fetch(&mut task, args.clone(), &mut cancel, false)
            .await
            .err()
            .unwrap()["code"],
        "permission-denied"
    );
    super::super::set_permission(&mut task.state.lock().unwrap(), "full").unwrap();
    assert_eq!(
        task.authorize_web_fetch(&args, &mut cancel)
            .await
            .err()
            .unwrap()["code"],
        "permission-denied"
    );
    let alias = json!({"url":"http://zpet-fixture.example/alias"});
    let receipt = task
        .authorize_web_fetch(&alias, &mut cancel)
        .await
        .unwrap()
        .execute(&mut cancel)
        .await;
    assert_eq!(receipt["code"], "permission-denied");
    server.finish(1);
}

#[tokio::test]
async fn enforces_redirect_targets_mime_and_utf8_body_cap() {
    let server = Server::start(vec![
        redirect("http://127.1/forbidden"),
        response("application/json", b"{}"),
        response("text/plain", "中文页面".repeat(50_000).as_bytes()),
    ]);
    let temp = tempfile::tempdir().unwrap();
    let mut task = task(&temp, "pet-chat");
    task.set_test_public_endpoint(server.endpoint.clone());
    super::super::set_permission(&mut task.state.lock().unwrap(), "full").unwrap();
    let (_sender, mut cancel) = watch::channel(false);
    let args = json!({"url":"http://zpet-fixture.example/page"});
    for code in ["non-public-url", "unsupported-content-type", "ok"] {
        let receipt = task
            .authorize_web_fetch(&args, &mut cancel)
            .await
            .unwrap()
            .execute(&mut cancel)
            .await;
        assert!(valid_result(&receipt), "{receipt}");
        assert_eq!(receipt["code"], code);
        if code == "ok" {
            assert_eq!(receipt["truncated"], true);
            assert!(receipt["content"].as_str().unwrap().len() <= MAX_CONTENT_BYTES);
        }
    }
    server.finish(3);
}

#[tokio::test]
async fn cancellation_during_network_wait_sets_a_terminal_operation() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let (sender, mut cancel) = watch::channel(false);
    let (release, released) = std::sync::mpsc::channel();
    let peer = std::thread::spawn(move || {
        let (_socket, _) = listener.accept().unwrap();
        sender.send(true).unwrap();
        released.recv_timeout(Duration::from_secs(2)).unwrap();
    });
    let temp = tempfile::tempdir().unwrap();
    let mut task = task(&temp, "pet-chat");
    task.set_test_public_endpoint(endpoint);
    super::super::set_permission(&mut task.state.lock().unwrap(), "full").unwrap();
    let args = json!({"url":"http://zpet-fixture.example/stall"});
    let receipt = task
        .authorize_web_fetch(&args, &mut cancel)
        .await
        .unwrap()
        .execute(&mut cancel)
        .await;
    assert_eq!(receipt["code"], "cancelled");
    assert_eq!(
        task.state
            .lock()
            .unwrap()
            .tasks
            .last()
            .unwrap()
            .operations
            .last()
            .unwrap()
            .code,
        "cancelled"
    );
    release.send(()).unwrap();
    peer.join().unwrap();
}

#[tokio::test]
async fn quick_input_and_read_only_writes_do_not_start_network() {
    let temp = tempfile::tempdir().unwrap();
    let mut quick = task(&temp, "pet-quick-input");
    let (_sender, mut cancel) = watch::channel(false);
    let url = "https://docs.example/reference.png";
    assert_eq!(
        quick
            .authorize_web_fetch(&json!({"url":url}), &mut cancel)
            .await
            .err()
            .unwrap()["code"],
        "public-web-unavailable"
    );

    let temp = tempfile::tempdir().unwrap();
    let mut read =
        super::super::begin_task_at(temp.path(), "pet-web", "read-only", "pet-chat", "只读")
            .unwrap();
    let result = read
        .authorize_public_request(PublicTool::Import, public_url(url).unwrap(), &mut cancel)
        .await;
    assert_eq!(result.err().unwrap()["code"], "user-read-only");
}
