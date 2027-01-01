use wism_fixture::{names, sources};
use wism_graph::{Edge, Target};

use super::from_tree;

fn read(text: &str) -> Vec<Edge> {
    let entries = from_tree(text);
    let read = crate::read(&sources(&entries));
    assert_eq!(read.problems, []);
    let user = names(&entries).len() - 1;
    let edges = read.edges.into_iter();
    edges.filter(|edge| edge.from.index() == user).collect()
}

fn named(edge: &Edge) -> String {
    let names = edge.names.iter().map(|name| {
        let exported = name.exported.as_ref();
        exported.map_or_else(
            || name.name.clone(),
            |exported| format!("{} as {exported}", name.name),
        )
    });
    names.collect::<Vec<_>>().join(", ")
}

fn assert_names(cases: &[(&str, &[&str])]) {
    for (text, expected) in cases {
        let found: Vec<String> = read(text).iter().map(named).collect();
        assert_eq!(found, *expected, "{text}");
    }
}

fn assert_tests(cases: &[(&str, &[bool])]) {
    for (text, expected) in cases {
        let found: Vec<bool> = read(text).iter().map(|edge| edge.is_test).collect();
        assert_eq!(found, *expected, "{text}");
    }
}

fn ends(entries: &[(&str, &str)]) -> Vec<String> {
    let files = names(entries);
    let edges = crate::read(&sources(entries)).edges.into_iter();
    edges
        .filter_map(|edge| match edge.target {
            Target::Module {
                crate_file,
                from,
                module,
                item,
                file,
            } => {
                let file = file.map_or("none", |file| files[file.index()].as_str());
                Some(format!(
                    "{crate_file} [{from}] -> [{module}] {item} in {file}"
                ))
            }
            Target::File(_) => None,
        })
        .collect()
}

#[test]
fn names_the_first_item_after_the_module() {
    assert_names(&[
        ("use crate::a::K;", &["K"]),
        ("use crate::a::K as L;", &["K"]),
        ("use crate::a::K::A;", &["K"]),
        ("use crate::a::{K, run};", &["K", ""]),
        ("fn f() { crate::a::run(); crate::a::K::A; }", &["run", "K"]),
        ("use crate::b;", &[""]),
        ("use crate::b::{self};", &[""]),
        ("use crate::b::gone::X;", &["gone"]),
        ("use crate::b::r#type;", &["type"]),
    ]);
}

#[test]
fn names_what_a_public_use_exports_again() {
    assert_names(&[
        ("pub use crate::a::K;", &["K as K"]),
        ("pub(crate) use crate::a::K as L;", &["K as L"]),
        ("pub use crate::a::K::A;", &["K as A"]),
        ("pub use crate::b::r#type as r#fn;", &["type as fn"]),
        ("pub use crate::a::K as _;", &["K"]),
        ("pub use crate::b as c;", &[""]),
        ("mod i { pub use crate::a::K; }", &["K as K"]),
    ]);
}

#[test]
fn names_what_a_file_uses_of_its_own_public_use() {
    assert_names(&[
        (
            "pub(crate) use crate::a::K;\nfn f() -> K { todo!() }\n",
            &["K, K as K"],
        ),
        (
            "pub use crate::b::{gone, other as go};\nfn f() { go!(); }\n",
            &["gone as gone", "other, other as go"],
        ),
        ("pub use crate::a::K;\nfn f() { K::A; }\n", &["K, K as K"]),
        (
            "pub use crate::a::*;\nfn f() -> K { run() }\n",
            &["K, run, * as *"],
        ),
        (
            "mod i { pub use crate::a::K; fn f() -> K { todo!() } }",
            &["K, K as K"],
        ),
        (
            "pub use crate::b::gone;\nfn f(gone: u8) -> u8 { gone }\n",
            &["gone as gone"],
        ),
        (
            "pub use crate::b::MOST;\nfn f(x: u8) -> bool { match x { MOST => true, _ => false } }\n",
            &["MOST, MOST as MOST"],
        ),
        (
            "pub use crate::a::K;\n#[cfg(test)]\nmod t { use super::K; fn f() -> K { K::A } }\n",
            &["K as K", "K"],
        ),
    ]);
}

