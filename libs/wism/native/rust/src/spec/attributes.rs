use super::assert_user;

#[test]
fn reads_the_paths_of_an_attribute() {
    assert_user(&[
        (
            "#[derive(crate::a::D, Clone, ::core::fmt::Debug)] struct S;\n",
            &["1:10 a::D @ src/a.rs"],
        ),
        (
            "#[crate::a::attr(crate::b::X, x = crate::b::go, y(crate::a::run::T))] struct S;\n",
            &[
                "1:3 a::attr @ src/a.rs",
                "1:18 b::X @ src/b.rs",
                "1:35 b::go @ src/b.rs",
                "1:51 a::run::T @ src/a/run.rs",
            ],
        ),
        (
            "#[cfg_attr(test, derive(crate::a::D), crate::b::attr(x = \"crate::a::run\"))] struct S;\n",
            &[
                "1:25 a::D @ src/a.rs",
                "1:39 b::attr @ src/b.rs",
                "1:58 a::run @ src/a/run.rs",
            ],
        ),
        (
            "struct S { #[crate::a::attr] x: u8 }\nimpl S { #[crate::b::attr] fn f() {} }\n",
            &["1:14 a::attr @ src/a.rs", "2:12 b::attr @ src/b.rs"],
        ),
        (
            "fn f(#[x(crate::a::go)] y: u8) { #[x(crate::b::go)] wrap!(); }\n",
            &["1:10 a::go @ src/a.rs", "1:38 b::go @ src/b.rs"],
        ),
        ("#![x(crate::a::go)]\n", &["1:6 a::go @ src/a.rs"]),
        (
            "wrap! { #![x(crate::a::go)] }\n",
            &["1:14 a::go @ src/a.rs"],
        ),
        (
            "wrap! { #[x(crate::a::go)] struct S; }\n",
            &["1:13 a::go @ src/a.rs"],
        ),
        ("#[::b::attr] struct S;\nmod b {}\n", &[]),
        (
            "#[crate::doc(\"crate::a::go\")] struct S;\n",
            &["1:3 doc @ src/lib.rs", "1:14 a::go @ src/a.rs"],
        ),
        (
            "#[::b::attr(crate::a::go)] struct S;\nmod b {}\n",
            &["1:13 a::go @ src/a.rs"],
        ),
    ]);
}

#[test]
fn reads_the_attributes_of_a_module_and_of_an_import() {
    assert_user(&[
        (
            "#[crate::a::attr] mod x { #[crate::b::attr] struct S; }\n",
            &["1:3 a::attr @ src/a.rs", "1:29 b::attr @ src/b.rs"],
        ),
        ("#[x(crate::a::go)] mod gone;\n", &["1:5 a::go @ src/a.rs"]),
        (
            "#[x = crate::a::C] #[x(with = \"crate::b::go\")] mod gone;\n",
            &["1:7 a::C @ src/a.rs", "1:31 b::go @ src/b.rs"],
        ),
        (
            "#[crate::a::attr] pub use crate::b::{go, run};\n",
            &[
                "1:3 a::attr @ src/a.rs",
                "1:38 b::go @ src/b.rs",
                "1:42 b::run @ src/b/run.rs",
            ],
        ),
        (
            "#[crate::a::attr] extern crate std as b;\n",
            &["1:3 a::attr @ src/a.rs"],
        ),
        (
            "#[x::attr] mod y { mod x {} }\nmod x {}\n",
            &["1:3 user::x::attr @ src/user.rs"],
        ),
        (
            "wrap! { #![x(crate::a::go)] mod x {} }\n",
            &["1:14 a::go @ src/a.rs"],
        ),
        (
            "mod y { #![x(crate::a::go)] #![crate::b::attr] }\n",
            &["1:14 a::go @ src/a.rs", "1:32 b::attr @ src/b.rs"],
        ),
    ]);
}

