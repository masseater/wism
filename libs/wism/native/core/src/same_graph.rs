use std::path::{Path, PathBuf};
use std::process::Command;

const NAMES: [&str; 5] = ["a", "b", "c", "d", "r#type"];
const TREES: u64 = 300;

struct Draw(u64);

impl Draw {
    const fn below(&mut self, end: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % end as u64) as usize
    }

    const fn one<'a>(&mut self, all: &[&'a str]) -> &'a str {
        all[self.below(all.len())]
    }

    fn path(&mut self) -> String {
        let first = self.one(&[
            "crate", "self", "super", "a", "b", "c", "d", "::a", "::kit", "kit", "std",
        ]);
        let mut path = first.to_owned();
        for _ in 0..self.below(3) {
            path.push_str("::");
            path.push_str(self.one(&["a", "b", "c", "d", "super", "r#type"]));
        }
        path.push_str("::");
        path.push_str(self.one(&NAMES));
        path
    }

    fn import(&mut self) -> String {
        let shown = self.one(&["", "", "pub ", "pub(crate) "]);
        let path = self.path();
        let end = match self.below(6) {
            0 => "::*".to_owned(),
            1 => format!(" as {}", self.one(&NAMES)),
            2 => format!("::{{self, {}, d as c}}", self.one(&NAMES)),
            3 => format!("::{{a::{{self as b, *}}, {}}}", self.one(&NAMES)),
            _ => String::new(),
        };
        format!("{shown}use {path}{end};\n")
    }

    fn item(&mut self, depth: usize) -> String {
        let name = self.one(&NAMES);
        match self.below(14) {
            0..=3 => self.import(),
            4 | 5 => format!("{}mod {name};\n", self.one(&["", "pub "])),
            6 if depth < 2 => {
                let shown = self.one(&["", "pub "]);
                format!("{shown}mod {name} {{ {} }}\n", self.items(depth + 1))
            }
            7 if depth < 2 => format!(
                "fn {name}() {{ {}{}(); }}\n",
                self.items(depth + 1),
                self.path()
            ),
            8 => format!("pub struct {name}(pub {});\n", self.path()),
            9 => format!("log!(\"é {{}}\", {}); \n", self.path()),
            10 => format!(
                "#[serde(with = \"{}\")]\nenum {name} {{ A }}\n",
                self.path()
            ),
            11 => format!(
                "#[cfg_attr(unix, path = \"{}.rs\")]\nmod {name};\n",
                self.one(&["a", "b/c", "../x"])
            ),
            12 => format!(
                "wrap! {{ {} fn go() {{ {}::<{}>::go() }} }}\n",
                self.import(),
                self.path(),
                self.path()
            ),
            13 => self
                .one(&[
                    "extern crate self as kit;\n",
                    "extern crate std as d;\n",
                    "const X: u8 = ;\n",
                    "macro_rules! m { () => { $crate::a::b() } }\n",
                    "// 日本語 😀\n",
                ])
                .to_owned(),
            _ => format!(
                "impl {} for {} {{ fn go() {{}} }}\n",
                self.path(),
                self.path()
            ),
        }
    }

    fn items(&mut self, depth: usize) -> String {
        (0..self.below(5)).map(|_| self.item(depth)).collect()
    }

    fn script(&mut self) -> String {
        (0..self.below(4))
            .map(|_| {
                let name = self.one(&["./a", "./b.ts", "../a/c", "./gone", "node:fs", "#/a"]);
                match self.below(5) {
                    0 => format!("export * from \"{name}\";\n"),
                    1 => format!("/* 日本 */ const x = await import(\"{name}\");\n"),
                    2 => format!("import x = require(\"{name}\");\n"),
                    3 => "const = ;\n".to_owned(),
                    _ => format!("import {{ x }} from \"{name}\";\n"),
                }
            })
            .collect()
    }

    const fn manifest(&mut self) -> &'static str {
        self.one(&[
            "",
            "[package]\nname = \"kit\"\nbuild = \"make.rs\"\n",
            "[lib]\npath = \"src/a.rs\"\n[[bin]]\npath = \"src/b.rs\"\n",
            "bin = [{ name = \"x\", path = \"../x.rs\" }]\n",
            "[package\n",
            "lib = 1\n",
        ])
    }

    fn tree(&mut self) -> Vec<(String, String)> {
        let mut files = Vec::new();
        for (path, chance) in [
            ("Cargo.toml", 2),
            ("kit/Cargo.toml", 3),
            ("kit/build.rs", 6),
            ("kit/src/a.rs", 2),
            ("kit/src/a/b.rs", 2),
            ("kit/src/a/b/c.rs", 3),
            ("kit/src/a/mod.rs", 5),
            ("kit/src/b.rs", 2),
            ("kit/src/b/a.rs", 2),
            ("kit/src/b/type.rs", 3),
            ("kit/src/bin/tool.rs", 4),
            ("kit/src/c/mod.rs", 2),
            ("kit/src/c/d.rs", 2),
            ("kit/src/lib.rs", 1),
            ("kit/src/main.rs", 3),
            ("kit/tests/d.rs", 4),
            ("loose.rs", 5),
            ("src/lib.rs", 3),
            ("x.rs", 4),
        ] {
            if self.below(chance) == 0 {
                let text = if path.ends_with("Cargo.toml") {
                    self.manifest().to_owned()
                } else {
                    format!(
                        "{}{}",
                        self.one(&["", "", "\u{feff}", "#! /bin/x\n"]),
                        self.items(0)
                    )
                };
                files.push((path.to_owned(), text));
            }
        }
        for path in ["web/a.ts", "web/a/c.ts", "web/b.ts", "web/index.tsx"] {
            if self.below(2) == 0 {
                files.push((path.to_owned(), self.script()));
            }
        }
        files
    }
}

