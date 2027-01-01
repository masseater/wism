use std::path::{Path, PathBuf, is_separator};
use std::sync::Arc;

use oxc_resolver::{
    Resolution, ResolveError, ResolveOptions, Resolver, TsConfig, TsconfigDiscovery,
};
use wism_graph::{Position, Problem};

use crate::requests::Form;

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

pub enum Configuration {
    Unread,
    Broken,
    Without,
    With(Arc<TsConfig>),
}

impl Configuration {
    pub fn is_same(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::With(one), Self::With(other)) => Arc::ptr_eq(one, other),
            (Self::Without, Self::Without) => true,
            _ => false,
        }
    }
}

#[derive(Clone)]
pub enum Destination {
    File(String),
    Outside,
    Broken(Problem),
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

pub fn in_packages(path: &str) -> bool {
    path.split(is_separator).any(|part| part == PACKAGES)
}

pub struct Scripts {
    root: PathBuf,
    imports: Resolver,
    requires: Resolver,
    loose: Resolver,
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

    pub(crate) fn at(&self, path: &str) -> PathBuf {
        self.root.join(path)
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

    pub(crate) fn configuration(&self, file: &Path) -> (Configuration, Vec<Problem>) {
        let config = match self.imports.find_tsconfig(file) {
            Ok(Some(config)) => config,
            Ok(None) => return (Configuration::Without, Vec::new()),
            Err(error) => {
                let problems = self.broken(&error).into_iter().collect();
                return (Configuration::Broken, problems);
            }
        };
        let problems = config
            .diagnostics()
            .iter()
            .filter_map(|found| self.broken(&found.error))
            .collect();
        (Configuration::With(config), problems)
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

    pub(crate) fn destination(&self, file: &Path, specifier: &str, form: Form) -> Destination {
        match self.resolve(file, specifier, form) {
            Ok(reached) => self
                .target(&reached)
                .map_or(Destination::Outside, Destination::File),
            Err(error) => self
                .broken(&error)
                .map_or(Destination::Outside, Destination::Broken),
        }
    }
}
