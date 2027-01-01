#[cfg(unix)]
use wism_fixture::Checkout;
use wism_graph::Position;

#[cfg(unix)]
use super::edges_at;
use super::{edges, problems, targets};

#[cfg(unix)]
fn linked(links: &[(&str, &str)], entries: &[(&str, &str)]) -> Vec<String> {
    let checkout = Checkout::new(entries);
    for (link, folder) in links {
        let link = checkout.root().join(link);
        std::fs::create_dir_all(link.parent().expect("a link has a parent"))
            .expect("the folder is made");
        std::os::unix::fs::symlink(checkout.root().join(folder), link).expect("the link is made");
    }
    edges_at(checkout.root(), entries)
}

#[test]
fn replaces_a_written_extension_in_the_order_of_typescript() {
    for (written, files) in [
        ("./a.js", &["a.ts", "a.tsx", "a.js", "a.jsx"][..]),
        ("./a.js", &["a.d.ts"]),
        ("./a.jsx", &["a.tsx", "a.ts", "a.jsx", "a.js"]),
        ("./a.ts", &["a.ts", "a.tsx", "a.js", "a.jsx"]),
        ("./a.tsx", &["a.tsx", "a.ts", "a.jsx", "a.js"]),
        ("./a.mjs", &["a.mts", "a.mjs"]),
        ("./a.mjs", &["a.d.mts"]),
        ("./a.mts", &["a.mts", "a.mjs"]),
        ("./a.cjs", &["a.cts", "a.cjs"]),
        ("./a.cts", &["a.cts", "a.cjs"]),
        ("./a.json", &["a.json", "a.d.json.ts"]),
        ("./a", &["a.ts", "a.tsx", "a.js", "a.jsx", "a/index.ts"]),
        ("./a", &["a.d.ts"]),
    ] {
        let text = format!("import \"{written}\";\n");
        for first in 0..files.len() {
            let mut entries = vec![("index.ts", text.as_str())];
            entries.extend(files[first..].iter().map(|file| (*file, "")));
            assert_eq!(
                targets(&entries),
                [files[first]],
                "{written} {:?}",
                &files[first..]
            );
        }
    }
}

#[cfg(unix)]
#[test]
fn takes_the_types_of_a_package_before_its_main_file() {
    for field in ["types", "typings"] {
        let package =
            format!(r#"{{ "name": "kit", "main": "out.js", "{field}": "src/index.ts" }}"#);
        assert_eq!(
            linked(
                &[("node_modules/kit", "kit")],
                &[
                    ("a.ts", "import \"kit\";\n"),
                    ("kit/package.json", &package),
                    ("kit/out.js", ""),
                    ("kit/src/index.ts", ""),
                ]
            ),
            ["a.ts:1:8 kit/src/index.ts"]
        );
    }
}

#[cfg(unix)]
#[test]
fn leads_the_name_of_a_node_module_to_node_itself() {
    assert_eq!(
        linked(
            &[("node_modules/path", "path")],
            &[
                (
                    "a.ts",
                    "import \"path\";\nimport \"node:path\";\nimport \"path/index.js\";\n"
                ),
                (
                    "path/package.json",
                    r#"{ "name": "path", "main": "index.ts" }"#
                ),
                ("path/index.ts", ""),
            ]
        ),
        ["a.ts:3:8 path/index.ts"]
    );
}

#[cfg(unix)]
#[test]
fn finds_a_declaration_that_only_typescript_looks_for() {
    assert_eq!(
        linked(
            &[
                ("node_modules/@types/x", "x"),
                ("node_modules/@types/s__y", "y"),
                ("node_modules/@s/kit", "kit"),
                ("node_modules/plain", "kit"),
            ],
            &[
                (
                    "a.ts",
                    "import \"x\";\nimport \"x/sub\";\nimport \"@s/y\";\nimport \"./style.css\";\nimport \"@s/kit/style.css\";\nimport \"plain/style.css\";\n"
                ),
                ("style.d.css.ts", ""),
                ("x/package.json", r#"{ "name": "@types/x" }"#),
                ("x/index.d.ts", ""),
                ("x/sub.d.ts", ""),
                (
                    "y/package.json",
                    r#"{ "name": "@types/s__y", "types": "y.d.ts" }"#
                ),
                ("y/y.d.ts", ""),
                ("kit/package.json", r#"{ "main": "index.ts" }"#),
                ("kit/index.ts", ""),
                ("kit/style.d.css.ts", ""),
            ]
        ),
        [
            "a.ts:1:8 x/index.d.ts",
            "a.ts:2:8 x/sub.d.ts",
            "a.ts:3:8 y/y.d.ts",
            "a.ts:4:8 style.d.css.ts",
            "a.ts:5:8 kit/style.d.css.ts",
            "a.ts:6:8 kit/style.d.css.ts",
        ]
    );
}

#[cfg(unix)]
#[test]
fn gives_no_edge_to_a_missing_file_of_a_package_with_a_scope() {
    assert_eq!(
        linked(
            &[("node_modules/@s/kit", "kit")],
            &[
                (
                    "a.ts",
                    "import \"@s/kit\";\nimport \"@s/kit/lib/a.js\";\nimport \"@s/kit/lib/gone.js\";\nimport \"@s\";\n"
                ),
                (
                    "kit/package.json",
                    r#"{ "name": "@s/kit", "main": "index.ts" }"#
                ),
                ("kit/index.ts", ""),
                ("kit/lib/a.ts", ""),
            ]
        ),
        ["a.ts:1:8 kit/index.ts", "a.ts:2:8 kit/lib/a.ts"]
    );
}

#[test]
fn reads_a_plain_template_as_a_text() {
    assert_eq!(
        edges(&[
            ("a.ts", ""),
            (
                "b.cjs",
                "require(`./a.ts`);\nrequire(`./${a}.ts`);\nimport(`./a\\u002ets`);\nrequire(\"./\\u0061.ts\");\n"
            ),
        ]),
        ["b.cjs:1:9 a.ts", "b.cjs:3:8 a.ts", "b.cjs:4:9 a.ts"]
    );
}

#[test]
fn reads_an_extension_in_capitals_like_one_in_small_letters() {
    let package = r##"{ "imports": { "#x": { "import": "./x.mts", "require": "./x.cts" } } }"##;
    let text = "const a: number = 1;\nimport \"#x\";\n";
    for (path, target) in [("A.TS", "x.mts"), ("A.CTS", "x.cts")] {
        assert_eq!(
            edges(&[
                ("package.json", package),
                ("x.mts", ""),
                ("x.cts", ""),
                (path, text)
            ]),
            [format!("{path}:2:8 {target}")]
        );
    }
}

#[test]
fn says_why_a_script_does_not_parse() {
    let text = "import \"./a.ts\";\n\"日\"; const = ;\n";
    let found = problems(&[("a.ts", text)]);
    let [problem] = found.as_slice() else {
        panic!("one problem: {found:?}");
    };
    assert_eq!((problem.rule, problem.path.as_str()), ("syntax", "a.ts"));
    let at = Position {
        line: 2,
        column: 12,
    };
    assert_eq!(problem.at, at);
    assert!(
        problem
            .message
            .starts_with("The file does not parse, so wism may miss imports: Unexpected token"),
        "{}",
        problem.message
    );
}
