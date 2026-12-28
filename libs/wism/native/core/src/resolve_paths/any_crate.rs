use super::edges;
use crate::fixture::shown;
use crate::locate_modules::{Tree, sources_and_packages};

const CRATES: u64 = 500;
const NAMES: [&str; 5] = ["a", "b", "c", "note", "r#type"];
const LEADS: [&str; 4] = ["", "    ", "/* 日本 😀 */ ", "#[cfg(test)] "];
const TRUNK: &str = "src/lib.rs";
const DEPTH: usize = 4;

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
}

#[derive(Clone)]
struct Module {
    names: Vec<&'static str>,
    file: String,
    folder: String,
    declaration: String,
    is_inline: bool,
    children: Vec<usize>,
}

struct Source {
    path: String,
    text: String,
    edges: Vec<String>,
}

fn plain(name: &str) -> &str {
    name.trim_start_matches("r#")
}

fn grown(draw: &mut Draw) -> Vec<Module> {
    let mut modules = vec![Module {
        names: Vec::new(),
        file: TRUNK.to_owned(),
        folder: "src".to_owned(),
        declaration: String::new(),
        is_inline: false,
        children: Vec::new(),
    }];
    let mut at = 0;
    while at < modules.len() {
        let above = modules[at].clone();
        for name in NAMES {
            if above.names.len() == DEPTH || draw.below(3) > 0 {
                continue;
            }
            let shown = draw.one(&["", "pub ", "pub(crate) "]);
            let folder = format!("{}/{}", above.folder, plain(name));
            let own = |file: String| (file, format!("{shown}mod {name};"));
            let mut is_inline = false;
            let mut inner = folder.clone();
            let (file, declaration) = match draw.below(if above.is_inline { 3 } else { 4 }) {
                0 => own(format!("{folder}.rs")),
                1 => own(format!("{folder}/mod.rs")),
                2 => {
                    is_inline = true;
                    (above.file.clone(), format!("{shown}mod {name} {{"))
                }
                _ => {
                    let beside = above.file.rsplit_once('/').map_or("", |(folder, _)| folder);
                    let place = format!("placed{}/x.rs", modules.len());
                    inner = format!("{beside}/placed{}", modules.len());
                    (
                        format!("{beside}/{place}"),
                        format!("#[path = \"{place}\"] {shown}mod {name};"),
                    )
                }
            };
            let mut names = above.names.clone();
            names.push(name);
            let index = modules.len();
            modules[at].children.push(index);
            modules.push(Module {
                names,
                file,
                folder: inner,
                declaration,
                is_inline,
                children: Vec::new(),
            });
        }
        at += 1;
    }
    modules
}

fn written(draw: &mut Draw, from: &[&str], to: &[&str]) -> String {
    let shared = from.iter().zip(to).take_while(|(a, b)| a == b).count();
    let climbed = from.len() - shared;
    let (mut parts, rest) = if draw.below(2) == 0 {
        (vec!["crate"], to)
    } else if climbed == 0 {
        (vec!["self"], &to[shared..])
    } else {
        (vec!["super"; climbed], &to[shared..])
    };
    parts.extend(rest);
    parts.push("go");
    parts.join("::")
}

fn write(draw: &mut Draw, modules: &[Module], index: usize, source: &mut Source) {
    let module = &modules[index];
    source.text.push_str("pub fn go() {}\n");
    for _ in 0..draw.below(4) {
        let target = &modules[draw.below(modules.len())];
        let path = written(draw, &module.names, &target.names);
        let lead = draw.one(&LEADS);
        let (before, after) = match draw.below(4) {
            0 => ("use ", " as _;"),
            1 => ("fn f() { ", "(); }"),
            2 => ("wrap! { fn f() { log!(\"é {}\", ", "()) } }"),
            _ => ("pub type T = ", ";"),
        };
        let line = source.text.lines().count() + 1;
        let column = lead.encode_utf16().count() + before.encode_utf16().count() + 1;
        let names: Vec<&str> = target.names.iter().map(|name| plain(name)).collect();
        let named = [names, vec!["go"]].concat().join("::");
        source.edges.push(format!(
            "{}:{line}:{column} {named} @ {}",
            source.path, target.file
        ));
        source.text.extend([lead, before, &path, after, "\n"]);
    }
    for child in &module.children {
        let Module {
            declaration,
            is_inline,
            ..
        } = &modules[*child];
        source.text.push_str(declaration);
        source.text.push('\n');
        if *is_inline {
            write(draw, modules, *child, source);
            source.text.push_str("}\n");
        }
    }
}

#[test]
fn leads_every_path_to_the_file_of_its_module() {
    for seed in 1..=CRATES {
        let mut draw = Draw(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        let modules = grown(&mut draw);
        let mut files = Vec::new();
        for (index, module) in modules.iter().enumerate() {
            if !module.is_inline {
                let mut source = Source {
                    path: module.file.clone(),
                    text: String::new(),
                    edges: Vec::new(),
                };
                write(&mut draw, &modules, index, &mut source);
                let place = draw.below(files.len() + 1);
                files.insert(place, source);
            }
        }
        let mut entries: Vec<(&str, &str)> = files
            .iter()
            .map(|source| (source.path.as_str(), source.text.as_str()))
            .collect();
        entries.push(("Cargo.toml", "[package]\nname = \"kit\"\n"));
        let (sources, packages) = sources_and_packages(&entries);
        let names: Vec<String> = entries.iter().map(|(name, _)| (*name).to_owned()).collect();
        let tree = Tree::new(&sources, &packages);
        let found: Vec<String> = edges(&tree, &sources)
            .iter()
            .flat_map(|edges| shown(&names, edges))
            .collect();
        let expected: Vec<String> = files
            .iter()
            .flat_map(|source| source.edges.clone())
            .collect();
        assert_eq!(found, expected, "seed {seed}");
    }
}
