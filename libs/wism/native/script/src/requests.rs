use memchr::memmem;
use oxc_allocator::Allocator;
use oxc_ast::ast::{
    Argument, CallExpression, Expression, ImportExpression, Program, StringLiteral,
    TSExternalModuleReference, TSImportType, TemplateLiteral,
};
use oxc_ast_visit::{Visit, walk};
use oxc_parser::{ParseOptions, Parser};
use oxc_span::{SourceType, Span};
use oxc_syntax::module_record::{ExportImportName, ModuleRecord};
use wism_graph::{Problem, Source};

const COMMON_JS: [&str; 2] = [".cts", ".cjs"];
const IMPORT: &str = "import";
const REQUIRE: &str = "require";
const ESCAPE: &str = r"\u";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Form {
    Import,
    Require,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Request {
    pub specifier: String,
    pub offset: usize,
    pub wildcard: bool,
    pub form: Form,
}

struct Named<'a> {
    specifier: &'a str,
    span: Span,
}

fn literal<'a>(text: &StringLiteral<'a>) -> Option<Named<'a>> {
    Some(Named {
        specifier: text.value.as_str()?,
        span: text.span,
    })
}

fn plain_template<'a>(text: &TemplateLiteral<'a>) -> Option<Named<'a>> {
    let [only] = text.quasis.as_slice() else {
        return None;
    };
    Some(Named {
        specifier: only.value.cooked?.as_str()?,
        span: text.span,
    })
}

struct Expressions {
    found: Vec<Request>,
    types: Form,
}

impl Expressions {
    fn add(&mut self, named: Option<Named<'_>>, form: Form) {
        self.found.extend(named.map(|named| Request {
            specifier: named.specifier.to_owned(),
            offset: named.span.start as usize,
            wildcard: false,
            form,
        }));
    }
}

impl<'a> Visit<'a> for Expressions {
    fn visit_import_expression(&mut self, import: &ImportExpression<'a>) {
        let named = match &import.source {
            Expression::StringLiteral(text) => literal(text),
            Expression::TemplateLiteral(text) => plain_template(text),
            _ => None,
        };
        self.add(named, Form::Import);
        walk::walk_import_expression(self, import);
    }

    fn visit_ts_import_type(&mut self, import: &TSImportType<'a>) {
        self.add(literal(&import.source), self.types);
        walk::walk_ts_import_type(self, import);
    }

    fn visit_ts_external_module_reference(&mut self, module: &TSExternalModuleReference<'a>) {
        self.add(literal(&module.expression), Form::Require);
    }

    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        if call.callee.is_specific_id(REQUIRE) {
            let named = match call.arguments.first() {
                Some(Argument::StringLiteral(text)) => literal(text),
                Some(Argument::TemplateLiteral(text)) => plain_template(text),
                _ => None,
            };
            self.add(named, Form::Require);
        }
        walk::walk_call_expression(self, call);
    }
}

fn form_of(path: &str) -> Form {
    if COMMON_JS.iter().any(|end| path.ends_with(end)) {
        Form::Require
    } else {
        Form::Import
    }
}

fn statements(record: &ModuleRecord<'_>, form: Form) -> Vec<Request> {
    let mut found: Vec<Request> = record
        .requested_modules
        .iter()
        .flat_map(|(specifier, requested)| {
            requested.iter().map(|request| Request {
                specifier: specifier.to_string(),
                offset: request.span.start as usize,
                wildcard: false,
                form,
            })
        })
        .collect();
    let namespaces = record
        .indirect_export_entries
        .iter()
        .filter(|entry| matches!(entry.import_name, ExportImportName::All));
    for entry in record.star_export_entries.iter().chain(namespaces) {
        if let Some(request) = &entry.module_request {
            let offset = request.span.start as usize;
            for known in found.iter_mut().filter(|known| known.offset == offset) {
                known.wildcard = true;
            }
        }
    }
    found
}

fn may_name_inside(text: &str) -> bool {
    let bytes = text.as_bytes();
    let holds = |word: &str| memmem::find(bytes, word.as_bytes()).is_some();
    let calls = |at: usize| {
        let mut after = bytes[at + IMPORT.len()..].iter();
        after
            .find(|byte| !byte.is_ascii_whitespace())
            .is_some_and(|byte| {
                matches!(
                    byte,
                    b'(' | b'.' | b'/' | b'<' | b'-' | b'\\' | b'\x0b' | b'\x80'..
                )
            })
    };
    holds(REQUIRE) || holds(ESCAPE) || memmem::find_iter(bytes, IMPORT).any(calls)
}

fn expressions(program: &Program<'_>, types: Form) -> Vec<Request> {
    let mut reader = Expressions {
        found: Vec::new(),
        types,
    };
    reader.visit_program(program);
    reader.found
}

