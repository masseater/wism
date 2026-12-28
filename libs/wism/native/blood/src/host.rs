use std::cell::RefCell;
use std::io::ErrorKind;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

use tracing::span::EnteredSpan;
use tracing::{Span, info_span};
use wism_core::parts::{Position, Problem, Scripts, refused_manifest, refused_rust};

const WORD: usize = 4;
const FILE: u64 = 0;
const COLLECT: u64 = 1;
const RESOLVE: u64 = 2;

unsafe extern "C" {
    fn wism_core_run(
        run: u64,
        root: *const u8,
        root_len: usize,
        paths: *const u8,
        paths_len: usize,
        ends: *const u32,
        ends_len: usize,
    ) -> u64;
    fn blood_last_trap_code() -> i32;
}

thread_local! {
    static ANSWER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static SPANS: RefCell<Vec<EnteredSpan>> = const { RefCell::new(Vec::new()) };
}

struct Run<'a> {
    root: PathBuf,
    files: &'a [String],
    scripts: Scripts,
    collecting: OnceLock<Span>,
    answer: Mutex<Vec<u32>>,
    is_broken: AtomicBool,
}

#[derive(Default)]
struct Answer {
    words: Vec<u8>,
    texts: Vec<u8>,
}

impl Answer {
    fn number(&mut self, value: usize) {
        let word = u32::try_from(value).unwrap_or(u32::MAX);
        self.words.extend_from_slice(&word.to_le_bytes());
    }

    fn text(&mut self, text: &str) {
        self.texts.extend_from_slice(text.as_bytes());
    }

    fn end(mut self) -> Vec<u8> {
        self.words.append(&mut self.texts);
        self.words
    }
}

