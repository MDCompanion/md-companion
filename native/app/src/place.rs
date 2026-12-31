// SPDX-License-Identifier: GPL-3.0-only
//! The size and position of the picture, from the settings View, Zoom, Pixel shape and Scaling. At zoom n a pixel of the
//! console is n screen pixels high.

use mdhost::{Area, Size};
use mdmenus::layouts::auto_zoom;

/// The largest widescreen picture.
const MOST: (i32, i32) = (1920, 1080);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PictureSettings {
    /// View on Fill, in a game with widescreen.
    pub fill: bool,
    /// 0 is Auto.
    pub zoom: i32,
    /// Pixel shape as on a TV.
    pub tv: bool,
    /// Scaling on Whole pixels.
    pub whole: bool,
}

/// The size of the console's own picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ConsoleSize {
    pub width: i32,
    pub height: i32,
}

impl PictureSettings {
    /// The pixel aspect ratio: the pixel clocks of the console's two widths against that of square pixels on an NTSC
    /// television.
    pub fn aspect(&self, own: ConsoleSize) -> f64 {
        match (self.tv, own.width <= 256) {
            (false, _) => 1.0,
            (true, true) => 8.0 / 7.0,
            (true, false) => 32.0 / 35.0,
        }
    }

    fn fill_zoom(&self, screen: Size, own: ConsoleSize) -> i32 {
        if self.zoom > 0 { self.zoom } else { self.auto_zoom(screen, own) }
    }

    /// The zoom that Auto gives on this screen.
    pub fn auto_zoom(&self, screen: Size, own: ConsoleSize) -> i32 {
        auto_zoom((screen.width, screen.height), (own.width, own.height), self.aspect(own))
    }

    /// The zoom of the parts of the picture that have a size of their own, from the setting for it: 0 is Auto, one step above
    /// Zoom's. It is never larger than lets a message box fit into `seen`, the width and height the picture has on the screen.
    pub fn own_size(&self, chosen: i32, screen: Size, own: ConsoleSize, seen: (i32, i32)) -> i32 {
        let zoom = if chosen > 0 { chosen } else { self.auto_zoom(screen, own) + 1 };
        let most = (f64::from(seen.0) / (256.0 * self.aspect(own)) + 1e-6).min(f64::from(seen.1) / 128.0);
        zoom.min(most as i32).max(1)
    }

    /// The size of the widescreen picture that fills the screen, or none.
    pub fn widescreen(&self, screen: Size, own: ConsoleSize) -> Option<(i32, i32)> {
        let zoom = self.fill_zoom(screen, own);
        let width = (screen.width as f64 / (zoom as f64 * self.aspect(own)) + 1e-6) as i32;
        let height = screen.height / zoom;
        self.fill.then(|| (width.max(own.width).min(MOST.0), height.max(own.height).min(MOST.1)))
    }

    /// The area of a picture of `width` by `height` pixels; it may reach beyond the screen.
    pub fn area(&self, screen: Size, own: ConsoleSize, width: usize, height: usize) -> Area {
        let (wide, high) = (width as f64 * self.aspect(own), height as f64);
        let fits = (screen.width as f64 / wide).min(screen.height as f64 / high);
        let larger = width as i32 > own.width || height as i32 > own.height;
        // A part of the console's picture shown alone (`Picture::part`).
        let part = width as i32 <= own.width && height as i32 <= own.height && (width as i32, height as i32) != (own.width, own.height);
        let zoom = match (self.fill, self.zoom) {
            (true, _) if larger => self.fill_zoom(screen, own) as f64,
            (true, _) if part => (fits + 1e-6).floor().max(1.0),
            (false, zoom) if zoom > 0 => zoom as f64,
            _ if self.whole => (fits + 1e-6).floor().max(1.0),
            _ => fits,
        };
        let (across, down) = ((wide * zoom).round() as i32, (high * zoom).round() as i32);
        Area { x: (screen.width - across) / 2, y: (screen.height - down) / 2, width: across, height: down }
    }

