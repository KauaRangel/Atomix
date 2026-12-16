// Previne o console extra no Windows em builds release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  atomix_desktop_lib::run();
}
