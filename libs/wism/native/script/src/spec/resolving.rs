use wism_fixture::Checkout;

use super::{edges, edges_at, read_at};

#[test]
fn resolves_static_dynamic_and_subpath_imports_to_repository_files() {
    let text = "import a from \"./a.ts\";
import type { B } from \"./b.js\";
export * from \"./c.ts\";
export { d } from \"./d\";
import fs from \"node:fs\";
import pkg from \"pkg\";
import \"./missing.ts\";
import { inner } from \"#/shared/inner.ts\";
const e = await import(\"./e.ts\");
const f = await import(`./f${a}.ts`);
";
    let found = edges(&[
        (
            "kit/package.json",
            r##"{ "imports": { "#/*": "./src/*" } }"##,
        ),
        ("kit/src/index.ts", text),
        ("kit/src/a.ts", ""),
        ("kit/src/b.ts", ""),
        ("kit/src/c.ts", ""),
        ("kit/src/d.ts", ""),
        ("kit/src/e.ts", ""),
        ("kit/src/shared/inner.ts", ""),
        (
            "kit/node_modules/pkg/package.json",
            r#"{ "name": "pkg", "main": "index.js" }"#,
        ),
        ("kit/node_modules/pkg/index.js", ""),
    ]);
    assert_eq!(
        found,
        [
            "kit/src/index.ts:1:15 kit/src/a.ts",
            "kit/src/index.ts:2:24 kit/src/b.ts",
            "kit/src/index.ts:3:15 kit/src/c.ts *",
            "kit/src/index.ts:4:19 kit/src/d.ts",
            "kit/src/index.ts:8:23 kit/src/shared/inner.ts",
            "kit/src/index.ts:9:24 kit/src/e.ts",
        ]
    );
}

#[test]
fn resolves_the_path_aliases_of_the_nearest_tsconfig() {
    let found = edges(&[
        ("kit/package.json", "{}"),
        (
            "kit/tsconfig.json",
            r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }"#,
        ),
        ("kit/src/entities/user/index.ts", ""),
        (
            "kit/src/app/index.ts",
            "import { user } from \"@/entities/user\";\n",
        ),
    ]);
    assert_eq!(
        found,
        ["kit/src/app/index.ts:1:22 kit/src/entities/user/index.ts"]
    );
}

#[test]
fn prefers_the_file_that_runs_to_its_declaration() {
    let found = edges(&[
        ("both.d.ts", ""),
        ("both.js", ""),
        ("style.d.css.ts", ""),
        ("style.css", ""),
        ("types.d.ts", ""),
        (
            "index.ts",
            "import \"./both.js\";\nimport \"./style.css\";\nimport \"./types.js\";\n",
        ),
    ]);
    assert_eq!(
        found,
        [
            "index.ts:1:8 both.js",
            "index.ts:2:8 style.css",
            "index.ts:3:8 types.d.ts",
        ]
    );
}

#[test]
fn resolves_a_require_with_the_require_condition() {
    let package = r##"{ "imports": { "#x": { "import": "./x.mts", "require": "./x.cts" } } }"##;
    let found = edges(&[
        ("package.json", package),
        ("x.mts", ""),
        ("x.cts", ""),
        ("index.ts", "import \"#x\";\nimport x = require(\"#x\");\n"),
    ]);
    assert_eq!(found, ["index.ts:1:8 x.mts", "index.ts:2:20 x.cts"]);
}

#[test]
fn prefers_what_typescript_resolves_to_what_only_other_tools_resolve() {
    let found = edges(&[
        (
            "tsconfig.json",
            r#"{ "compilerOptions": { "paths": { "~/*": ["./lib/*", "./*"] } } }"#,
        ),
        ("lib/a.mjs", ""),
        ("lib/b.json", ""),
        ("a.ts", ""),
        ("c.json", ""),
        ("c/index.ts", ""),
        (
            "index.ts",
            "import \"~/a\";\nimport \"~/b\";\nimport \"./c\";\nimport \"./lib/a\";\n",
        ),
    ]);
    assert_eq!(
        found,
        [
            "index.ts:1:8 a.ts",
            "index.ts:2:8 lib/b.json",
            "index.ts:3:8 c/index.ts",
            "index.ts:4:8 lib/a.mjs",
        ]
    );
}

#[test]
fn resolves_a_target_that_only_the_other_condition_names() {
    let package =
        r##"{ "imports": { "#x": { "types": "./dist/x.d.ts", "require": "./x.cts" } } }"##;
    let found = edges(&[
        ("package.json", package),
        ("x.cts", ""),
        ("index.ts", "import \"#x\";\n"),
    ]);
    assert_eq!(found, ["index.ts:1:8 x.cts"]);
}

#[test]
fn skips_the_declarations_that_a_package_has_not_built_yet() {
    let exports = r#"{ "name": "kit", "exports": { "types": "./dist/index.d.ts", "default": "./src/index.ts" } }"#;
    let found = edges(&[
        ("node_modules/kit/package.json", exports),
        ("package.json", exports),
        ("src/index.ts", "import \"kit\";\n"),
    ]);
    assert_eq!(
        found,
        [
            "package.json:1:72 src/index.ts",
            "src/index.ts:1:8 src/index.ts"
        ]
    );
}

