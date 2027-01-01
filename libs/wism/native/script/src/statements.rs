use oxc_ast::ast::{
    BindingIdentifier, Class, Declaration, ExportDefaultDeclaration, ExportDefaultDeclarationKind,
    ExportSpecifier, ImportDeclaration, ImportDeclarationSpecifier, ModuleDeclaration, Program,
    StringLiteral, TSModuleReference,
};
use oxc_span::{GetSpan, Span};
use wism_graph::Name;

const DEFAULT: &str = "default";
const ASSIGNED: &str = "export=";

pub enum Taken<'p, 'a> {
    HandedOn(Name),
    Bound {
        name: &'p str,
        local: &'p BindingIdentifier<'a>,
    },
    Namespace(&'p BindingIdentifier<'a>),
}

pub struct Import<'p, 'a> {
    pub source: &'p StringLiteral<'a>,
    pub taken: Vec<Taken<'p, 'a>>,
}

pub struct Declared<'p, 'a> {
    pub span: Span,
    pub names: Vec<&'p BindingIdentifier<'a>>,
}

pub enum Exported<'p> {
    Declared { name: &'p str, index: usize },
    Local { name: &'p str, local: &'p str },
}

#[derive(Default)]
pub struct Statements<'p, 'a> {
    pub imports: Vec<Import<'p, 'a>>,
    pub declared: Vec<Declared<'p, 'a>>,
    pub exported: Vec<Exported<'p>>,
}

impl<'p, 'a> Statements<'p, 'a> {
    pub fn of(program: &'p Program<'a>) -> Self {
        let mut statements = Self::default();
        for statement in &program.body {
            if let Some(module) = statement.as_module_declaration() {
                statements.module(module);
            } else if let Some(declaration) = statement.as_declaration() {
                statements.declare(declaration);
            }
        }
        statements
    }

    fn module(&mut self, module: &'p ModuleDeclaration<'a>) {
        match module {
            ModuleDeclaration::ImportDeclaration(import) => self.import(import),
            ModuleDeclaration::ExportAllDeclaration(all) => {
                let name = all
                    .exported
                    .as_ref()
                    .map_or_else(Name::every_exported, |name| {
                        Name::exported(Name::every().name, name.name().as_str())
                    });
                self.imports.push(Import {
                    source: &all.source,
                    taken: vec![Taken::HandedOn(name)],
                });
            }
            ModuleDeclaration::ExportFromDeclaration(from) => {
                let specifiers = from.specifiers.iter();
                let names = specifiers.map(|one| {
                    let (local, exported) = names_of(one);
                    Taken::HandedOn(Name::exported(local, exported))
                });
                self.imports.push(Import {
                    source: &from.source,
                    taken: names.collect(),
                });
            }
            ModuleDeclaration::ExportDeclaration(export) => {
                let first = self.declared.len();
                self.declare(&export.declaration);
                for (index, declared) in self.declared.iter().enumerate().skip(first) {
                    let names = declared.names.iter().map(|id| id.name.as_str());
                    let exported = names.map(|name| Exported::Declared { name, index });
                    self.exported.extend(exported);
                }
            }
            ModuleDeclaration::ExportNamedDeclaration(named) => {
                let specifiers = named.specifiers.iter();
                self.exported.extend(specifiers.map(|one| {
                    let (local, name) = names_of(one);
                    Exported::Local { name, local }
                }));
            }
            ModuleDeclaration::ExportDefaultDeclaration(export) => self.export_default(export),
            ModuleDeclaration::TSExportAssignment(export) => {
                self.export_value(ASSIGNED, export.span, None);
            }
            ModuleDeclaration::TSNamespaceExportDeclaration(_) => {}
        }
    }

    fn import(&mut self, import: &'p ImportDeclaration<'a>) {
        let specifiers = import.specifiers.iter().flatten();
        let taken = specifiers.map(|specifier| match specifier {
            ImportDeclarationSpecifier::ImportSpecifier(one) => Taken::Bound {
                name: one.imported.name().as_str(),
                local: &one.local,
            },
            ImportDeclarationSpecifier::ImportDefaultSpecifier(one) => Taken::Bound {
                name: DEFAULT,
                local: &one.local,
            },
            ImportDeclarationSpecifier::ImportNamespaceSpecifier(one) => {
                Taken::Namespace(&one.local)
            }
        });
        self.imports.push(Import {
            source: &import.source,
            taken: taken.collect(),
        });
    }

    fn export_default(&mut self, export: &'p ExportDefaultDeclaration<'a>) {
        let name = match &export.declaration {
            ExportDefaultDeclarationKind::FunctionDeclaration(function) => function.id.as_ref(),
            ExportDefaultDeclarationKind::ClassDeclaration(class) => class.id.as_ref(),
            ExportDefaultDeclarationKind::TSInterfaceDeclaration(interface) => Some(&interface.id),
            _ => None,
        };
        let span = match &export.declaration {
            ExportDefaultDeclarationKind::ClassDeclaration(class) => decorated(export.span, class),
            _ => export.span,
        };
        self.export_value(DEFAULT, span, name);
    }

    fn export_value(
        &mut self,
        name: &'p str,
        span: Span,
        local: Option<&'p BindingIdentifier<'a>>,
    ) {
        let index = self.declared.len();
        self.declared.push(Declared {
            span,
            names: local.into_iter().collect(),
        });
        self.exported.push(Exported::Declared { name, index });
    }

    fn declare(&mut self, declaration: &'p Declaration<'a>) {
        if let Declaration::VariableDeclaration(variables) = declaration {
            self.declared
                .extend(variables.declarations.iter().map(|one| Declared {
                    span: one.span,
                    names: one.id.get_binding_identifiers(),
                }));
            return;
        }
        let is_import = matches!(
            declaration,
            Declaration::TSImportEqualsDeclaration(import)
                if matches!(import.module_reference, TSModuleReference::ExternalModuleReference(_))
        );
        if let Some(name) = declaration.id().filter(|_| !is_import) {
            let span = match declaration {
                Declaration::ClassDeclaration(class) => decorated(class.span, class),
                _ => declaration.span(),
            };
            self.declared.push(Declared {
                span,
                names: vec![name],
            });
        }
    }
}

fn decorated(span: Span, class: &Class<'_>) -> Span {
    let decorators = class.decorators.iter();
    decorators.fold(span, |span, decorator| span.merge(decorator.span))
}

fn names_of<'p>(specifier: &'p ExportSpecifier<'_>) -> (&'p str, &'p str) {
    let (local, exported) = (specifier.local.name(), specifier.exported.name());
    (local.as_str(), exported.as_str())
}
