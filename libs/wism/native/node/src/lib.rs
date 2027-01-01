use napi::bindgen_prelude::Uint32Array;
use napi_derive::napi;
use tracing::info_span;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

vpa_lintframe::telemetry!();

#[napi]
#[must_use]
pub fn collect(root: String, files: Vec<String>) -> Uint32Array {
    let _collect = info_span!("wism.collect", "wism.files" = files.len()).entered();
    Uint32Array::new(wism_core::graph(root, files))
}
