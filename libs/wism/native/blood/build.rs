use std::env;
use std::fs::File;
use std::path::{Path, PathBuf};
use std::process::Command;

const PACKAGE: &str = "package.blood";
const LIBRARY: &str = "wism_blood_core";

fn blood(package: &Path) -> PathBuf {
    package
        .ancestors()
        .map(|folder| folder.join("node_modules/.bin/blood"))
        .find(|found| found.is_file())
        .unwrap_or_else(|| PathBuf::from("blood"))
}

fn run(package: &Path, args: &[&str]) {
    let status = Command::new(blood(package))
        .current_dir(package)
        .args(args)
        .status()
        .expect("blood starts");
    assert!(status.success(), "blood {args:?} fails");
}

fn main() {
    println!("cargo:rerun-if-changed=.");
    println!("cargo:rustc-check-cfg=cfg(blood)");
    let is_native = env::var("HOST") == env::var("TARGET");
    if cfg!(windows) || !is_native {
        return;
    }
    let package = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").expect("cargo names the folder"));
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("cargo names the output folder"));
    let manifest = File::open(package.join(PACKAGE)).expect("the package has a manifest");
    manifest.lock().expect("the manifest can be locked");
    let library = out.join(format!("lib{LIBRARY}.a"));
    let library = library
        .to_str()
        .expect("the path of the output folder is UTF-8");
    run(&package, &["pkg", "fetch"]);
    run(
        &package,
        &["build", "--release", "--emit", "staticlib", "-o", library],
    );
    println!("cargo:rustc-cfg=blood");
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static={LIBRARY}");
}
