use std::collections::HashMap;

pub struct Components {
    parents: Vec<usize>,
}

impl Components {
    #[must_use]
    pub fn new(count: usize) -> Self {
        Self {
            parents: (0..count).collect(),
        }
    }

    pub fn join(&mut self, one: usize, other: usize) {
        let (one, other) = (self.root(one), self.root(other));
        self.parents[one.max(other)] = one.min(other);
    }

    #[must_use]
    pub fn numbered(&self, members: impl IntoIterator<Item = usize>) -> Vec<usize> {
        let mut numbers: HashMap<usize, usize> = HashMap::new();
        members
            .into_iter()
            .map(|member| {
                let next = numbers.len();
                *numbers.entry(self.root(member)).or_insert(next)
            })
            .collect()
    }

    fn root(&self, member: usize) -> usize {
        let mut at = member;
        while self.parents[at] != at {
            at = self.parents[at];
        }
        at
    }
}