#[test]
fn reads_the_value_of_an_attribute() {
    assert_user(&[
        ("#[x = crate::a::C] struct S;\n", &["1:7 a::C @ src/a.rs"]),
        (
            "#[crate::a::x = \"y\"] struct S;\n",
            &["1:3 a::x @ src/a.rs"],
        ),
        (
            "#[::b::x = crate::a::C] struct S;\nmod b {}\n",
            &["1:12 a::C @ src/a.rs"],
        ),
        (
            "#[a::b::x = crate::a::C] struct S;\n",
            &["1:13 a::C @ src/a.rs"],
        ),
        (
            "#[doc = crate::a::m!(\"x\")] struct S;\n",
            &["1:9 a::m @ src/a.rs"],
        ),
        ("#![x = crate::a::C]\n", &["1:8 a::C @ src/a.rs"]),
    ]);
}

#[test]
fn reads_a_text_that_is_one_path_in_an_attribute() {
    assert_user(&[
        (
            "#[serde(with = \"crate::a::run\", default = \"crate::a::go\")] struct S;\n",
            &["1:16 a::run @ src/a/run.rs", "1:43 a::go @ src/a.rs"],
        ),
        (
            "#[x(a = \"::b::go\", b = \"self::b::go\", c = \"b::go\")] struct S;\nmod b {}\n",
            &[
                "1:24 user::b::go @ src/user.rs",
                "1:43 user::b::go @ src/user.rs",
            ],
        ),
        (
            "#[x(a = r\"crate::a::go\", b = r#\"crate::b::go\"#, c = b\"crate::a::go\", \"crate::b::T\")] struct S;\n",
            &[
                "1:9 a::go @ src/a.rs",
                "1:30 b::go @ src/b.rs",
                "1:70 b::T @ src/b.rs",
            ],
        ),
        (
            "#[x(a = {\"crate::a::go\"}, b = [\"crate::b::go\"], c = m!(\"crate::a::T\"))] struct S;\n",
            &[
                "1:10 a::go @ src/a.rs",
                "1:32 b::go @ src/b.rs",
                "1:56 a::T @ src/a.rs",
            ],
        ),
        (
            "#[x(a = \"crate::a::G<crate::b::T>\", b = \"crate::a::G::<u8>::new\")] struct S;\n",
            &["1:9 a::G @ src/a.rs", "1:41 a::G::new @ src/a.rs"],
        ),
        (
            "#[x(a = \"crate::a::G<fn() -> u8>::x\", b = \"crate::a::G<(u8, [u8; 1])>\")] struct S;\n",
            &["1:9 a::G::x @ src/a.rs", "1:43 a::G @ src/a.rs"],
        ),
        (
            "#[x(a = \"crate::a::G<Vec<u8>, G<u8>>::x\", b = \"Self::b::go\", c = \"super::a::go\")] struct S;\n",
            &["1:9 a::G::x @ src/a.rs", "1:66 a::go @ src/a.rs"],
        ),
    ]);
}

#[test]
fn reads_no_path_in_a_text_that_says_more() {
    assert_user(&[
        (
            "#[x(a = \"crate\", b = \"crate::a::\", c = \"::\", d = \"crate::a::go()\", e = \"crate::{a::go, b}\")] struct S;\n",
            &[],
        ),
        (
            "#[x(a = \"not::a path\", b = \"crate::a::T + Send\", c = \"&crate::a::T\", d = \"std::mem::x\")] struct S;\n",
            &[],
        ),
        (
            "#[x(a = \"crate::a::G<u8\", b = \"crate::a::go.\", c = \"crate::a::go `\")] struct S;\n",
            &[],
        ),
        (
            "#[x(a = \"crate::a::G<0x>\", b = \"b<u8, std::x>\", c = \"<crate::a::T>::x::y\")] struct S;\nmod b {}\n",
            &[],
        ),
    ]);
}

#[test]
fn reads_no_path_in_a_documentation() {
    assert_user(&[
        ("/// [`crate::a::go`]\nfn f() {}\n", &[]),
        ("#[doc = \"crate::a::go\"] fn f() {}\n", &[]),
        (
            "#[doc(alias = \"crate::a::go\", crate::b::go)] struct S;\n",
            &[],
        ),
    ]);
}
