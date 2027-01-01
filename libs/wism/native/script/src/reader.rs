use std::collections::HashMap;

use oxc_allocator::Allocator;
use wism_graph::{Edge, Export, Problem, Source, Target};

use crate::requests::{self, Form, Read, Request};
use crate::resolve::{Configuration, Destination, Scripts};

#[derive(Debug, Default)]
pub struct Reading {
    pub edges: Vec<Edge>,
    pub exports: Vec<Export>,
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
        let Read { requests, exports } = match requests::read(&mut self.allocator, source) {
            Ok(found) => found,
            Err(problem) => {
                return Reading {
                    problems: vec![problem],
                    ..Reading::default()
                };
            }
        };
        let exports = exports.into_iter().map(|export| Export {
            file: source.file(),
            name: export.name,
            component: export.component,
        });
        let mut read = Reading {
            exports: exports.collect(),
            ..Reading::default()
        };
        if requests.is_empty() {
            return read;
        }
        let path = source.path();
        let file = self.scripts.at(path);
        let (configuration, problems) = self.scripts.configuration(&file);
        let folder = path.rsplit_once('/').map_or("", |(folder, _)| folder);
        self.enter(folder, configuration);
        let positions = source.positions();
        read.problems = problems;
        for Request {
            specifier,
            offset,
            names,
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
                    names,
                    is_test: false,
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
