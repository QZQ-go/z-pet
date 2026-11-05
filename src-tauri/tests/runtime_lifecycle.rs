//! ZP-2026-0162 B3: isolated-subprocess fault injection for the startup to
//! exit lifecycle. Every scenario runs the real probe binary against its own
//! temp runtime root; classification is asserted through the library API the
//! next startup would use.

use std::path::{Path, PathBuf};
use std::process::Command;

use z_pet_lib::runtime_lifecycle::{
    self, PreviousRunClassification, PreviousRunSummary, RunStateRecord, RUN_STATE_FILE,
};

fn scenario_root(tag: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!(
        "z-pet-lifecycle-probe-{}-{}-{tag}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&root).unwrap();
    root
}

fn run_probe(root: &Path, scenario: &str) -> std::process::Output {
    Command::new(env!("CARGO_BIN_EXE_zpet-lifecycle-probe"))
        .env("ZPET_LIFECYCLE_ROOT", root)
        .env("ZPET_LIFECYCLE_PROBE", scenario)
        .output()
        .expect("probe should run")
}

fn read_state(root: &Path) -> Option<RunStateRecord> {
    runtime_lifecycle::read_run_state_for_test(&root.join(RUN_STATE_FILE))
        .expect("state read should not hard-fail")
}

fn classify(root: &Path) -> PreviousRunSummary {
    let state = read_state(root).expect("state should exist after probe");
    runtime_lifecycle::classify_previous_run_for_test(root, &state)
}

#[test]
fn clean_exit_yields_normal_classification() {
    let root = scenario_root("clean");
    let output = run_probe(&root, "clean-exit");
    assert!(output.status.success(), "probe should exit 0");

    let state = read_state(&root).unwrap();
    assert!(state.clean_shutdown);
    assert_eq!(state.startup_stage, "exit-complete");

    assert_eq!(
        classify(&root).classification,
        PreviousRunClassification::Normal
    );
}

#[test]
fn main_thread_panic_yields_panic_evidence_with_redacted_message() {
    let root = scenario_root("panic-main");
    let output = run_probe(&root, "panic-main");
    assert!(!output.status.success(), "panicking probe must fail");

    let state = read_state(&root).unwrap();
    assert!(!state.clean_shutdown);

    let summary = classify(&root);
    assert_eq!(
        summary.classification,
        PreviousRunClassification::PanicEvidence
    );
    let digest = summary.panic_digest.expect("digest should exist");
    assert!(
        !digest.contains("/Users/probe"),
        "digest leaked a path: {digest}"
    );

    // The stored report itself must also be path-free.
    let run_dir = root.join(&state.run_id);
    let report = std::fs::read_to_string(run_dir.join("panic-0.json")).unwrap();
    assert!(
        !report.contains("/Users/probe"),
        "report leaked a path: {report}"
    );
    assert!(report.contains("\"threadRole\":\"main\""));
}

#[test]
fn worker_panic_then_clean_exit_stays_normal_with_digest() {
    let root = scenario_root("worker");
    let output = run_probe(&root, "panic-worker-then-clean");
    assert!(output.status.success(), "probe should survive worker panic");

    let state = read_state(&root).unwrap();
    assert!(
        state.clean_shutdown,
        "worker panic must not block clean exit"
    );

    let summary = classify(&root);
    assert_eq!(summary.classification, PreviousRunClassification::Normal);
    let digest = summary.panic_digest.expect("worker digest should be kept");
    assert!(
        !digest.contains("leakme123456"),
        "digest leaked a secret-like value: {digest}"
    );

    let run_dir = root.join(&state.run_id);
    let report = std::fs::read_to_string(run_dir.join("panic-0.json")).unwrap();
    assert!(report.contains("\"threadRole\":\"worker\""));
    assert!(
        !report.contains("leakme123456"),
        "report leaked a secret-like value"
    );
}

#[test]
fn hard_abort_without_report_yields_unclean() {
    let root = scenario_root("abort");
    let output = run_probe(&root, "hard-abort");
    assert!(!output.status.success(), "abort must fail");

    let state = read_state(&root).unwrap();
    assert!(!state.clean_shutdown);

    let summary = classify(&root);
    assert_eq!(summary.classification, PreviousRunClassification::Unclean);
    assert!(
        summary.panic_digest.is_none(),
        "abort leaves no panic report"
    );
}

#[test]
fn next_acquire_read_returns_previous_classification() {
    let root = scenario_root("chain");
    let first = run_probe(&root, "clean-exit");
    assert!(first.status.success());

    // Second probe in the same root sees the first as previous run.
    let second = run_probe(&root, "panic-main");
    assert!(!second.status.success());

    let summary = classify(&root);
    assert_eq!(
        summary.classification,
        PreviousRunClassification::PanicEvidence
    );
    assert_eq!(
        summary.run_id.as_deref(),
        Some(read_state(&root).unwrap().run_id.as_str())
    );
}
