// SPDX-License-Identifier: GPL-3.0-only
//! Draws pages on a screen. Each `Ui` has a `Brush`, which holds its GPU resources. On systems other than Android, Linux
//! and Windows nothing is drawn here; `App::shapes` gives the lists of shapes for drawing into memory.

use mdhost::{Area, Canvas, Size};
use mdmenus::ScreenSize;
use mdui::{Atlas, List};

/// Use Windows logical pixels in the desktop window and the handheld scale elsewhere.
pub fn screen_size(size: Size) -> ScreenSize {
    let dpi = 160.0;
    #[cfg(windows)]
    let dpi = if mdhost::windows::in_window() { 96.0 } else { dpi };
    ScreenSize { width: size.width as f32, height: size.height as f32, ratio: size.per_mm * 25.4 / dpi }
}

#[derive(Default)]
pub struct Brush {
    /// The renderer, with the number of the graphics context it was made in.
    #[cfg(any(target_os = "android", target_os = "linux", target_os = "windows"))]
    painter: Option<(u32, mdui::gles::Painter)>,
}

#[cfg(any(target_os = "android", target_os = "linux", target_os = "windows"))]
impl Brush {
    /// Made on first use, and again when the graphics context is a new one.
    fn painter(&mut self, atlas: &mut Atlas, canvas: &dyn Canvas) -> Option<&mut mdui::gles::Painter> {
        let context = canvas.context();
        if self.painter.as_ref().is_none_or(|(made, _)| *made != context) {
            // SAFETY: a canvas is only there while its context is current.
            match unsafe { mdui::gles::Painter::new(atlas) } {
                Ok(painter) => self.painter = Some((context, painter)),
                Err(why) => {
                    crate::log(&format!("pages: {why}"));
                    self.painter = None;
                }
            }
        }
        self.painter.as_mut().map(|(_, painter)| painter)
    }

    /// Compiles the shaders and uploads the atlas in advance, so that the first page is not delayed.
    pub fn ready(&mut self, atlas: &mut Atlas, canvas: &dyn Canvas) {
        if let Some(painter) = self.painter(atlas, canvas) {
            // SAFETY: as above.
            unsafe { painter.upload(atlas) };
        }
    }

    /// A page that has the screen to itself.
    pub fn page(&mut self, (list, atlas): (&List, &mut Atlas), canvas: &mut dyn Canvas) {
        let Size { width, height, .. } = canvas.size();
        match self.painter(atlas, canvas) {
            // SAFETY: as above.
            Some(painter) => unsafe { painter.draw(list, atlas, width, height) },
            None => canvas.clear(),
        }
    }

    /// A page over a still picture, which `beneath` draws as often as it is asked to.
    pub fn over_still(&mut self, (list, atlas): (&List, &mut Atlas), canvas: &mut dyn Canvas, mut beneath: impl FnMut(&mut dyn Canvas)) {
        let Size { width, height, .. } = canvas.size();
        match self.painter(atlas, canvas) {
            // SAFETY: as above.
            Some(painter) => unsafe { painter.draw_on(list, atlas, width, height, Some(&mut || beneath(canvas))) },
            None => beneath(canvas),
        }
    }

    /// Draws a page over what was drawn just now.
    pub fn over(&mut self, (list, atlas): (&List, &mut Atlas), canvas: &mut dyn Canvas) {
        let Size { width, height, .. } = canvas.size();
        if let Some(painter) = self.painter(atlas, canvas) {
            // SAFETY: as above.
            unsafe { painter.draw_over(list, atlas, width, height) };
        }
    }

    /// A page in a box of the screen, over what was drawn just now.
    pub fn inside(&mut self, (list, atlas): (&List, &mut Atlas), at: Area, canvas: &mut dyn Canvas) {
        let Size { width, height, .. } = canvas.size();
        if let Some(painter) = self.painter(atlas, canvas) {
            // SAFETY: as above.
            unsafe { painter.draw_in(list, atlas, [at.x, at.y, at.width, at.height], [width, height]) };
        }
    }

    /// To be called when something else was drawn on the screen, or something else lies beneath now.
    pub fn forget(&mut self) {
        if let Some((_, painter)) = &mut self.painter {
            painter.forget();
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "linux", target_os = "windows")))]
impl Brush {
    pub fn ready(&mut self, _: &mut Atlas, _: &dyn Canvas) {}

    pub fn page(&mut self, _: (&List, &mut Atlas), canvas: &mut dyn Canvas) {
        canvas.clear();
    }

    pub fn over_still(&mut self, _: (&List, &mut Atlas), canvas: &mut dyn Canvas, mut beneath: impl FnMut(&mut dyn Canvas)) {
        beneath(canvas);
    }

    pub fn over(&mut self, _: (&List, &mut Atlas), _: &mut dyn Canvas) {}

    pub fn inside(&mut self, _: (&List, &mut Atlas), _: Area, _: &mut dyn Canvas) {}

    pub fn forget(&mut self) {}
}
