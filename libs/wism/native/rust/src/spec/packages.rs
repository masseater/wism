use super::{edges, modules};

#[test]
fn gives_a_file_to_the_nearest_package_above_it() {
    let entries = [
        (
            "Cargo.toml",
            "[workspace]\nmembers = [\"kit\", \"kit/deep\"]\n",
        ),
        ("kit/Cargo.toml", ""),
        ("kit/deep/Cargo.toml", ""),
        ("kit/deep/src/c.rs", ""),
        ("kit/deep/src/lost.rs", "use crate::c::go;\n"),
        ("kit/deep/src/main.rs", "mod c;\n"),
        ("kit/src/c.rs", ""),
        ("kit/src/lib.rs", "mod c;\n"),
        ("kit/src/lost.rs", "use crate::c::go;\n"),
        ("src/c.rs", ""),
        ("src/lib.rs", "mod c;\n"),
        ("src/lost.rs", "use crate::c::go;\n"),
    ];
    assert_eq!(
        edges(&entries),
        [
            "kit/deep/src/lost.rs:1:5 c::go @ kit/deep/src/c.rs",
            "kit/src/lost.rs:1:5 c::go @ kit/src/c.rs",
            "src/lost.rs:1:5 c::go @ src/c.rs",
        ]
    );
}

#[test]
fn starts_a_crate_at_every_target() {
    let text = "mod part;\nuse crate::part::go;\n";
    let manifest = "[package]\nbuild = \"make/build.rs\"\n[lib]\npath = \"own/kit.rs\"\n[[bin]]\npath = \"own/tool/tool.rs\"\n[[test]]\npath = \"own/test/test.rs\"\n[[bench]]\npath = \"own/bench/bench.rs\"\n[[example]]\npath = \"./own/example/../example/example.rs\"\n";
    for root in [
        "make/build.rs",
        "own/kit.rs",
        "own/tool/tool.rs",
        "own/test/test.rs",
        "own/bench/bench.rs",
        "own/example/example.rs",
        "src/main.rs",
        "src/bin/one.rs",
        "src/bin/two/main.rs",
        "tests/run.rs",
        "tests/demo/main.rs",
        "benches/speed.rs",
        "benches/demo/main.rs",
        "examples/show.rs",
        "examples/demo/main.rs",
    ] {
        let (folder, _) = root.rsplit_once('/').expect("the root is in a folder");
        let part = format!("{folder}/part/mod.rs");
        let entries = [("Cargo.toml", manifest), (root, text), (&part, "")];
        assert_eq!(
            edges(&entries),
            [format!("{root}:2:5 part::go @ {part}")],
            "{root}"
        );
        assert_eq!(
            modules(&entries),
            [format!("{root} "), format!("{part} part")],
            "{root}"
        );
    }
}

#[test]
fn starts_a_crate_at_a_target_that_another_target_declares_as_its_module() {
    for other in ["tests/one.rs", "tests/two.rs"] {
        let mut entries = [
            ("Cargo.toml", ""),
            (other, "mod part;\n"),
            ("tests/part.rs", "mod help;\nuse self::help::go;\n"),
            ("tests/help/mod.rs", ""),
            ("tests/part/help.rs", ""),
        ];
        entries.sort_unstable();
        let mut found = edges(&entries);
        found.sort_unstable();
        assert_eq!(
            found,
            [
                "tests/part.rs:2:5 help::go @ tests/help/mod.rs",
                "tests/part.rs:2:5 part::help::go @ tests/part/help.rs",
            ],
            "{other}"
        );
    }
}

#[test]
fn gives_a_file_that_no_module_declares_to_the_library_before_the_program() {
    for (manifest, library) in [
        ("", "src/lib.rs"),
        ("[lib]\npath = \"src/kit.rs\"\n", "src/kit.rs"),
    ] {
        assert_eq!(
            edges(&[
                ("Cargo.toml", manifest),
                ("src/bin/tool.rs", "mod c;\n"),
                ("src/bin/c.rs", ""),
                (library, "mod a;\n"),
                ("src/a.rs", ""),
                ("src/main.rs", "mod b;\n"),
                ("src/b.rs", ""),
                (
                    "src/lost.rs",
                    "use crate::a::go;\nuse crate::b::go as b;\nuse crate::c::go as c;\n"
                ),
            ]),
            [
                "src/lost.rs:1:5 a::go @ src/a.rs".to_owned(),
                format!("src/lost.rs:2:5 b::go @ {library}"),
                format!("src/lost.rs:3:5 c::go @ {library}"),
            ]
        );
    }
}

#[test]
fn names_the_files_of_a_package_without_a_root_after_their_path() {
    assert_eq!(
        edges(&[
            ("Cargo.toml", ""),
            ("src/a.rs", "use crate::b::go;\nuse super::c::d::go as d;\n"),
            ("src/b.rs", ""),
            ("src/c/d.rs", "use super::super::a::go;\nuse super::gone;\n"),
        ]),
        [
            "src/a.rs:1:5 b::go @ src/b.rs",
            "src/a.rs:2:5 c::d::go @ src/c/d.rs",
            "src/c/d.rs:1:5 a::go @ src/a.rs",
            "src/c/d.rs:2:5 c::gone @ nowhere",
        ]
    );
}

#[test]
fn prefers_a_declared_module_to_a_file_of_its_name_that_no_module_declares() {
    assert_eq!(
        edges(&[
            ("Cargo.toml", ""),
            ("src/lib.rs", "mod x { pub fn y() {} }\nmod user;\n"),
            ("src/user.rs", "use crate::x::y;\n"),
            ("src/x.rs", "use crate::user::go;\n"),
        ]),
        [
            "src/user.rs:1:5 x::y @ src/lib.rs",
            "src/x.rs:1:5 user::go @ src/user.rs",
        ]
    );
}

#[test]
fn keeps_a_module_private_in_a_file_that_no_module_declares() {
    for lost in ["src/lost.rs", "src/lost/mod.rs"] {
        assert_eq!(
            edges(&[
                ("Cargo.toml", ""),
                ("src/lib.rs", "mod user;\n"),
                (lost, "mod run;\npub use self::run::run;\n"),
                ("src/lost/run.rs", "pub fn run() {}\n"),
                ("src/user.rs", "use crate::lost::run;\n"),
            ]),
            [
                format!("{lost}:2:9 lost::run::run @ src/lost/run.rs"),
                format!("src/user.rs:1:5 lost::run @ {lost}"),
            ]
        );
    }
}
