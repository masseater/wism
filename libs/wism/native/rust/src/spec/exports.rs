use wism_fixture::{names, sources};

use super::from_tree;

fn exports(text: &str) -> String {
    let entries = from_tree(text);
    let read = crate::read(&sources(&entries));
    assert_eq!(read.problems, [], "{text}");
    let user = names(&entries).len() - 1;
    let own = read.exports.iter().filter(|one| one.file.index() == user);
    own.map(|one| format!("{}={}", one.name, one.component))
        .collect::<Vec<_>>()
        .join(" ")
}

fn assert_exports(cases: &[(&str, &str)]) {
    for (text, expected) in cases {
        assert_eq!(exports(text), *expected, "{text}");
    }
}

#[test]
fn lists_every_item_that_is_not_private() {
    assert_exports(&[
        ("pub struct A;\nstruct B;\n", "A=0"),
        (
            "pub(crate) fn a() {}\npub(super) const B: u8 = 1;\npub(in crate::user) static C: u8 = 1;\npub(self) fn d() {}\n",
            "a=0 B=1 C=2",
        ),
        (
            "pub enum A {}\npub union B { a: u8 }\npub trait C {}\npub type D = u8;\npub mod e {}\n",
            "A=0 B=1 C=2 D=3 e=4",
        ),
        ("pub mod r#type {}\n", "type=0"),
        (
            "pub mod gone;\npub use crate::a::K;\npub extern crate alloc;\n",
            "",
        ),
        (
            "unsafe extern \"C\" { pub fn a(); fn b(); pub static C: u8; }\n",
            "a=0 C=1",
        ),
        (
            "#[macro_export]\nmacro_rules! a { () => {} }\nmacro_rules! b { () => {} }\npub macro c() {}\n",
            "a=0 c=1",
        ),
        (
            "pub struct A { pub b: u8 }\nimpl A { pub fn c() {} }\n",
            "A=0",
        ),
        (
            "cfg_if! { if #[cfg(unix)] { pub fn a() {} } else { pub fn b() {} } }\n",
            "a=0 b=1",
        ),
        ("fn f() { pub struct A; }\nmod i { pub struct B; }\n", ""),
    ]);
}

#[test]
fn lists_what_a_glob_exports_from_a_module_of_the_file() {
    assert_exports(&[
        (
            "mod i { pub struct A; struct B; pub(crate) fn c() {} }\npub use i::*;\npub fn d() {}\n",
            "d=0 A=1 c=1",
        ),
        ("pub use crate::a::*;\npub fn d() {}\n", "d=0"),
    ]);
}

#[test]
fn lists_nothing_for_a_file_that_only_a_test_build_has() {
    let entries = [
        ("Cargo.toml", ""),
        ("src/lib.rs", "#[cfg(test)]\nmod a;\npub fn b() {}\n"),
        ("src/a.rs", "pub fn c() {}\n"),
    ];
    let read = crate::read(&sources(&entries));
    let found: Vec<String> = read.exports.into_iter().map(|one| one.name).collect();
    assert_eq!(found, ["b"]);
}

#[test]
fn lists_a_private_item_that_the_file_exports_by_another_name() {
    assert_exports(&[
        ("struct A;\npub use self::A as B;\n", "B=0"),
        ("mod i { pub struct A; }\npub use i::A;\nfn f() {}\n", "A=0"),
        ("macro_rules! a { () => {} }\npub(crate) use a;\n", "a=0"),
        (
            "mod i { pub struct A; pub struct B; }\npub use i::{A, B};\npub struct C;\n",
            "C=0 A=1 B=1",
        ),
    ]);
}

#[test]
fn leaves_out_a_public_use_that_gives_the_file_no_name() {
    assert_exports(&[
        ("pub struct A;\nmod i { pub use super::A as B; }\n", "A=0"),
        ("pub struct A;\nfn f() { pub use self::A as B; }\n", "A=0"),
        (
            "pub struct A;\n#[cfg(test)]\npub use self::A as B;\n",
            "A=0",
        ),
        (
            "mod i { pub trait A {} pub struct B; }\npub use i::A as _;\n",
            "",
        ),
        (
            "macro_rules! a { () => {} }\npub use a::B;\npub struct C;\n",
            "C=0",
        ),
    ]);
}

