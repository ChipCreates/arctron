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
    Triangle,
    Hexagon,
    Cross,
    Gear,
    FigureEight,
    Lens,
    Bowtie,
}

// User-requested expansion beyond the original 5. The reference game
// (Tempest) has ~16 tube "webs", but several of those are genuinely open
// shapes (a U, a C, a spiral) that aren't representable by this engine's
// radius-as-a-function-of-angle model at all — the tube is always a single
// closed ring traced once around a shared center, never an open path.
// Everything below was picked because it *is* representable that way.
//
// SHAPES is the always-available pool (portrait-safe, including
// FigureEight — see shape_mul's orientation branch for it). WIDE_SHAPES are
// genuinely elongated shapes (Lens, Bowtie) that read as "landscape/desktop"
// shapes rather than adapting the way FigureEight does — shape_for_level
// only mixes them in when the tube isn't in portrait.
pub const SHAPES: [Shape; 10] = [
    Shape::Circle,
    Shape::Box,
    Shape::Star,
    Shape::Diamond,
    Shape::Spike,
    Shape::Triangle,
    Shape::Hexagon,
    Shape::Cross,
    Shape::Gear,
    Shape::FigureEight,
];

pub const WIDE_SHAPES: [Shape; 2] = [Shape::Lens, Shape::Bowtie];

/// Picks the shape for a given level, mixing WIDE_SHAPES into the rotation
/// only when the tube isn't in portrait — called with the same `is_portrait`
/// Tube::layout derives from the current viewport, so the pool a level draws
/// from can change live if the player rotates their device between levels.
pub fn shape_for_level(level: u32, is_portrait: bool) -> Shape {
    if is_portrait {
        SHAPES[((level - 1) % SHAPES.len() as u32) as usize]
    } else {
        let total = (SHAPES.len() + WIDE_SHAPES.len()) as u32;
        let idx = (level - 1) % total;
        if (idx as usize) < SHAPES.len() {
            SHAPES[idx as usize]
        } else {
            WIDE_SHAPES[idx as usize - SHAPES.len()]
        }
    }
}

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

/// Regular n-gon polar radius: 1.0 at each vertex (angle = a multiple of
/// 2pi/n, starting at angle 0), cos(pi/n) at each edge's midpoint. Shared by
/// Triangle (n=3) and Hexagon (n=6) below.
fn n_gon_mul(angle: f32, n: f32) -> f32 {
    let sector = 2.0 * PI / n;
    // wrap `angle` into [0, sector) — 0 lands on a vertex, sector/2 lands on
    // the following edge's midpoint.
    let wrapped = angle.rem_euclid(sector);
    (PI / n).cos() / (wrapped - PI / n).cos()
}

/// `is_portrait` only affects FigureEight (see its arm below) — every other
/// shape is unaffected by orientation here; the *generic* portrait/landscape
/// adaptation for all shapes is the separate per-axis stretch in
/// Tube::layout. Lens/Bowtie are deliberately NOT orientation-adaptive: they
/// stay natively wide and are simply excluded from the portrait rotation by
/// shape_for_level, rather than reflowing into a tall variant.
pub fn shape_mul(shape: Shape, angle: f32, is_portrait: bool) -> f32 {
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
        Shape::Triangle => n_gon_mul(angle, 3.0),
        Shape::Hexagon => n_gon_mul(angle, 6.0),
        Shape::Cross => {
            // Union of a horizontal bar (extends to x=+-1, half-height ARM)
            // and a vertical bar (extends to y=+-1, half-width ARM) — the
            // ray at this angle hits whichever bar's edge is farther out.
            const ARM: f32 = 0.38;
            let c = angle.cos().abs().max(1e-4);
            let s = angle.sin().abs().max(1e-4);
            let r_h = (ARM / s).min(1.0 / c);
            let r_v = (ARM / c).min(1.0 / s);
            r_h.max(r_v)
        }
        Shape::Gear => 1.0 + 0.16 * (angle * 8.0).cos(),
        Shape::FigureEight => {
            // A circle of radius R tangent to the origin (center at (0, R))
            // traces the polar curve r(angle) = 2R*sin(angle) as angle
            // sweeps 0..pi; a second circle tangent from the opposite side
            // covers pi..2pi with the same |sin| magnitude. So |sin(angle)|
            // alone draws two circles stacked along the axis where
            // sin=+-1, pinched to a point where sin=0 — a vertical figure-8.
            // |cos(angle)| is the exact same curve rotated 90 degrees — two
            // circles side by side, pinched top/bottom — an infinity
            // symbol, which reads better in landscape/desktop's wide
            // aspect. Floored so the pinch narrows lanes to a sliver
            // instead of literally zero width.
            let m = if is_portrait { angle.sin() } else { angle.cos() };
            m.abs().max(0.12)
        }
        Shape::Lens => 1.0 + 0.45 * (angle * 2.0).cos(),
        Shape::Bowtie => {
            // Same bar-union idea as Cross, but keeping only the
            // horizontal bar — full length left/right, pinched to a
            // narrow waist top/bottom.
            const ARM: f32 = 0.22;
            let c = angle.cos().abs().max(1e-4);
            let s = angle.sin().abs().max(1e-4);
            (ARM / s).min(1.0 / c)
        }
    }
}

