// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--check-pi-runtime") {
        std::process::exit(if z_pet_lib::check_pi_runtime() { 0 } else { 1 });
    }
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    if matches!(
        arguments.first().map(String::as_str),
        Some("--export-profile" | "--restore-profile")
    ) {
        std::process::exit(z_pet_lib::profile_backup_cli(&arguments));
    }
    z_pet_lib::run()
}
