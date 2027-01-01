use super::{assert_user, from_user};

#[test]
fn tells_an_item_from_a_module_of_its_name_by_what_follows() {
    assert_user(&[
        ("wrap!(crate::a::run);\n", &["1:7 a::run @ src/a/run.rs"]),
        ("wrap!(crate::a::run());\n", &["1:7 a::run @ src/a.rs"]),
        (
            "wrap!(crate::a::run { x: 1 });\n",
            &["1:7 a::run @ src/a.rs"],
        ),
        ("wrap!(crate::a::run!());\n", &["1:7 a::run @ src/a.rs"]),
        (
            "wrap!(crate::a::run::<u8>());\n",
            &["1:7 a::run @ src/a.rs"],
        ),
        ("wrap!(crate::a::run<u8>);\n", &["1:7 a::run @ src/a.rs"]),
        (
            "wrap!(crate::a::run::T);\n",
            &["1:7 a::run::T @ src/a/run.rs"],
        ),
        (
            "wrap!(crate::a::run: : <u8>);\n",
            &["1:7 a::run @ src/a/run.rs"],
        ),
    ]);
}

#[test]
fn reads_every_path_between_the_tokens_of_a_macro() {
    assert_user(&[
        (
            "wrap! { crate::a::go(), x => crate::b::go() => { crate::a::T } [crate::b::T] }\n",
            &[
                "1:9 a::go @ src/a.rs",
                "1:30 b::go @ src/b.rs",
                "1:50 a::T @ src/a.rs",
                "1:65 b::T @ src/b.rs",
            ],
        ),
        (
            "wrap! { 'a crate::a::go 'b' \"crate::b::go\" r\"x\" b\"y\" crate::b::go }\n",
            &["1:12 a::go @ src/a.rs", "1:54 b::go @ src/b.rs"],
        ),
        (
            "wrap! { 1.0.2 crate::a::go 1. crate::b::go 2.0 crate::a::T }\n",
            &[
                "1:15 a::go @ src/a.rs",
                "1:31 b::go @ src/b.rs",
                "1:48 a::T @ src/a.rs",
            ],
        ),
        (
            "wrap! { super::a::go, self::super::b::go, crate::a::self::go, n::go }\nuse crate::a::run as n;\n",
            &[
                "1:9 a::go @ src/a.rs",
                "1:23 b::go @ src/b.rs",
                "1:43 a::go @ src/a.rs",
                "2:5 a::run @ src/a/run.rs",
            ],
        ),
        ("wrap! { Self::x::go, try::go }\n", &[]),
        (
            "fn f() { let _ = [wrap!(crate::a::go(t.0.1)), crate::b::go()]; }\n",
            &["1:25 a::go @ src/a.rs", "1:47 b::go @ src/b.rs"],
        ),
    ]);
}

#[test]
fn reads_only_whole_paths_between_the_tokens_of_a_macro() {
    assert_user(&[
        (
            "wrap! { self::b::go() -> ::b::go() ; = ::b::go }\nmod b {}\n",
            &["1:9 user::b::go @ src/user.rs"],
        ),
        (
            "wrap! { Vec::<u8>::b::go(), <T>::b::go(), x.b::go, $b::go, $x::b::go }\nmod b {}\n",
            &["1:45 user::b::go @ src/user.rs"],
        ),
        (
            "wrap! { x ? b: ::std::mem::y : b : :b b::go }\nmod b {}\n",
            &["1:39 user::b::go @ src/user.rs"],
        ),
    ]);
}

