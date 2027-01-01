use crate::resolve::in_packages;

pub struct Listed<'f> {
    files: Vec<&'f str>,
}

impl<'f> Listed<'f> {
    #[must_use]
    pub fn new(files: &'f [String]) -> Self {
        let paths = files.iter().map(String::as_str);
        let mut files: Vec<&str> = paths.filter(|path| !in_packages(path)).collect();
        files.sort_unstable();
        Self { files }
    }

    pub(crate) fn file(&self, path: &str) -> Option<&'f str> {
        let at = self.files.binary_search(&path).ok()?;
        Some(self.files[at])
    }

    pub(crate) fn starting_with(&self, base: &str) -> impl Iterator<Item = &'f str> {
        let start = self.files.partition_point(|file| *file < base);
        let files = self.files[start..].iter().copied();
        files.take_while(move |file| file.starts_with(base))
    }
}
