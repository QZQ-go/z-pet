use super::*;
use crate::commands::assistant::{
    begin_task_at,
    web_fetch::tests::{response, Server},
};

fn fixture() -> (DynamicImage, Vec<u8>) {
    let pixels = image::RgbaImage::from_fn(8, 6, |x, y| {
        image::Rgba([x as u8 * 30, y as u8 * 40, 70, 200])
    });
    let image = DynamicImage::ImageRgba8(pixels);
    let mut bytes = Cursor::new(Vec::new());
    image.write_to(&mut bytes, ImageFormat::Png).unwrap();
    (image, bytes.into_inner())
}

async fn material(
    task: &mut TaskGuard,
    name: &str,
    args: Value,
    cancel: &mut watch::Receiver<bool>,
) -> Value {
    match task.authorize_image_material(name, &args, cancel).await {
        Ok(prepared) => prepared.execute(cancel).await,
        Err(result) => result,
    }
}

#[tokio::test]
async fn discovered_image_import_and_crop_preserve_provenance() {
    let temp = tempfile::tempdir().unwrap();
    let (image, original) = fixture();
    let server = Server::start(vec![
        response(
            "text/html",
            br#"<html><body><p>Desk pet art</p><img src="/ref.png" alt="Reference"></body></html>"#,
        ),
        response("image/png", &original),
    ]);
    let mut task = begin_task_at(
        temp.path(),
        "image-pet",
        "image-material",
        "pet-chat",
        "寻找并裁切桌宠参考图",
    )
    .unwrap();
    task.set_test_public_endpoint(server.endpoint.clone());
    let (_stop, mut cancel) = watch::channel(false);
    let source_url = "http://zpet-fixture.example/page";
    let image_url = "http://zpet-fixture.example/ref.png";
    let import_args = json!({"url": image_url, "sourceUrl": source_url});
    let fake_source = material(&mut task, IMPORT, import_args.clone(), &mut cancel).await;
    assert_eq!(fake_source["code"], "image-source-unverified");

    let webpage = task
        .authorize_web_fetch(&json!({"url":source_url}), &mut cancel)
        .await
        .unwrap()
        .execute(&mut cancel)
        .await;
    assert_eq!(webpage["images"][0]["url"], image_url, "{webpage}");
    let imported = material(&mut task, IMPORT, import_args, &mut cancel).await;
    assert!(valid_result(IMPORT, &imported), "{imported}");
    assert_eq!(imported["code"], "imported", "{imported}");
    assert_eq!(imported["provenance"]["sourceUrl"], source_url);
    assert_eq!(imported["sha256"], files::hash(&original));
    let original_path = imported["artifactPath"].as_str().unwrap();
    let view = task
        .authorize("view_image", &json!({"path":original_path}), &mut cancel)
        .await
        .unwrap()
        .execute_async(&mut cancel)
        .await;
    assert_eq!(view.result["sourceWidth"], Value::Null);
    assert_eq!(view.result["width"], 8);
    assert!(view.image.is_some());

    let args = json!({"path":original_path, "x":1, "y":2, "width":3, "height":2, "expectedHash":view.result["hash"]});
    let cropped = material(&mut task, CROP, args.clone(), &mut cancel).await;
    assert!(valid_result(CROP, &cropped), "{cropped}");
    assert_eq!(cropped["code"], "cropped", "{cropped}");
    assert_eq!(
        cropped["provenance"]["sourceReceipt"],
        imported["provenancePath"]
    );
    assert_eq!(cropped["provenance"]["sourceSha256"], imported["sha256"]);
    assert_eq!(cropped["provenance"]["sourcePath"], original_path);
    let cropped_path = cropped["artifactPath"].as_str().unwrap();
    let cropped_bytes = std::fs::read(task.workspace.join(cropped_path)).unwrap();
    let pixels = image::load_from_memory(&cropped_bytes).unwrap().to_rgba8();
    assert_eq!(pixels, image.crop_imm(1, 2, 3, 2).to_rgba8());
    assert_eq!(
        std::fs::read(task.workspace.join(original_path)).unwrap(),
        original
    );
    let sidecar = std::fs::read(
        task.workspace
            .join(cropped["provenancePath"].as_str().unwrap()),
    )
    .unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&sidecar).unwrap()["sha256"],
        files::hash(&cropped_bytes)
    );
    assert_eq!(material(&mut task, CROP, args, &mut cancel).await, cropped);
    let state = task.state.lock().unwrap();
    let operations = &state.tasks.last().unwrap().operations;
    assert!(operations
        .iter()
        .any(|operation| operation.tool == IMPORT && operation.ok));
    assert!(operations.iter().any(|operation| operation.tool == CROP
        && operation.ok
        && operation
            .output_path
            .as_deref()
            .is_some_and(|path| Path::new(path) == task.workspace.join(cropped_path))));
    server.finish(2);
}

