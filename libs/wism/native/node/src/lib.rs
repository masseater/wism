mod collect_graph;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

pub use collect_graph::{CollectOptions, Flush, collect, flush_telemetry};
