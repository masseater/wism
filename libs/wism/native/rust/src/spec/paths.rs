use super::assert_user;

#[test]
fn reads_a_path_wherever_the_code_names_an_item() {
    assert_user(&[
        (
            "fn f(x: &dyn crate::a::It<Item = crate::b::T>) {}\n",
            &["1:14 a::It @ src/a.rs", "1:34 b::T @ src/b.rs"],
        ),
        (
            "fn f() { crate::a::of::<crate::b::T>(); }\n",
            &["1:10 a::of @ src/a.rs", "1:25 b::T @ src/b.rs"],
        ),
        (
            "struct S { x: crate::a::T }\nimpl crate::a::Tr for S { type Out = crate::b::T; }\n",
            &[
                "1:15 a::T @ src/a.rs",
                "2:6 a::Tr @ src/a.rs",
                "2:38 b::T @ src/b.rs",
            ],
        ),
        (
            "extern \"C\" { fn g(x: *const crate::a::T); }\n",
            &["1:29 a::T @ src/a.rs"],
        ),
        (
            "fn f(k: crate::a::K) { match k { crate::a::K::A => crate::b::go() } }\n",
            &[
                "1:9 a::K @ src/a.rs",
                "1:34 a::K::A @ src/a.rs",
                "1:52 b::go @ src/b.rs",
            ],
        ),
        (
            "fn f() { crate::a::G::<u8>::new(); let _: crate::a::G<crate::b::G<u8>>; }\n",
            &[
                "1:10 a::G::new @ src/a.rs",
                "1:43 a::G @ src/a.rs",
                "1:55 b::G @ src/b.rs",
            ],
        ),
        (
            "fn f() { let _ = || crate::a::G { x: crate::b::go() }; }\n",
            &["1:21 a::G @ src/a.rs", "1:38 b::go @ src/b.rs"],
        ),
        (
            "#!/usr/bin/env cargo\nuse crate::a::go;\n",
            &["2:5 a::go @ src/a.rs"],
        ),
        (
            "unsafe extern \"C\" { safe fn g(x: crate::a::T); pub safe static X: crate::b::T; }\n",
            &["1:34 a::T @ src/a.rs", "1:67 b::T @ src/b.rs"],
        ),
        (
            "fn f() { let _ = try { crate::a::go()? }; }\n",
            &["1:24 a::go @ src/a.rs"],
        ),
    ]);
}

#[test]
fn leads_a_qualified_path_through_its_type_and_its_trait() {
    assert_user(&[
        (
            "type X = <crate::a::T as crate::b::Tr>::Out;\n",
            &["1:11 a::T @ src/a.rs", "1:26 b::Tr::Out @ src/b.rs"],
        ),
        (
            "fn f() { <crate::a::T>::new(); }\n",
            &["1:11 a::T @ src/a.rs"],
        ),
        (
            "fn f() { <crate::a::T as Clone>::clone(); }\n",
            &["1:11 a::T @ src/a.rs"],
        ),
        (
            "fn f() { <crate::a::T>::x::y(); }\nmod x {}\n",
            &["1:11 a::T @ src/a.rs"],
        ),
        (
            "fn f() { <u8 as super::b::Tr>::C; <[u8]>::x::y(); }\nmod x {}\n",
            &["1:17 b::Tr::C @ src/b.rs"],
        ),
    ]);
}

#[test]
fn counts_the_tokens_of_a_nested_tuple_field() {
    assert_user(&[
        (
            "fn f() { t.0.1; crate::a::go(); }\n",
            &["1:17 a::go @ src/a.rs"],
        ),
        (
            "fn f() { t.0. 1; crate::a::go(); }\n",
            &["1:18 a::go @ src/a.rs"],
        ),
        (
            "fn f() { { t.0.1.g() } crate::a::go(); }\n",
            &["1:24 a::go @ src/a.rs"],
        ),
        (
            "#[note = t.0.1]\nmod x { use crate::a::go; }\n",
            &["2:13 a::go @ src/a.rs"],
        ),
        (
            "#[note = t.0. b]\nmod x { use crate::a::go; }\n",
            &["2:13 a::go @ src/a.rs"],
        ),
        (
            "mod x { #![note = t.0.1] use crate::a::go; }\n",
            &["1:30 a::go @ src/a.rs"],
        ),
        (
            "mod x { #![note = t.0. b] use crate::a::go; }\n",
            &["1:31 a::go @ src/a.rs"],
        ),
        (
            "use crate::b as a;\nfn f() { use crate::a; t.0.1; }\nfn g() { a::run::go(); }\n",
            &[
                "1:5 b @ src/b.rs",
                "2:14 a @ src/a.rs",
                "3:10 b::run::go @ src/b/run.rs",
            ],
        ),
        (
            "use crate::b as a;\nfn f() { use crate::a; t.0. 1; }\nfn g() { a::run::go(); }\n",
            &[
                "1:5 b @ src/b.rs",
                "2:14 a @ src/a.rs",
                "3:10 b::run::go @ src/b/run.rs",
            ],
        ),
    ]);
}