#[test]
fn reads_the_items_between_the_tokens_of_a_macro() {
    assert_user(&[
        (
            "wrap! { use crate::a::{go as x, run::*}; fn f() { K::A; } }\n",
            &["1:24 a::go @ src/a.rs", "1:33 a::run @ src/a/run.rs"],
        ),
        (
            "wrap! { pub use crate::a::*; }\nfn f() { run::go(); }\n",
            &["1:17 a @ src/a.rs *", "2:10 a::run::go @ src/a/run.rs"],
        ),
        (
            "wrap! { mod x { pub use crate::a::*; } fn f() { x::run::go(); } }\n",
            &["1:25 a @ src/a.rs *", "1:49 a::run::go @ src/a/run.rs"],
        ),
        (
            "mod x { wrap! { self::y::go() } }\n",
            &["1:17 user::x::y::go @ src/user.rs"],
        ),
        (
            "mod x { mod y {} wrap! { fn f() { self::y::go(); } } }\n",
            &["1:35 user::x::y::go @ src/user.rs"],
        ),
        (
            "fn f() { wrap! { use crate::a; fn g() { a::run::go(); } } }\nfn g() { a::run::go(); }\n",
            &["1:22 a @ src/a.rs", "1:41 a::run::go @ src/a/run.rs"],
        ),
        (
            "wrap! { fn f() { wrap! { use crate::a; a::run::go() } let y = crate::b::go(); } }\n",
            &[
                "1:30 a @ src/a.rs",
                "1:40 a::run::go @ src/a/run.rs",
                "1:63 b::go @ src/b.rs",
            ],
        ),
        (
            "wrap! { fn f() { t.0.1; crate::a::go(); } }\n",
            &["1:25 a::go @ src/a.rs"],
        ),
        (
            "wrap! { crate::a::m! { mod x { use crate::b::*; fn f() { run::go(); } } } }\n",
            &[
                "1:9 a::m @ src/a.rs",
                "1:36 b @ src/b.rs",
                "1:58 b::run::go @ src/b/run.rs",
            ],
        ),
        (
            "wrap! { ::b::m! { mod x { use crate::b::*; fn f() { run::go(); } } } }\n",
            &["1:31 b @ src/b.rs", "1:53 b::run::go @ src/b/run.rs"],
        ),
        (
            "wrap! { crate::a::m!(mod x { use crate::b::*; fn f() { run::go(); } }); }\n",
            &[
                "1:9 a::m @ src/a.rs",
                "1:34 b @ src/b.rs",
                "1:56 b::run::go @ src/b/run.rs",
            ],
        ),
        (
            "wrap! { crate::a::m! x { use crate::b::*; fn f() { run::go(); } } }\n",
            &[
                "1:9 a::m @ src/a.rs",
                "1:30 b @ src/b.rs",
                "1:52 b::run::go @ src/b/run.rs",
            ],
        ),
        (
            "wrap! { m! { use crate::b::*; fn f() { run::go(); } } }\n",
            &["1:18 b @ src/b.rs", "1:40 b::run::go @ src/b/run.rs"],
        ),
    ]);
}

#[test]
fn reads_an_import_among_tokens_that_are_no_items() {
    assert_user(&[
        (
            "wrap! { @ use crate::a::{go as x, run::*}; K::A }\n",
            &["1:26 a::go @ src/a.rs", "1:35 a::run @ src/a/run.rs"],
        ),
        (
            "wrap! { @ use crate::a; a::run::go }\n",
            &["1:15 a @ src/a.rs", "1:25 a::run::go @ src/a/run.rs"],
        ),
        (
            "wrap! { @ pub use crate::a::*; pub(crate) use crate::b::*; }\n",
            &["1:19 a @ src/a.rs *", "1:47 b @ src/b.rs *"],
        ),
        (
            "wrap! { @ (x) use crate::a::*; use crate::b::*; }\n",
            &["1:19 a @ src/a.rs", "1:36 b @ src/b.rs"],
        ),
        (
            "wrap! { @ use crate::a::{go, run as _,}; use {crate::b}; }\n",
            &[
                "1:26 a::go @ src/a.rs",
                "1:30 a::run @ src/a/run.rs",
                "1:47 b @ src/b.rs",
            ],
        ),
        ("wrap! { @ use crate::a::go }\n", &["1:15 a::go @ src/a.rs"]),
        (
            "wrap! { @ use crate::a::{go b}; }\n",
            &["1:15 a @ src/a.rs"],
        ),
        (
            "wrap! { @ use crate::a::go as 1; }\n",
            &["1:15 a::go @ src/a.rs"],
        ),
        (
            "wrap! { @ use crate::a::go [;] ; }\n",
            &["1:15 a::go @ src/a.rs"],
        ),
        (
            "wrap! { use crate::a::go; use @ crate::b::go; }\n",
            &["1:13 a::go @ src/a.rs", "1:33 b::go @ src/b.rs"],
        ),
    ]);
}

