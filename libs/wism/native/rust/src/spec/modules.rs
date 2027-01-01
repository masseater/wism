use wism_fixture::{names, sources};

use super::{edges, modules};

#[test]
fn opens_the_file_that_a_path_attribute_names_from_the_folder_of_its_own() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "/// Doc.\n#[allow(unused)]\n/** More. */\n#[path = \"x/a.rs\"]\n/// Last.\nmod a;\n#[path = r\"x/b.rs\"]\npub mod b;\n#[path = r#\"x/c.rs\"#] pub(crate) mod c;\n#[path = \"x/\\u{64}.rs\"] mod d;\n#[path = \"./x/../x/e.rs\"] mod e;\n#[path = \"../other/f.rs\"] mod f;\n"
            ),
            ("src/x/a.rs", "#[path = \"b2.rs\"] mod b; mod c;\n"),
            ("src/x/b2.rs", ""),
            ("src/x/c.rs", ""),
            ("src/x/b.rs", ""),
            ("src/x/d.rs", ""),
            ("src/x/e.rs", ""),
            ("other/f.rs", "mod g;\n"),
            ("other/g.rs", ""),
        ]),
        [
            "src/lib.rs ",
            "src/x/a.rs a",
            "src/x/b2.rs a::b",
            "src/x/c.rs a::c",
            "src/x/c.rs c",
            "src/x/b.rs b",
            "src/x/d.rs d",
            "src/x/e.rs e",
            "other/f.rs f",
            "other/g.rs f::g",
        ]
    );
}

#[test]
fn takes_only_a_path_attribute_of_the_module_itself() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "#[allow(unused, path = \"x.rs\")] mod a;\n#[doc(hidden)] #[doc = \"x.rs\"] mod b;\n#[cfg_attr(any(), x(path = \"x.rs\"))] mod c;\n#[path = \"y.rs\"] use std::mem; mod d;\n"
            ),
            ("src/a.rs", ""),
            ("src/b.rs", ""),
            ("src/c.rs", ""),
            ("src/d.rs", ""),
            ("src/x.rs", ""),
            ("src/y.rs", ""),
        ]),
        [
            "src/lib.rs ",
            "src/a.rs a",
            "src/b.rs b",
            "src/c.rs c",
            "src/d.rs d",
            "src/x.rs x",
            "src/y.rs y",
        ]
    );
}

#[test]
fn looks_for_the_files_of_an_inline_module_below_its_folder() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "#[path = \"odd\"] mod a { mod b; #[path = \"c2.rs\"] mod c; mod d { mod e; } }\nmod f { #![allow(unused)] /*! Doc. */ #![path = \"inner\"] mod g; }\nmod h { #[path = \"up.rs\"] mod i; #[path = \"deep\"] mod j { mod k; #[path = \"l2.rs\"] mod l; } }\nmod m;\nmod s { #[macro_use] #[path = \"t2.rs\"] mod t; mod v; }\n"
            ),
            ("src/odd/b.rs", "mod b2;\n"),
            ("src/odd/b/b2.rs", ""),
            ("src/odd/c2.rs", "mod c3;\n"),
            ("src/odd/c3.rs", ""),
            ("src/odd/d/e.rs", ""),
            ("src/inner/g.rs", ""),
            ("src/h/up.rs", ""),
            ("src/h/deep/k.rs", ""),
            ("src/h/deep/l2.rs", ""),
            ("src/s/t2.rs", ""),
            ("src/s/v.rs", ""),
            (
                "src/m.rs",
                "mod n { mod o; #[path = \"p2.rs\"] mod p; } #[path = \"q2\"] mod q { mod r; }\n"
            ),
            ("src/m/n/o.rs", ""),
            ("src/m/n/p2.rs", ""),
            ("src/q2/r.rs", ""),
        ]),
        [
            "src/lib.rs ",
            "src/odd/b.rs a::b",
            "src/odd/b/b2.rs a::b::b2",
            "src/odd/c2.rs a::c",
            "src/odd/c3.rs a::c::c3",
            "src/odd/d/e.rs a::d::e",
            "src/inner/g.rs f::g",
            "src/h/up.rs h::i",
            "src/h/deep/k.rs h::j::k",
            "src/h/deep/l2.rs h::j::l",
            "src/s/t2.rs s::t",
            "src/s/v.rs s::v",
            "src/m.rs m",
            "src/m/n/o.rs m::n::o",
            "src/m/n/p2.rs m::n::p",
            "src/q2/r.rs m::q::r",
        ]
    );
}

#[test]
fn opens_the_modules_that_a_block_and_a_macro_declare() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "fn f() { #[path = \"x.rs\"] mod a; }\nmod y { fn g() { { #[path = \"z.rs\"] mod b; } } }\nwrap! { mod c; mod d { pub mod e; } #[path = \"f2.rs\"] pub(crate) mod f; }\nmod r#fn { pub(crate) mod r#match; }\n"
            ),
            ("src/x.rs", ""),
            ("src/y/z.rs", ""),
            ("src/c.rs", ""),
            ("src/d/e.rs", ""),
            ("src/f2.rs", ""),
            ("src/fn/match.rs", ""),
        ]),
        [
            "src/lib.rs ",
            "src/x.rs a",
            "src/y/z.rs y::b",
            "src/c.rs c",
            "src/d/e.rs d::e",
            "src/f2.rs f",
            "src/fn/match.rs fn::match",
        ]
    );
}