#[test]
fn gives_no_edge_to_the_reach_of_a_visibility() {
    assert_user(&[
        (
            "pub(in crate::user) mod x { pub(in crate::user) struct S(pub(in crate::user) u8); }\n",
            &[],
        ),
        (
            "pub(in crate::user) use crate::a::go;\n",
            &["1:25 a::go @ src/a.rs"],
        ),
    ]);
}

#[test]
fn leads_a_path_that_starts_with_colons_out_of_the_crate() {
    assert_user(&[
        (
            "mod b { pub fn go() {} }\nfn f() { ::b::go(); b::go(); }\n",
            &["2:21 user::b::go @ src/user.rs"],
        ),
        ("mod b { pub fn go() {} }\nuse ::b::go;\n", &[]),
        (
            "mod b { pub fn go() {} }\nuse {::b::go, b::go as x};\n",
            &["2:15 user::b::go @ src/user.rs"],
        ),
        (
            "extern crate std as b;\nuse b::mem;\nfn f() { b::mem::drop(1); }\n",
            &[],
        ),
        (
            "mod x { extern crate alloc; fn f() { alloc::vec::Vec::<u8>::new(); } }\n",
            &[],
        ),
        (
            "#[allow(unused)] pub extern crate alloc as b;\nfn f() { b::vec::Vec::<u8>::new(); }\n",
            &[],
        ),
    ]);
}

#[test]
fn climbs_from_an_inline_module_with_self_and_super() {
    assert_user(&[
        (
            "mod x { fn f() { super::super::a::go(); self::g(); } }\n",
            &["1:18 a::go @ src/a.rs", "1:41 user::x::g @ src/user.rs"],
        ),
        (
            "mod x { fn f() { { use super::super::b as n; n::run::go(); } } }\n",
            &["1:24 b @ src/b.rs", "1:46 b::run::go @ src/b/run.rs"],
        ),
        (
            "fn f() { self::x(); super::a::go(); }\n",
            &["1:10 user::x @ src/user.rs", "1:21 a::go @ src/a.rs"],
        ),
        ("use super::super::gone;\n", &[]),
    ]);
}

#[test]
fn finds_a_name_in_every_scope_up_to_the_module() {
    assert_user(&[
        (
            "use crate::a as n;\nfn f() { use crate::b; n::run::go(); }\n",
            &[
                "1:5 a @ src/a.rs",
                "2:14 b @ src/b.rs",
                "2:24 a::run::go @ src/a/run.rs",
            ],
        ),
        (
            "use crate::a as n;\nmod x { fn f() { use crate::b; n::run::go(); } }\n",
            &["1:5 a @ src/a.rs", "2:22 b @ src/b.rs"],
        ),
        (
            "fn f() { use crate::a; { use crate::b as a; a::run::go(); } a::run::go(); }\n",
            &[
                "1:14 a @ src/a.rs",
                "1:30 b @ src/b.rs",
                "1:45 b::run::go @ src/b/run.rs",
                "1:61 a::run::go @ src/a/run.rs",
            ],
        ),
        (
            "fn f() { mod a { pub fn go() {} } a::go(); }\nfn g() { use crate::a; a::run::go(); }\n",
            &[
                "1:35 user::a::go @ src/user.rs",
                "2:14 a @ src/a.rs",
                "2:24 a::run::go @ src/a/run.rs",
            ],
        ),
        (
            "mod x { pub fn g() {} use super::*; fn f() { n::run::go(); } }\nuse crate::a as n;\n",
            &[
                "1:27 user @ src/user.rs",
                "1:46 a::run::go @ src/a/run.rs",
                "2:5 a @ src/a.rs",
            ],
        ),
    ]);
}

#[test]
fn takes_a_name_only_from_an_item_that_the_scope_holds() {
    assert_user(&[
        (
            "use crate::a::run;\ntrait Q { type run; }\nfn f() { self::run::go(); }\n",
            &[
                "1:5 a::run @ src/a/run.rs",
                "3:10 a::run::go @ src/a/run.rs",
            ],
        ),
        (
            "use crate::a::run;\ntrait Q { fn run(); }\nfn f() { self::run::go(); }\n",
            &[
                "1:5 a::run @ src/a/run.rs",
                "3:10 a::run::go @ src/a/run.rs",
            ],
        ),
        (
            "use crate::a::run;\nenum Q { run }\nfn f() { self::run::go(); }\n",
            &[
                "1:5 a::run @ src/a/run.rs",
                "3:10 a::run::go @ src/a/run.rs",
            ],
        ),
    ]);
}