#[test]
fn names_everything_for_a_glob() {
    assert_names(&[
        ("use crate::a::*;", &["*"]),
        ("use crate::a::K::*;", &["*"]),
        ("pub use crate::a::*;", &["* as *"]),
        ("pub(crate) use crate::a::K::*;", &["* as *"]),
    ]);
}

#[test]
fn takes_an_import_that_only_its_module_sees_for_a_private_one() {
    assert_names(&[
        ("pub(self) use crate::a::*;", &["*"]),
        ("pub(self) use crate::a::K;\nfn f() -> K { K::A }\n", &["K"]),
        ("wrap! { @ pub(self) use crate::a::*; }", &["*"]),
        ("pub(super) use crate::a::*;", &["* as *"]),
        ("pub(in crate::user) use crate::a::*;", &["* as *"]),
        ("wrap! { @ pub(super) use crate::a::*; }", &["* as *"]),
    ]);
}

#[test]
fn marks_the_paths_that_only_a_test_build_reads() {
    assert_tests(&[
        (
            "#[cfg(test)] use crate::a::K;\nuse crate::b;\n",
            &[true, false],
        ),
        (
            "#[cfg(test)] mod t { use crate::a::K; }\nuse crate::b;\n",
            &[true, false],
        ),
        (
            "mod t { #![cfg(test)] use crate::a::K; }\nuse crate::b;\n",
            &[true, false],
        ),
        ("#![cfg(test)]\nuse crate::a::K;\n", &[true]),
        (
            "#[test] fn f() { crate::a::run(); }\nfn g() { crate::a::run(); }\n",
            &[true, false],
        ),
        (
            "#[tokio::test(flavor = \"x\")] async fn f() { crate::a::run(); }",
            &[true],
        ),
        ("#[bench] fn f(b: &mut B) { crate::a::run(); }", &[true]),
        (
            "struct S; impl S { #[cfg(test)] fn f() { crate::a::run(); } fn g() { crate::a::run(); } }",
            &[true, false],
        ),
        (
            "struct S { #[cfg(test)] a: crate::a::K, b: crate::a::K }",
            &[true, false],
        ),
        (
            "fn f() { #[cfg(test)] crate::a::run(); #[cfg(test)] let x = crate::a::run(); crate::a::run(); }",
            &[true, true, false],
        ),
        (
            "#[cfg(test)] wrap! { use crate::a::K; }\nwrap! { #[cfg(test)] use crate::a::K; use crate::b; }\n",
            &[true, true, false],
        ),
        (
            "#[cfg(test)] macro_rules! m { () => { $crate::a::run() } }",
            &[true],
        ),
    ]);
}

#[test]
fn asks_whether_a_condition_can_hold_outside_of_a_test_build() {
    for (condition, is_test) in [
        ("test", true),
        ("all(unix, test)", true),
        ("any(test, all(test, unix))", true),
        ("not(not(test))", true),
        ("not(any(unix, not(test)))", true),
        ("any(test, feature = \"x\")", false),
        ("not(test)", false),
        ("not(all(test, unix))", false),
        ("feature = \"test\"", false),
        ("any()", false),
        ("all()", false),
    ] {
        let text = format!("#[cfg({condition})] use crate::a::K;");
        assert_tests(&[(&text, &[is_test])]);
    }
}