#[test]
fn leaves_out_what_only_a_test_build_has() {
    assert_exports(&[
        ("#[cfg(test)]\npub fn a() {}\npub fn b() {}\n", "b=0"),
        ("#![cfg(test)]\npub fn a() {}\n", ""),
        (
            "pub fn a() {}\npub fn b() {}\n#[cfg(test)]\nmod tests { use super::{a, b}; #[test] fn t() { a(); b(); } }\n",
            "a=0 b=1",
        ),
        (
            "pub fn a() {}\npub fn b() {}\n#[test]\nfn t() { a(); b(); }\n",
            "a=0 b=1",
        ),
    ]);
}

#[test]
fn joins_the_items_that_refer_to_each_other() {
    assert_exports(&[
        (
            "pub fn a() { b(); }\npub fn b() {}\npub fn c() {}\n",
            "a=0 b=0 c=1",
        ),
        (
            "pub struct A(B);\npub struct B;\npub enum C { D(B) }\n",
            "A=0 B=0 C=0",
        ),
        (
            "pub fn a() -> u8 { K }\npub fn b() -> u8 { K }\nconst K: u8 = 1;\n",
            "a=0 b=0",
        ),
        (
            "pub trait A {}\npub struct B;\npub struct C;\nimpl A for B {}\n",
            "A=0 B=0 C=1",
        ),
        (
            "pub struct A;\npub fn b() {}\nimpl A { fn c() { b(); } }\n",
            "A=0 b=0",
        ),
        (
            "unsafe extern \"C\" { fn a(); }\npub fn b() { a(); }\npub fn c() { a(); }\n",
            "b=0 c=0",
        ),
        ("pub enum A { B }\npub fn c() { A::B; }\n", "A=0 c=0"),
        ("pub fn a<T: B>() {}\npub trait B {}\n", "a=0 B=0"),
        (
            "pub fn a(x: u8) { match x { K => {} _ => {} } }\npub const K: u8 = 1;\n",
            "a=0 K=0",
        ),
        ("pub fn a() { self::b(); }\npub fn b() {}\n", "a=0 b=0"),
        (
            "pub fn a() { crate::user::b(); }\npub fn b() {}\n",
            "a=0 b=0",
        ),
        (
            "pub mod i { use super::*; fn f() { a(); } }\npub fn a() {}\npub fn b() {}\n",
            "i=0 a=0 b=1",
        ),
        (
            "pub mod i { fn f() { super::a(); } pub struct T; }\npub fn a() {}\npub fn b() -> i::T { loop {} }\n",
            "i=0 a=0 b=0",
        ),
        (
            "mod i { pub struct A; }\nuse i::A as B;\npub fn a(b: B) {}\npub fn c(b: B) {}\n",
            "a=0 c=0",
        ),
    ]);
}

#[test]
fn joins_what_the_tokens_of_a_macro_name() {
    assert_exports(&[
        (
            "pub fn a() { log!(\"{}\", b()); }\npub fn b() {}\npub fn c() {}\n",
            "a=0 b=0 c=1",
        ),
        (
            "pub struct A;\npub struct B;\npub struct C;\njoin!(A => B);\n",
            "A=0 B=0 C=1",
        ),
        (
            "macro_rules! m { () => { K } }\nconst K: u8 = 1;\npub fn a() { m!(); }\npub fn b() { m!(); }\n",
            "a=0 b=0",
        ),
        (
            "pub macro m() { a() }\npub fn a() {}\npub fn b() {}\n",
            "m=0 a=0 b=1",
        ),
        (
            "#[derive(Deserialize)]\npub struct A { #[serde(default = \"b\")] c: u8 }\npub fn b() -> u8 { 1 }\n",
            "A=0 b=0",
        ),
    ]);
}

