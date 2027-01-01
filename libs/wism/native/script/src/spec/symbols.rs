use super::read;

fn names(text: &str) -> Vec<String> {
    let entries = [("m.ts", ""), ("a.tsx", text)];
    read(&entries)
        .edges
        .iter()
        .map(|edge| {
            let names = edge.names.iter().map(|name| {
                let exported = name.exported.as_ref();
                exported.map_or_else(
                    || name.name.clone(),
                    |exported| format!("{} as {exported}", name.name),
                )
            });
            names.collect::<Vec<_>>().join(", ")
        })
        .collect()
}

fn exports(text: &str) -> String {
    let entries = [("m.ts", ""), ("a.tsx", text)];
    let read = read(&entries);
    let exports = read.exports.iter();
    exports
        .map(|export| format!("{}={}", export.name, export.component))
        .collect::<Vec<_>>()
        .join(" ")
}

fn assert_names(cases: &[(&str, &[&str])]) {
    for (text, expected) in cases {
        assert_eq!(names(text), *expected, "{text}");
    }
}

fn assert_exports(cases: &[(&str, &str)]) {
    for (text, expected) in cases {
        assert_eq!(exports(text), *expected, "{text}");
    }
}

#[test]
fn names_what_an_import_takes_by_its_name_in_the_target() {
    assert_names(&[
        ("import \"./m\";", &[""]),
        ("import {} from \"./m\";", &[""]),
        ("import { a as b } from \"./m\";", &["a"]),
        (
            "import d, { type T, default as e, \"x y\" as f } from \"./m\";",
            &["default, T, x y"],
        ),
        ("import type { A, B as C } from \"./m\";", &["A, B"]),
        ("import d, * as n from \"./m\"; n.a;", &["default, a"]),
    ]);
}

#[test]
fn names_what_a_re_export_hands_on() {
    assert_names(&[
        ("export {} from \"./m\";", &[""]),
        (
            "export { a, b as c, default, d as default } from \"./m\";",
            &["a as a, b as c, default as default, d as default"],
        ),
        ("export type { A } from \"./m\";", &["A as A"]),
        ("export * from \"./m\";", &["* as *"]),
        ("export type * from \"./m\";", &["* as *"]),
        ("export * as n from \"./m\";", &["* as n"]),
    ]);
}

#[test]
fn names_an_import_that_the_file_exports_again() {
    assert_names(&[
        ("import { a } from \"./m\"; export { a };", &["a as a"]),
        (
            "export { b as c, b as d }; import { a as b } from \"./m\";",
            &["a as c, a as d"],
        ),
        (
            "import { a } from \"./m\"; export { a }; a();",
            &["a, a as a"],
        ),
        (
            "import e, { type T } from \"./m\"; export { e, type T };",
            &["default as e, T as T"],
        ),
        ("import { a } from \"./m\"; export default a;", &["a"]),
        (
            "import { a } from \"./m\"; function f(a: 1) { return a; } export { a };",
            &["a as a"],
        ),
    ]);
}

#[test]
fn names_the_members_that_a_namespace_is_read_for() {
    assert_names(&[
        (
            "import * as n from \"./m\"; n.a(); n.b.c; n?.d; n.a; type T = n.E.F; const x = <n.G />; let y: typeof n.h; import i = n.j;",
            &["a, b, d, E, G, h, j"],
        ),
        (
            "import * as n from \"./m\"; n.a; function f(n: 1) { return n; }",
            &["a"],
        ),
        ("import * as n from \"./m\"; n.a; f(n);", &["*"]),
        ("import * as n from \"./m\"; n[\"a\"];", &["*"]),
        ("import * as n from \"./m\"; type T = typeof n;", &["*"]),
        ("import * as n from \"./m\";", &["*"]),
    ]);
}

#[test]
fn names_a_namespace_that_the_file_exports_again() {
    assert_names(&[
        ("import * as n from \"./m\"; export { n };", &["* as n"]),
        (
            "import * as n from \"./m\"; export { n as a, n as default };",
            &["* as a, * as default"],
        ),
        (
            "export { n }; import * as n from \"./m\"; n.a;",
            &["a, * as n"],
        ),
        (
            "import * as n from \"./m\"; export { n }; f(n);",
            &["*, * as n"],
        ),
        ("import * as n from \"./m\"; export default n;", &["*"]),
        (
            "import type * as n from \"./m\"; export type { n };",
            &["* as n"],
        ),
    ]);
}

#[test]
fn names_everything_where_the_whole_module_is_a_value() {
    assert_names(&[
        ("import(\"./m\");", &["*"]),
        ("require(\"./m\");", &["*"]),
        ("import m = require(\"./m\"); m.a;", &["*"]),
        ("type T = typeof import(\"./m\");", &["*"]),
        ("type T = import(\"./m\").A;", &["A"]),
        ("type T = import(\"./m\").A.B<1>;", &["A"]),
    ]);
}