const unsafe fn run_at<'a>(run: u64) -> &'a Run<'a> {
    unsafe { &*(run as *const Run<'a>) }
}

const unsafe fn text_at<'a>(text: *const u8, len: usize) -> &'a str {
    unsafe { std::str::from_utf8_unchecked(std::slice::from_raw_parts(text, len)) }
}

fn answered(run: &Run<'_>, make: impl FnOnce() -> Option<Vec<u8>>) -> u64 {
    let Ok(answer) = catch_unwind(AssertUnwindSafe(make)) else {
        run.is_broken.store(true, Ordering::Relaxed);
        return 0;
    };
    let answer = answer.unwrap_or_default();
    let len = answer.len() as u64;
    ANSWER.set(answer);
    len
}

fn message_of(reason: &str) -> String {
    Problem::syntax("", Position::START, reason).message
}

fn refusal(refused: Option<(usize, String)>) -> Option<Vec<u8>> {
    let (offset, reason) = refused?;
    let mut answer = Answer::default();
    answer.number(offset);
    answer.text(&message_of(&reason));
    Some(answer.end())
}

fn script(run: &Run<'_>, path: &str, text: &str) -> Option<Vec<u8>> {
    let mut answer = Answer::default();
    match run.scripts.find(path, text) {
        Ok(found) if found.imports.is_empty() && found.problems.is_empty() => return None,
        Ok(found) => {
            answer.number(found.imports.len());
            answer.number(found.problems.len());
            for (request, target) in &found.imports {
                answer.number(request.offset);
                answer.number(usize::from(request.wildcard));
                answer.number(request.specifier.len());
                answer.number(target.len());
                answer.text(&request.specifier);
                answer.text(target);
            }
            for problem in &found.problems {
                answer.number(problem.at.line);
                answer.number(problem.at.column);
                answer.number(problem.path.len());
                answer.number(problem.message.len());
                answer.text(&problem.path);
                answer.text(&problem.message);
            }
        }
        Err(unparsed) => {
            let message = message_of(&unparsed.reason);
            answer.number(0);
            answer.number(1);
            answer.number(0);
            answer.number(unparsed.offset);
            answer.number(path.len());
            answer.number(message.len());
            answer.text(path);
            answer.text(&message);
        }
    }
    Some(answer.end())
}

fn span_of(run: &Run<'_>, kind: u64, value: usize) -> Span {
    match kind {
        FILE => {
            let parent = run.collecting.get().cloned().unwrap_or_else(Span::none);
            info_span!(parent: &parent, "wism.file", "code.file.path" = run.files[value].as_str())
        }
        COLLECT => run
            .collecting
            .get_or_init(|| info_span!("wism.collect_imports"))
            .clone(),
        RESOLVE => info_span!("wism.resolve_rust", "wism.files" = value),
        _ => info_span!("wism.encode", "wism.edges" = value),
    }
}

#[unsafe(no_mangle)]
unsafe extern "C" fn wism_host_script(run: u64, index: u64, text: *const u8, len: usize) -> u64 {
    let (run, text) = unsafe { (run_at(run), text_at(text, len)) };
    answered(run, || script(run, &run.files[index as usize], text))
}

#[unsafe(no_mangle)]
unsafe extern "C" fn wism_host_refused(run: u64, _index: u64, text: *const u8, len: usize) -> u64 {
    let (run, text) = unsafe { (run_at(run), text_at(text, len)) };
    answered(run, || refusal(refused_rust(text)))
}

#[unsafe(no_mangle)]
unsafe extern "C" fn wism_host_manifest(run: u64, _index: u64, text: *const u8, len: usize) -> u64 {
    let (run, text) = unsafe { (run_at(run), text_at(text, len)) };
    answered(run, || refusal(refused_manifest(text)))
}

#[unsafe(no_mangle)]
unsafe extern "C" fn wism_host_unreadable(run: u64, index: u64) -> u64 {
    let run = unsafe { run_at(run) };
    answered(run, || {
        let path = &run.files[index as usize];
        match std::fs::read_to_string(run.root.join(path)) {
            Err(error) if error.kind() == ErrorKind::NotFound => None,
            Err(error) => Some(Problem::unreadable(path, &error).message.into_bytes()),
            Ok(_) => {
                run.is_broken.store(true, Ordering::Relaxed);
                None
            }
        }
    })
}

#[unsafe(no_mangle)]
unsafe extern "C" fn wism_host_take(into: *mut u8, len: usize) {
    ANSWER.with_borrow(|answer| unsafe {
        std::ptr::copy_nonoverlapping(answer.as_ptr(), into, answer.len().min(len));
    });
}

#[unsafe(no_mangle)]
unsafe extern "C" fn wism_host_answer(run: u64, bytes: *const u8, len: usize) {
    let words = len / WORD;
    let mut answer: Vec<u32> = Vec::with_capacity(words);
    let run = unsafe {
        std::ptr::copy_nonoverlapping(bytes, answer.as_mut_ptr().cast(), words * WORD);
        answer.set_len(words);
        run_at(run)
    };
    *run.answer
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = answer;
}

#[unsafe(no_mangle)]
unsafe extern "C" fn wism_host_open(run: u64, kind: u64, value: u64) {
    let run = unsafe { run_at(run) };
    let span = span_of(run, kind, value as usize).entered();
    SPANS.with_borrow_mut(|spans| spans.push(span));
}

#[unsafe(no_mangle)]
extern "C" fn wism_host_close() {
    drop(SPANS.with_borrow_mut(Vec::pop));
}

#[must_use]
pub fn graph(root: &Path, files: &[String]) -> Option<Vec<u32>> {
    let mut paths = Vec::new();
    let mut ends = Vec::with_capacity(files.len());
    for file in files {
        paths.extend_from_slice(file.as_bytes());
        ends.push(u32::try_from(paths.len()).ok()?);
    }
    let folder = root.to_str()?;
    let run = Run {
        root: root.to_path_buf(),
        files,
        scripts: Scripts::new(root),
        collecting: OnceLock::new(),
        answer: Mutex::default(),
        is_broken: AtomicBool::new(false),
    };
    let (is_answered, trap) = unsafe {
        let is_answered = wism_core_run(
            std::ptr::from_ref(&run) as u64,
            folder.as_ptr(),
            folder.len(),
            paths.as_ptr(),
            paths.len(),
            ends.as_ptr(),
            ends.len(),
        );
        (is_answered == 1, blood_last_trap_code())
    };
    let is_whole = is_answered && trap == 0 && !run.is_broken.load(Ordering::Relaxed);
    is_whole.then(|| {
        run.answer
            .into_inner()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    })
}
