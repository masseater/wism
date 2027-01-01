use std::collections::HashMap;

use serde_json::value::RawValue;
use wism_graph::{Problem, Source};

use crate::listed::Listed;

const MANIFEST: &str = "package.json";
const EXPORTS: &str = "exports";
const BIN: &str = "bin";
const HERE: &str = "./";
const ANY: char = '*';

pub fn is_package(path: &str) -> bool {
    path.rsplit('/').next() == Some(MANIFEST)
}

pub struct Entry<'l> {
    pub written: String,
    pub offset: usize,
    pub file: &'l str,
}

enum Json<'t> {
    Text(String),
    List(Vec<&'t RawValue>),
    Map(HashMap<String, &'t RawValue>),
    Other,
}

impl<'t> Json<'t> {
    fn of(value: &'t RawValue) -> Self {
        let text = value.get();
        let read = match text.as_bytes().first() {
            Some(b'"') => serde_json::from_str(text).map(Self::Text),
            Some(b'[') => serde_json::from_str(text).map(Self::List),
            Some(b'{') => serde_json::from_str(text).map(Self::Map),
            _ => return Self::Other,
        };
        read.unwrap_or(Self::Other)
    }
}

fn takes(pattern: &str, subpath: &str) -> bool {
    pattern.split_once(ANY).is_some_and(|(base, end)| {
        subpath.len() >= pattern.len() && subpath.starts_with(base) && subpath.ends_with(end)
    })
}

struct Subpath<'k> {
    key: &'k str,
    all: &'k HashMap<String, &'k RawValue>,
}

impl Subpath<'_> {
    fn leads(&self, matched: &str) -> bool {
        let subpath = self.key.replace(ANY, matched);
        let patterns = self.all.keys().filter(|key| takes(key, &subpath));
        let nearest = patterns.max_by_key(|key| (key.find(ANY), key.len()));
        !self.all.contains_key(&subpath) && nearest.is_some_and(|key| key == self.key)
    }
}

fn matched_in<'f>(pattern: &str, file: &'f str) -> Option<&'f str> {
    let start = pattern.find(ANY)?;
    let stars = pattern.matches(ANY).count();
    let length = file.len().checked_sub(pattern.len() - stars)? / stars;
    let matched = file.get(start..start + length)?;
    (!matched.is_empty() && pattern.replace(ANY, matched) == file).then_some(matched)
}

fn from_folder(folder: &str, written: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for part in written.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    format!("{folder}{}", parts.join("/"))
}

struct Reader<'t, 'l> {
    text: &'t str,
    folder: &'t str,
    listed: &'l Listed<'l>,
    found: Vec<Entry<'l>>,
}

impl<'t, 'l> Reader<'t, 'l> {
    fn add(
        &mut self,
        value: &'t RawValue,
        written: &str,
        files: impl IntoIterator<Item = &'l str>,
    ) {
        let offset = value.get().as_ptr() as usize - self.text.as_ptr() as usize;
        self.found.extend(files.into_iter().map(|file| Entry {
            written: written.to_owned(),
            offset,
            file,
        }));
    }

    fn target(&mut self, value: &'t RawValue, subpath: Option<&Subpath<'_>>) {
        match Json::of(value) {
            Json::Text(written) => {
                let Some(below) = written.strip_prefix(HERE) else {
                    return;
                };
                let (listed, folder) = (self.listed, self.folder);
                let Some(subpath) = subpath else {
                    let file = listed.file(&format!("{folder}{below}"));
                    return self.add(value, &written, file);
                };
                let base = below.split(ANY).next().unwrap_or(below);
                let base = format!("{folder}{base}");
                let files = listed.starting_with(&base).filter(|file| {
                    let inner = &file[folder.len()..];
                    let matched = matched_in(below, inner);
                    inner == below || matched.is_some_and(|matched| subpath.leads(matched))
                });
                self.add(value, &written, files);
            }
            Json::List(targets) => {
                for target in targets {
                    self.target(target, subpath);
                }
            }
            Json::Map(conditions) => {
                for target in conditions.values() {
                    self.target(target, subpath);
                }
            }
            Json::Other => {}
        }
    }

    fn exports(&mut self, value: &'t RawValue) {
        let Json::Map(all) = Json::of(value) else {
            return self.target(value, None);
        };
        for (key, target) in &all {
            let subpath = Subpath { key, all: &all };
            self.target(target, key.contains(ANY).then_some(&subpath));
        }
    }

    fn command(&mut self, value: &'t RawValue) {
        if let Json::Text(written) = Json::of(value) {
            let file = self.listed.file(&from_folder(self.folder, &written));
            self.add(value, &written, file);
        }
    }

    fn bin(&mut self, value: &'t RawValue) {
        if let Json::Map(commands) = Json::of(value) {
            for command in commands.values() {
                self.command(command);
            }
        } else {
            self.command(value);
        }
    }
}

fn offset_of(text: &str, error: &serde_json::Error) -> usize {
    let lines = text
        .split_inclusive('\n')
        .take(error.line().saturating_sub(1));
    lines.map(str::len).sum::<usize>() + error.column().saturating_sub(1)
}

pub fn read<'l>(source: &Source, listed: &'l Listed<'l>) -> Result<Vec<Entry<'l>>, Problem> {
    let text = source.text();
    let package: &RawValue = serde_json::from_str(text)
        .map_err(|error| source.syntax(offset_of(text, &error), &error))?;
    let Json::Map(fields) = Json::of(package) else {
        return Ok(Vec::new());
    };
    let path = source.path();
    let mut reader = Reader {
        text,
        folder: &path[..path.len() - MANIFEST.len()],
        listed,
        found: Vec::new(),
    };
    if let Some(exports) = fields.get(EXPORTS) {
        reader.exports(exports);
    }
    if let Some(bin) = fields.get(BIN) {
        reader.bin(bin);
    }
    reader.found.sort_by_key(|entry| (entry.offset, entry.file));
    Ok(reader.found)
}