#[test]
fn hides_the_name_of_a_glob_behind_an_item_of_the_same_kind() {
    assert_user(&[
        (
            "use crate::a::*;\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs", "2:10 a::run::go @ src/a/run.rs"],
        ),
        (
            "use crate::a::*;\nstruct run;\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs"],
        ),
        (
            "use crate::a::*;\nenum run {}\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs"],
        ),
        (
            "use crate::a::*;\ntrait run {}\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs"],
        ),
        (
            "use crate::a::*;\nunion run { x: u8 }\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs"],
        ),
        (
            "use crate::a::*;\ntype run = u8;\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs"],
        ),
        (
            "use crate::a::*;\nuse crate::b::K as run;\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs", "2:5 b::K @ src/b.rs"],
        ),
        (
            "use crate::a::*;\nextern crate std as run;\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs"],
        ),
        (
            "use crate::a::*;\nconst run: u8 = 1;\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs", "3:10 a::run::go @ src/a/run.rs"],
        ),
        (
            "use crate::a::*;\nfn run() {}\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs", "3:10 a::run::go @ src/a/run.rs"],
        ),
        (
            "use crate::a::*;\nstatic run: u8 = 1;\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs", "3:10 a::run::go @ src/a/run.rs"],
        ),
    ]);
}

#[test]
fn keeps_the_module_of_a_glob_beside_an_import_of_a_value() {
    for value in ["fn go() {}", "const go: u8 = 1;", "static go: u8 = 1;"] {
        assert_user(&[(
            &format!(
                "mod x {{ pub {value} }}\nuse x::go as run;\nuse crate::a::*;\nfn f() {{ run::go(); }}\n"
            ),
            &[
                "2:5 user::x::go @ src/user.rs",
                "3:5 a @ src/a.rs",
                "4:10 a::run::go @ src/a/run.rs",
            ],
        )]);
    }
}

#[test]
fn leaves_the_private_items_of_a_module_out_of_its_glob() {
    for item in ["fn T() {}", "struct T;", "pub(self) const T: u8 = 1;"] {
        assert_user(&[(
            &format!(
                "mod x {{ {item} }}\nmod y {{ pub struct T; }}\nuse x::*;\nuse y::*;\nmod z {{ use super::T; }}\n"
            ),
            &[
                "3:5 user::x @ src/user.rs",
                "4:5 user::y @ src/user.rs",
                "5:13 user::y::T @ src/user.rs",
            ],
        )]);
    }
}

#[test]
fn passes_a_glob_only_the_names_that_it_may_see() {
    assert_user(&[
        (
            "mod x { mod run { pub fn go() {} } }\nuse x::*;\nuse crate::a::*;\nfn f() { run::go(); }\n",
            &[
                "2:5 user::x @ src/user.rs",
                "3:5 a @ src/a.rs",
                "4:10 a::run::go @ src/a/run.rs",
            ],
        ),
        (
            "mod x { pub use crate::a::*; }\nuse x::*;\nfn f() { run::go(); x::run::go(); x::K::A; x::gone(); }\n",
            &[
                "1:17 a @ src/a.rs *",
                "2:5 user::x @ src/user.rs",
                "3:10 a::run::go @ src/a/run.rs",
                "3:21 a::run::go @ src/a/run.rs",
                "3:35 a::K::A @ src/a.rs",
                "3:44 user::x::gone @ src/user.rs",
            ],
        ),
        (
            "mod x { pub use super::y::*; pub use crate::a::*; }\nmod y { pub use super::x::*; }\nuse y::run as q;\nfn f() { q::go(); }\n",
            &[
                "1:17 user::y @ src/user.rs *",
                "1:38 a @ src/a.rs *",
                "2:17 user::x @ src/user.rs *",
                "3:5 a::run @ src/a/run.rs",
            ],
        ),
        (
            "fn f() { use crate::a::*; run::go(); }\nfn g() { use crate::b::*; run::go(); }\n",
            &[
                "1:14 a @ src/a.rs",
                "1:27 a::run::go @ src/a/run.rs",
                "2:14 b @ src/b.rs",
                "2:27 b::run::go @ src/b/run.rs",
            ],
        ),
        (
            "use x::*;\nuse crate::a::*;\nmod x { mod run {} fn f() { super::run::go(); } }\n",
            &[
                "1:5 user::x @ src/user.rs",
                "2:5 a @ src/a.rs",
                "3:29 a::run::go @ src/a/run.rs",
            ],
        ),
    ]);
}

