use std::collections::HashMap;

use oxc_allocator::Allocator;
use wism_graph::{Edge, Problem, Source, Target};

use crate::requests::{Form, Request, requests};
use crate::resolve::{Configuration, Destination, Scripts};

#[derive(Debug, Default)]
pub struct Reading {
    pub edges: Vec<Edge>,
    pub problems: Vec<Problem>,
}

pub struct ScriptReader<'s> {
    scripts: &'s Scripts,
    allocator: Allocator,
    folder: String,
    configuration: Configuration,
    imports: HashMap<String, Destination>,
    requires: HashMap<String, Destination>,
}

impl Scripts {
    #[must_use]
    pub fn reader(&self) -> ScriptReader<'_> {
        ScriptReader {
            scripts: self,
            allocator: Allocator::default(),
            folder: String::new(),
            configuration: Configuration::Unread,
            imports: HashMap::new(),
            requires: HashMap::new(),
        }
    }
}

impl ScriptReader<'_> {
    fn enter(&mut self, folder: &str, configuration: Configuration) {
        if self.folder != folder || !self.configuration.is_same(&configuration) {
            folder.clone_into(&mut self.folder);
            self.imports.clear();
            self.requires.clear();
        }
        self.configuration = configuration;
    }

    pub fn read(&mut self, source: &Source) -> Reading {
        let requests = match requests(&mut self.allocator, source) {
            Ok(found) => found,
            Err(problem) => {
                return Reading {
                    problems: vec![problem],
                    ..Reading::default()
                };
            }
        };
        if requests.is_empty() {
            return Reading::default();
        }
        let path = source.path();
        let file = self.scripts.at(path);
        let (configuration, problems) = self.scripts.configuration(&file);
        let folder = path.rsplit_once('/').map_or("", |(folder, _)| folder);
        self.enter(folder, configuration);
        let positions = source.positions();
        let mut read = Reading {
            problems,
            ..Reading::default()
        };
        for Request {
            specifier,
            offset,
            wildcard,
            form,
        } in requests
        {
            let known = match form {
                Form::Import => &mut self.imports,
                Form::Require => &mut self.requires,
            };
            let destination = known.get(&specifier).cloned().unwrap_or_else(|| {
                let found = self.scripts.destination(&file, &specifier, form);
                known.insert(specifier.clone(), found.clone());
                found
            });
            match destination {
                Destination::File(target) => read.edges.push(Edge {
                    from: source.file(),
                    at: positions.at(offset),
                    wildcard,
                    specifier,
                    target: Target::File(target),
                }),
                Destination::Broken(problem) => read.problems.push(problem),
                Destination::Outside => {}
            }
        }
        read
    }
}
