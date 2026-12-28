use std::collections::HashMap;
use std::path::{Path, PathBuf, is_separator};
use std::sync::Arc;

use oxc_allocator::Allocator;
use oxc_resolver::{
    Resolution, ResolveError, ResolveOptions, Resolver, TsConfig, TsconfigDiscovery,
};

use crate::import::{Collected, Edge, Problem, Target};
use crate::read_script::{Form, Request, requests};
use crate::text::{Position, Positions, parent};

const EXTENSIONS: [&str; 5] = [".ts", ".tsx", ".d.ts", ".js", ".jsx"];
const LOOSE_EXTENSIONS: [&str; 12] = [
    ".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs", ".json", ".d.mts",
    ".d.cts",
];
const ALIASES: [(&str, &[&str]); 9] = [
    (".ts", &[".ts", ".tsx", ".d.ts", ".js", ".jsx"]),
    (".tsx", &[".tsx", ".ts", ".d.ts", ".jsx", ".js"]),
    (".js", &[".ts", ".tsx", ".d.ts", ".js", ".jsx"]),
    (".jsx", &[".tsx", ".ts", ".d.ts", ".jsx", ".js"]),
    (".mts", &[".mts", ".d.mts", ".mjs"]),
    (".mjs", &[".mts", ".d.mts", ".mjs"]),
    (".cts", &[".cts", ".d.cts", ".cjs"]),
    (".cjs", &[".cts", ".d.cts", ".cjs"]),
    (".json", &[".json", ".d.json.ts"]),
];
const MAIN_FIELDS: [&str; 3] = ["types", "typings", "main"];
const IMPORT: [&str; 4] = ["types", "import", "node", "default"];
const REQUIRE: [&str; 4] = ["types", "require", "node", "default"];
const LOOSE_CONDITIONS: [&str; 5] = ["import", "require", "module-sync", "node", "default"];
const DECLARATIONS: [(&str, &[&str]); 3] = [
    (".d.ts", &[".js", ".jsx"]),
    (".d.mts", &[".mjs"]),
    (".d.cts", &[".cjs"]),
];
const PACKAGES: &str = "node_modules";
const VERBATIM: &str = r"\\?\";

type Config = Option<Arc<TsConfig>>;
type Reached = Result<Option<String>, Option<Problem>>;

#[derive(Default)]
pub struct Nearby {
    allocator: Allocator,
    folder: String,
    config: Option<Config>,
    reached: HashMap<String, [Option<Reached>; 2]>,
}

pub struct Scripts {
    root: PathBuf,
    imports: Resolver,
    requires: Resolver,
    loose: Resolver,
}

fn counted(from_one: usize) -> u32 {
    u32::try_from(from_one).unwrap_or(u32::MAX).max(1)
}

fn owned(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| (*item).to_owned()).collect()
}

fn options(extensions: &[&str], conditions: &[&str]) -> ResolveOptions {
    ResolveOptions {
        extensions: owned(extensions),
        extension_alias: ALIASES
            .iter()
            .map(|(written, tried)| ((*written).to_owned(), owned(tried)))
            .collect(),
        main_fields: owned(&MAIN_FIELDS),
        condition_names: owned(conditions),
        builtin_modules: true,
        tsconfig: Some(TsconfigDiscovery::Auto),
        ..ResolveOptions::default()
    }
}

fn real(root: &Path) -> PathBuf {
    let found = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    found
        .to_str()
        .and_then(|text| text.strip_prefix(VERBATIM))
        .filter(|text| text.as_bytes().get(1) == Some(&b':'))
        .map(PathBuf::from)
        .unwrap_or(found)
}

fn implementations(declaration: &str) -> Vec<String> {
    let named = DECLARATIONS.iter().find_map(|(end, written)| {
        let stem = declaration.strip_suffix(end)?;
        Some(written.iter().map(|end| format!("{stem}{end}")).collect())
    });
    let other = || {
        let (stem, extension) = declaration.strip_suffix(".ts")?.rsplit_once(".d.")?;
        Some(vec![format!("{stem}.{extension}")])
    };
    named.or_else(other).unwrap_or_default()
}

fn running(reached: &Path) -> Option<PathBuf> {
    implementations(reached.file_name()?.to_str()?)
        .into_iter()
        .map(|name| reached.with_file_name(name))
        .find(|beside| beside.is_file())
}

