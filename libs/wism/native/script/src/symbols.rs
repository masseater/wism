use std::collections::HashMap;

use oxc_ast::AstKind;
use oxc_ast::ast::{BindingIdentifier, Program};
use oxc_semantic::{NodeId, Semantic, SemanticBuilder};
use oxc_span::GetSpan;
use wism_graph::{Components, Name};

use crate::statements::{Declared, Exported, Import, Statements, Taken};

pub struct Export {
    pub name: String,
    pub component: usize,
}

struct Scopes<'a> {
    semantic: Semantic<'a>,
}

impl<'a> Scopes<'a> {
    fn of(program: &'a Program<'a>) -> Self {
        let builder = SemanticBuilder::new().with_build_nodes(true);
        Self {
            semantic: builder.build(program).semantic,
        }
    }

    fn uses(&self, name: &BindingIdentifier<'a>) -> impl Iterator<Item = NodeId> + '_ {
        let references = self.semantic.symbol_references(name.symbol_id());
        references.map(oxc_semantic::Reference::node_id)
    }

    fn own_uses(&self, import: &BindingIdentifier<'a>) -> Vec<NodeId> {
        let uses = self.uses(import);
        uses.filter(|node| !self.is_exported(*node)).collect()
    }

    fn at(&self, node: NodeId) -> u32 {
        self.semantic.nodes().kind(node).span().start
    }

    fn is_exported(&self, node: NodeId) -> bool {
        let parent = self.semantic.nodes().parent_kind(node);
        matches!(parent, AstKind::ExportSpecifier(_))
    }

    fn member(&self, node: NodeId) -> Option<&'a str> {
        match self.semantic.nodes().parent_kind(node) {
            AstKind::StaticMemberExpression(member) => Some(member.property.name.as_str()),
            AstKind::TSQualifiedName(name) => Some(name.right.name.as_str()),
            AstKind::JSXMemberExpression(member) => Some(member.property.name.as_str()),
            _ => None,
        }
    }

    fn members(&self, mut uses: Vec<NodeId>) -> Vec<Name> {
        uses.sort_by_key(|node| self.at(*node));
        let members: Option<Vec<Name>> = uses
            .into_iter()
            .map(|node| self.member(node).map(Name::used))
            .collect();
        members.unwrap_or_else(|| vec![Name::every()])
    }

    fn components(&self, declared: &[Declared<'_, 'a>]) -> Components {
        let mut components = Components::new(declared.len());
        let mut first = HashMap::new();
        for (index, one) in declared.iter().enumerate() {
            for name in &one.names {
                let known = *first.entry(name.symbol_id()).or_insert(index);
                components.join(known, index);
                for node in self.uses(name) {
                    let at = self.at(node);
                    let after = declared.partition_point(|other| other.span.start <= at);
                    let user = after.checked_sub(1);
                    if let Some(user) = user.filter(|user| at < declared[*user].span.end) {
                        components.join(user, index);
                    }
                }
            }
        }
        components
    }
}

pub struct Symbols<'p, 'a> {
    statements: Statements<'p, 'a>,
    exported: HashMap<&'p str, Vec<&'p str>>,
    scopes: Option<Scopes<'a>>,
}

fn push_new(names: &mut Vec<Name>, name: Name) {
    if !names.contains(&name) {
        names.push(name);
    }
}

impl<'a> Symbols<'a, 'a> {
    pub fn of(program: &'a Program<'a>) -> Self {
        let statements = Statements::of(program);
        let mut exported: HashMap<&str, Vec<&str>> = HashMap::new();
        for export in &statements.exported {
            if let Exported::Local { name, local } = export {
                exported.entry(local).or_default().push(name);
            }
        }
        let needs_scopes = statements.exported.len() > 1
            || statements
                .imports
                .iter()
                .flat_map(|one| &one.taken)
                .any(|taken| match taken {
                    Taken::HandedOn(_) => false,
                    Taken::Bound { local, .. } => exported.contains_key(local.name.as_str()),
                    Taken::Namespace(_) => true,
                });
        Self {
            statements,
            exported,
            scopes: needs_scopes.then(|| Scopes::of(program)),
        }
    }

    pub fn imports(&self) -> impl Iterator<Item = (&Import<'a, 'a>, Vec<Name>)> {
        let imports = self.statements.imports.iter();
        imports.map(|import| {
            let mut names = Vec::new();
            for name in import.taken.iter().flat_map(|taken| self.names(taken)) {
                push_new(&mut names, name);
            }
            (import, names)
        })
    }

    fn names(&self, taken: &Taken<'a, 'a>) -> Vec<Name> {
        let (name, local) = match taken {
            Taken::HandedOn(name) => return vec![name.clone()],
            Taken::Bound { name, local } => (Name::used(*name), local),
            Taken::Namespace(local) => (Name::every(), local),
        };
        let exported = self.exported.get(local.name.as_str());
        let exported = exported.map_or(&[][..], Vec::as_slice);
        let mut names = self.scopes.as_ref().map_or_else(Vec::new, |scopes| {
            let uses = scopes.own_uses(local);
            if matches!(taken, Taken::Namespace(_)) {
                scopes.members(uses)
            } else {
                uses.first().map(|_| name.clone()).into_iter().collect()
            }
        });
        if names.is_empty() && exported.is_empty() {
            names.push(name.clone());
        }
        let again = exported.iter();
        names.extend(again.map(|again| Name::exported(name.name.as_str(), *again)));
        names
    }

    pub fn exports(&self) -> Vec<Export> {
        let declared = &self.statements.declared;
        let mut found: Vec<(&str, usize)> = Vec::new();
        for export in &self.statements.exported {
            let (name, index) = match export {
                Exported::Declared { name, index } => (*name, Some(*index)),
                Exported::Local { name, local } => {
                    let is_local =
                        |one: &Declared<'_, '_>| one.names.iter().any(|id| id.name == *local);
                    (*name, declared.iter().position(is_local))
                }
            };
            if let Some(index) = index.filter(|_| found.iter().all(|(known, _)| *known != name)) {
                found.push((name, index));
            }
        }
        let indexes = found.iter().map(|(_, index)| *index);
        let numbers = match &self.scopes {
            Some(scopes) if found.len() > 1 => scopes.components(declared).numbered(indexes),
            _ => vec![0; found.len()],
        };
        let found = found.into_iter().zip(numbers);
        found
            .map(|((name, _), component)| Export {
                name: name.to_owned(),
                component,
            })
            .collect()
    }
}