#[test]
fn marks_the_files_of_a_module_that_only_a_test_build_has() {
    let entries = [
        ("Cargo.toml", ""),
        (
            "src/lib.rs",
            "pub struct T;\n#[cfg(test)]\nmod a;\nmod b;\n#[cfg(test)]\n#[path = \"b.rs\"]\nmod c;\n#[cfg(test)]\n#[path = \"d.rs\"]\nmod e;\n#[cfg(not(test))]\n#[path = \"d.rs\"]\nmod e;\n",
        ),
        ("src/a.rs", "mod deep;\nuse crate::T;\n"),
        ("src/a/deep.rs", "use crate::T;\n"),
        ("src/b.rs", "use crate::T;\n"),
        ("src/d.rs", "use crate::T;\n"),
    ];
    let files = names(&entries);
    let edges = crate::read(&sources(&entries)).edges.into_iter();
    let found: Vec<(String, bool)> = edges
        .map(|edge| (files[edge.from.index()].clone(), edge.is_test))
        .collect();
    let expected = [
        ("src/a.rs", true),
        ("src/a/deep.rs", true),
        ("src/b.rs", false),
        ("src/b.rs", true),
        ("src/d.rs", false),
    ];
    assert_eq!(
        found,
        expected.map(|(file, is_test)| (file.to_owned(), is_test))
    );
}

#[test]
fn tells_the_file_that_writes_a_path_from_the_one_it_reaches() {
    assert_eq!(
        ends(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "mod a;\nmod i { pub mod j { pub struct T; } use crate::a::b::{self, X::Y}; }\nuse i::j::T;\n"
            ),
            (
                "src/a.rs",
                "pub mod b;\nfn f() { use self::b as c; super::i::gone::Z; }\n"
            ),
            ("src/a/b.rs", ""),
        ]),
        [
            "src/lib.rs [] -> [a::b]  in src/a/b.rs",
            "src/lib.rs [] -> [a::b] X::Y in src/a/b.rs",
            "src/lib.rs [] -> [] i::j::T in src/lib.rs",
            "src/lib.rs [a] -> [a::b]  in src/a/b.rs",
            "src/lib.rs [a] -> [] i::gone::Z in src/lib.rs",
        ]
    );
}

#[test]
fn gives_an_edge_to_every_module_that_a_file_is() {
    assert_eq!(
        ends(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "#[path = \"x.rs\"]\nmod a;\n#[path = \"x.rs\"]\nmod b;\nmod c;\n"
            ),
            ("src/main.rs", "mod c;\nfn main() {}\n"),
            ("src/x.rs", "use super::c::T;\n"),
            ("src/c.rs", "pub struct T;\nuse crate::c::T as U;\n"),
        ]),
        [
            "src/lib.rs [a] -> [c] T in src/c.rs",
            "src/lib.rs [b] -> [c] T in src/c.rs",
            "src/lib.rs [c] -> [c] T in src/c.rs",
            "src/main.rs [c] -> [c] T in src/c.rs",
        ]
    );
}

#[test]
fn names_the_crate_after_the_file_that_cargo_starts_at() {
    assert_eq!(
        ends(&[
            ("kit/Cargo.toml", "[lib]\npath = \"lib/kit.rs\"\n"),
            ("kit/lib/kit.rs", "mod a;\n"),
            ("kit/lib/a.rs", "use crate::X;\n"),
            ("kit/tests/run.rs", "mod b { use super::Y; }\n"),
            ("lost/Cargo.toml", ""),
            ("lost/src/a/b.rs", "use crate::c::X;\nuse super::Y;\n"),
            ("loose.rs", "use crate::X;\n"),
        ]),
        [
            "kit/lib/kit.rs [a] -> [] X in kit/lib/kit.rs",
            "kit/tests/run.rs [] -> [] Y in kit/tests/run.rs",
            "lost/src/lib.rs [a::b] -> [] c::X in none",
            "lost/src/lib.rs [a::b] -> [a] Y in none",
            "loose.rs [] -> [] X in loose.rs",
        ]
    );
}

