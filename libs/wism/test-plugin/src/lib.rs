use wism::{Context, Graph, Rule, plugin};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

pub struct NoWildcard;

impl Rule for NoWildcard {
    type Read = Graph;
    const NAME: &'static str = "no-wildcard";
    const DESCRIPTION: &'static str = "Leaves no wildcard re-export";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        for edge in context.read().edges.iter().filter(|edge| edge.wildcard) {
            context.report(edge.finding("re-exports with a wildcard"));
        }
    }
}

plugin!(NoWildcard);