#[cfg(unix)]
#[test]
fn leaves_a_missing_file_of_a_linked_package_without_an_edge() {
    let checkout = Checkout::new(&[
        (
            "kit/package.json",
            r#"{ "name": "kit", "main": "index.ts" }"#,
        ),
        ("kit/index.ts", ""),
        ("kit/lib/a.ts", ""),
    ]);
    let packages = checkout.root().join("node_modules");
    std::fs::create_dir(&packages).expect("the folder is made");
    std::os::unix::fs::symlink(checkout.root().join("kit"), packages.join("kit"))
        .expect("the link is made");
    let text = "import \"kit\";\nimport \"kit/lib/a.js\";\nimport \"kit/lib/gone.js\";\n";
    assert_eq!(
        edges_at(checkout.root(), &[("a.ts", text)]),
        ["a.ts:1:8 kit/index.ts", "a.ts:2:8 kit/lib/a.ts"]
    );
}

#[test]
fn resolves_a_file_that_the_settings_of_the_project_hide() {
    let found = edges(&[
        (
            "tsconfig.json",
            r#"{ "compilerOptions": { "moduleSuffixes": [".native"] } }"#,
        ),
        ("a.native.ts", ""),
        ("b.ts", ""),
        ("index.ts", "import \"./a\";\nimport \"./b.ts\";\n"),
    ]);
    assert_eq!(found, ["index.ts:1:8 a.native.ts", "index.ts:2:8 b.ts"]);
}

#[cfg(unix)]
#[test]
fn finds_the_files_below_a_linked_root() {
    let checkout = Checkout::new(&[("real/a.ts", ""), ("real/b.ts", "")]);
    let link = checkout.root().join("link");
    std::os::unix::fs::symlink(checkout.root().join("real"), &link).expect("the link is made");
    let found = edges_at(&link, &[("a.ts", "import \"./b.ts\";\n")]);
    assert_eq!(found, ["a.ts:1:8 b.ts"]);
}

#[test]
fn resolves_again_for_another_folder_configuration_or_form() {
    let settings = |place: &str, include: &str, exclude: &str| {
        format!(
            r#"{{ "compilerOptions": {{ "paths": {{ "@/*": ["./{place}/*"] }} }}, "include": ["src/{include}"], "exclude": ["src/{exclude}"] }}"#
        )
    };
    let checkout = Checkout::new(&[
        (
            "package.json",
            r##"{ "imports": { "#c": { "import": "./app/a.ts", "require": "./test/a.ts" } } }"##,
        ),
        (
            "tsconfig.json",
            r#"{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.test.json" }] }"#,
        ),
        (
            "tsconfig.app.json",
            &settings("app", "**/*.ts", "*.test.ts"),
        ),
        (
            "tsconfig.test.json",
            &settings("test", "*.test.ts", "*.app.ts"),
        ),
        ("app/a.ts", ""),
        ("test/a.ts", ""),
        ("src/b.ts", ""),
        ("src/more/b.ts", ""),
    ]);
    let text = "import \"@/a\";\nimport \"./b\";\nimport \"#c\";\nimport c = require(\"#c\");\n";
    let in_app = ["app/a.ts", "src/b.ts", "app/a.ts", "test/a.ts"];
    let in_test = ["test/a.ts", "src/b.ts", "app/a.ts", "test/a.ts"];
    let below = ["app/a.ts", "src/more/b.ts", "app/a.ts", "test/a.ts"];
    let files = ["x.ts", "x.test.ts", "y.ts", "z.ts", "more/x.ts"];
    let paths = files.map(|file| format!("src/{file}"));
    let entries: Vec<(&str, &str)> = paths.iter().map(|path| (path.as_str(), text)).collect();
    let found = edges_at(checkout.root(), &entries);
    let found: Vec<&str> = found
        .iter()
        .filter_map(|edge| Some(edge.split_once(' ')?.1))
        .collect();
    assert_eq!(found, [in_app, in_test, in_app, in_app, below].concat());
}

#[test]
fn reports_a_broken_configuration_at_its_own_place() {
    let checkout = Checkout::new(&[
        ("a.ts", ""),
        ("kit/package.json", "{\n  \"name\": }\n"),
        ("base.json", "{ \"compilerOptions\": { \"paths\": 1 } }\n"),
        ("lib/tsconfig.json", "{ \"extends\": \"../base.json\" }\n"),
    ]);
    let places = |path: &str, text: &str| -> Vec<String> {
        let read = read_at(checkout.root(), &[(path, text)]);
        let problems = read.problems.iter();
        problems
            .map(|problem| format!("{}:{}", problem.path, problem.at.line))
            .collect()
    };
    assert_eq!(
        places("kit/a.ts", "import \"#x\";\n"),
        ["kit/package.json:2"]
    );
    assert_eq!(places("lib/a.ts", "import \"../a.ts\";\n"), ["base.json:1"]);
    assert_eq!(places("a.ts", "export {};\n"), Vec::<String>::new());
}
