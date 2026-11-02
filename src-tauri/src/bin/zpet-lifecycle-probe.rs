//! Isolated lifecycle scenario probe for ZP-2026-0162 B3 fault injection.
//!
//! The test harness spawns this binary as an independent subprocess with:
//! - ZPET_LIFECYCLE_ROOT: the runtime evidence root to use
//! - ZPET_LIFECYCLE_PROBE: one of
//!   clean-exit | panic-main | panic-worker-then-clean | hard-abort
//!
//! Each scenario acquires the "main instance" state first, so the next
//! reader can classify how this process ended.

use std::path::PathBuf;

fn main() {
    let scenario = std::env::var("ZPET_LIFECYCLE_PROBE").unwrap_or_default();
    let root = PathBuf::from(std::env::var("ZPET_LIFECYCLE_ROOT").expect("root required"));

    z_pet_lib::runtime_lifecycle::reset_for_scenario(None);
    z_pet_lib::runtime_lifecycle::install_panic_hook();
    z_pet_lib::runtime_lifecycle::initialize_runtime_root(root.clone())
        .expect("probe root should initialize");
    z_pet_lib::runtime_lifecycle::record_instance_acquired(&root, "0.0.0-probe")
        .expect("probe should acquire state");

    match scenario.as_str() {
        "clean-exit" => {
            z_pet_lib::runtime_lifecycle::mark_exit_complete();
            std::process::exit(0);
        }
        "panic-main" => {
            // Deliberate main-thread panic with a path-like payload: the
            // report must keep the message but redact the local path.
            panic!("probe main panic at /Users/probe/secret.txt");
        }
        "panic-worker-then-clean" => {
            let worker = std::thread::Builder::new()
                .name("worker".to_string())
                .spawn(|| {
                    panic!("probe worker panic with token=leakme123456");
                })
                .expect("worker should spawn");
            let _ = worker.join();
            z_pet_lib::runtime_lifecycle::mark_exit_complete();
            std::process::exit(0);
        }
        "hard-abort" => {
            // No panic hook runs on abort: leaves an unclean state with no
            // crash report, the hardest classification case.
            std::process::abort();
        }
        other => {
            eprintln!("unknown probe scenario: {other}");
            std::process::exit(2);
        }
    }
}
