use wism::{Context, Finding, Graph, Rule, plugin};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

pub struct NoWildcard;

impl Rule for NoWildcard {
    type Read = Graph;
    const NAME: &'static str = "no-wildcard";
    const DESCRIPTION: &'static str = "Leaves no wildcard re-export";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        let found: Vec<Finding> = context
            .read()
            .edges
            .iter()
            .filter(|edge| edge.wildcard)
            .map(|edge| edge.finding("re-exports with a wildcard"))
            .collect();
        for finding in found {
            context.report(finding);
        }
    }
}

plugin!(NoWildcard);