fn check(root: &Path, files: &[String]) {
    let found = wism_blood::graph(root, files);
    let expected = crate::graph(root, files);
    assert!(found == Some(expected), "{}", root.display());
}

#[test]
fn reads_the_same_graph_from_this_repository() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let root = root
        .ancestors()
        .nth(4)
        .expect("the repository holds the crate");
    let listed = Command::new("git")
        .args(["ls-files", "-z"])
        .current_dir(root)
        .output()
        .expect("git lists the files");
    let listed = String::from_utf8(listed.stdout).expect("the paths are UTF-8");
    let files: Vec<String> = listed
        .split_terminator('\0')
        .map(ToOwned::to_owned)
        .collect();
    assert!(files.iter().any(|path| path == "Cargo.toml"));
    check(root, &files);
}

#[test]
fn reads_the_same_graph_from_any_tree() {
    let place = std::env::temp_dir().join(format!("wism-same-graph-{}", std::process::id()));
    for seed in 1..=TREES {
        let mut draw = Draw(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        let root = place.join(seed.to_string());
        let mut files = Vec::new();
        for (path, text) in draw.tree() {
            let file = root.join(&path);
            std::fs::create_dir_all(file.parent().expect("a file has a folder"))
                .expect("the folder is made");
            std::fs::write(file, text).expect("the file is written");
            files.push(path);
        }
        files.push("gone.rs".to_owned());
        if draw.below(3) == 0 {
            files.reverse();
        }
        std::fs::create_dir_all(&root).expect("the folder is made");
        check(&root, &files);
    }
    std::fs::remove_dir_all(place).expect("the trees are removed");
}

#[test]
fn reads_the_same_graph_from_broken_files() {
    let root = std::env::temp_dir().join(format!("wism-broken-{}", std::process::id()));
    let not_text: &[u8] = b"mod a; // \xff";
    let entries: [(&str, &[u8]); 14] = [
        ("a/Cargo.toml", not_text),
        ("a/src/lib.rs", b"mod a;"),
        ("a/src/a.rs", not_text),
        ("b/Cargo.toml", b"[package]\nname = \"b\"\n[package]\n"),
        ("b/src/lib.rs", b"use a::x;\nfn go( {}\n"),
        ("c/Cargo.toml", b"\xef\xbb\xbf[package]\nname = \"c\"\n"),
        ("c/src/lib.rs", b"\xef\xbb\xbfmod a;\r\nuse a::b;\r\n"),
        ("c/src/a.rs", b""),
        ("d/tsconfig.json", b"{ \"compilerOptions\": { \"paths\": "),
        ("d/a.ts", b"import \"./b\";\nimport \"~/c\";\n"),
        ("d/b.ts", not_text),
        ("e/package.json", b"{ \"imports\": "),
        (
            "e/a.ts",
            b"\xef\xbb\xbfimport \"#x\";\nimport \"../d/a\";\n",
        ),
        ("e/b.mts/c.ts", b"export * from \"../a\";"),
    ];
    for (path, bytes) in entries {
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().expect("a file has a folder"))
            .expect("the folder is made");
        std::fs::write(file, bytes).expect("the file is written");
    }
    let mut files: Vec<String> = entries.iter().map(|(path, _)| (*path).to_owned()).collect();
    files.extend(
        ["e/b.mts", "e/gone.ts", "gone/Cargo.toml", "gone/src/lib.rs"].map(ToOwned::to_owned),
    );
    check(&root, &files);
    std::fs::remove_dir_all(root).expect("the files are removed");
}
