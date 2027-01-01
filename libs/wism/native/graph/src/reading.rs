use crate::edge::{Edge, Export};
use crate::problem::Problem;

#[derive(Debug, Default)]
pub struct Reading {
    pub edges: Vec<Edge>,
    pub exports: Vec<Export>,
    pub problems: Vec<Problem>,
}

impl Reading {
    pub fn append(&mut self, other: Self) {
        self.edges.extend(other.edges);
        self.exports.extend(other.exports);
        self.problems.extend(other.problems);
    }
}
