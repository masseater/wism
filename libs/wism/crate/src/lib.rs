use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub use vpa_lintframe::{Context, Finding, NoOptions, Refused, Rule, plugin};

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Target {
    File {
        value: String,
    },
    Module {
        #[serde(rename = "crate")]
        crate_file: String,
        from: Vec<String>,
        module: Vec<String>,
        item: Vec<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        file: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct Name {
    pub name: String,
    #[serde(rename = "as", skip_serializing_if = "Option::is_none")]
    pub exported: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct Edge {
    pub from: String,
    pub specifier: String,
    pub target: Target,
    pub line: u32,
    pub column: u32,
    pub names: Vec<Name>,
    #[serde(rename = "isTest")]
    pub is_test: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct Graph {
    pub files: Vec<String>,
    pub edges: Vec<Edge>,
    pub exports: HashMap<String, HashMap<String, u32>>,
    pub tests: Vec<String>,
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