#[test]
fn follows_an_import_of_an_import() {
    assert_user(&[
        (
            "use crate as root;\nuse root::a::go;\nuse self::root::b::run as r;\nfn f() { r::go(); }\n",
            &[
                "1:5  @ src/lib.rs",
                "2:5 a::go @ src/a.rs",
                "3:5 b::run @ src/b/run.rs",
            ],
        ),
        (
            "use self::x::y;\nmod x { pub use crate::a as y; }\nfn f() { y::run::go(); }\n",
            &[
                "1:5 a @ src/a.rs",
                "2:17 a @ src/a.rs",
                "3:10 a::run::go @ src/a/run.rs",
            ],
        ),
        (
            "mod x { pub use crate::a::run; }\nfn f() { x::run::go(); x::run::K::A; }\n",
            &[
                "1:17 a::run @ src/a/run.rs",
                "2:10 a::run::go @ src/a/run.rs",
                "2:24 a::run::K::A @ src/a/run.rs",
            ],
        ),
        (
            "use std::collections::HashMap;\nfn f() { HashMap::<u8, u8>::new(); self::HashMap::<u8, u8>::new(); }\n",
            &["2:36 user::HashMap::new @ src/user.rs"],
        ),
        (
            "mod x { pub use crate::a::K; }\nfn f() { x::K::A; x::K; }\n",
            &[
                "1:17 a::K @ src/a.rs",
                "2:10 a::K::A @ src/a.rs",
                "2:19 a::K @ src/a.rs",
            ],
        ),
    ]);
}

#[test]
fn reads_every_form_of_a_use() {
    assert_user(&[
        (
            "use {crate::a::go, super::b::{self, run::{go as x, T as _}, run::*,},};\n",
            &[
                "1:6 a::go @ src/a.rs",
                "1:31 b @ src/b.rs",
                "1:43 b::run::go @ src/b/run.rs",
                "1:52 b::run::T @ src/b/run.rs",
                "1:61 b::run @ src/b/run.rs",
            ],
        ),
        (
            "use crate::{}; use crate::a::{}; use crate::b::{{go}};\n",
            &["1:50 b::go @ src/b.rs"],
        ),
        (
            "use crate::{a::{self as n}, b::K as _};\nfn f() { n::run::go(); }\n",
            &[
                "1:17 a @ src/a.rs",
                "1:29 b::K @ src/b.rs",
                "2:10 a::run::go @ src/a/run.rs",
            ],
        ),
        ("pub use crate::a;\n", &["1:9 a @ src/a.rs"]),
        ("pub use crate::a::{*};\n", &["1:20 a @ src/a.rs *"]),
        (
            "use crate::a::go; use crate::a::go;\n",
            &["1:5 a::go @ src/a.rs", "1:23 a::go @ src/a.rs"],
        ),
        (
            "use crate::a::{self};\nfn f() { a::run::go(); }\n",
            &["1:16 a @ src/a.rs", "2:10 a::run::go @ src/a/run.rs"],
        ),
        (
            "use self as me;\nuse {super as up};\nmod x {}\nfn f() { me::x::go(); up::a::go(); }\n",
            &[
                "1:5 user @ src/user.rs",
                "2:6  @ src/lib.rs",
                "4:10 user::x::go @ src/user.rs",
                "4:23 a::go @ src/a.rs",
            ],
        ),
    ]);
}

#[test]
fn marks_a_glob_that_exports_its_names_again() {
    assert_user(&[
        ("/// Doc.\npub use crate::a::*;\n", &["2:9 a @ src/a.rs *"]),
        (
            "/** Doc */ #[allow(unused)] /// More.\npub(crate) use crate::a::*;\n",
            &["2:16 a @ src/a.rs *"],
        ),
        (
            "#[allow(unused)] pub(in crate::user) use crate::a::*;\n",
            &["1:42 a @ src/a.rs *"],
        ),
        (
            "#[allow(unused)] use crate::a::*;\n",
            &["1:22 a @ src/a.rs"],
        ),
        ("mod x { pub use crate::a::*; }\n", &["1:17 a @ src/a.rs *"]),
    ]);
}

#[test]
fn matches_a_raw_identifier_with_its_plain_spelling() {
    assert_user(&[
        (
            "use crate::a::run as r#type;\nfn f() { self::r#type::go(); crate::a::r#run::go(); }\n",
            &[
                "1:5 a::run @ src/a/run.rs",
                "2:10 a::run::go @ src/a/run.rs",
                "2:30 a::run::go @ src/a/run.rs",
            ],
        ),
        (
            "mod r#fn { pub mod x {} }\nuse r#fn::x;\nfn f() { self::r#fn::x::go(); }\n",
            &[
                "2:5 user::fn::x @ src/user.rs",
                "3:10 user::fn::x::go @ src/user.rs",
            ],
        ),
        (
            "use crate::a::*;\nstruct r#run;\nfn f() { run::go(); }\n",
            &["1:5 a @ src/a.rs"],
        ),
    ]);
}
