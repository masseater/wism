use serde::Deserialize;

pub use vpa_lintframe::{Context, Finding, Rule, plugin};

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "lowercase")]
pub enum Target {
    File(String),
    Module(Vec<String>),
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
            r#"{"files":["a.ts"],"edges":[{"from":"a.ts","specifier":"./b.ts","target":{"type":"file","value":"b.ts"},"line":1,"column":2,"wildcard":true}]}"#,
        )
        .expect("the graph");
        assert_eq!(graph.files, ["a.ts"]);
        assert_eq!(graph.edges[0].target, Target::File("b.ts".to_owned()));
        assert!(graph.edges[0].wildcard);
    }
}
