use super::modules;

#[test]
fn follows_the_module_declarations_from_the_roots() {
    assert_eq!(
        modules(&[
            ("kit/Cargo.toml", ""),
            (
                "kit/src/lib.rs",
                "mod a;\nmod b { mod c; #[path = \"x.rs\"] mod d; }\n#[path = \"odd/e.rs\"]\nmod e;\nmod r#type;\n"
            ),
            ("kit/src/a/mod.rs", "mod inner;\n"),
            ("kit/src/a/inner.rs", "mod deep;\n"),
            ("kit/src/a/inner/deep.rs", ""),
            ("kit/src/b/c.rs", ""),
            ("kit/src/b/x.rs", ""),
            ("kit/src/odd/e.rs", "mod f;\n"),
            ("kit/src/odd/f.rs", ""),
            ("kit/src/type.rs", ""),
        ]),
        [
            "kit/src/lib.rs ",
            "kit/src/a/mod.rs a",
            "kit/src/a/inner.rs a::inner",
            "kit/src/a/inner/deep.rs a::inner::deep",
            "kit/src/b/c.rs b::c",
            "kit/src/b/x.rs b::d",
            "kit/src/odd/e.rs e",
            "kit/src/odd/f.rs e::f",
            "kit/src/type.rs type",
        ]
    );
}

#[test]
fn names_files_that_no_module_declares_after_their_path() {
    assert_eq!(
        modules(&[
            ("kit/Cargo.toml", ""),
            ("kit/src/lib.rs", ""),
            ("kit/src/lost/deep.rs", "mod own;\n"),
            ("kit/src/lost/deep/own.rs", ""),
            ("kit/tests/run.rs", "mod common;\n"),
            ("kit/tests/common/mod.rs", ""),
            ("kit/tests/unused/mod.rs", ""),
            ("loose.rs", ""),
        ]),
        [
            "kit/src/lib.rs ",
            "kit/src/lost/deep.rs lost::deep",
            "kit/src/lost/deep/own.rs lost::deep::own",
            "kit/tests/run.rs ",
            "kit/tests/common/mod.rs common",
            "kit/tests/unused/mod.rs ",
            "loose.rs ",
        ]
    );
}

#[test]
fn reads_every_place_that_a_configuration_gives_a_module() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "#[cfg_attr(unix, path = \"unix.rs\")]\n#[cfg_attr(windows, path = \"windows.rs\")]\nmod system;\n"
            ),
            ("src/unix.rs", ""),
            ("src/windows.rs", ""),
            ("src/system.rs", ""),
        ]),
        [
            "src/lib.rs ",
            "src/unix.rs system",
            "src/windows.rs system",
            "src/system.rs system",
        ]
    );
}

#[test]
fn stops_at_a_file_that_names_itself() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            ("src/lib.rs", "#[path = \"lib.rs\"]\nmod again;\nmod a;\n"),
            ("src/a.rs", "#[path = \"a.rs\"]\nmod b;\n"),
        ]),
        ["src/lib.rs ", "src/a.rs a"]
    );
}
