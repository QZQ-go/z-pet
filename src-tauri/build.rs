fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos")
        && std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() != Ok("aarch64")
    {
        panic!("z-pet supports macOS only on Apple Silicon (aarch64); Intel Mac builds are unsupported");
    }
    tauri_build::build()
}