    /// Whether a part of the console's picture, of `width` by `height` pixels, is shown larger alone than within the
    /// whole. On a narrow screen it may not be, as a part is only shown at a whole zoom.
    pub fn enlarges(&self, screen: Size, own: ConsoleSize, width: usize, height: usize) -> bool {
        let zoom = |width: usize, height: usize| self.area(screen, own, width, height).height as f64 / height as f64;
        zoom(width, height) > zoom(own.width as usize, own.height as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWN: ConsoleSize = ConsoleSize { width: 320, height: 224 };
    const FILL: PictureSettings = PictureSettings { fill: true, zoom: 0, tv: false, whole: false };

    fn screen(width: i32, height: i32) -> Size {
        Size { width, height, per_mm: 10.0 }
    }

    #[test]
    fn auto_fills_the_screens_there_are() {
        let size = |w, h, tv| PictureSettings { tv, ..FILL }.widescreen(screen(w, h), OWN).unwrap();
        assert_eq!(size(1920, 1080, false), (480, 270));
        assert_eq!(size(3840, 2160, false), (480, 270));
        assert_eq!(size(3440, 1440, false), (688, 288));
        assert_eq!(size(1920, 1080, true), (525, 270));
        assert_eq!(size(1280, 960, false), (320, 240));
        assert_eq!(FILL.area(screen(1920, 1080), OWN, 480, 270), Area { x: 0, y: 0, width: 1920, height: 1080 });
        // A part shown alone: the largest whole zoom at which it fits.
        assert_eq!(FILL.area(screen(1920, 1080), OWN, 320, 152), Area { x: 0, y: 84, width: 1920, height: 912 });
        // Six times against 4.8; four times either way; three times against 3.2.
        let enlarges = |w, h| FILL.enlarges(screen(w, h), OWN, 320, 160);
        assert_eq!([enlarges(1920, 1080), enlarges(1280, 960), enlarges(1024, 768)], [true, false, false]);
    }

    #[test]
    fn a_chosen_zoom_counts() {
        let three = PictureSettings { zoom: 3, ..FILL };
        assert_eq!(three.widescreen(screen(1920, 1080), OWN), Some((640, 360)));
        // Too large for the screen: its middle is shown.
        let five = PictureSettings { zoom: 5, ..FILL };
        assert_eq!(five.widescreen(screen(1920, 1080), OWN), Some((384, 224)));
        assert_eq!(five.area(screen(1920, 1080), OWN, 384, 224), Area { x: 0, y: -20, width: 1920, height: 1120 });
        let original = PictureSettings { fill: false, ..three };
        assert_eq!(original.widescreen(screen(1920, 1080), OWN), None);
        assert_eq!(original.area(screen(1920, 1080), OWN, 320, 224), Area { x: 480, y: 204, width: 960, height: 672 });
    }

    #[test]
    fn status_and_speech_are_a_step_larger_than_the_picture() {
        let size = |chosen, w, h| FILL.own_size(chosen, screen(w, h), OWN, (w, h));
        // Auto is 4x on the first and 3x on the second.
        assert_eq!([size(0, 1920, 1080), size(0, 1280, 800)], [5, 4]);
        assert_eq!([size(2, 1920, 1080), size(12, 1920, 1080)], [2, 7]);
        // They do not follow Zoom.
        assert_eq!(PictureSettings { zoom: 2, ..FILL }.own_size(0, screen(1920, 1080), OWN, (1920, 1080)), 5);
        // Little is left of the picture.
        assert_eq!([FILL.own_size(0, screen(1920, 1080), OWN, (700, 1080)), FILL.own_size(0, screen(1920, 1080), OWN, (90, 90))], [2, 1]);
    }

    #[test]
    fn without_a_zoom_it_fits() {
        let plain = PictureSettings { fill: false, ..FILL };
        assert_eq!(plain.area(screen(1920, 1080), OWN, 320, 224), Area { x: 188, y: 0, width: 1543, height: 1080 });
        let whole = PictureSettings { whole: true, ..plain };
        assert_eq!(whole.area(screen(1920, 1080), OWN, 320, 224), Area { x: 320, y: 92, width: 1280, height: 896 });
    }
}