#[test]
fn reads_the_paths_of_a_macro_definition_without_binding_its_imports() {
    assert_user(&[
        (
            "macro_rules! n { ($x:path) => { $crate::a::go(); $x::b::go(); crate::b::go(); $x::go(); }; }\nmod b {}\n",
            &["1:34 a::go @ src/a.rs", "1:63 b::go @ src/b.rs"],
        ),
        (
            "macro_rules! n { () => { use crate::a; use $crate::b; }; }\nfn f() { a::run::go(); b::run::go(); }\n",
            &["1:30 a @ src/a.rs", "1:45 b @ src/b.rs"],
        ),
        (
            "macro_rules! n { () => { mod x { use crate::a; fn f() { a::run::go(); } } }; }\n",
            &["1:38 a @ src/a.rs"],
        ),
        (
            "wrap! { macro_rules! n { () => { use crate::a; } } fn f() { a::run::go(); } }\n",
            &["1:38 a @ src/a.rs"],
        ),
        (
            "pub macro n($x:path) { crate::a::go(); $x::b::go(); $x::go(); use crate::b; }\nfn f() { b::run::go(); }\n",
            &["1:24 a::go @ src/a.rs", "1:67 b @ src/b.rs"],
        ),
        (
            "macro n { () => { crate::a::go() }, ($x:path) => { crate::b::go() } }\n",
            &["1:19 a::go @ src/a.rs", "1:52 b::go @ src/b.rs"],
        ),
    ]);
}

#[test]
fn gives_no_edge_to_the_code_that_a_macro_quotes() {
    assert_user(&[
        (
            "fn f() { quote! { crate::a::go() }; quote::quote! { crate::a::go() }; }\n",
            &[],
        ),
        ("fn f() { quote_spanned! { x => crate::a::go() }; }\n", &[]),
        (
            "fn f() { parse_quote!(crate::a::go()); parse_quote_spanned!(x => crate::a::go()); }\n",
            &[],
        ),
    ]);
}

#[test]
fn keeps_an_import_inside_every_kind_of_item_of_a_macro() {
    for (start, end) in [
        ("fn f() {", "}"),
        ("unsafe fn f() {", "}"),
        ("async fn f() {", "}"),
        ("pub fn f() {", "}"),
        ("#[x] fn f() {", "}"),
        ("/// Doc.\nfn f() {", "}"),
        ("extern \"C\" fn f() {", "}"),
        ("mod x {", "}"),
        ("impl S { fn f() {", "} }"),
        ("trait S { fn f() {", "} }"),
        ("const X: u8 = {", "};"),
        ("static X: u8 = {", "};"),
        ("enum X { A = {", "} }"),
        ("struct X([u8; {", "}]);"),
        ("type X = [u8; {", "}];"),
        ("union X { x: [u8; {", "}] }"),
        ("m! {} fn f() {", "}"),
        ("m!(); fn f() {", "}"),
        ("macro_rules! x {} fn f() {", "}"),
        ("x::m! {} fn f() {", "}"),
        ("::x::m![]; fn f() {", "}"),
        ("x => { fn f() {", "} }"),
    ] {
        let text = format!(
            "wrap! {{ {start} use crate::a as n; fn g() {{ n::run::go(); }} {end} }}\nfn h() {{ n::run::go(); }}\n"
        );
        let targets: Vec<String> = from_user(&text)
            .iter()
            .filter_map(|edge| Some(edge.split_once(' ')?.1.to_owned()))
            .collect();
        assert_eq!(
            targets,
            ["a @ src/a.rs", "a::run::go @ src/a/run.rs"],
            "{text}"
        );
    }
}
