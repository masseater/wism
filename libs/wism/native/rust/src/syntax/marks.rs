use super::file::{Draft, Local, Place};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Extent {
    Inside,
    Body,
    Below,
    Same,
}

struct Mark<'t> {
    depth: usize,
    extent: Extent,
    place: Place,
    locals: usize,
    waiting: Vec<Local<'t>>,
}

#[derive(Default)]
pub struct Marks<'t> {
    open: Vec<Mark<'t>>,
}

impl<'t> Marks<'t> {
    pub fn open(&mut self, depth: usize, extent: Extent, draft: &Draft<'t>) {
        if self.open.last().is_none_or(|mark| mark.depth != depth) {
            self.open.push(Mark {
                depth,
                extent,
                place: draft.place,
                locals: draft.locals.len(),
                waiting: Vec::new(),
            });
        }
    }

    pub fn close(&mut self, depth: usize, draft: &mut Draft<'t>) {
        let Some(mark) = self.open.pop_if(|mark| mark.depth == depth) else {
            return;
        };
        draft.place = mark.place;
        if mark.extent != Extent::Same {
            draft.locals.truncate(mark.locals);
        }
        if mark.extent == Extent::Below {
            draft.locals.extend(mark.waiting);
        }
    }

    pub fn bind(&mut self, local: Local<'t>, draft: &mut Draft<'t>) {
        let mut open = self.open.iter_mut().rev();
        match open.find(|mark| mark.extent != Extent::Same) {
            Some(mark) if matches!(mark.extent, Extent::Body | Extent::Below) => {
                mark.waiting.push(local);
            }
            _ => draft.locals.push(local),
        }
    }

    pub fn start_body(&mut self, draft: &mut Draft<'t>) {
        if let Some(mark) = self.open.last_mut() {
            draft.locals.append(&mut mark.waiting);
        }
    }

    pub fn start_other(&self, draft: &mut Draft<'t>) {
        if let Some(mark) = self.open.last() {
            draft.locals.truncate(mark.locals);
        }
    }
}
