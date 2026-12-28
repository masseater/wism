use napi::bindgen_prelude::Uint32Array;
use napi_derive::napi;
use tracing::info_span;
use wism_core::Repository;

#[napi]
#[must_use]
pub fn collect(root: String, files: Vec<String>) -> Uint32Array {
    let _collect = info_span!("wism.collect", "wism.files" = files.len()).entered();
    let repository = Repository {
        root: root.into(),
        files,
    };
    Uint32Array::new(repository.graph())
}
