// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--check-pi-runtime") {
        std::process::exit(if z_pet_lib::check_pi_runtime() { 0 } else { 1 });
    }
    z_pet_lib::run()
}
