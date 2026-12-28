mod collect_graph;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

vpa_lintframe::telemetry!();

pub use collect_graph::collect;