fn package_of(specifier: &str) -> Option<&str> {
    if specifier.starts_with(['.', '/', '#']) {
        return None;
    }
    let scope = if specifier.starts_with('@') {
        specifier.find('/')? + 1
    } else {
        0
    };
    let end = specifier.get(scope..)?.find('/')? + scope;
    specifier.get(..end)
}

fn declared(resolver: &Resolver, file: &Path, specifier: &str) -> Option<Resolution> {
    let found = resolver.resolve_dts(file, specifier).ok()?;
    let has_exports = found
        .package_json()
        .is_some_and(|package| package.exports().is_some());
    let is_entry = |package: &str| {
        resolver
            .resolve_dts(file, package)
            .is_ok_and(|entry| entry.path() == found.path())
    };
    let is_missing = !has_exports && package_of(specifier).is_some_and(is_entry);
    (!is_missing).then_some(found)
}

fn in_packages(path: &str) -> bool {
    path.split(is_separator).any(|part| part == PACKAGES)
}

impl Nearby {
    fn enter(&mut self, folder: &str, config: Option<Config>) {
        let is_same = match (&self.config, &config) {
            (Some(Some(old)), Some(Some(new))) => Arc::ptr_eq(old, new),
            (Some(None), Some(None)) => true,
            _ => false,
        };
        if !is_same || self.folder != folder {
            folder.clone_into(&mut self.folder);
            self.config = config;
            self.reached.clear();
        }
    }
}

impl Scripts {
    #[must_use]
    pub fn new(root: &Path) -> Self {
        let imports = Resolver::new(options(&EXTENSIONS, &IMPORT));
        let requires = imports.clone_with_options(options(&EXTENSIONS, &REQUIRE));
        let loose = imports.clone_with_options(options(&LOOSE_EXTENSIONS, &LOOSE_CONDITIONS));
        Self {
            root: real(root),
            imports,
            requires,
            loose,
        }
    }

    fn relative(&self, path: &Path) -> Option<String> {
        let relative = path.strip_prefix(&self.root).ok()?.to_str()?;
        (!in_packages(relative)).then(|| relative.replace('\\', "/"))
    }

    fn target(&self, reached: &Path) -> Option<String> {
        let named = self.relative(reached)?;
        match running(reached) {
            Some(beside) => self.relative(&beside),
            None => Some(named),
        }
    }

    fn broken(&self, error: &ResolveError) -> Option<Problem> {
        match error {
            ResolveError::TsconfigLoadFailed { path, source } => match source.as_ref() {
                ResolveError::Json(_) => self.broken(source),
                reason => Some(Problem::syntax(
                    self.relative(path)?,
                    Position::START,
                    reason,
                )),
            },
            ResolveError::Json(error) => {
                let at = Position {
                    line: counted(error.line),
                    column: counted(error.column),
                };
                Some(Problem::syntax(
                    self.relative(&error.path)?,
                    at,
                    &error.message,
                ))
            }
            _ => None,
        }
    }

    fn settings(&self, file: &Path) -> (Option<Config>, Vec<Problem>) {
        let config = match self.imports.find_tsconfig(file) {
            Ok(config) => config,
            Err(error) => return (None, self.broken(&error).into_iter().collect()),
        };
        let problems = config.iter().flat_map(|config| config.diagnostics());
        let problems = problems
            .filter_map(|found| self.broken(&found.error))
            .collect();
        (Some(config), problems)
    }

    fn resolve(&self, file: &Path, specifier: &str, form: Form) -> Result<PathBuf, ResolveError> {
        let resolver = match form {
            Form::Import => &self.imports,
            Form::Require => &self.requires,
        };
        let found = match resolver.resolve_file(file, specifier) {
            Err(error) if !matches!(error, ResolveError::Builtin { .. }) => {
                declared(resolver, file, specifier)
                    .or_else(|| self.loose.resolve_file(file, specifier).ok())
                    .or_else(|| self.loose.resolve(file.parent()?, specifier).ok())
                    .ok_or(error)
            }
            found => found,
        };
        found.map(Resolution::into_path_buf)
    }

    fn reach(&self, file: &Path, specifier: &str, form: Form) -> Reached {
        match self.resolve(file, specifier, form) {
            Ok(reached) => Ok(self.target(&reached)),
            Err(error) => Err(self.broken(&error)),
        }
    }