pub fn requests(allocator: &mut Allocator, source: &Source) -> Result<Vec<Request>, Problem> {
    allocator.reset();
    let (path, text) = (source.path(), source.text());
    let options = ParseOptions {
        build_module_record: true,
        ..ParseOptions::default()
    };
    let parsed = Parser::new(
        allocator,
        text,
        SourceType::from_path(path).unwrap_or_default(),
    )
    .with_options(options)
    .parse();
    if parsed.fatal_error {
        let first = parsed.diagnostics.first();
        let offset = first
            .and_then(|error| error.labels.first())
            .map_or(0, |label| label.offset() as usize);
        return Err(source.syntax(offset, first.map_or_else(String::new, ToString::to_string)));
    }
    let form = form_of(path);
    let mut found = parsed
        .module_record
        .as_ref()
        .map_or_else(Vec::new, |record| statements(record, form));
    if may_name_inside(text) {
        found.append(&mut expressions(&parsed.program, form));
    }
    found.sort_by_key(|request| request.offset);
    Ok(found)
}

#[cfg(test)]
mod tests {
    use oxc_allocator::Allocator;
    use wism_graph::{FileId, Position, Source};

    use super::{Form, Request, requests};

    fn source(path: &str, text: &str) -> Source {
        Source::new(FileId::new(0), path, text)
    }

    fn read(path: &str, text: &str) -> Vec<String> {
        requests(&mut Allocator::default(), &source(path, text))
            .expect("the text parses")
            .into_iter()
            .map(|request| {
                let Request {
                    specifier,
                    offset,
                    wildcard,
                    form,
                } = request;
                let kind = if form == Form::Require {
                    "require"
                } else {
                    "import"
                };
                let mark = if wildcard { " *" } else { "" };
                format!("{offset} {kind} {specifier}{mark}")
            })
            .collect()
    }

    #[test]
    fn reads_every_statement_that_names_a_module() {
        let text = [
            "import a, { b } from \"a\";",
            "import type { C } from \"c\";",
            "import \"d\";",
            "import * as e from \"e\";",
            "export * from \"f\";",
            "export * as g from \"g\";",
            "export { h } from \"h\";",
            "export type * from \"i\";",
            "import j = require(\"j\");",
            "import defer * as k from \"k\";",
        ]
        .join("\n");
        let found: Vec<String> = read("x.ts", &text)
            .into_iter()
            .map(|line| line.split_once(' ').expect("the offset ends").1.to_owned())
            .collect();
        assert_eq!(
            found,
            [
                "import a",
                "import c",
                "import d",
                "import e",
                "import f *",
                "import g *",
                "import h",
                "import i *",
                "require j",
                "import k",
            ]
        );
    }

    #[test]
    fn reads_the_expressions_and_types_that_name_a_module() {
        assert_eq!(
            read(
                "x.ts",
                "const a = [import(\"a\"), import(`b`), import(`c${d}`), import(e)];\n"
            ),
            ["18 import a", "31 import b"]
        );
        assert_eq!(
            read("x.ts", "type A = import(\"a\").B<typeof import(\"b\")>;\n"),
            ["16 import a", "37 import b"]
        );
        assert_eq!(
            read("x.cjs", "require(\"a\"); x.require(\"b\"); require(c);\n"),
            ["8 require a"]
        );
        assert_eq!(
            read("x.tsx", "const a = <A b={import(\"a\")} />;\n"),
            ["23 import a"]
        );
    }

    #[test]
    fn reads_an_import_expression_whatever_stands_before_its_bracket() {
        for between in ["", " ", "\u{b}", "\u{a0}", "/* b */", "// b\n", "\n--> b\n"] {
            let text = format!("import{between}(\"a\");\n");
            let found = format!("{} import a", text.len() - "\"a\");\n".len());
            assert_eq!(read("x.cjs", &text), [found], "{between:?}");
        }
    }

    #[test]
    fn reads_the_statements_of_a_common_js_file_as_requires() {
        let text = "import \"a\";\nexport * from \"b\";\nimport(\"c\");\n";
        let requires = ["7 require a", "26 require b *", "38 import c"];
        assert_eq!(read("x.cts", text), requires);
        assert_eq!(read("x.cjs", text), requires);
        assert_eq!(
            read("x.cts", "type A = import(\"a\").B;\n"),
            ["16 require a"]
        );
        assert_eq!(
            read("x.mts", text),
            ["7 import a", "26 import b *", "38 import c"]
        );
    }

    #[test]
    fn names_the_place_where_a_file_stops_to_parse() {
        let source = source("x.ts", "import \"a\";\nconst = ;\n");
        let problem =
            requests(&mut Allocator::default(), &source).expect_err("the text does not parse");
        assert_eq!(problem.at, Position { line: 2, column: 7 });
        assert!(!problem.message.ends_with(": "));
    }

    #[test]
    fn reads_a_file_with_errors_that_do_not_stop_the_parser() {
        assert_eq!(
            read("x.ts", "import \"a\";\nlet b;\nlet b;\nreturn;\n"),
            ["7 import a"]
        );
    }
}