#[test]
fn joins_what_a_format_string_captures() {
    for (text, component) in [("<K>", 0), ("<> <K:?>", 0), ("<<K>>", 1), ("K", 1)] {
        let text = text.replace('<', "{").replace('>', "}");
        let text = format!("pub const K: u8 = 1;\npub fn a() {{ log!(\"{text}\", 1); }}\n");
        assert_eq!(exports(&text), format!("K=0 a={component}"), "{text}");
    }
}

#[test]
fn joins_a_module_or_a_type_that_shares_its_name_with_a_local() {
    assert_exports(&[
        (
            "pub mod b { pub const K: u8 = 1; }\npub fn a(b: u8) -> bool { b < b::K }\n",
            "b=0 a=0",
        ),
        (
            "pub mod b { pub const K: u8 = 1; }\npub fn a() { let b = 1; log!(b::K); }\n",
            "b=0 a=0",
        ),
        (
            "pub enum b {}\npub fn a(b: u8) -> b { loop {} }\n",
            "b=0 a=0",
        ),
        (
            "pub trait B { type C; }\npub fn a<B: Iterator>(b: B::Item) {}\n",
            "B=0 a=1",
        ),
    ]);
}

#[test]
fn keeps_apart_what_only_shares_a_name() {
    assert_exports(&[
        (
            "pub fn a(b: u8) { b; log!(b, \"{b}\"); }\npub fn b() {}\n",
            "a=0 b=1",
        ),
        ("pub fn a() { let b = 1; b; }\npub fn b() {}\n", "a=0 b=1"),
        ("pub fn a() { let b = b(); b; }\npub fn b() {}\n", "a=0 b=0"),
        (
            "pub fn a() { { let b = 1; } b(); }\npub fn b() {}\n",
            "a=0 b=0",
        ),
        ("pub fn a() { |b: u8| b; }\npub fn b() {}\n", "a=0 b=1"),
        (
            "pub fn a() { (|b: u8| 1, b()); }\npub fn b() {}\n",
            "a=0 b=0",
        ),
        (
            "pub fn a() { for b in [1] { b; } }\npub fn b() {}\n",
            "a=0 b=1",
        ),
        (
            "pub fn a() { for b in b() { b; } }\npub fn b() {}\n",
            "a=0 b=0",
        ),
        (
            "pub fn a() { if let Some(b) = c { b; } }\npub fn b() {}\n",
            "a=0 b=1",
        ),
        (
            "pub fn a() { if let Some(b) = b() { b; } }\npub fn b() {}\n",
            "a=0 b=0",
        ),
        (
            "pub fn a() { if let Some(b) = c { b; } else { b(); } }\npub fn b() {}\n",
            "a=0 b=0",
        ),
        (
            "pub fn a() { match 1 { b => b } }\npub fn b() {}\n",
            "a=0 b=1",
        ),
        (
            "pub fn a() { x.b(); X { b: 1 }; x.b; log!(x.b, b: 1); }\npub fn b() {}\n",
            "a=0 b=1",
        ),
        ("pub fn a<B>(b: B) {}\npub struct B;\n", "a=0 B=1"),
        ("pub fn a() { struct B; B; }\npub struct B;\n", "a=0 B=1"),
        (
            "pub mod i { struct B; fn f() { B; } }\npub struct B;\n",
            "i=0 B=1",
        ),
        (
            "use crate::a::K;\npub fn a() { K; }\npub fn b() { K; }\n",
            "a=0 b=1",
        ),
        (
            "#[macro_export]\nmacro_rules! a { () => {} }\npub fn b() { a; }\n",
            "a=0 b=1",
        ),
        ("pub fn a() { quote! { b() }; }\npub fn b() {}\n", "a=0 b=1"),
        ("pub struct A(Self);\npub struct B(Self);\n", "A=0 B=1"),
        (
            "#[derive(B)]\n#[repr(C)]\n#[cfg(a = \"C\")]\npub struct A;\npub struct B;\npub struct C;\n",
            "A=0 B=1 C=2",
        ),
    ]);
}