    #[must_use]
    pub fn read(&self, nearby: &mut Nearby, index: usize, path: &str, text: &str) -> Collected {
        let lines = Positions::new(text);
        let requests = match requests(&mut nearby.allocator, path, text) {
            Ok(found) => found,
            Err(unparsed) => {
                let at = lines.position(unparsed.offset);
                return Collected {
                    problems: vec![Problem::syntax(path, at, unparsed.reason)],
                    ..Collected::default()
                };
            }
        };
        if requests.is_empty() {
            return Collected::default();
        }
        let file = self.root.join(path);
        let (config, problems) = self.settings(&file);
        nearby.enter(parent(path), config);
        let mut read = Collected {
            problems,
            ..Collected::default()
        };
        for Request {
            specifier,
            offset,
            wildcard,
            form,
        } in requests
        {
            let known = nearby.reached.get(&specifier);
            let known = known.and_then(|forms| forms[form as usize].clone());
            let reached = known.unwrap_or_else(|| {
                let reached = self.reach(&file, &specifier, form);
                let forms = nearby.reached.entry(specifier.clone()).or_default();
                forms[form as usize] = Some(reached.clone());
                reached
            });
            match reached {
                Ok(target) => read.edges.extend(target.map(|target| Edge {
                    from: index,
                    at: lines.position(offset),
                    wildcard,
                    specifier,
                    target: Target::File(target),
                })),
                Err(problem) => read.problems.extend(problem),
            }
        }
        read
    }
}

#[cfg(test)]
mod tests {
    use super::{Nearby, Scripts};
    use crate::fixture::{Tree, files, shown};

