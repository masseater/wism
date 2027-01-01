use serde::{Deserialize, Serialize};
use wism::{Context, Finding, Graph, Refused, Rule, plugin};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

#[derive(Deserialize, Serialize)]
pub struct Depth {
    depth: u32,
}

#[derive(Serialize)]
struct Given<'c> {
    graph: &'c Graph,
    options: &'c Depth,
}

pub struct Echo;

impl Rule for Echo {
    type Read = Graph;
    type Options = Depth;
    const NAME: &'static str = "echo";
    const DESCRIPTION: &'static str = "Says what it was given";

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        let given = Given {
            graph: context.read(),
            options: context.options(),
        };
        let message =
            serde_json::to_string(&given).map_err(|error| Refused::new(error.to_string()))?;
        context.report(Finding {
            file: context.read().files.first().cloned().unwrap_or_default(),
            message,
            ..Finding::default()
        });
        Ok(())
    }
}

plugin!(Echo);
