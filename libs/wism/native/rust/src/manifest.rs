use serde::Deserialize;

use wism_graph::{FileId, Problem, Source};

use crate::path::{EXTENSION, INDEX, inside, join, normalize, parent};

const LIBRARY: &str = "src/lib.rs";
const PROGRAM: &str = "src/main.rs";
const BUILD: &str = "build.rs";
const ENTRY: &str = "main.rs";
const FOLDERS: [&str; 4] = ["src/bin", "tests", "benches", "examples"];
const SOURCES: &str = "src";
const BINARIES: &str = "bin";

#[derive(Default, Deserialize)]
#[serde(default)]
struct Entry {
    path: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Manifest {
    lib: Entry,
    bin: Vec<Entry>,
    test: Vec<Entry>,
    bench: Vec<Entry>,
    example: Vec<Entry>,
    package: Option<Settings>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Settings {
    build: Option<toml::Value>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Package {
    file: FileId,
    dir: String,
    has_targets: bool,
    library: String,
    named: Vec<String>,
}

fn is_entry(rest: &str) -> bool {
    FOLDERS.iter().any(|folder| {
        inside(rest, folder).is_some_and(|inner| match inner.split_once('/') {
            None => true,
            Some((_, file)) => file == ENTRY,
        })
    })
}

impl Package {
    fn without_targets(file: FileId, dir: &str) -> Self {
        Self {
            file,
            dir: dir.to_owned(),
            has_targets: false,
            library: join(dir, LIBRARY),
            named: Vec::new(),
        }
    }

    pub fn read(source: &Source) -> (Self, Option<Problem>) {
        let dir = parent(source.path());
        match toml::from_str(source.text()) {
            Ok(manifest) => (Self::of(source.file(), dir, manifest), None),
            Err(error) => {
                let offset = error.span().map_or(0, |span| span.start);
                let problem = source.syntax(offset, error.message());
                (Self::without_targets(source.file(), dir), Some(problem))
            }
        }
    }

    fn of(file: FileId, dir: &str, manifest: Manifest) -> Self {
        let place = |path: String| normalize(&join(dir, &path));
        let build = manifest.package.as_ref();
        let build = build.and_then(|package| package.build.as_ref());
        let named = [
            manifest.bin,
            manifest.test,
            manifest.bench,
            manifest.example,
        ]
        .into_iter()
        .flatten()
        .filter_map(|entry| entry.path)
        .chain(build.and_then(toml::Value::as_str).map(ToOwned::to_owned))
        .filter_map(place)
        .collect();
        Self {
            file,
            dir: dir.to_owned(),
            has_targets: manifest.package.is_some(),
            library: manifest
                .lib
                .path
                .and_then(place)
                .unwrap_or_else(|| join(dir, LIBRARY)),
            named,
        }
    }

    pub const fn file(&self) -> FileId {
        self.file
    }

    pub const fn has_targets(&self) -> bool {
        self.has_targets
    }

    pub fn dir(&self) -> &str {
        &self.dir
    }

    pub fn library(&self) -> &str {
        &self.library
    }

    pub fn roots(&self, files: &[&str]) -> Vec<String> {
        let found = files
            .iter()
            .filter(|file| inside(file, &self.dir).is_some_and(is_entry))
            .map(|file| (*file).to_owned());
        [
            self.library.clone(),
            join(&self.dir, PROGRAM),
            join(&self.dir, BUILD),
        ]
        .into_iter()
        .chain(self.named.iter().cloned())
        .chain(found)
        .collect()
    }

    pub fn names_of<'t>(&self, file: &'t str) -> Option<Vec<&'t str>> {
        let rest = inside(inside(file, &self.dir)?, SOURCES)?;
        if inside(rest, BINARIES).is_some() {
            return None;
        }
        let trimmed = rest.strip_suffix(EXTENSION).unwrap_or(rest);
        let mut names: Vec<&str> = trimmed.split('/').collect();
        if names.last() == Some(&INDEX) {
            names.pop();
        }
        Some(names)
    }
}

#[cfg(test)]
mod tests {
    use wism_graph::{FileId, Position, Source};

    use super::Package;

    const FILES: [&str; 9] = [
        "kit/benches/speed.rs",
        "kit/examples/demo/main.rs",
        "kit/examples/demo/part.rs",
        "kit/src/bin/tool.rs",
        "kit/src/bin/two/main.rs",
        "kit/src/bin/two/part.rs",
        "kit/src/a.rs",
        "kit/tests/common/mod.rs",
        "kit/tests/run.rs",
    ];

    fn package(text: &str) -> Package {
        let (package, problem) =
            Package::read(&Source::new(FileId::new(0), "kit/Cargo.toml", text));
        assert_eq!(problem, None);
        package
    }

    #[test]
    fn finds_the_roots_that_cargo_finds() {
        assert_eq!(
            package("").roots(&FILES),
            [
                "kit/src/lib.rs",
                "kit/src/main.rs",
                "kit/build.rs",
                "kit/benches/speed.rs",
                "kit/examples/demo/main.rs",
                "kit/src/bin/tool.rs",
                "kit/src/bin/two/main.rs",
                "kit/tests/run.rs",
            ]
        );
    }

    #[test]
    fn reads_the_roots_that_the_manifest_places() {
        let text = "[package]\nbuild = \"make/build.rs\"\n[lib]\npath = \"./kit.rs\"\n[[bin]]\nname = \"x\"\npath = \"../x.rs\"\n[[bin]]\nname = \"y\"\n[[test]]\npath = \"t.rs\"\n[[example]]\npath = \"e.rs\"\n[[bench]]\npath = \"b.rs\"\n";
        assert_eq!(
            package(text).roots(&[]),
            [
                "kit/kit.rs",
                "kit/src/main.rs",
                "kit/build.rs",
                "x.rs",
                "kit/t.rs",
                "kit/b.rs",
                "kit/e.rs",
                "kit/make/build.rs",
            ]
        );
        assert_eq!(package("[package]\nbuild = false\n").roots(&[]).len(), 3);
    }

    #[test]
    fn names_a_module_after_its_place_below_src() {
        let package = package("");
        let named = |file| {
            package
                .names_of(file)
                .map_or_else(|| "none".to_owned(), |names| names.join("::"))
        };
        assert_eq!(named("kit/src/entities/note.rs"), "entities::note");
        assert_eq!(named("kit/src/features/sync/mod.rs"), "features::sync");
        assert_eq!(named("kit/src/bin/tool.rs"), "none");
        assert_eq!(named("kit/tests/run.rs"), "none");
        assert_eq!(named("other/src/a.rs"), "none");
    }

    #[test]
    fn names_the_place_where_a_manifest_stops_to_parse() {
        let source = Source::new(FileId::new(0), "Cargo.toml", "[lib]\npath = 1\n");
        let (_, problem) = Package::read(&source);
        assert_eq!(
            problem.map(|problem| (problem.path, problem.at)),
            Some(("Cargo.toml".to_owned(), Position { line: 2, column: 8 }))
        );
    }
}
