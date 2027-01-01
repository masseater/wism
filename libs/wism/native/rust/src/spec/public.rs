use wism_fixture::{names, sources};
use wism_graph::{Position, Target};

const MANIFEST: (&str, &str) = ("Cargo.toml", "[package]\nname = \"kit\"\n");

fn public(entries: &[(&str, &str)]) -> Vec<String> {
    let files = names(entries);
    let read = crate::read(&sources(entries));
    assert_eq!(read.problems, []);
    let edges = read.edges.into_iter();
    edges
        .filter(|edge| files[edge.from.index()].ends_with(MANIFEST.0))
        .map(|edge| {
            assert_eq!((edge.at, edge.is_test), (Position::START, false));
            let Target::Module {
                crate_file,
                from,
                module,
                item,
                file: Some(file),
            } = &edge.target
            else {
                panic!("{edge:?} leads to no module with a file");
            };
            assert_eq!((from.as_str(), item.as_str()), ("", ""));
            let specifier = edge.specifier.strip_prefix("crate").map(|path| {
                let path = path.strip_prefix("::");
                path.unwrap_or_default()
            });
            assert_eq!(specifier, Some(module.as_str()));
            let shown: Vec<String> = edge.names.into_iter().map(|name| name.name).collect();
            format!(
                "{} {crate_file} {} {}",
                files[edge.from.index()],
                files[file.index()],
                shown.join(",")
            )
        })
        .collect()
}

fn names_of_root(text: &str) -> String {
    let entries = [MANIFEST, ("src/lib.rs", text), ("src/a.rs", "")];
    let found = public(&entries);
    let found = found.first().and_then(|edge| edge.rsplit_once(' '));
    found.map_or_else(String::new, |(_, names)| names.to_owned())
}

#[test]
fn leads_to_every_module_that_is_public_from_the_root() {
    let item = "pub struct A;\n";
    let entries = [
        MANIFEST,
        (
            "src/lib.rs",
            "pub mod open;\nmod closed;\npub(crate) mod half;\npub mod inline { pub mod deep; mod shut { pub mod low; } }\n#[cfg(test)]\npub mod checks;\npub mod r#type;\npub mod gone;\n",
        ),
        ("src/open.rs", "pub mod inner;\nmod own;\npub struct A;\n"),
        ("src/open/inner.rs", item),
        ("src/open/own.rs", item),
        ("src/closed.rs", "pub mod inner;\npub struct A;\n"),
        ("src/closed/inner.rs", item),
        ("src/half.rs", item),
        ("src/inline/deep.rs", item),
        ("src/inline/shut/low.rs", item),
        ("src/checks.rs", item),
        ("src/type.rs", item),
        ("src/lost.rs", item),
    ];
    assert_eq!(
        public(&entries),
        [
            "Cargo.toml src/lib.rs src/lib.rs inline",
            "Cargo.toml src/lib.rs src/open.rs A",
            "Cargo.toml src/lib.rs src/open/inner.rs A",
            "Cargo.toml src/lib.rs src/inline/deep.rs A",
            "Cargo.toml src/lib.rs src/type.rs A",
        ]
    );
}

#[test]
fn leads_to_the_modules_that_a_public_module_exports_again() {
    let item = "pub struct A;\n";
    let entries = [
        MANIFEST,
        (
            "src/lib.rs",
            "mod all;\nmod one;\nmod own;\npub use all::*;\npub use one::inner as other;\npub(crate) use own::inner;\npub use one::A;\n",
        ),
        (
            "src/all.rs",
            "pub mod inner;\npub(crate) mod half;\npub struct B;\npub use crate::all::*;\n",
        ),
        ("src/all/inner.rs", item),
        ("src/all/half.rs", item),
        ("src/one.rs", "pub mod inner;\npub struct A;\n"),
        ("src/one/inner.rs", item),
        ("src/own.rs", "pub mod inner;\n"),
        ("src/own/inner.rs", item),
    ];
    assert_eq!(
        public(&entries),
        [
            "Cargo.toml src/lib.rs src/lib.rs other,A,*",
            "Cargo.toml src/lib.rs src/all.rs B,*",
            "Cargo.toml src/lib.rs src/all/inner.rs A",
            "Cargo.toml src/lib.rs src/one/inner.rs A",
        ]
    );
}

#[test]
fn names_what_a_module_shows_to_other_crates() {
    for (text, expected) in [
        (
            "pub struct A;\npub(crate) struct B;\npub(super) struct C;\npub(in crate::x) struct D;\npub(self) struct E;\nstruct F;\n",
            "A",
        ),
        (
            "pub fn a() {}\npub const B: u8 = 1;\npub mod c { pub fn d() {} }\n#[macro_export]\nmacro_rules! e { () => {} }\nmacro_rules! f { () => {} }\n#[cfg(test)]\npub fn g() {}\n",
            "a,B,c,e",
        ),
        ("pub struct A(pub u8);\nstruct B { pub c: u8 }\n", "A"),
        ("pub mod a;\n", ""),
        (
            "mod a;\npub use a::{b, c as d, e as _};\npub(crate) use a::f;\nuse a::g;\n#[cfg(test)]\npub use a::h;\n",
            "b,d",
        ),
        ("mod a;\npub use a::*;\npub struct B;\n", "B,*"),
        ("mod a;\npub(crate) use a::*;\npub struct B;\n", "B"),
        (
            "mod a;\npub mod prelude { pub use crate::a::b; mod c { pub use crate::a::d; } }\nmod e { pub use crate::a::f; }\nfn g() { pub use crate::a::h; }\n",
            "prelude,b",
        ),
        (
            "mod a;\ncfg_if! { if #[cfg(unix)] { pub use a::b; pub fn c() {} } }\nmacro_rules! d { () => { pub use crate::a::e; } }\n",
            "c,b",
        ),
    ] {
        assert_eq!(names_of_root(text), expected, "{text}");
    }
}

#[test]
fn starts_at_the_library_of_each_package() {
    let item = "pub struct A;\n";
    let entries = [
        ("Cargo.toml", "[workspace]\n"),
        ("src/lib.rs", item),
        (
            "kit/Cargo.toml",
            "[package]\n[lib]\npath = \"own/kit.rs\"\n",
        ),
        ("kit/own/kit.rs", item),
        ("kit/src/lib.rs", item),
        ("tool/Cargo.toml", "[package]\n"),
        ("tool/src/main.rs", "pub mod a;\npub struct A;\n"),
        ("tool/src/a.rs", item),
    ];
    assert_eq!(
        public(&entries),
        ["kit/Cargo.toml kit/own/kit.rs kit/own/kit.rs A"]
    );
}
