use super::{Graph, graph, modules};
use crate::collect::{Repository, collect};
use crate::fixture::Tree;

#[test]
fn reads_a_file_by_its_name_alone() {
    let script = "import \"./a\";\n";
    let scripts = [
        "x.ts", "x.tsx", "x.mts", "x.cts", "x.js", "x.jsx", "x.mjs", "x.cjs", "x.d.ts", "X.TS",
    ];
    for name in scripts {
        assert_eq!(
            graph(&[("a.js", ""), (name, script)]).edges,
            [format!("{name}:1:8 a.js")]
        );
    }
    for name in ["x.json", "x.ts.txt", "ts", "x.vue"] {
        assert_eq!(graph(&[("a.js", ""), (name, script)]), Graph::default());
    }
    assert_eq!(
        modules(&[("X.RS", ""), ("x.rs.txt", ""), ("rs", "")]),
        ["X.RS "]
    );
    assert_eq!(
        graph(&[
            ("Cargo.toml", "["),
            ("kit/Cargo.toml", "["),
            ("x/MyCargo.toml", "[")
        ])
        .problems
        .len(),
        2
    );
}

#[test]
fn counts_a_place_after_the_mark_and_in_utf16_units() {
    assert_eq!(
        graph(&[
            ("Cargo.toml", "\u{feff}[package]\nbuild = \"b.rs\"\n"),
            ("a.ts", "\u{feff}/* 日😀 */ import \"./b.ts\";\n"),
            ("b.rs", "\u{feff}/* 日😀 */ mod c; use c::go;\n"),
            ("b.ts", ""),
            ("b/c.rs", ""),
            ("c.rs", ""),
        ]),
        Graph {
            edges: vec![
                "a.ts:1:18 b.ts".to_owned(),
                "b.rs:1:22 c::go @ c.rs".to_owned(),
            ],
            modules: vec![
                "b.rs ".to_owned(),
                "b/c.rs ".to_owned(),
                "c.rs c".to_owned(),
            ],
            problems: Vec::new(),
        }
    );
    let broken = graph(&[
        ("a/Cargo.toml", "\u{feff}a = \"日😀\" b"),
        ("a.ts", "\u{feff}/* 日😀 */ const = 1;\n"),
        ("b.rs", "\u{feff}/* 日😀 */ let x = 1;\n"),
    ]);
    let places: Vec<&str> = broken
        .problems
        .iter()
        .filter_map(|problem| problem.split(' ').nth(1))
        .collect();
    assert_eq!(places, ["a.ts:1:17", "a/Cargo.toml:1:11", "b.rs:1:11"]);
}

#[test]
fn hands_over_the_words_of_the_whole_graph() {
    let entries = [
        ("a.ts", "import \"./b.ts\";\nimport \"./c.ts\";\n"),
        ("b.ts", ""),
        ("c.ts", "const = ;\n"),
        ("src/a.rs", ""),
    ];
    let tree = Tree::new(&entries);
    let files = Tree::names(&entries);
    let words = Repository {
        root: tree.root.clone(),
        files: files.clone(),
    }
    .graph();
    assert_eq!(words[..3], [2, 1, 1]);
    assert_eq!(words, crate::transfer::encode(&collect(&tree.root, &files)));
}

#[test]
fn names_a_target_as_the_source_writes_it() {
    let entries = [
        ("Cargo.toml", ""),
        ("a.ts", "import \"./b\";\nimport(\"./b.js\");\n"),
        ("b.ts", ""),
        (
            "src/lib.rs",
            "extern crate self as kit;\nmod r#fn;\nuse {::kit::r#fn, crate::{r#fn::a as b}};\nfn f() { self :: r#fn::<u8>::go(); }\n",
        ),
        ("src/fn.rs", ""),
    ];
    let tree = Tree::new(&entries);
    let specifiers: Vec<String> = collect(&tree.root, &Tree::names(&entries))
        .edges
        .into_iter()
        .map(|edge| edge.specifier)
        .collect();
    assert_eq!(
        specifiers,
        [
            "./b",
            "./b.js",
            "::kit::r#fn",
            "crate::r#fn::a",
            "self::r#fn::go",
        ]
    );
}

#[test]
fn leads_the_name_that_a_crate_gives_itself_to_its_root() {
    assert_eq!(
        graph(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "extern crate self as kit;\nmod a;\n#[::kit::a::attr] struct S;\nwrap! { <T>::kit::a::go(), ::kit::a::go() }\n",
            ),
            ("src/a.rs", ""),
        ])
        .edges,
        [
            "src/lib.rs:3:5 a::attr @ src/a.rs",
            "src/lib.rs:4:30 a::go @ src/a.rs",
        ]
    );
}

#[test]
fn says_where_a_rust_file_with_a_manifest_of_its_own_stops_to_parse() {
    let head = "#!/usr/bin/env cargo\n---\n[dependencies]\n---\n";
    for (text, place) in [("fn f() {\n", "5:8"), ("fn f() {}\nlet x = 1;\n", "6:1")] {
        let found = graph(&[("x.rs", &format!("{head}{text}"))]);
        assert_eq!(found.problems.len(), 1);
        assert!(
            found.problems[0].starts_with(&format!("syntax x.rs:{place} ")),
            "{}",
            found.problems[0]
        );
    }
}