#[test]
fn lists_the_symbols_that_a_file_declares_and_exports() {
    assert_exports(&[
        ("const a = 1; function b() {}", ""),
        ("export {};", ""),
        ("export const a = 1;", "a=0"),
        (
            "const a = 1; export { a as b, a as default };",
            "b=0 default=0",
        ),
        ("export default class A {}", "default=0"),
        ("export default 1;", "default=0"),
        ("const a = 1; export = a;", "export==0"),
        (
            "export const { a, b: [c, ...d], ...e } = f();",
            "a=0 c=0 d=0 e=0",
        ),
        ("export namespace N { export const a = 1; }", "N=0"),
        (
            "export import a = N.b; namespace N { export const b = 1; }",
            "a=0",
        ),
        ("export type A = 1; export const A = 1;", "A=0"),
        (
            "export function f(a: 1): void; export function f(a: 2): void; export function f() {}",
            "f=0",
        ),
        ("declare global { interface A {} } export {};", ""),
    ]);
}

#[test]
fn leaves_out_the_symbols_of_other_files() {
    assert_exports(&[
        ("import { a } from \"./m\"; export { a };", ""),
        ("export { a } from \"./m\";", ""),
        ("export * from \"./m\"; export * as n from \"./m\";", ""),
        ("import a = require(\"./m\"); export { a };", ""),
        ("export import a = require(\"./m\");", ""),
        (
            "import { a } from \"./m\"; export { a }; export const b = a;",
            "b=0",
        ),
    ]);
}

#[test]
fn joins_the_declarations_that_refer_to_each_other() {
    assert_exports(&[
        ("export const a = 1; export const b = 2;", "a=0 b=1"),
        ("export const a = 1, b = 2, c = a;", "a=0 b=1 c=0"),
        (
            "export function f() { return g(); } export const a = 1; export function g() { return 1; }",
            "f=0 a=1 g=0",
        ),
        (
            "const k = 1; export const a = k; export const b = () => k;",
            "a=0 b=0",
        ),
        (
            "export const b = 1; export const a = 1; const k = [a, b];",
            "b=0 a=0",
        ),
        (
            "export interface A { b: B } export type B = 1; export type C = typeof c; export const c = 1;",
            "A=0 B=0 C=1 c=1",
        ),
        (
            "export type A = 1; export const A = 1; export const b = A; export type C = A;",
            "A=0 b=0 C=0",
        ),
        (
            "export class A extends B {} export class B {} export enum E { X = y } export const y = 1;",
            "A=0 B=0 E=1 y=1",
        ),
        (
            "export const a = <B />; export function B() { return null; }",
            "a=0 B=0",
        ),
        (
            "export default () => a; export const a = 1; export const b = 1;",
            "default=0 a=0 b=1",
        ),
        (
            "export default function f() {} export const a = f; export const b = 1;",
            "default=0 a=0 b=1",
        ),
        (
            "export default class A {} export const a = new A(); export const b = 1;",
            "default=0 a=0 b=1",
        ),
        (
            "export default interface A {} export type B = A; export const b = 1;",
            "default=0 B=0 b=1",
        ),
        (
            "export namespace N { export const i = a; } export const a = 1; export const i = 1;",
            "N=0 a=0 i=1",
        ),
    ]);
}

#[test]
fn joins_a_class_with_the_decorators_before_its_export() {
    assert_exports(&[
        (
            "export const a = (b) => b; @a export class B {} export const c = 1;",
            "a=0 B=0 c=1",
        ),
        (
            "export const a = (b) => b; @a export default class B {} export const c = 1;",
            "a=0 default=0 c=1",
        ),
        (
            "export const a = (b) => b; export @a class B {} export const c = 1;",
            "a=0 B=0 c=1",
        ),
    ]);
}

#[test]
fn keeps_apart_what_only_looks_joined() {
    assert_exports(&[
        (
            "import { k } from \"./m\"; export const a = k; export const b = k;",
            "a=0 b=1",
        ),
        (
            "export const a = 1; export function f(a: number) { return a; }",
            "a=0 f=1",
        ),
        ("export function f() {}a; export const a = 1;", "f=0 a=1"),
        (
            "export const a = 1; export const b = { a: 1 }.a;",
            "a=0 b=1",
        ),
        (
            "export const a = {}; export const b = 1; a.b = b;",
            "a=0 b=1",
        ),
        (
            "export const a = 1; export const b = 1; export { a as c, b as d };",
            "a=0 b=1 c=0 d=1",
        ),
    ]);
}
