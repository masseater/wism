use std::collections::HashMap;

use oxc_allocator::Allocator;
use wism_graph::{Edge, Export, Name, Problem, Source, Target};

use crate::listed::Listed;
use crate::package::{self, Entry};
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
    listed: &'s Listed<'s>,
    allocator: Allocator,
    folder: String,
    configuration: Configuration,
    imports: HashMap<String, Destination>,
    requires: HashMap<String, Destination>,
}

impl Scripts {
    #[must_use]
    pub fn reader<'s>(&'s self, listed: &'s Listed<'_>) -> ScriptReader<'s> {
        ScriptReader {
            scripts: self,
            listed,
            allocator: Allocator::default(),
            folder: String::new(),
            configuration: Configuration::Unread,
            imports: HashMap::new(),
            requires: HashMap::new(),
        }
    }
}

impl ScriptReader<'_> {
    fn reads_itself(&self, path: &str) -> bool {
        package::is_package(path) && self.listed.file(path).is_some()
    }

    fn enter(&mut self, folder: &str, configuration: Configuration) {
        if self.folder != folder || !self.configuration.is_same(&configuration) {
            folder.clone_into(&mut self.folder);
            self.imports.clear();
            self.requires.clear();
        }
        self.configuration = configuration;
    }

    pub fn read(&mut self, source: &Source) -> Reading {
        let read = if package::is_package(source.path()) {
            self.package(source)
        } else {
            self.script(source)
        };
        read.unwrap_or_else(|problem| Reading {
            problems: vec![problem],
            ..Reading::default()
        })
    }

    fn package(&self, source: &Source) -> Result<Reading, Problem> {
        let entries = package::read(source, self.listed)?;
        let positions = source.positions();
        let edge = |entry: Entry<'_>| Edge {
            from: source.file(),
            specifier: entry.written,
            target: Target::File(entry.file.to_owned()),
            at: positions.at(entry.offset),
            names: vec![Name::every()],
            is_test: false,
        };
        Ok(Reading {
            edges: entries.into_iter().map(edge).collect(),
            ..Reading::default()
        })
    }

    fn script(&mut self, source: &Source) -> Result<Reading, Problem> {
        let Read { requests, exports } = requests::read(&mut self.allocator, source)?;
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
            return Ok(read);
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
                Destination::Broken(problem) if !self.reads_itself(&problem.path) => {
                    read.problems.push(problem);
                }
                Destination::Broken(_) | Destination::Outside => {}
            }
        }
        Ok(read)
    }
}