#[test]
fn opens_every_file_that_a_condition_may_choose() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "#[cfg_attr(unix, allow(unused), path = \"a1.rs\", doc(hidden))] #[cfg_attr(not(unix), path = \"a2.rs\")] mod a;\n#[cfg_attr(any(unix, windows), path = \"b1.rs\",)] pub mod b;\n#[cfg_attr(unix, path = \"c1.rs\")] #[path = \"c2.rs\"] mod c;\n"
            ),
            ("src/a1.rs", ""),
            ("src/a2.rs", ""),
            ("src/a.rs", ""),
            ("src/b1.rs", ""),
            ("src/c1.rs", ""),
            ("src/c2.rs", ""),
            ("src/c.rs", "use super::gone::x; use crate::c::y;\n"),
        ]),
        [
            "src/lib.rs ",
            "src/a1.rs a",
            "src/a2.rs a",
            "src/a.rs a",
            "src/b1.rs b",
            "src/c1.rs c",
            "src/c2.rs c",
            "src/c.rs c",
        ]
    );
}

#[test]
fn looks_below_every_folder_that_a_condition_may_give_an_inline_module() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "#[cfg_attr(unix, path = \"odd\")] mod a { mod b; #[path = \"c2.rs\"] mod c; mod d { mod e; } }\n#[cfg_attr(unix, cfg_attr(test, path = \"f2.rs\"))] mod f;\nmod g { #![cfg_attr(unix, path = \"g1\")] #![path = \"g2\"] mod h; }\n"
            ),
            ("src/a/b.rs", ""),
            ("src/a/d/e.rs", ""),
            ("src/f.rs", ""),
            ("src/f2.rs", ""),
            ("src/g1/h.rs", ""),
            ("src/g2/h.rs", ""),
            ("src/odd/b.rs", ""),
            ("src/odd/c2.rs", ""),
            ("src/odd/d/e.rs", ""),
        ]),
        [
            "src/lib.rs ",
            "src/a/b.rs a::b",
            "src/a/d/e.rs a::d::e",
            "src/f.rs f",
            "src/f2.rs f",
            "src/g1/h.rs g::h",
            "src/g2/h.rs g::h",
            "src/odd/b.rs a::b",
            "src/odd/c2.rs a::c",
            "src/odd/d/e.rs a::d::e",
        ]
    );
}

#[test]
fn looks_for_the_files_of_an_inline_module_where_its_path_climbs_to() {
    assert_eq!(
        modules(&[
            ("Cargo.toml", ""),
            (
                "src/lib.rs",
                "#[path = \"../other\"] mod a { mod b; }\n#[path = \".\"] mod c { mod d; #[path = \"./e2.rs\"] mod e; }\n#[path = \"../../outside\"] mod f { mod b; }\n"
            ),
            ("other/b.rs", ""),
            ("src/d.rs", ""),
            ("src/e2.rs", ""),
        ]),
        [
            "src/lib.rs ",
            "other/b.rs a::b",
            "src/d.rs c::d",
            "src/e2.rs c::e",
        ]
    );
}

#[test]
fn keeps_the_names_of_a_module_from_the_files_that_may_not_see_them() {
    let entries = |user| {
        [
            ("Cargo.toml", ""),
            ("src/lib.rs", "mod a;\nmod b;\nmod user;\n"),
            (
                "src/a.rs",
                "pub use crate::b::run;\nuse crate::b::other;\npub use crate::b::*;\nmod near;\n",
            ),
            ("src/a/near.rs", "fn f() { super::other::go(); }\n"),
            (
                "src/b.rs",
                "pub mod run;\npub mod other;\npub mod third;\npub struct S;\n",
            ),
            ("src/b/run.rs", ""),
            ("src/b/other.rs", ""),
            ("src/b/third.rs", ""),
            ("src/user.rs", user),
        ]
    };
    let kept = edges(&entries(
        "fn f() { crate::a::run::go(); crate::a::third::go(); crate::a::S; }\nuse crate::a::*;\nfn g() { third::go(); S::go(); }\n",
    ));
    assert_eq!(
        kept,
        [
            "src/a.rs:1:9 b::run @ src/b/run.rs",
            "src/a.rs:2:5 b::other @ src/b/other.rs",
            "src/a.rs:3:9 b @ src/b.rs *",
            "src/a/near.rs:1:10 b::other::go @ src/b/other.rs",
            "src/user.rs:1:10 a::run::go @ src/a.rs",
            "src/user.rs:1:31 a::third::go @ src/a.rs",
            "src/user.rs:1:54 a::S @ src/a.rs",
            "src/user.rs:2:5 a @ src/a.rs",
        ]
    );
}

#[test]
fn lists_the_files_that_only_a_test_build_reads() {
    let entries = [
        ("Cargo.toml", ""),
        ("src/lib.rs", "#[macro_use]\nmod macros;\nmod run;\n"),
        ("src/macros.rs", "macro_rules! twice { () => {} }\n"),
        ("src/run.rs", "#[cfg(test)]\nmod tests;\nmod marked;\n"),
        ("src/run/marked.rs", "#![cfg(test)]\nmod inner;\n"),
        ("src/run/marked/inner.rs", ""),
        ("src/run/tests.rs", "mod ends;\n"),
        ("src/run/tests/ends.rs", "#[test]\nfn ends() {}\n"),
        ("src/shared.rs", ""),
        ("src/main.rs", "mod shared;\n"),
        (
            "src/bin/twin.rs",
            "#[cfg(test)]\n#[path = \"../shared.rs\"]\nmod shared;\n",
        ),
    ];
    let files = names(&entries);
    let tests = crate::read(&sources(&entries)).tests.into_iter();
    let tests: Vec<&str> = tests.map(|file| files[file.index()].as_str()).collect();
    assert_eq!(
        tests,
        [
            "src/run/marked.rs",
            "src/run/marked/inner.rs",
            "src/run/tests.rs",
            "src/run/tests/ends.rs"
        ]
    );
}