/// How far (as a multiple of "radius 1") each shape's outline actually
/// reaches along the x and y axes. Some shapes (star, spike) bulge well past
/// their nominal radius at certain angles — without accounting for that,
/// those shapes get clipped by the screen edges. Unlike the TS port this
/// isn't cached: it's 240 trig evaluations, called at most a few times per
/// frame, negligible in compiled Rust/WASM. The TS cache was a worthwhile
/// micro-optimization for interpreted JS, not a behavior requirement — the
/// output is a pure function of `(shape, is_portrait)` either way.
pub fn shape_extent(shape: Shape, is_portrait: bool) -> (f32, f32) {
    let mut mx = 0.0f32;
    let mut my = 0.0f32;
    let steps = 240;
    for i in 0..steps {
        let a = (i as f32 / steps as f32) * PI * 2.0;
        let m = shape_mul(shape, a, is_portrait);
        mx = mx.max(a.cos().abs() * m);
        my = my.max(a.sin().abs() * m);
    }
    (mx, my)
}

/// The screen space actually free for the tube, after leaving room for the
/// HUD strip up top and whichever touch controls are on screen. Returns
/// `(avail_w, avail_h, cy)` — `cy` is the vertical center of that safe zone
/// (not the raw viewport midpoint; see the comment above its computation
/// below for why that distinction matters).
pub fn available_play_area(viewport: Viewport) -> (f32, f32, f32) {
    let w = viewport.w;
    let h = viewport.h;
    let is_touch = viewport.is_touch;
    let portrait = h >= w;
    let top_margin = 58.0;
    // The jog-wheel/fire/zap controls and the tab bar beneath them are
    // bottom-anchored the same way regardless of orientation (App.css's
    // .jog-wheel/#btnFire/#btnZap) — this used to branch on portrait vs.
    // landscape back when the old swipe-pad control layout genuinely
    // differed by orientation, but that stopped being true once the touch
    // controls were reworked into a jog-wheel + tab bar, so one formula
    // now covers both.
    let bottom_margin = if is_touch { (h * 0.30).max(190.0) } else { 34.0 };
    let side_margin = if is_touch && !portrait {
        (w * 0.15).max(120.0)
    } else {
        (w.min(h) * 0.035).max(14.0)
    };
    let avail_h = (h - top_margin - bottom_margin).max(120.0);
    // top_margin and bottom_margin are asymmetric (bottom reserves extra
    // room for touch controls) — centering at the raw viewport midpoint
    // (h / 2) ignores that asymmetry and pushes the tube down into the
    // bottom margin instead of leaving it clear. side_margin is symmetric
    // (w - side_margin * 2), so cx doesn't need the same correction.
    let cy = top_margin + avail_h / 2.0;
    ((w - side_margin * 2.0).max(120.0), avail_h, cy)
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
    // Set from the viewport at layout() time — corner()/lane_mid() don't
    // receive the viewport directly, so this is how they learn which
    // orientation FigureEight (the one orientation-adaptive shape) should
    // render as.
    pub is_portrait: bool,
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
            is_portrait: true,
        }
    }

    pub fn layout(&mut self, viewport: Viewport) {
        self.cx = viewport.w / 2.0;
        self.is_portrait = viewport.h >= viewport.w;
        let (avail_w, avail_h, cy) = available_play_area(viewport);
        self.cy = cy;
        let (ext_mx, ext_my) = shape_extent(self.shape, self.is_portrait);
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
        let mul = shape_mul(self.shape, a, self.is_portrait);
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
        let mul = shape_mul(self.shape, a, self.is_portrait);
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

    // shape_mul must stay positive and finite everywhere for every shape —
    // a zero or negative multiplier collapses a corner onto (or past) the
    // tube's own center, and a non-finite one breaks layout/rendering.
    #[test]
    fn every_shape_stays_positive_and_finite_across_a_full_sweep() {
        let steps = 360;
        for &shape in SHAPES.iter().chain(WIDE_SHAPES.iter()) {
            for &is_portrait in &[true, false] {
                for i in 0..steps {
                    let angle = (i as f32 / steps as f32) * PI * 2.0;
                    let mul = shape_mul(shape, angle, is_portrait);
                    assert!(mul.is_finite(), "{shape:?} at angle {angle} was non-finite");
                    assert!(mul > 0.0, "{shape:?} at angle {angle} was <= 0: {mul}");
                }
            }
        }
    }

    #[test]
    fn triangle_and_hexagon_are_widest_at_their_vertices() {
        // n_gon_mul should be exactly 1.0 at a vertex and cos(pi/n) (< 1) at
        // the midpoint of an edge, for both n=3 and n=6.
        assert!((shape_mul(Shape::Triangle, 0.0, true) - 1.0).abs() < 1e-4);
        let tri_edge_mid = PI / 3.0; // sector = 2pi/3, so half-sector = pi/3
        assert!(shape_mul(Shape::Triangle, tri_edge_mid, true) < 1.0);

        assert!((shape_mul(Shape::Hexagon, 0.0, true) - 1.0).abs() < 1e-4);
        let hex_edge_mid = PI / 6.0; // sector = pi/3, so half-sector = pi/6
        assert!(shape_mul(Shape::Hexagon, hex_edge_mid, true) < 1.0);
    }

    #[test]
    fn cross_is_narrow_on_the_diagonals_and_full_length_on_the_axes() {
        let on_axis = shape_mul(Shape::Cross, 0.0, true);
        let on_diagonal = shape_mul(Shape::Cross, PI / 4.0, true);
        assert!(
            on_axis > on_diagonal,
            "cross arm tip ({on_axis}) should reach farther than the notch between arms ({on_diagonal})"
        );
    }

    #[test]
    fn figure_eight_is_vertical_in_portrait_and_horizontal_otherwise() {
        // Portrait: pinch on the horizontal axis (left/right), bulge top/bottom.
        let pinch_portrait = shape_mul(Shape::FigureEight, 0.0, true); // left/right
        let bulge_portrait = shape_mul(Shape::FigureEight, PI / 2.0, true); // top/bottom
        assert!(pinch_portrait < bulge_portrait);
        assert!(pinch_portrait > 0.0, "pinch must stay above zero to avoid a degenerate zero-width lane");
        assert!((bulge_portrait - 1.0).abs() < 1e-4);

        // Landscape: the same curve rotated 90 degrees — bulge on the
        // horizontal axis now, pinch top/bottom.
        let bulge_landscape = shape_mul(Shape::FigureEight, 0.0, false); // left/right
        let pinch_landscape = shape_mul(Shape::FigureEight, PI / 2.0, false); // top/bottom
        assert!(pinch_landscape < bulge_landscape);
        assert!((bulge_landscape - 1.0).abs() < 1e-4);
    }

    #[test]
    fn lens_is_wide_on_the_horizontal_axis_and_narrow_on_the_vertical() {
        let horizontal = shape_mul(Shape::Lens, 0.0, true);
        let vertical = shape_mul(Shape::Lens, PI / 2.0, true);
        assert!(horizontal > vertical);
    }

    #[test]
    fn bowtie_is_full_length_on_the_horizontal_axis_and_pinched_vertically() {
        let horizontal = shape_mul(Shape::Bowtie, 0.0, true);
        let vertical = shape_mul(Shape::Bowtie, PI / 2.0, true);
        assert!((horizontal - 1.0).abs() < 1e-4);
        assert!(vertical < 0.3);
    }

    #[test]
    fn wide_shapes_only_appear_in_the_level_rotation_outside_portrait() {
        let total_levels = (SHAPES.len() + WIDE_SHAPES.len()) as u32;
        let mut saw_wide_in_portrait = false;
        let mut saw_wide_in_landscape = false;
        for level in 1..=(total_levels * 2) {
            if WIDE_SHAPES.contains(&shape_for_level(level, true)) {
                saw_wide_in_portrait = true;
            }
            if WIDE_SHAPES.contains(&shape_for_level(level, false)) {
                saw_wide_in_landscape = true;
            }
        }
        assert!(!saw_wide_in_portrait, "WIDE_SHAPES must never be selected in portrait");
        assert!(saw_wide_in_landscape, "WIDE_SHAPES should appear somewhere in the landscape rotation");
    }
}
