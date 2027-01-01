use wism_graph::Position;

use super::{problems, read};

fn led(path: &str, text: &str, files: &[&str]) -> Vec<String> {
    let mut entries = vec![(path, text)];
    entries.extend(files.iter().map(|file| (*file, "")));
    shown(&entries)
}

fn shown(entries: &[(&str, &str)]) -> Vec<String> {
    let edges = super::edges(entries).into_iter();
    edges
        .filter_map(|edge| Some(edge.strip_prefix(entries[0].0)?.to_owned()))
        .collect()
}

#[test]
fn leads_to_every_local_target_of_exports() {
    let text = concat!(
        "{\n",
        "  \"exports\": {\n",
        "    \".\": { \"types\": \"./a.ts\", \"node\": { \"import\": [\"./b.ts\", \"./a.ts\"] } },\n",
        "    \"./日\": \"./c/d.ts\", \"./package.json\": \"./package.json\"\n",
        "  }\n",
        "}\n",
    );
    for folder in ["", "libs/kit/"] {
        let files = ["a.ts", "b.ts", "c/d.ts"].map(|file| format!("{folder}{file}"));
        let path = format!("{folder}package.json");
        let files = files.each_ref().map(String::as_str);
        let expected = [
            (3, 21, "a.ts"),
            (3, 52, "b.ts"),
            (3, 62, "a.ts"),
            (4, 12, "c/d.ts"),
            (4, 42, "package.json"),
        ];
        assert_eq!(
            led(&path, text, &files),
            expected.map(|(line, column, file)| format!(":{line}:{column} {folder}{file}"))
        );
    }
    assert_eq!(
        led("package.json", r#"{ "exports": "./a.ts" }"#, &["a.ts"]),
        [":1:14 a.ts"]
    );
    assert_eq!(
        led(
            "package.json",
            r#"{ "exports": ["./gone.ts", "./a.ts"] }"#,
            &["a.ts"]
        ),
        [":1:28 a.ts"]
    );
}

#[test]
fn leads_to_every_command_of_bin() {
    let files = ["libs/kit/bin/a.ts", "libs/kit/b.ts", "b.ts"];
    for (bin, expected) in [
        (r#""bin/a.ts""#, &[":1:10 libs/kit/bin/a.ts"][..]),
        (r#""./bin/a.ts""#, &[":1:10 libs/kit/bin/a.ts"]),
        (r#""../bin/.././b.ts""#, &[":1:10 libs/kit/b.ts"]),
        (
            r#"{ "x": "b.ts", "y": "./bin/a.ts", "z": "out.js" }"#,
            &[":1:17 libs/kit/b.ts", ":1:30 libs/kit/bin/a.ts"],
        ),
        (r#""./*.ts""#, &[]),
        (r#"["b.ts"]"#, &[]),
        (r#"{ "x": ["b.ts"], "y": { "z": "b.ts" } }"#, &[]),
        ("null", &[]),
    ] {
        let text = format!(r#"{{ "bin": {bin} }}"#);
        assert_eq!(
            led("libs/kit/package.json", &text, &files),
            *expected,
            "{bin}"
        );
    }
}

#[test]
fn expands_a_target_with_a_star_to_the_files_it_matches() {
    let files = [
        "src/a.ts",
        "src/b.js",
        "src/c.ts",
        "src/deep/d.ts",
        "src/e/e.ts",
        "srcs/f.ts",
    ];
    for (exports, expected) in [
        (
            r#"{ "./*": "./src/*.ts" }"#,
            &["src/a.ts", "src/c.ts", "src/deep/d.ts", "src/e/e.ts"][..],
        ),
        (
            r#"{ "./*.js": { "default": ["./src/*.js"] } }"#,
            &["src/b.js"],
        ),
        (r#"{ "./*": "./src/*/*.ts" }"#, &["src/e/e.ts"]),
        (r#"{ "./*": "./src/a.ts" }"#, &["src/a.ts"]),
        (r#"{ "./*": "./src/a.ts*" }"#, &[]),
        (r#"{ "./*": "./src/a.*.ts" }"#, &[]),
        (r#"{ ".": "./src/*.ts" }"#, &[]),
        (r#""./src/*.ts""#, &[]),
    ] {
        let text = format!(r#"{{ "exports": {exports} }}"#);
        let found = led("package.json", &text, &files);
        let found: Vec<&str> = found
            .iter()
            .filter_map(|edge| Some(edge.split_once(' ')?.1))
            .collect();
        assert_eq!(found, *expected, "{exports}");
    }
}

#[test]
fn leaves_out_what_a_nearer_subpath_takes() {
    let files = ["src/a.ts", "src/in/b.ts", "src/in/c.ts", "src/in/c.x.ts"];
    for (exports, expected) in [
        (
            r#"{ "./*": "./src/*.ts", "./in/*": null }"#,
            &["src/a.ts"][..],
        ),
        (
            r#"{ "./in/*": null, "./*": "./src/*.ts", "./in/c": "./src/a.ts" }"#,
            &["src/a.ts", "src/a.ts"],
        ),
        (
            r#"{ "./*": "./src/*.ts", "./a": null }"#,
            &["src/in/b.ts", "src/in/c.ts", "src/in/c.x.ts"],
        ),
        (
            r#"{ "./in/*": "./src/in/*.ts", "./in/*.x": null }"#,
            &["src/in/b.ts", "src/in/c.ts"],
        ),
        (
            r#"{ "./*": "./src/*.ts", "./in/b*": null, "./in/c.x*x": null }"#,
            &["src/a.ts", "src/in/b.ts", "src/in/c.ts", "src/in/c.x.ts"],
        ),
    ] {
        let text = format!(r#"{{ "exports": {exports} }}"#);
        let found = led("package.json", &text, &files);
        let found: Vec<&str> = found
            .iter()
            .filter_map(|edge| Some(edge.split_once(' ')?.1))
            .collect();
        assert_eq!(found, *expected, "{exports}");
    }
}

#[test]
fn reads_no_other_field_and_no_other_file() {
    let files = ["a.ts", "node_modules/b.ts"];
    for text in [
        r##"{ "main": "./a.ts", "module": "./a.ts", "types": "./a.ts", "imports": { "#a": "./a.ts" }, "publishConfig": { "exports": "./a.ts", "bin": "a.ts" } }"##,
        r#"{ "exports": "a.ts" }"#,
        r#"{ "exports": "./b/../a.ts" }"#,
        r#"{ "exports": "./node_modules/b.ts" }"#,
        r#"{ "exports": { ".": null, "./x": 1, "./y": false } }"#,
        r#"["./a.ts"]"#,
        "{}",
    ] {
        assert_eq!(
            led("package.json", text, &files),
            Vec::<String>::new(),
            "{text}"
        );
    }
    let text = r#"{ "exports": "./a.ts" }"#;
    for path in ["package.json5", "my-package.json", "x.json"] {
        assert_eq!(led(path, text, &files), Vec::<String>::new(), "{path}");
    }
}

#[test]
fn takes_the_whole_file_for_a_command_or_an_export() {
    let edges = read(&[
        ("package.json", r#"{ "exports": "./a\u002ets" }"#),
        ("a.ts", ""),
    ])
    .edges;
    let found: Vec<(&str, &str, bool)> = edges
        .iter()
        .map(|edge| {
            (
                edge.specifier.as_str(),
                edge.names[0].name.as_str(),
                edge.is_test,
            )
        })
        .collect();
    assert_eq!(found, [("./a.ts", "*", false)]);
    assert!(edges[0].names.iter().all(|name| name.exported.is_none()));
}

#[test]
fn reports_a_package_that_does_not_parse_once() {
    for (text, line, column) in [
        ("{\n  \"日\": }\n", 2, 8),
        ("\u{feff}{ \"a\": 1, }", 1, 11),
        ("{} x", 1, 4),
        ("", 1, 1),
    ] {
        let found = problems(&[
            ("a.ts", "import \"#x\";\nimport \"#y\";\n"),
            ("package.json", text),
        ]);
        let places: Vec<(&str, &str, Position)> = found
            .iter()
            .map(|problem| (problem.rule, problem.path.as_str(), problem.at))
            .collect();
        assert_eq!(
            places,
            [("syntax", "package.json", Position { line, column })],
            "{text}"
        );
    }
}
