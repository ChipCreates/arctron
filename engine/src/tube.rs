// Tube geometry: the ring the player stands on and enemies climb out of.
// Ported from the TS engine's tube.ts (itself ported from vortex.html:
// shapeMul, shapeExtent, availablePlayArea, Tube).

use std::f32::consts::PI;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shape {
    Circle,
    Box,
    Star,
    Diamond,
    Spike,
}

pub const SHAPES: [Shape; 5] = [
    Shape::Circle,
    Shape::Box,
    Shape::Star,
    Shape::Diamond,
    Shape::Spike,
];

#[derive(Debug, Clone, Copy, Default)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

/// Screen dimensions and input mode the tube's layout depends on. Passed in
/// explicitly (rather than read from any global) so the simulation stays
/// pure and testable without a browser/webview.
#[derive(Debug, Clone, Copy)]
pub struct Viewport {
    pub w: f32,
    pub h: f32,
    pub is_touch: bool,
}

pub fn shape_mul(shape: Shape, angle: f32) -> f32 {
    match shape {
        Shape::Box => {
            let c = angle.cos();
            let s = angle.sin();
            1.0 / c.abs().max(s.abs())
        }
        Shape::Star => 1.0 + 0.35 * (angle * 4.0).cos(),
        Shape::Diamond => {
            let c = angle.cos().abs();
            let s = angle.sin().abs();
            1.0 / (c + s)
        }
        Shape::Spike => 1.0 + 0.22 * (angle * 3.0).cos(),
        Shape::Circle => 1.0,
    }
}

/// How far (as a multiple of "radius 1") each shape's outline actually
/// reaches along the x and y axes. Some shapes (star, spike) bulge well past
/// their nominal radius at certain angles — without accounting for that,
/// those shapes get clipped by the screen edges. Unlike the TS port this
/// isn't cached: it's 240 trig evaluations, called at most a few times per
/// frame, negligible in compiled Rust/WASM. The TS cache was a worthwhile
/// micro-optimization for interpreted JS, not a behavior requirement — the
/// output is a pure function of `shape` either way.
pub fn shape_extent(shape: Shape) -> (f32, f32) {
    let mut mx = 0.0f32;
    let mut my = 0.0f32;
    let steps = 240;
    for i in 0..steps {
        let a = (i as f32 / steps as f32) * PI * 2.0;
        let m = shape_mul(shape, a);
        mx = mx.max(a.cos().abs() * m);
        my = my.max(a.sin().abs() * m);
    }
    (mx, my)
}

/// The screen space actually free for the tube, after leaving room for the
/// HUD strip up top and whichever touch controls are on screen.
pub fn available_play_area(viewport: Viewport) -> (f32, f32) {
    let w = viewport.w;
    let h = viewport.h;
    let is_touch = viewport.is_touch;
    let portrait = h >= w;
    let top_margin = 58.0;
    let bottom_margin = if is_touch {
        if portrait {
            (h * 0.30).max(150.0)
        } else {
            60.0
        }
    } else {
        34.0
    };
    let side_margin = if is_touch && !portrait {
        (w * 0.15).max(120.0)
    } else {
        (w.min(h) * 0.035).max(14.0)
    };
    (
        (w - side_margin * 2.0).max(120.0),
        (h - top_margin - bottom_margin).max(120.0),
    )
}

#[derive(Debug, Clone, Copy)]
pub struct Tube {
    pub n: u32,
    pub shape: Shape,
    pub far_is_point: bool,
    pub cx: f32,
    pub cy: f32,
    // near/far radii are tracked per-axis so the tube can stretch to fit
    // whichever dimension (width in landscape, height in portrait) has more
    // space, instead of always being capped by the smaller one.
    pub r_near_x: f32,
    pub r_near_y: f32,
    pub r_far_x: f32,
    pub r_far_y: f32,
}

impl Tube {
    pub fn new(n: u32, shape: Shape, far_is_point: bool) -> Self {
        Tube {
            n,
            shape,
            far_is_point,
            cx: 0.0,
            cy: 0.0,
            r_near_x: 0.0,
            r_near_y: 0.0,
            r_far_x: 0.0,
            r_far_y: 0.0,
        }
    }

    pub fn layout(&mut self, viewport: Viewport) {
        self.cx = viewport.w / 2.0;
        self.cy = viewport.h / 2.0;
        let (avail_w, avail_h) = available_play_area(viewport);
        let (ext_mx, ext_my) = shape_extent(self.shape);
        let r_by_w = (avail_w / 2.0) / ext_mx;
        let r_by_h = (avail_h / 2.0) / ext_my;
        // clamp how far the two axes can diverge so extreme aspect ratios
        // (very tall/narrow phones) don't stretch a shape into something
        // unrecognizable — some stretch is the point, too much looks broken.
        let base = r_by_w.min(r_by_h);
        let max_stretch = 1.55;
        self.r_near_x = r_by_w.min(base * max_stretch) * 0.94;
        self.r_near_y = r_by_h.min(base * max_stretch) * 0.94;
        self.r_far_x = if self.far_is_point {
            0.0
        } else {
            self.r_near_x * 0.13
        };
        self.r_far_y = if self.far_is_point {
            0.0
        } else {
            self.r_near_y * 0.13
        };
    }

    pub fn corner_angle(&self, i: f32) -> f32 {
        (i / self.n as f32) * PI * 2.0 - PI / 2.0
    }

    /// Corner point at lane-boundary i, depth z in [0,1] (0=near/rim, 1=far/center).
    pub fn corner(&self, i: f32, z: f32) -> Point {
        let a = self.corner_angle(i);
        let mul = shape_mul(self.shape, a);
        let rx = (self.r_near_x * mul) * (1.0 - z) + (self.r_far_x * mul) * z;
        let ry = (self.r_near_y * mul) * (1.0 - z) + (self.r_far_y * mul) * z;
        Point {
            x: self.cx + a.cos() * rx,
            y: self.cy + a.sin() * ry,
        }
    }

    /// Center point of lane i at depth z.
    pub fn lane_mid(&self, i: f32, z: f32) -> Point {
        let a = self.corner_angle(i) + (PI / self.n as f32);
        let mul = shape_mul(self.shape, a);
        let rx = (self.r_near_x * mul) * (1.0 - z) + (self.r_far_x * mul) * z;
        let ry = (self.r_near_y * mul) * (1.0 - z) + (self.r_far_y * mul) * z;
        Point {
            x: self.cx + a.cos() * rx,
            y: self.cy + a.sin() * ry,
        }
    }

    pub fn wrap(&self, i: i32) -> u32 {
        let n = self.n as i32;
        (((i % n) + n) % n) as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Preserved-behavior item 1: anisotropic per-axis tube sizing.
    #[test]
    fn stretches_near_radius_toward_the_roomier_axis_within_the_clamp() {
        let mut landscape = Tube::new(16, Shape::Circle, false);
        landscape.layout(Viewport {
            w: 1000.0,
            h: 500.0,
            is_touch: false,
        });
        assert!(landscape.r_near_x > landscape.r_near_y);

        let mut portrait = Tube::new(16, Shape::Circle, false);
        portrait.layout(Viewport {
            w: 500.0,
            h: 1000.0,
            is_touch: false,
        });
        assert!(portrait.r_near_y > portrait.r_near_x);

        // ratio is bounded by the 1.55 maxStretch clamp (the 0.94 shrink
        // factor applies equally to both axes and cancels out of the ratio)
        assert!(landscape.r_near_x / landscape.r_near_y <= 1.551);
        assert!(portrait.r_near_y / portrait.r_near_x <= 1.551);
    }
}