#[test]
fn counts_an_inline_module_as_an_item_of_its_file() {
    let entries = [
        ("Cargo.toml", ""),
        ("src/lib.rs", "mod a;\nmod user;\n"),
        (
            "src/a.rs",
            "pub mod consts { pub const X: u8 = 1; pub mod deep { pub enum E { V } } pub mod filed; }\n",
        ),
        ("src/a/consts/filed.rs", "pub mod inner { pub struct T; }\n"),
        (
            "src/user.rs",
            "use crate::a::consts::{self, X, deep::E::V, filed, filed::inner::T};\npub use crate::a::consts::X as Y;\npub use crate::a::consts::*;\nmod i { fn f() { crate::a::consts::X; } }\n",
        ),
    ];
    assert_eq!(
        ends(&entries),
        [
            "src/lib.rs [user] -> [a] consts in src/a.rs",
            "src/lib.rs [user] -> [a] consts::X in src/a.rs",
            "src/lib.rs [user] -> [a] consts::deep::E::V in src/a.rs",
            "src/lib.rs [user] -> [a::consts::filed]  in src/a/consts/filed.rs",
            "src/lib.rs [user] -> [a::consts::filed] inner::T in src/a/consts/filed.rs",
            "src/lib.rs [user] -> [a] consts::X in src/a.rs",
            "src/lib.rs [user] -> [a] consts in src/a.rs",
            "src/lib.rs [user] -> [a] consts::X in src/a.rs",
        ]
    );
    let edges = crate::read(&sources(&entries)).edges;
    assert_eq!(
        edges.iter().map(named).collect::<Vec<_>>(),
        [
            "consts",
            "consts",
            "consts",
            "",
            "inner",
            "consts as Y",
            "* as *",
            "consts"
        ]
    );
}

#[test]
fn stays_in_the_file_between_two_of_its_inline_modules() {
    assert_eq!(
        ends(&[
            ("Cargo.toml", ""),
            ("src/lib.rs", "mod a;\n"),
            (
                "src/a.rs",
                "mod one { use super::two::B; pub struct A; }\nmod two { use super::one::A; pub struct B; }\n"
            ),
        ]),
        [
            "src/lib.rs [a] -> [a] two::B in src/a.rs",
            "src/lib.rs [a] -> [a] one::A in src/a.rs",
        ]
    );
}

#[test]
fn gives_no_file_to_a_module_whose_file_is_missing() {
    assert_eq!(
        ends(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "mod gone;\nmod i { pub mod lost; }\n#[cfg(unix)]\nmod sys;\n#[cfg(windows)]\n#[path = \"windows.rs\"]\nmod sys;\nuse gone::X;\nuse crate::gone::deep::Y;\nuse i::lost::Z;\nuse sys::W;\nfn f() { gone::run(); }\n"
            ),
            ("src/sys.rs", ""),
        ]),
        [
            "src/lib.rs [] -> [gone] X in none",
            "src/lib.rs [] -> [gone] deep::Y in none",
            "src/lib.rs [] -> [i::lost] Z in none",
            "src/lib.rs [] -> [sys] W in src/sys.rs",
            "src/lib.rs [] -> [gone] run in none",
        ]
    );
}

#[test]
fn knows_an_undeclared_module_from_the_files_below_its_folder() {
    assert_eq!(
        ends(&[
            ("Cargo.toml", ""),
            ("src/lib.rs", "use crate::a::b::X;\nuse crate::a::Y;\n"),
            ("src/a/b.rs", ""),
        ]),
        [
            "src/lib.rs [] -> [a::b] X in src/a/b.rs",
            "src/lib.rs [] -> [a] Y in none",
        ]
    );
}

#[test]
fn finds_the_index_file_of_an_undeclared_module_beside_its_children() {
    assert_eq!(
        ends(&[
            ("Cargo.toml", ""),
            ("src/lib.rs", "use crate::a::X;\nuse crate::a::b::Y;\n"),
            ("src/a/b.rs", "use super::X;\n"),
            ("src/a/mod.rs", ""),
        ]),
        [
            "src/lib.rs [] -> [a] X in src/a/mod.rs",
            "src/lib.rs [] -> [a::b] Y in src/a/b.rs",
            "src/lib.rs [a::b] -> [a] X in src/a/mod.rs",
        ]
    );
}
