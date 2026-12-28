use std::collections::HashMap;

use serde::Deserialize;
use serde_json::Value;

pub use vpa_lintframe::{Context, Finding, NoOptions, Refused, Rule, plugin};

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Target {
    File {
        value: String,
    },
    Module {
        value: Vec<String>,
        file: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Edge {
    pub from: String,
    pub specifier: String,
    pub target: Target,
    pub line: u32,
    pub column: u32,
    pub wildcard: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Graph {
    pub files: Vec<String>,
    pub edges: Vec<Edge>,
    pub modules: HashMap<String, Vec<String>>,
    pub settings: HashMap<String, Value>,
}

impl Edge {
    #[must_use]
    pub fn finding(&self, message: impl Into<String>) -> Finding {
        Finding {
            file: self.from.clone(),
            line: Some(self.line),
            column: Some(self.column),
            message: message.into(),
            ..Finding::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Graph, Target};

    #[test]
    fn reads_the_graph_that_the_linter_passes() {
        let graph: Graph = serde_json::from_str(
            r#"{
                "files": ["a.ts", "src/lib.rs", "src/b.rs"],
                "edges": [
                    { "from": "a.ts", "specifier": "./b.ts", "target": { "type": "file", "value": "b.ts" }, "line": 1, "column": 2, "wildcard": true },
                    { "from": "src/lib.rs", "specifier": "b::C", "target": { "type": "module", "value": ["b", "C"], "file": "src/b.rs" }, "line": 2, "column": 5, "wildcard": false },
                    { "from": "src/lib.rs", "specifier": "crate::d", "target": { "type": "module", "value": ["d"] }, "line": 3, "column": 5, "wildcard": false }
                ],
                "modules": { "src/lib.rs": [], "src/b.rs": ["b"] },
                "settings": { "local": { "depth": 2 } }
            }"#,
        )
        .expect("the graph");
        assert_eq!(graph.files.len(), 3);
        let targets: Vec<&Target> = graph.edges.iter().map(|edge| &edge.target).collect();
        assert_eq!(
            targets,
            [
                &Target::File {
                    value: "b.ts".to_owned()
                },
                &Target::Module {
                    value: vec!["b".to_owned(), "C".to_owned()],
                    file: Some("src/b.rs".to_owned())
                },
                &Target::Module {
                    value: vec!["d".to_owned()],
                    file: None
                },
            ]
        );
        assert!(graph.edges[0].wildcard);
        assert_eq!(graph.modules["src/b.rs"], ["b"]);
        assert_eq!(graph.settings["local"]["depth"], 2);
    }
}