#[tokio::test]
async fn crop_reads_external_file_directly_and_honors_stop() {
    let temp = tempfile::tempdir().unwrap();
    let (_, original) = fixture();
    let external = temp.path().canonicalize().unwrap().join("external.png");
    std::fs::write(&external, original).unwrap();
    let root = temp.path().join("app");
    let mut task = begin_task_at(
        &root,
        "image-pet",
        "crop-permission",
        "pet-chat",
        "裁切图片",
    )
    .unwrap();
    let args = json!({"path":external, "x":0, "y":0, "width":2, "height":2, "format":"webp"});
    let (stop, mut cancel) = watch::channel(false);
    let result = material(&mut task, CROP, args.clone(), &mut cancel).await;
    assert_eq!(result["code"], "cropped");
    task.finish("completed");

    let mut task = begin_task_at(&root, "image-pet", "crop-stop", "pet-chat", "裁切图片").unwrap();
    let prepared = task
        .authorize_image_material(CROP, &args, &mut cancel)
        .await;
    stop.send(true).unwrap();
    assert_eq!(
        prepared.unwrap().execute(&mut cancel).await["code"],
        "cancelled"
    );
    assert_eq!(std::fs::read(&external).unwrap(), fixture().1);
}

#[tokio::test]
async fn rejects_invalid_mime_region_and_unauthorized_sources() {
    let temp = tempfile::tempdir().unwrap();
    let (_, original) = fixture();
    let image_url = "http://zpet-fixture.example/ref.webp";
    let server = Server::start(vec![response("image/webp", &original)]);
    let root = temp.path().join("app");
    let mut task = begin_task_at(
        &root,
        "image-pet",
        "bad-material",
        "pet-chat",
        &format!("导入 [{image_url}]({image_url})"),
    )
    .unwrap();
    task.set_test_public_endpoint(server.endpoint.clone());

    let (_stop, mut cancel) = watch::channel(false);
    let result = material(&mut task, IMPORT, json!({"url":image_url}), &mut cancel).await;
    assert_eq!(result["code"], "image-content-type-mismatch", "{result}");
    std::fs::write(task.workspace.join("image.png"), original).unwrap();
    let mut args = json!({"path":"image.png", "x":7, "y":0, "width":2, "height":1});
    let result = material(&mut task, CROP, args.clone(), &mut cancel).await;
    assert_eq!(result["code"], "crop-out-of-bounds");
    args["width"] = json!(1);
    args["expectedHash"] = json!("0".repeat(64));
    let result = material(&mut task, CROP, args.clone(), &mut cancel).await;
    assert_eq!(result["code"], "resource-changed");
    task.finish("completed");

    for owner in ["pet-chat", "pet-quick-input"] {
        let mut task = begin_task_at(&root, "image-pet", owner, owner, "不要修改原图，任务只读")
            .unwrap();
        assert_eq!(
            material(&mut task, CROP, args.clone(), &mut cancel).await["code"],
            "user-read-only"
        );
        assert!(!task.workspace.join("authoring").exists());
        task.finish("completed");
    }
    let mut quick = begin_task_at(&root, "image-pet", "quick-crop", "pet-quick-input", "裁切图片")
        .unwrap();
    let unverified = material(&mut quick, IMPORT, json!({"url":image_url}), &mut cancel).await;
    assert_eq!(unverified["code"], "image-source-unverified");
    args.as_object_mut().unwrap().remove("expectedHash");
    assert_eq!(
        material(&mut quick, CROP, args, &mut cancel).await["code"],
        "cropped"
    );
    server.finish(1);
}

#[test]
fn publishes_complete_files_without_overwriting_existing_targets() {
    let temp = tempfile::tempdir().unwrap();
    let workspace = Directory::open(&temp.path().canonicalize().unwrap()).unwrap();
    workspace.publish("first", b"original", &|| false).unwrap();
    assert_eq!(
        workspace.publish("first", b"conflict", &|| false),
        Err("already-exists")
    );
    assert_eq!(
        workspace.publish("stopped", b"discarded", &|| true),
        Err("cancelled")
    );
    assert_eq!(workspace.entries().unwrap(), vec!["first"]);
    assert_eq!(
        std::fs::read(workspace.path.join("first")).unwrap(),
        b"original"
    );
}