    fn edges(entries: &[(&str, &str)], from: &str) -> Vec<String> {
        let tree = Tree::new(entries);
        let (_, text) = entries
            .iter()
            .find(|(name, _)| *name == from)
            .expect("the file is in the tree");
        let read = Scripts::new(&tree.root).read(&mut Nearby::default(), 0, from, text);
        shown(&files(&[from]), &read.edges)
    }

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
        let found = edges(
            &[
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
            ],
            "kit/src/index.ts",
        );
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
        let found = edges(
            &[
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
            ],
            "kit/src/app/index.ts",
        );
        assert_eq!(
            found,
            ["kit/src/app/index.ts:1:22 kit/src/entities/user/index.ts"]
        );
    }

    #[test]
    fn prefers_the_file_that_runs_to_its_declaration() {
        let found = edges(
            &[
                ("both.d.ts", ""),
                ("both.js", ""),
                ("style.d.css.ts", ""),
                ("style.css", ""),
                ("types.d.ts", ""),
                (
                    "index.ts",
                    "import \"./both.js\";\nimport \"./style.css\";\nimport \"./types.js\";\n",
                ),
            ],
            "index.ts",
        );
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
        let found = edges(
            &[
                ("package.json", package),
                ("x.mts", ""),
                ("x.cts", ""),
                ("index.ts", "import \"#x\";\nimport x = require(\"#x\");\n"),
            ],
            "index.ts",
        );
        assert_eq!(found, ["index.ts:1:8 x.mts", "index.ts:2:20 x.cts"]);
    }

    #[test]
    fn prefers_what_typescript_resolves_to_what_only_other_tools_resolve() {
        let found = edges(
            &[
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
            ],
            "index.ts",
        );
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
        let found = edges(
            &[
                ("package.json", package),
                ("x.cts", ""),
                ("index.ts", "import \"#x\";\n"),
            ],
            "index.ts",
        );
        assert_eq!(found, ["index.ts:1:8 x.cts"]);
    }

    #[test]
    fn skips_the_declarations_that_a_package_has_not_built_yet() {
        let exports = r#"{ "name": "kit", "exports": { "types": "./dist/index.d.ts", "default": "./src/index.ts" } }"#;
        let found = edges(
            &[
                ("node_modules/kit/package.json", exports),
                ("package.json", exports),
                ("src/index.ts", "import \"kit\";\n"),
            ],
            "src/index.ts",
        );
        assert_eq!(found, ["src/index.ts:1:8 src/index.ts"]);
    }

    #[cfg(unix)]
    #[test]
    fn leaves_a_missing_file_of_a_linked_package_without_an_edge() {
        let tree = Tree::new(&[
            (
                "kit/package.json",
                r#"{ "name": "kit", "main": "index.ts" }"#,
            ),
            ("kit/index.ts", ""),
            ("kit/lib/a.ts", ""),
        ]);
        let packages = tree.root.join("node_modules");
        std::fs::create_dir(&packages).expect("the folder is made");
        std::os::unix::fs::symlink(tree.root.join("kit"), packages.join("kit"))
            .expect("the link is made");
        let text = "import \"kit\";\nimport \"kit/lib/a.js\";\nimport \"kit/lib/gone.js\";\n";
        assert_eq!(
            shown(
                &files(&["a.ts"]),
                &Scripts::new(&tree.root)
                    .read(&mut Nearby::default(), 0, "a.ts", text)
                    .edges
            ),
            ["a.ts:1:8 kit/index.ts", "a.ts:2:8 kit/lib/a.ts"]
        );
    }

    #[test]
    fn resolves_a_file_that_the_settings_of_the_project_hide() {
        let found = edges(
            &[
                (
                    "tsconfig.json",
                    r#"{ "compilerOptions": { "moduleSuffixes": [".native"] } }"#,
                ),
                ("a.native.ts", ""),
                ("b.ts", ""),
                ("index.ts", "import \"./a\";\nimport \"./b.ts\";\n"),
            ],
            "index.ts",
        );
        assert_eq!(found, ["index.ts:1:8 a.native.ts", "index.ts:2:8 b.ts"]);
    }

    #[cfg(unix)]
    #[test]
    fn finds_the_files_below_a_linked_root() {
        let tree = Tree::new(&[("real/a.ts", ""), ("real/b.ts", "")]);
        let link = tree.root.join("link");
        std::os::unix::fs::symlink(tree.root.join("real"), &link).expect("the link is made");
        let found =
            Scripts::new(&link).read(&mut Nearby::default(), 0, "a.ts", "import \"./b.ts\";\n");
        assert_eq!(shown(&files(&["a.ts"]), &found.edges), ["a.ts:1:8 b.ts"]);
    }

    #[test]
    fn resolves_again_for_another_folder_configuration_or_form() {
        let settings = |place: &str, include: &str, exclude: &str| {
            format!(
                r#"{{ "compilerOptions": {{ "paths": {{ "@/*": ["./{place}/*"] }} }}, "include": ["src/{include}"], "exclude": ["src/{exclude}"] }}"#
            )
        };
        let tree = Tree::new(&[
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
        let text =
            "import \"@/a\";\nimport \"./b\";\nimport \"#c\";\nimport c = require(\"#c\");\n";
        let scripts = Scripts::new(&tree.root);
        let mut nearby = Nearby::default();
        let mut targets = |path: &str| -> Vec<String> {
            shown(
                &files(&[""]),
                &scripts.read(&mut nearby, 0, path, text).edges,
            )
            .iter()
            .filter_map(|edge| Some(edge.split_once(' ')?.1.to_owned()))
            .collect()
        };
        let in_app = ["app/a.ts", "src/b.ts", "app/a.ts", "test/a.ts"];
        assert_eq!(targets("src/x.ts"), in_app);
        assert_eq!(
            targets("src/x.test.ts"),
            ["test/a.ts", "src/b.ts", "app/a.ts", "test/a.ts"]
        );
        assert_eq!(targets("src/y.ts"), in_app);
        assert_eq!(targets("src/z.ts"), in_app);
        assert_eq!(
            targets("src/more/x.ts"),
            ["app/a.ts", "src/more/b.ts", "app/a.ts", "test/a.ts"]
        );
    }

    #[test]
    fn reports_a_broken_configuration_at_its_own_place() {
        let tree = Tree::new(&[
            ("a.ts", ""),
            ("kit/package.json", "{\n  \"name\": }\n"),
            ("base.json", "{ \"compilerOptions\": { \"paths\": 1 } }\n"),
            ("lib/tsconfig.json", "{ \"extends\": \"../base.json\" }\n"),
        ]);
        let scripts = Scripts::new(&tree.root);
        let places = |path: &str, text: &str| -> Vec<String> {
            scripts
                .read(&mut Nearby::default(), 0, path, text)
                .problems
                .iter()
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
}
