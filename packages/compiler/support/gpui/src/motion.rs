//! What root motion (`def.view.motion`) does on GPUI.
//!
//! GPUI has no CSS transform for a whole subtree. This module moves the painted root box and
//! its material, pulls it towards the pointer and lights it, while layout, hit testing and
//! accessibility keep the laid-out bounds. The spring and touch numbers follow the portable
//! model in `packages/core` and the Web root-motion host.

use crate::{
    glass::{Candidate, Glass, Preferences, Scheme},
    source::painted,
    B, G, I,
};
use gpui::{accesskit as ak, *};
use image::RgbaImage;
use std::{panic::Location, sync::Arc, time::Instant};

const PI: f64 = std::f64::consts::PI;

/// Damped spring towards a target, in the units of the caller.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Spring {
    /// Seconds of one undamped oscillation.
    pub response: f64,
    /// Damping ratio; 1 is critical.
    pub damping: f64,
}
impl Spring {
    pub const fn new(response: f64, damping: f64) -> Self {
        Self { response, damping }
    }
}

/// Position and velocity of a spring.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct SpringState {
    pub position: f64,
    pub velocity: f64,
}
impl SpringState {
    pub const fn new(position: f64, velocity: f64) -> Self {
        Self { position, velocity }
    }
    const STILL: Self = Self {
        position: 0.0,
        velocity: 0.0,
    };
    const FULL: Self = Self {
        position: 1.0,
        velocity: 0.0,
    };
}

fn valid_spring(spring: Spring) -> bool {
    spring.response.is_finite()
        && spring.response > 0.0
        && spring.damping.is_finite()
        && spring.damping > 0.0
}

/// The exact solution while the target stays the same, so the frame rate changes nothing.
pub fn advance_spring(
    state: SpringState,
    target: f64,
    spring: Spring,
    seconds: f64,
) -> SpringState {
    let Spring { response, damping } = spring;
    let values = [
        state.position,
        state.velocity,
        target,
        response,
        damping,
        seconds,
    ];
    assert!(
        values.iter().all(|value| value.is_finite())
            && response > 0.0
            && damping > 0.0
            && seconds >= 0.0,
        "[spring] Invalid input"
    );
    let omega = 2.0 * PI / response;
    let decay = damping * omega;
    let x = state.position - target;
    let push = state.velocity + decay * x;
    let (c, s, dc, ds);
    if (damping - 1.0).abs() < 1e-6 {
        c = (-decay * seconds).exp();
        s = c * seconds;
        dc = -decay * c;
        ds = c - decay * s;
    } else if damping < 1.0 {
        let w = omega * (1.0 - damping * damping).sqrt();
        let e = (-decay * seconds).exp();
        c = e * (w * seconds).cos();
        s = e * (w * seconds).sin() / w;
        dc = -decay * c - w * w * s;
        ds = c - decay * s;
    } else {
        let w = omega * (damping * damping - 1.0).sqrt();
        let slow = ((w - decay) * seconds).exp();
        let fast = ((-w - decay) * seconds).exp();
        c = (slow + fast) / 2.0;
        s = (slow - fast) / (2.0 * w);
        dc = -decay * c + w * w * s;
        ds = c - decay * s;
    }
    SpringState {
        position: target + x * c + push * s,
        velocity: x * dc + push * ds,
    }
}

fn is_at_rest(state: SpringState, target: f64, tolerance: SpringState) -> bool {
    (state.position - target).abs() <= tolerance.position
        && state.velocity.abs() <= tolerance.velocity
}

const AT_REST: SpringState = SpringState {
    position: 1e-4,
    velocity: 2e-3,
};
/// One step of an 8-bit channel: what is left cannot be seen.
const FADE_AT_REST: SpringState = SpringState {
    position: 1.0 / 256.0,
    velocity: 0.1,
};
const PULL_AT_REST: SpringState = SpringState {
    position: 0.01,
    velocity: 0.1,
};

mod touch {
    pub(super) const PULL_SPRING: super::Spring = super::Spring::new(0.42, 0.7);
    pub(super) const PULL_BACK_SHORT: super::Spring = super::Spring::new(0.42, 0.36);
    pub(super) const PULL_BACK_LONG: super::Spring = super::Spring::new(0.38, 0.6);
    pub(super) const PULL_BACK_FROM: f64 = 120.0;
    pub(super) const PULL_INSIDE: f64 = 0.000094;
    pub(super) const PULL_OUTSIDE: f64 = 0.00041;
    pub(super) const PULL_SIDE: f64 = 82.0;
    pub(super) const PULL_TALL: f64 = 1.49;
    pub(super) const PULL_ROUND: f64 = 0.94;
    pub(super) const SPOT: f64 = 1.5;
    pub(super) const SPOT_LIMIT: f64 = 160.0;
    pub(super) const EVEN_LIGHT: f64 = 0.265;
    pub(super) const EVEN_DARK: f64 = 0.085;
    pub(super) const EVEN_TINTED: f64 = 0.0;
    pub(super) const WHITE_MOST: f64 = 0.37;
    pub(super) const WHITE_FALL: f64 = 0.15;
    pub(super) const BASE_LIGHT: [f64; 3] = [202.0, 202.0, 202.0];
    pub(super) const BASE_DARK: [f64; 3] = [87.0, 87.0, 87.0];
    pub(super) const FILL_GAIN: f64 = 1.125;
    pub(super) const LABEL_LIGHT: f64 = 0.75;
    pub(super) const LABEL_WHITE_LIGHT: f64 = 0.17;
    pub(super) const LABEL_DARK: f64 = 1.0;
    pub(super) const LABEL_WHITE_DARK: f64 = 0.0;
    pub(super) const BELL: f64 = 1.1;
    pub(super) const STRENGTH_FULL: f64 = 82.0;
    pub(super) const STRENGTH_WEAK: f64 = 154.0;
    pub(super) const STRENGTH_LEAST: f64 = 0.3;
    pub(super) const APPEAR: f64 = 0.02;
    pub(super) const FAR_WAY: f64 = 68.0;
    pub(super) const FAR_SIZE: f64 = 4.0;
    pub(super) const FAR_STRENGTH: f64 = 0.5;
    pub(super) const FAR_DELAY: f64 = 0.08;
    pub(super) const SPOT_SPRING: super::Spring = super::Spring::new(0.5, 1.0);
    pub(super) const SPREAD_SIZE: f64 = 4.0;
    pub(super) const SPREAD_TIME: f64 = 0.135;
    pub(super) const EVEN_STAY: f64 = 0.67;
    pub(super) const EVEN_GO: f64 = 0.07;
}

fn js_sign(value: f64) -> f64 {
    if value.is_nan() {
        f64::NAN
    } else if value > 0.0 {
        1.0
    } else if value < 0.0 {
        -1.0
    } else {
        0.0
    }
}

fn touch_give(width: f64, height: f64) -> f64 {
    let share = (touch::PULL_SIDE / width.max(height).max(1.0)).min(1.0);
    if (width - height).abs() < 1.0 {
        touch::PULL_ROUND * share
    } else if height > width {
        share.powf(touch::PULL_TALL)
    } else {
        share
    }
}

fn touch_back(longest: f64) -> Spring {
    if longest < touch::PULL_BACK_FROM {
        touch::PULL_BACK_SHORT
    } else {
        touch::PULL_BACK_LONG
    }
}

fn touch_pull(d: f64, side: f64, held: f64, give: f64, from: f64) -> f64 {
    let way = d.abs();
    let inside = way.min((held / 2.0 - js_sign(d) * from).max(0.0));
    js_sign(d) * side * give * (touch::PULL_INSIDE * inside + touch::PULL_OUTSIDE * (way - inside))
}

fn touch_spot(shortest: f64) -> f64 {
    (touch::SPOT * shortest).min(touch::SPOT_LIMIT)
}

fn touch_strength(longest: f64) -> f64 {
    let share = ((longest - touch::STRENGTH_FULL) / (touch::STRENGTH_WEAK - touch::STRENGTH_FULL))
        .max(0.0)
        .min(1.0);
    1.0 + (touch::STRENGTH_LEAST - 1.0) * share
}

/// What the light does to one kind of root.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TouchLook {
    /// Share of white across the whole shape.
    pub even: f64,
    /// Colour of the shape while held, in sRGB levels of 255.
    pub base: [f64; 3],
    /// Whether that colour differs from the one at rest.
    pub filled: bool,
    /// Opacity of the label while held, and white in it under a full spot.
    pub label: f64,
    pub label_white: f64,
}
impl Default for TouchLook {
    fn default() -> Self {
        touch_look(false, false, None)
    }
}

fn touch_look(dark: bool, tinted: bool, base: Option<[f64; 3]>) -> TouchLook {
    let even = if tinted {
        touch::EVEN_TINTED
    } else if dark {
        touch::EVEN_DARK
    } else {
        touch::EVEN_LIGHT
    };
    let filled = tinted && base.is_some();
    let base = if filled {
        let base = base.unwrap();
        [
            (base[0] * touch::FILL_GAIN).min(255.0),
            (base[1] * touch::FILL_GAIN).min(255.0),
            (base[2] * touch::FILL_GAIN).min(255.0),
        ]
    } else {
        base.unwrap_or(if dark {
            touch::BASE_DARK
        } else {
            touch::BASE_LIGHT
        })
    };
    let (label, label_white) = if dark {
        (touch::LABEL_DARK, touch::LABEL_WHITE_DARK)
    } else {
        (touch::LABEL_LIGHT, touch::LABEL_WHITE_LIGHT)
    };
    TouchLook {
        even,
        base,
        filled,
        label,
        label_white,
    }
}

fn touch_white(look: &TouchLook, r: f64, strength: f64, even: f64) -> ([f64; 3], f64) {
    let bell = strength * (-(r * r) / (2.0 * touch::BELL * touch::BELL)).exp();
    let share = |base: f64| {
        look.even * even + bell * (touch::WHITE_MOST - touch::WHITE_FALL * (base / 255.0).powi(2))
    };
    let opacity = look
        .base
        .iter()
        .map(|base| share(*base))
        .fold(f64::NEG_INFINITY, f64::max);
    let channel = |base: f64| {
        if opacity > 0.0 {
            base + (share(base) / opacity) * (255.0 - base)
        } else {
            255.0
        }
    };
    (
        [
            channel(look.base[0]),
            channel(look.base[1]),
            channel(look.base[2]),
        ],
        opacity,
    )
}

/// The white over the fill, for a spot at `x`, `y` on a shape with this shorter side.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GlowPaint {
    pub x: f64,
    pub y: f64,
    pub box_width: f64,
    pub box_height: f64,
    pub radius: f64,
    pub strength: f64,
    /// White across the spot for the light layer.
    pub even: f64,
    /// Raw share across the whole shape for the brighter fill.
    pub fill_even: f64,
    pub look: TouchLook,
}

/// The course of the light on one part. It holds no element and no clock.
#[derive(Clone, Debug, PartialEq)]
pub struct TouchLight {
    strength: SpringState,
    size: SpringState,
    target: f64,
    far: Option<f64>,
    age: f64,
    gone: Option<f64>,
    from: f64,
    left: f64,
    on: bool,
    look: TouchLook,
}
impl Default for TouchLight {
    fn default() -> Self {
        Self {
            strength: SpringState::default(),
            size: SpringState::FULL,
            target: 0.0,
            far: None,
            age: 0.0,
            gone: None,
            from: 0.0,
            left: 1.0,
            on: false,
            look: TouchLook::default(),
        }
    }
}
impl TouchLight {
    pub fn on(&self) -> bool {
        self.on
    }
    pub fn strength(&self) -> f64 {
        if !self.on {
            return 0.0;
        }
        let shown = if self.gone.is_none() {
            1.0 - (1.0 - self.from) * (-self.age / touch::APPEAR).exp()
        } else {
            1.0
        };
        self.strength.position.max(0.0) * shown
    }
    /// Opacity of the label, and white in it.
    pub fn label(&self) -> (f64, f64) {
        let held = if !self.on || self.target <= 0.0 {
            0.0
        } else if self.gone.is_none() {
            1.0
        } else {
            advance_spring(
                SpringState::FULL,
                0.0,
                touch::SPOT_SPRING,
                self.gone.unwrap(),
            )
            .position
        };
        (
            1.0 - (1.0 - self.look.label) * held,
            self.look.label_white * self.strength(),
        )
    }
    pub fn press(&mut self, level: f64, longest: f64, look: TouchLook) {
        self.look = look;
        let target = level * touch_strength(longest);
        self.from = if self.on && target > 0.0 {
            (self.strength() / target).min(1.0)
        } else {
            0.0
        };
        self.target = target;
        self.strength = SpringState::new(target, 0.0);
        self.size = SpringState::FULL;
        self.far = None;
        self.age = 0.0;
        self.gone = None;
        self.on = true;
    }
    /// The finger is this far from the pressed point. The change stays when it comes back.
    pub fn reach(&mut self, way: f64) -> bool {
        if self.far.is_some() || self.gone.is_some() || !self.on || way <= touch::FAR_WAY {
            return false;
        }
        self.far = Some(0.0);
        true
    }
    pub fn release(&mut self) {
        if !self.on || self.gone.is_some() {
            return;
        }
        self.strength = SpringState::new(self.strength(), 0.0);
        self.left = self.size.position;
        self.gone = Some(0.0);
    }
    pub fn clear(&mut self) {
        self.on = false;
        self.gone = None;
    }
    /// Whether the next frame can look different.
    pub fn moves(&self) -> bool {
        if !self.on {
            return false;
        }
        if self.gone.is_some() || self.age < 6.0 * touch::APPEAR {
            return true;
        }
        self.far.is_some()
            && !(is_at_rest(self.strength, self.target * touch::FAR_STRENGTH, AT_REST)
                && is_at_rest(self.size, touch::FAR_SIZE, AT_REST))
    }
    pub fn advance(&mut self, seconds: f64) {
        if !self.on {
            return;
        }
        self.age += seconds;
        if let Some(gone) = self.gone {
            self.strength = advance_spring(self.strength, 0.0, touch::SPOT_SPRING, seconds);
            let next = gone + seconds;
            if next >= touch::EVEN_STAY + touch::EVEN_GO {
                self.clear();
            } else {
                self.gone = Some(next);
            }
        } else if let Some(before) = self.far {
            self.far = Some(before + seconds);
            let far = self.far.unwrap();
            let since = (far - before.max(touch::FAR_DELAY)).max(0.0);
            let aim = self.target * touch::FAR_STRENGTH;
            self.strength = advance_spring(self.strength, aim, touch::SPOT_SPRING, since);
            self.size = advance_spring(self.size, touch::FAR_SIZE, touch::SPOT_SPRING, since);
        }
    }
    /// The white over the fill, for a spot at `x`, `y` on a shape with this shorter side.
    pub fn paint(&self, x: f64, y: f64, shortest: f64) -> GlowPaint {
        let mut size = self.size.position;
        let mut even = 1.0 - (1.0 - self.from) * (-self.age / touch::APPEAR).exp();
        if let Some(gone) = self.gone {
            size = touch::SPREAD_SIZE
                + (self.left - touch::SPREAD_SIZE) * (-gone / touch::SPREAD_TIME).exp();
            even = ((touch::EVEN_STAY + touch::EVEN_GO - gone) / touch::EVEN_GO)
                .max(0.0)
                .min(1.0);
        }
        let radius = touch_spot(shortest) * size / 2.0;
        GlowPaint {
            x,
            y,
            box_width: 0.0,
            box_height: 0.0,
            radius,
            strength: self.strength(),
            even: even * (self.target * 1e3).min(1.0),
            fill_even: even,
            look: self.look,
        }
    }
}

/// Root motion arguments of one root.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spec {
    pub scale: f64,
    pub response: f64,
    pub damping: f64,
    pub grow: f64,
    pub pull: Option<f64>,
    pub light: Option<f64>,
    pub opacity: f64,
    pub grow_across: Option<f64>,
}
impl Default for Spec {
    fn default() -> Self {
        Self {
            scale: 1.0,
            response: 0.0,
            damping: 0.0,
            grow: 0.0,
            pull: None,
            light: None,
            opacity: 1.0,
            grow_across: None,
        }
    }
}

/// The painted state of the root this frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Frame {
    pub size: f64,
    pub across: f64,
    pub down: f64,
    pub offset_x: f64,
    pub offset_y: f64,
    pub opacity: f64,
    pub lit: bool,
    pub running: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Point2 {
    x: f64,
    y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Contact {
    from: Point2,
    at: Point2,
    middle: Point2,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Pending {
    spec: Spec,
    reduced: bool,
}

/// Moves the painted size of one root with a spring, pulls it towards the pointer that holds it
/// and lights it there. It holds no element; the element wrapper feeds and reads it.
pub struct RootMotion {
    target: f64,
    scale: f64,
    grow: f64,
    grow_across: Option<f64>,
    /// Growth of width and height, as shares of the growth of the longer side.
    lean: Point2,
    spring: Spring,
    state: SpringState,
    fade: SpringState,
    opacity: f64,
    known: bool,
    lit: bool,
    time: Instant,
    running: bool,
    pull: f64,
    /// Whether the part gives way to a finger at all.
    pulls: bool,
    light: f64,
    watches: bool,
    contact: Option<Contact>,
    /// What the part asked for after the pointer had left it.
    later: Option<Pending>,
    pull_x: SpringState,
    pull_y: SpringState,
    /// Leads the pull back.
    back: Spring,
    glow: TouchLight,
    /// Place of the spot in layout px, kept while the light fades.
    spot: Point2,
    look: TouchLook,
    width: f64,
    height: f64,
    left: bool,
    opacity_written: bool,
}

fn same_value(a: f64, b: f64) -> bool {
    if a.is_nan() && b.is_nan() {
        true
    } else {
        a.to_bits() == b.to_bits()
    }
}
fn same_option(a: Option<f64>, b: Option<f64>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(a), Some(b)) => same_value(a, b),
        _ => false,
    }
}
fn share(value: f64) -> f64 {
    if value > 0.0 {
        value.min(1.0)
    } else {
        0.0
    }
}

impl RootMotion {
    pub fn new(now: Instant) -> Self {
        Self {
            target: 1.0,
            scale: 1.0,
            grow: 0.0,
            grow_across: None,
            lean: Point2 { x: 1.0, y: 1.0 },
            spring: Spring::default(),
            state: SpringState::FULL,
            fade: SpringState::FULL,
            opacity: 1.0,
            known: false,
            lit: false,
            time: now,
            running: false,
            pull: 0.0,
            pulls: false,
            light: 0.0,
            watches: false,
            contact: None,
            later: None,
            pull_x: SpringState::STILL,
            pull_y: SpringState::STILL,
            back: touch::PULL_BACK_SHORT,
            glow: TouchLight::default(),
            spot: Point2::default(),
            look: TouchLook::default(),
            width: 0.0,
            height: 0.0,
            left: true,
            opacity_written: false,
        }
    }
    pub fn position(&self) -> f64 {
        self.state.position
    }
    pub fn velocity(&self) -> f64 {
        self.state.velocity
    }
    pub fn target(&self) -> f64 {
        self.target
    }
    pub fn pull_position(&self) -> Point2 {
        Point2 {
            x: self.pull_x.position,
            y: self.pull_y.position,
        }
    }
    pub fn glow(&self) -> &TouchLight {
        &self.glow
    }
    pub fn has_contact(&self) -> bool {
        self.contact.is_some()
    }
    pub fn running(&self) -> bool {
        self.running || self.glow.moves()
    }
    pub fn look(&self) -> TouchLook {
        self.look
    }
    fn wake(&mut self, now: Instant) {
        if !self.running {
            self.running = true;
            self.time = now;
        }
    }
    fn fades(&self) -> bool {
        !is_at_rest(self.fade, self.opacity, FADE_AT_REST)
    }
    fn gone(&self) -> bool {
        self.opacity == 0.0 && self.fade.position <= FADE_AT_REST.position
    }
    fn springs(&self) -> bool {
        valid_spring(self.spring)
    }
    fn moves(&self, reduced: bool) -> bool {
        self.springs() && !reduced
    }

    /// The next painted frame's motion values.
    pub fn sync(
        &mut self,
        spec: Spec,
        look: TouchLook,
        reduced: bool,
        width: f64,
        height: f64,
        now: Instant,
    ) {
        self.width = width.max(0.0);
        self.height = height.max(0.0);
        self.look = look;
        if !self.watches && (spec.pull.is_some() || spec.light.is_some()) {
            self.watches = true;
        }
        // A mouse that leaves the part ends its pressed state. The body stays with the finger
        // until the pointer goes up, as it does under a touch.
        let answers = spec.pull.unwrap_or(0.0) > 0.0 || spec.light.unwrap_or(0.0) > 0.0;
        if self.contact.is_some() && !answers && (self.pull > 0.0 || self.light > 0.0) && self.left
        {
            self.later = Some(Pending { spec, reduced });
            return;
        }
        self.later = None;
        self.pull = share(spec.pull.unwrap_or(0.0));
        self.pulls = spec.pull.is_some();
        let light = share(spec.light.unwrap_or(0.0));
        self.touch(light, look, now);
        let first = !self.known;
        if !first
            && same_value(spec.scale, self.scale)
            && same_value(spec.grow, self.grow)
            && same_value(spec.opacity, self.opacity)
            && same_option(spec.grow_across, self.grow_across)
            && spec.response == self.spring.response
            && spec.damping == self.spring.damping
        {
            return;
        }
        self.known = true;
        self.scale = spec.scale;
        self.grow = spec.grow;
        self.opacity = share(spec.opacity);
        self.grow_across = spec.grow_across;
        self.spring = Spring::new(spec.response, spec.damping);
        let target = self.aim();
        self.target = target;
        // What the element shows first is no movement.
        if first || !(self.moves(reduced) || (self.springs() && self.fades())) {
            self.settle(now);
            return;
        }
        if !self.running() && is_at_rest(self.state, target, AT_REST) && !self.fades() {
            return;
        }
        self.wake(now);
    }

    fn aim(&mut self) -> f64 {
        let mut side = 0.0;
        if self.grow != 0.0 {
            side = self.width.max(self.height);
            self.back = touch_back(side);
            let across = match self.grow_across {
                Some(across) => {
                    let value = across * side / self.width.min(self.height) / self.grow;
                    if value.is_finite() {
                        value
                    } else {
                        1.0
                    }
                }
                None => 1.0,
            };
            self.lean = if self.width < self.height {
                Point2 { x: across, y: 1.0 }
            } else {
                Point2 { x: 1.0, y: across }
            };
        }
        let size = self.scale
            * (if side > 0.0 {
                1.0 + self.grow / side
            } else {
                1.0
            });
        if size.is_finite() && size >= 0.0 {
            size
        } else {
            1.0
        }
    }

    fn touch(&mut self, light: f64, look: TouchLook, now: Instant) -> bool {
        self.light = light;
        if light > 0.0 && self.contact.is_some() {
            if self.lit {
                return false;
            }
            self.lit = true;
            self.glow.press(light, self.width.max(self.height), look);
        } else if self.lit {
            self.lit = false;
            self.glow.release();
        } else {
            return false;
        }
        self.wake(now);
        true
    }

    fn way(&self) -> Point2 {
        match self.contact {
            Some(contact) => Point2 {
                x: contact.at.x - contact.from.x,
                y: contact.at.y - contact.from.y,
            },
            None => Point2::default(),
        }
    }

    fn lead(&mut self) -> Point2 {
        let Some(contact) = self.contact else {
            return Point2::default();
        };
        if self.pull <= 0.0 {
            return Point2::default();
        }
        let give = touch_give(self.width, self.height);
        self.back = touch_back(self.width.max(self.height));
        let way = self.way();
        let lead = |d: f64, side: f64, start: f64| {
            self.pull * touch_pull(d, side, side * self.target, give, start)
        };
        Point2 {
            x: lead(way.x, self.width, contact.from.x - contact.middle.x),
            y: lead(way.y, self.height, contact.from.y - contact.middle.y),
        }
    }

    fn frame_state(&mut self) -> Frame {
        let size = self.state.position.max(0.0);
        let pull_x = self.pull_x.position;
        let pull_y = self.pull_y.position;
        let lit = self.glow.on();
        let fade = self.fade.position.max(0.0).min(1.0);
        let mut across = 1.0 + (size - 1.0) * self.lean.x;
        let mut down = 1.0 + (size - 1.0) * self.lean.y;
        if pull_x != 0.0 || pull_y != 0.0 {
            let a0 = 1.0 + pull_x.abs() / (self.width * across);
            let b0 = 1.0 + pull_y.abs() / (self.height * down);
            let a = if a0 == 0.0 || a0.is_nan() { 1.0 } else { a0 };
            let b = if b0 == 0.0 || b0.is_nan() { 1.0 } else { b0 };
            across = across * a / b;
            down = down * b / a;
        }
        if lit {
            if let Some(contact) = self.contact {
                let place = |way: f64, side: f64| {
                    let raw = side / 2.0 + way;
                    let raw = if raw.is_nan() { 0.0 } else { raw };
                    raw.max(0.0).min(side)
                };
                self.spot = Point2 {
                    x: place(contact.at.x - contact.middle.x, self.width),
                    y: place(contact.at.y - contact.middle.y, self.height),
                };
            }
        }
        Frame {
            size,
            across,
            down,
            offset_x: pull_x,
            offset_y: pull_y,
            opacity: fade,
            lit,
            running: self.running(),
        }
    }

    pub fn frame(&mut self) -> Frame {
        self.frame_state()
    }

    pub fn glow_paint(&self) -> Option<GlowPaint> {
        if !self.glow.on() {
            return None;
        }
        let mut paint = self
            .glow
            .paint(self.spot.x, self.spot.y, self.width.min(self.height));
        paint.box_width = self.width;
        paint.box_height = self.height;
        Some(paint)
    }

    fn rest(&mut self, lead: Point2) {
        self.state = SpringState::new(self.target, 0.0);
        self.fade = SpringState::new(self.opacity, 0.0);
        self.pull_x = SpringState::new(lead.x, 0.0);
        self.pull_y = SpringState::new(lead.y, 0.0);
    }

    fn settle(&mut self, now: Instant) {
        self.running = false;
        self.rest(Point2::default());
        if self.glow.moves() {
            self.wake(now);
        }
    }

    pub fn step(&mut self, now: Instant, reduced: bool, width: f64, height: f64) -> Frame {
        self.width = width.max(0.0);
        self.height = height.max(0.0);
        self.running = false;
        let seconds = now.saturating_duration_since(self.time).as_secs_f64();
        self.time = now;
        if self.contact.is_some() {
            let way = self.way();
            self.glow.reach(way.x.hypot(way.y));
        }
        self.glow.advance(seconds);
        let lead = if self.moves(reduced) {
            Some(self.lead())
        } else {
            None
        };
        self.fade = if self.springs() && self.fades() {
            advance_spring(self.fade, self.opacity, self.spring, seconds)
        } else {
            SpringState::new(self.opacity, 0.0)
        };
        if self.gone() {
            self.fade = SpringState::STILL;
        }
        if let Some(lead) = lead {
            // Size and place of a long shape come back together, calmer than a short one.
            let calm = self.pulls && self.grow == 0.0 && self.back == touch::PULL_BACK_LONG;
            let size_spring = if calm { self.back } else { self.spring };
            self.state = advance_spring(self.state, self.target, size_spring, seconds);
            let spring = if self.contact.is_some() && self.pull > 0.0 {
                touch::PULL_SPRING
            } else {
                self.back
            };
            self.pull_x = advance_spring(self.pull_x, lead.x, spring, seconds);
            self.pull_y = advance_spring(self.pull_y, lead.y, spring, seconds);
        }
        let still = match lead {
            None => true,
            Some(lead) => {
                is_at_rest(self.state, self.target, AT_REST)
                    && is_at_rest(self.pull_x, lead.x, PULL_AT_REST)
                    && is_at_rest(self.pull_y, lead.y, PULL_AT_REST)
            }
        };
        if self.gone() || (still && !self.fades()) {
            self.rest(lead.unwrap_or_default());
            if self.glow.moves() {
                self.running = true;
                self.time = now;
            }
        } else {
            if lead.is_none() {
                self.state = SpringState::new(self.target, 0.0);
                self.pull_x = SpringState::STILL;
                self.pull_y = SpringState::STILL;
            }
            self.running = true;
            self.time = now;
        }
        self.frame_state()
    }

    /// Remembers a primary press on the root at layout-local `x`, `y`.
    pub fn pointer_down(&mut self, x: f64, y: f64, look: TouchLook, now: Instant) -> bool {
        let from = Point2 { x, y };
        let middle = Point2 {
            x: self.width / 2.0,
            y: self.height / 2.0,
        };
        self.contact = Some(Contact {
            from,
            at: from,
            middle,
        });
        self.left = false;
        let light = self.light;
        self.touch(light, look, now)
    }

    pub fn pointer_move(&mut self, x: f64, y: f64, now: Instant) -> bool {
        let Some(contact) = self.contact.as_mut() else {
            return false;
        };
        contact.at = Point2 { x, y };
        if self.pull > 0.0 || self.light > 0.0 {
            self.wake(now);
            true
        } else {
            false
        }
    }

    /// Ends the press, lets the held values go and applies what arrived after the pointer left.
    pub fn pointer_up(&mut self, now: Instant) -> bool {
        if self.contact.take().is_none() {
            return false;
        }
        let look = self.look;
        let light = self.light;
        self.touch(light, look, now);
        if let Some(pending) = self.later.take() {
            let (width, height) = (self.width, self.height);
            self.sync(pending.spec, look, pending.reduced, width, height, now);
        }
        self.wake(now);
        true
    }

    /// Whether the pointer is over the root, as `:hover` would report it.
    pub fn set_over(&mut self, over: bool) -> bool {
        let next = !over;
        let changed = self.left != next;
        self.left = next;
        changed
    }
}

// ---------------------------------------------------------------------------
// Element integration
// ---------------------------------------------------------------------------

const LABEL_STOPS: usize = 13;

#[derive(Clone, Copy, Debug, PartialEq)]
struct LightKey {
    glow: GlowPaint,
    draw_w: f64,
    draw_h: f64,
    across: f64,
    down: f64,
    surface_opacity: f32,
    tex_w: u32,
    tex_h: u32,
}

struct MotionState {
    model: RootMotion,
    light_key: Option<LightKey>,
    light_image: Option<Arc<RenderImage>>,
    /// Layout bounds of the last prepared frame, so the next frame can style the root
    /// before its text is measured.
    bounds: Option<B>,
}
impl MotionState {
    fn new(now: Instant) -> Self {
        Self {
            model: RootMotion::new(now),
            light_key: None,
            light_image: None,
            bounds: None,
        }
    }
}

/// What the element's own style asked for before root motion writes over it.
struct Baseline {
    radii: Corners<Pixels>,
    corners: CornersRefinement<AbsoluteLength>,
    background: Option<Fill>,
    opacity: Option<f32>,
    text: Hsla,
}
impl Baseline {
    fn read(style: &StyleRefinement, window: &Window) -> Self {
        Self {
            radii: style_radii(style, window.rem_size()),
            corners: style.corner_radii.clone(),
            background: style.background.clone(),
            opacity: style.opacity,
            text: style
                .text
                .color
                .unwrap_or_else(|| window.text_style().color),
        }
    }
    fn look_background(&self) -> Option<Background> {
        self.background.as_ref().and_then(Fill::color)
    }
}

/// A frame prepared during layout so the root's text runs see the current label colour.
pub struct Prepared {
    bounds: B,
    plan: PaintPlan,
    baseline: Baseline,
    look: TouchLook,
}

fn apply_style(style: &mut StyleRefinement, baseline: &Baseline, plan: &PaintPlan) {
    if plan.rest {
        style.background = baseline.background.clone();
        style.corner_radii = baseline.corners.clone();
        style.opacity = baseline.opacity;
        style.text.color = Some(baseline.text);
    } else {
        style.background = None;
        style.corner_radii = style_corners(plan.radii.clone());
        style.opacity = plan.opacity_override.or(baseline.opacity);
        style.text.color = Some(plan.text_color.unwrap_or(baseline.text));
    }
}

pub struct PaintPlan {
    layout_bounds: B,
    draw_bounds: B,
    radii: Corners<Pixels>,
    background: Option<Background>,
    surface_opacity: f32,
    glow: Option<GlowPaint>,
    light_image: Option<Arc<RenderImage>>,
    opacity_override: Option<f32>,
    text_color: Option<Hsla>,
    across: f64,
    down: f64,
    rest: bool,
    running: bool,
    watches: bool,
    scale_avg: f32,
}

struct MotionCore {
    state: Entity<MotionState>,
    spec: Spec,
}

fn style_radii(style: &StyleRefinement, rem: Pixels) -> Corners<Pixels> {
    let corner =
        |value: Option<AbsoluteLength>| value.map_or(px(0.0), |length| length.to_pixels(rem));
    Corners {
        top_left: corner(style.corner_radii.top_left),
        top_right: corner(style.corner_radii.top_right),
        bottom_right: corner(style.corner_radii.bottom_right),
        bottom_left: corner(style.corner_radii.bottom_left),
    }
}
fn radii_corners(r: Corners<Pixels>) -> Corners<Pixels> {
    Corners {
        top_left: r.top_left,
        top_right: r.top_right,
        bottom_right: r.bottom_right,
        bottom_left: r.bottom_left,
    }
}
fn style_corners(r: Corners<Pixels>) -> CornersRefinement<AbsoluteLength> {
    let corner = |value: Pixels| Some(AbsoluteLength::Pixels(value));
    CornersRefinement {
        top_left: corner(r.top_left),
        top_right: corner(r.top_right),
        bottom_right: corner(r.bottom_right),
        bottom_left: corner(r.bottom_left),
    }
}

fn levels(background: Option<Background>) -> Option<[f64; 3]> {
    let color = background?.as_solid()?;
    let rgba = color.to_rgb();
    if rgba.a == 0.0 {
        return None;
    }
    Some([
        rgba.r as f64 * 255.0,
        rgba.g as f64 * 255.0,
        rgba.b as f64 * 255.0,
    ])
}

fn dark_scheme(window: &Window, cx: &App) -> bool {
    if let Some(preferences) = cx.try_global::<Preferences>() {
        if let Some(scheme) = preferences.scheme {
            return matches!(scheme, Scheme::Dark);
        }
    }
    matches!(
        window.appearance(),
        WindowAppearance::Dark | WindowAppearance::VibrantDark
    )
}

fn read_look(
    background: Option<Background>,
    glass: Option<(Candidate, Option<[f64; 3]>)>,
    window: &Window,
    cx: &App,
) -> TouchLook {
    let style_base = levels(background);
    let (base, tinted) = match glass {
        Some((candidate, fill)) => (fill.or(style_base), candidate.tint),
        None => {
            let tinted = style_base.is_some_and(|base| {
                let max = base[0].max(base[1]).max(base[2]);
                let min = base[0].min(base[1]).min(base[2]);
                max - min > 48.0
            });
            (style_base, tinted)
        }
    };
    touch_look(dark_scheme(window, cx), tinted, base)
}

/// CSS `color-mix(in srgb, color-mix(in srgb, label, white w%) s%, transparent)`.
fn mix_label_color(base: Hsla, solid: f64, white: f64) -> Hsla {
    let base = Rgba::from(base);
    let w = white.max(0.0).min(1.0) as f32;
    let a = base.a + (1.0 - base.a) * w;
    let channel = |value: f32| {
        if a > 0.0 {
            (value * base.a * (1.0 - w) + w) / a
        } else {
            1.0
        }
    };
    let s = solid.max(0.0).min(1.0) as f32;
    Hsla::from(Rgba {
        r: channel(base.r).max(0.0).min(1.0),
        g: channel(base.g).max(0.0).min(1.0),
        b: channel(base.b).max(0.0).min(1.0),
        a: (a * s).max(0.0).min(1.0),
    })
}

fn sample_stops(stops: &[([f64; 3], f64); LABEL_STOPS], r: f64) -> ([f64; 3], f64) {
    let position = if r <= 0.0 {
        0.0
    } else if r >= 3.0 {
        12.0
    } else {
        r * 4.0
    };
    let index = position.floor() as usize;
    if index >= 12 {
        return stops[12];
    }
    let fraction = position - index as f64;
    let (from, a0) = stops[index];
    let (to, a1) = stops[index + 1];
    let alpha = a0 + (a1 - a0) * fraction;
    let channel = |a: f64, b: f64| {
        if alpha > 0.0 {
            (a * a0 + (b * a1 - a * a0) * fraction) / alpha
        } else {
            0.0
        }
    };
    (
        [
            channel(from[0], to[0]),
            channel(from[1], to[1]),
            channel(from[2], to[2]),
        ],
        alpha,
    )
}

fn light_texture(
    glow: &GlowPaint,
    draw_w: f64,
    draw_h: f64,
    across: f64,
    down: f64,
    surface_opacity: f32,
    tex_w: u32,
    tex_h: u32,
) -> RgbaImage {
    let mut image = RgbaImage::new(tex_w, tex_h);
    if glow.radius <= 0.0 || !glow.radius.is_finite() {
        return image;
    }
    let mut stops = [([0.0; 3], 0.0); LABEL_STOPS];
    for (i, stop) in stops.iter_mut().enumerate() {
        *stop = touch_white(&glow.look, i as f64 / 4.0, glow.strength, glow.even);
    }
    let opacity = surface_opacity.max(0.0).min(1.0) as f64;
    for y in 0..tex_h {
        let yd = (y as f64 + 0.5) / tex_h as f64 * draw_h;
        for x in 0..tex_w {
            let xd = (x as f64 + 0.5) / tex_w as f64 * draw_w;
            let lx = if across != 0.0 { xd / across } else { 0.0 };
            let ly = if down != 0.0 { yd / down } else { 0.0 };
            let distance = ((lx - glow.x).powi(2) + (ly - glow.y).powi(2)).sqrt();
            let r = distance / glow.radius;
            let (color, alpha) = sample_stops(&stops, r);
            let alpha = (alpha * opacity).max(0.0).min(1.0);
            let lane = |v: f64| (v.max(0.0).min(255.0)).round() as u8;
            image.put_pixel(
                x,
                y,
                image::Rgba([
                    lane(color[0]),
                    lane(color[1]),
                    lane(color[2]),
                    (alpha * 255.0).round() as u8,
                ]),
            );
        }
    }
    image
}

impl MotionCore {
    fn new(state: Entity<MotionState>, spec: Spec) -> Self {
        Self { state, spec }
    }

    fn prepare(
        &mut self,
        bounds: B,
        baseline: &Baseline,
        look: TouchLook,
        window: &mut Window,
        cx: &mut App,
    ) -> PaintPlan {
        let width = bounds.size.width.as_f32().max(0.0) as f64;
        let height = bounds.size.height.as_f32().max(0.0) as f64;
        let baseline_radii = baseline.radii.clone();
        let baseline_opacity = baseline.opacity;
        let background = baseline.look_background();
        let text_base = baseline.text;
        let reduced = cx.reduce_motion();
        let now = cx.background_executor().now();
        let scale_factor = window.scale_factor().max(0.0) as f64;
        let spec = self.spec;
        let (plan, old_image) = self.state.update(cx, move |state, _| {
            state.bounds = Some(bounds);
            let model = &mut state.model;
            model.sync(spec, look, reduced, width, height, now);
            let frame = if model.running() {
                model.step(now, reduced, width, height)
            } else {
                model.frame()
            };
            let rest = frame.size == 1.0
                && frame.offset_x == 0.0
                && frame.offset_y == 0.0
                && !frame.lit
                && frame.opacity == 1.0;
            let mut old_image = None;
            if rest {
                model.opacity_written = false;
                if let Some(old) = state.light_image.take() {
                    old_image = Some(old);
                }
                state.light_key = None;
                return (
                    PaintPlan {
                        layout_bounds: bounds,
                        draw_bounds: bounds,
                        radii: baseline_radii.clone(),
                        background,
                        surface_opacity: baseline_opacity.unwrap_or(1.0).clamp(0.0, 1.0),
                        glow: None,
                        light_image: None,
                        opacity_override: None,
                        text_color: None,
                        across: 1.0,
                        down: 1.0,
                        rest: true,
                        running: frame.running,
                        watches: model.watches,
                        scale_avg: 1.0,
                    },
                    old_image,
                );
            }
            let across = if frame.across.is_finite() && frame.across >= 0.0 {
                frame.across
            } else {
                1.0
            };
            let down = if frame.down.is_finite() && frame.down >= 0.0 {
                frame.down
            } else {
                1.0
            };
            let draw_w = width * across;
            let draw_h = height * down;
            let bx = bounds.origin.x.as_f32()
                + (width as f32 - draw_w as f32) / 2.0
                + frame.offset_x as f32;
            let by = bounds.origin.y.as_f32()
                + (height as f32 - draw_h as f32) / 2.0
                + frame.offset_y as f32;
            let draw_bounds = Bounds {
                origin: point(px(bx), px(by)),
                size: size(px(draw_w as f32), px(draw_h as f32)),
            };
            let radius_scale = if across == down {
                across
            } else {
                (across * down).sqrt()
            } as f32;
            let scaled = radii_corners(Corners {
                top_left: px(baseline_radii.top_left.as_f32() * radius_scale),
                top_right: px(baseline_radii.top_right.as_f32() * radius_scale),
                bottom_right: px(baseline_radii.bottom_right.as_f32() * radius_scale),
                bottom_left: px(baseline_radii.bottom_left.as_f32() * radius_scale),
            });
            let radii = scaled.clamp_radii_for_quad_size(draw_bounds.size);

            let fade = frame.opacity;
            let (opacity_override, surface_opacity) = if fade != 1.0 || model.opacity_written {
                model.opacity_written = true;
                (Some(fade as f32), fade.clamp(0.0, 1.0) as f32)
            } else {
                (None, baseline_opacity.unwrap_or(1.0).clamp(0.0, 1.0))
            };

            let glow = if frame.lit { model.glow_paint() } else { None };
            let mut light_image = None;
            if let Some(glow) = glow {
                let max_side = draw_w.max(draw_h);
                if max_side > 0.0 && max_side.is_finite() {
                    let density = scale_factor.min(512.0 / max_side).max(0.0);
                    let tex_w = (draw_w * density).round().max(1.0) as u32;
                    let tex_h = (draw_h * density).round().max(1.0) as u32;
                    let key = LightKey {
                        glow,
                        draw_w,
                        draw_h,
                        across,
                        down,
                        surface_opacity,
                        tex_w,
                        tex_h,
                    };
                    if state.light_key.as_ref() != Some(&key) {
                        let rgba = light_texture(
                            &glow,
                            draw_w,
                            draw_h,
                            across,
                            down,
                            surface_opacity,
                            tex_w,
                            tex_h,
                        );
                        let next = painted(rgba);
                        if let Some(old) = state.light_image.replace(next) {
                            old_image = Some(old);
                        }
                        state.light_key = Some(key);
                    }
                    light_image = state.light_image.clone();
                } else if let Some(old) = state.light_image.take() {
                    old_image = Some(old);
                    state.light_key = None;
                }
            } else if let Some(old) = state.light_image.take() {
                old_image = Some(old);
                state.light_key = None;
            }

            let (solid, white) = model.glow.label();
            let text_color = if frame.lit {
                Some(mix_label_color(text_base, solid, white))
            } else {
                None
            };
            let scale_avg = if across == down {
                across
            } else {
                (across * down).sqrt()
            } as f32;
            (
                PaintPlan {
                    layout_bounds: bounds,
                    draw_bounds,
                    radii,
                    background,
                    surface_opacity,
                    glow,
                    light_image,
                    opacity_override,
                    text_color,
                    across,
                    down,
                    rest: false,
                    running: frame.running,
                    watches: model.watches,
                    scale_avg,
                },
                old_image,
            )
        });
        if let Some(old) = old_image {
            let _ = window.drop_image(old);
        }
        if plan.running {
            window.request_animation_frame();
        }
        plan
    }

    fn prepare_in_layout(
        &mut self,
        style: &mut StyleRefinement,
        look: TouchLook,
        window: &mut Window,
        cx: &mut App,
    ) -> Option<Prepared> {
        let bounds = self.state.read_with(cx, |state, _| state.bounds)?;
        let baseline = Baseline::read(style, window);
        let plan = self.prepare(bounds, &baseline, look, window, cx);
        apply_style(style, &baseline, &plan);
        Some(Prepared {
            bounds,
            plan,
            baseline,
            look,
        })
    }
}

fn paint_rim(window: &mut Window, plan: &PaintPlan) {
    let Some(glow) = &plan.glow else { return };
    if !glow.look.filled {
        return;
    }
    let inset_x = plan.across as f32;
    let inset_y = plan.down as f32;
    let bounds = plan.draw_bounds;
    let w = bounds.size.width.as_f32() - 2.0 * inset_x;
    let h = bounds.size.height.as_f32() - 2.0 * inset_y;
    if w <= 0.0 || h <= 0.0 {
        return;
    }
    let alpha = (glow.fill_even * plan.surface_opacity as f64)
        .max(0.0)
        .min(1.0) as f32;
    if alpha <= 0.0 {
        return;
    }
    let inset = (inset_x + inset_y) / 2.0;
    let inner_radii = radii_corners(Corners {
        top_left: px((plan.radii.top_left.as_f32() - inset).max(0.0)),
        top_right: px((plan.radii.top_right.as_f32() - inset).max(0.0)),
        bottom_right: px((plan.radii.bottom_right.as_f32() - inset).max(0.0)),
        bottom_left: px((plan.radii.bottom_left.as_f32() - inset).max(0.0)),
    });
    let inner_size = size(px(w), px(h));
    let radii = inner_radii.clamp_radii_for_quad_size(inner_size);
    let bounds = Bounds {
        origin: point(
            px(bounds.origin.x.as_f32() + inset_x),
            px(bounds.origin.y.as_f32() + inset_y),
        ),
        size: inner_size,
    };
    let color = Rgba {
        r: (glow.look.base[0] / 255.0).clamp(0.0, 1.0) as f32,
        g: (glow.look.base[1] / 255.0).clamp(0.0, 1.0) as f32,
        b: (glow.look.base[2] / 255.0).clamp(0.0, 1.0) as f32,
        a: alpha,
    };
    window.paint_quad(quad(
        bounds,
        radii,
        Background::from(color),
        px(0.0),
        transparent_black(),
        BorderStyle::default(),
    ));
}

fn paint_light(window: &mut Window, plan: &PaintPlan) {
    if let Some(image) = &plan.light_image {
        let _ = window.paint_image(
            plan.draw_bounds,
            plan.draw_bounds,
            plan.radii.clone(),
            image.clone(),
            0,
            false,
        );
    }
}

fn paint_plain_surface(window: &mut Window, plan: &PaintPlan) {
    if let Some(background) = plan.background {
        if plan.surface_opacity > 0.0 {
            window.paint_quad(quad(
                plan.draw_bounds,
                plan.radii.clone(),
                background.opacity(plan.surface_opacity),
                px(0.0),
                transparent_black(),
                BorderStyle::default(),
            ));
        }
    }
    paint_rim(window, plan);
    paint_light(window, plan);
}

fn register_listeners(bounds: B, state: Entity<MotionState>, window: &mut Window) {
    let down = state.clone();
    window.on_mouse_event(move |event: &MouseDownEvent, phase, _window, cx| {
        if phase != DispatchPhase::Capture || event.button != MouseButton::Left {
            return;
        }
        if !bounds.contains(&event.position) {
            return;
        }
        let x = (event.position.x - bounds.origin.x).as_f32() as f64;
        let y = (event.position.y - bounds.origin.y).as_f32() as f64;
        let now = cx.background_executor().now();
        let changed = down.update(cx, |state, cx| {
            let look = state.model.look();
            let changed = state.model.pointer_down(x, y, look, now);
            if changed {
                cx.notify();
            }
            changed
        });
        let _ = changed;
    });
    let moved = state.clone();
    window.on_mouse_event(move |event: &MouseMoveEvent, phase, _window, cx| {
        if phase != DispatchPhase::Capture {
            return;
        }
        let over = bounds.contains(&event.position);
        let x = (event.position.x - bounds.origin.x).as_f32() as f64;
        let y = (event.position.y - bounds.origin.y).as_f32() as f64;
        let now = cx.background_executor().now();
        moved.update(cx, |state, cx| {
            let mut changed = state.model.set_over(over);
            if state.model.has_contact() {
                changed |= state.model.pointer_move(x, y, now);
            }
            if changed {
                cx.notify();
            }
        });
    });
    let up = state.clone();
    window.on_mouse_event(move |event: &MouseUpEvent, phase, _window, cx| {
        if phase != DispatchPhase::Capture || event.button != MouseButton::Left {
            return;
        }
        let over = bounds.contains(&event.position);
        let now = cx.background_executor().now();
        up.update(cx, |state, cx| {
            let mut changed = state.model.set_over(over);
            if state.model.has_contact() {
                changed |= state.model.pointer_up(now);
            }
            if changed {
                cx.notify();
            }
        });
    });
    let left = state;
    window.on_mouse_event(move |_event: &MouseExitEvent, phase, _window, cx| {
        if phase != DispatchPhase::Capture {
            return;
        }
        left.update(cx, |state, _| {
            state.model.set_over(false);
        });
    });
}

pub struct Motion<E: Element + Styled> {
    element: E,
    core: MotionCore,
}

impl<E: Element + Styled> Element for Motion<E> {
    type RequestLayoutState = (Option<Prepared>, <E as Element>::RequestLayoutState);
    type PrepaintState = (PaintPlan, <E as Element>::PrepaintState);
    fn id(&self) -> Option<ElementId> {
        self.element.id()
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.element.source_location()
    }
    fn a11y_role(&self) -> Option<ak::Role> {
        self.element.a11y_role()
    }
    fn write_a11y_info(&self, node: &mut ak::Node) {
        self.element.write_a11y_info(node);
    }
    fn a11y_synthetic_children(
        &mut self,
        state: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.element.a11y_synthetic_children(&mut state.1, builder);
    }
    fn request_layout(
        &mut self,
        id: G,
        inspector: I,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let Motion { element, core } = self;
        let style = element.style();
        let background = style.background.as_ref().and_then(Fill::color);
        let look = read_look(background, None, window, cx);
        let prepared = core.prepare_in_layout(style, look, window, cx);
        let (layout_id, inner) = element.request_layout(id, inspector, window, cx);
        (layout_id, (prepared, inner))
    }
    fn prepaint(
        &mut self,
        id: G,
        inspector: I,
        bounds: B,
        layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        cx: &mut App,
    ) -> Self::PrepaintState {
        let Motion { element, core } = self;
        let (prepared, inner_layout) = layout;
        let style = element.style();
        let plan = match prepared.take() {
            Some(prepared) if prepared.bounds == bounds => prepared.plan,
            Some(prepared) => {
                let plan = core.prepare(bounds, &prepared.baseline, prepared.look, window, cx);
                apply_style(style, &prepared.baseline, &plan);
                plan
            }
            None => {
                let baseline = Baseline::read(style, window);
                let look = read_look(baseline.look_background(), None, window, cx);
                let plan = core.prepare(bounds, &baseline, look, window, cx);
                apply_style(style, &baseline, &plan);
                plan
            }
        };
        let inner = element.prepaint(id, inspector, bounds, inner_layout, window, cx);
        (plan, inner)
    }
    fn paint(
        &mut self,
        id: G,
        inspector: I,
        _bounds: B,
        layout: &mut Self::RequestLayoutState,
        state: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        let (_, layout) = layout;
        let (plan, inner) = state;
        if plan.rest {
            self.element
                .paint(id, inspector, plan.layout_bounds, layout, inner, window, cx);
        } else {
            paint_plain_surface(window, plan);
            self.element
                .paint(id, inspector, plan.draw_bounds, layout, inner, window, cx);
        }
        if plan.watches {
            register_listeners(plan.layout_bounds, self.core.state.clone(), window);
        }
    }
}

pub struct GlassMotion<E: Element + Styled> {
    glass: Glass<E>,
    core: MotionCore,
}

impl<E: Element + Styled> Element for GlassMotion<E> {
    type RequestLayoutState = (Option<Prepared>, <E as Element>::RequestLayoutState);
    type PrepaintState = (PaintPlan, <E as Element>::PrepaintState);
    fn id(&self) -> Option<ElementId> {
        self.glass.id()
    }
    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.glass.source_location()
    }
    fn a11y_role(&self) -> Option<ak::Role> {
        self.glass.a11y_role()
    }
    fn write_a11y_info(&self, node: &mut ak::Node) {
        self.glass.write_a11y_info(node);
    }
    fn a11y_synthetic_children(
        &mut self,
        state: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.glass.a11y_synthetic_children(&mut state.1, builder);
    }
    fn request_layout(
        &mut self,
        id: G,
        inspector: I,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let GlassMotion { glass, core } = self;
        let active = glass.active_candidate();
        let fill = active.and_then(|_| glass.active_fill());
        let style = glass.style();
        let background = style.background.as_ref().and_then(Fill::color);
        let look = read_look(
            background,
            active.map(|candidate| (candidate, fill)),
            window,
            cx,
        );
        let prepared = if let Some(bounds) = core.state.read_with(cx, |state, _| state.bounds) {
            let baseline = Baseline::read(style, window);
            let plan = core.prepare(bounds, &baseline, look, window, cx);
            // Keep the background for glass to read while it places; prepaint applies the rest.
            style.text.color = Some(plan.text_color.unwrap_or(baseline.text));
            Some(Prepared {
                bounds,
                plan,
                baseline,
                look,
            })
        } else {
            None
        };
        let (layout_id, inner) = glass.inner_mut().request_layout(id, inspector, window, cx);
        (layout_id, (prepared, inner))
    }
    fn prepaint(
        &mut self,
        id: G,
        inspector: I,
        bounds: B,
        layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        cx: &mut App,
    ) -> Self::PrepaintState {
        let GlassMotion { glass, core } = self;
        let (prepared, inner_layout) = layout;
        glass.place(bounds, window, cx);
        let active = glass.active_candidate();
        let fill = active.and_then(|_| glass.active_fill());
        let style = glass.style();
        let look_from = |baseline: &Baseline| {
            read_look(
                baseline.look_background(),
                active.map(|candidate| (candidate, fill)),
                window,
                cx,
            )
        };
        let plan = match prepared.take() {
            Some(prepared) => {
                let look = look_from(&prepared.baseline);
                let plan = if prepared.bounds == bounds && prepared.look == look {
                    prepared.plan
                } else {
                    core.prepare(bounds, &prepared.baseline, look, window, cx)
                };
                apply_style(style, &prepared.baseline, &plan);
                plan
            }
            None => {
                let baseline = Baseline::read(style, window);
                let look = look_from(&baseline);
                let plan = core.prepare(bounds, &baseline, look, window, cx);
                apply_style(style, &baseline, &plan);
                plan
            }
        };
        let inner = glass
            .inner_mut()
            .prepaint(id, inspector, bounds, inner_layout, window, cx);
        (plan, inner)
    }
    fn paint(
        &mut self,
        id: G,
        inspector: I,
        _bounds: B,
        layout: &mut Self::RequestLayoutState,
        state: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        let (_, layout) = layout;
        let (plan, inner) = state;
        if plan.rest {
            Element::paint(
                &mut self.glass,
                id,
                inspector,
                plan.layout_bounds,
                layout,
                inner,
                window,
                cx,
            );
        } else {
            let used = self.glass.show_at(
                plan.draw_bounds,
                plan.surface_opacity,
                plan.scale_avg,
                window,
                cx,
            );
            if !used {
                if let Some(background) = plan.background {
                    if plan.surface_opacity > 0.0 {
                        window.paint_quad(quad(
                            plan.draw_bounds,
                            plan.radii.clone(),
                            background.opacity(plan.surface_opacity),
                            px(0.0),
                            transparent_black(),
                            BorderStyle::default(),
                        ));
                    }
                }
            }
            paint_rim(window, plan);
            paint_light(window, plan);
            self.glass.inner_mut().paint(
                id,
                inspector,
                plan.draw_bounds,
                layout,
                inner,
                window,
                cx,
            );
        }
        if plan.watches {
            register_listeners(plan.layout_bounds, self.core.state.clone(), window);
        }
    }
}

/// Scales, pulls and lights the painted root `element` as its `def.view.motion` asks.
pub fn root_motion<E: Element + Styled>(
    element: E,
    key: impl Into<ElementId>,
    spec: Spec,
    window: &mut Window,
    cx: &mut App,
) -> Motion<E> {
    let now = cx.background_executor().now();
    let state = window.use_keyed_state(key, cx, move |_, _| MotionState::new(now));
    Motion {
        element,
        core: MotionCore::new(state, spec),
    }
}

/// Like [`root_motion`], keeping a glass picture under the moving root.
pub fn glass_root_motion<E: Element + Styled>(
    glass: Glass<E>,
    key: impl Into<ElementId>,
    spec: Spec,
    window: &mut Window,
    cx: &mut App,
) -> GlassMotion<E> {
    let now = cx.background_executor().now();
    let state = window.use_keyed_state(key, cx, move |_, _| MotionState::new(now));
    GlassMotion {
        glass,
        core: MotionCore::new(state, spec),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::time::Duration;

    const CRITICAL: Spring = Spring::new(0.5, 1.0);
    const UNDER: Spring = Spring::new(0.5, 0.5);
    const OVER: Spring = Spring::new(0.5, 1.5);

    #[test]
    fn spring_reaches_target_and_frame_rate_does_not_change_it() {
        for spring in [CRITICAL, UNDER, OVER] {
            let mut one = SpringState::new(0.0, 0.0);
            let mut many = SpringState::new(0.0, 0.0);
            for _ in 0..60 {
                one = advance_spring(one, 1.0, spring, 1.0 / 60.0);
                many = advance_spring(many, 1.0, spring, 1.0 / 60.0);
            }
            let mut stepped = SpringState::new(0.0, 0.0);
            for _ in 0..6 {
                stepped = advance_spring(stepped, 1.0, spring, 1.0 / 6.0);
            }
            assert!((one.position - many.position).abs() < 1e-12);
            assert!((one.position - 1.0).abs() < 0.1, "{spring:?}: {one:?}");
            assert!((stepped.position - one.position).abs() < 1e-9);
            assert!((stepped.velocity - one.velocity).abs() < 1e-9);
        }
    }

    #[test]
    fn spring_rejects_invalid_input() {
        let result = std::panic::catch_unwind(|| {
            advance_spring(SpringState::new(0.0, 0.0), 1.0, Spring::new(0.0, 1.0), 0.1)
        });
        assert!(result.is_err());
        let result = std::panic::catch_unwind(|| {
            advance_spring(SpringState::new(0.0, 0.0), 1.0, Spring::new(0.3, 1.0), -0.1)
        });
        assert!(result.is_err());
    }

    #[test]
    fn retargeting_keeps_position_and_velocity() {
        let now = Instant::now();
        let mut motion = RootMotion::new(now);
        let look = touch_look(false, false, None);
        let spec = |scale: f64| Spec {
            scale,
            response: 0.5,
            damping: 0.8,
            ..Spec::default()
        };
        motion.sync(spec(1.0), look, false, 100.0, 40.0, now);
        motion.sync(
            spec(1.2),
            look,
            false,
            100.0,
            40.0,
            now + Duration::from_millis(16),
        );
        let before = motion.step(now + Duration::from_millis(100), false, 100.0, 40.0);
        let position = motion.position();
        let velocity = motion.velocity();
        // New target while moving keeps both the last drawn place and speed.
        motion.sync(
            spec(0.8),
            look,
            false,
            100.0,
            40.0,
            now + Duration::from_millis(100),
        );
        let after = motion.step(now + Duration::from_millis(100), false, 100.0, 40.0);
        assert!((before.size - after.size).abs() < 1e-9);
        assert!((motion.position() - position).abs() < 1e-12);
        assert!((motion.velocity() - velocity).abs() < 1e-12);
    }

    #[test]
    fn first_look_does_not_move_and_invalid_spring_settles() {
        let now = Instant::now();
        let mut motion = RootMotion::new(now);
        let look = touch_look(false, false, None);
        let spec = Spec {
            scale: 1.3,
            response: 0.4,
            damping: 0.8,
            ..Spec::default()
        };
        motion.sync(spec, look, false, 100.0, 40.0, now);
        assert_eq!(motion.position(), 1.3);
        assert!(!motion.running());
        motion.sync(
            Spec {
                scale: 0.7,
                response: 0.0,
                damping: 0.8,
                ..Spec::default()
            },
            look,
            false,
            100.0,
            40.0,
            now,
        );
        assert_eq!(motion.position(), 0.7);
        assert!(!motion.running());
    }

    #[test]
    fn grow_across_sets_lean_and_size() {
        let now = Instant::now();
        let mut motion = RootMotion::new(now);
        let look = touch_look(false, false, None);
        let spec = Spec {
            scale: 1.0,
            grow: 20.0,
            grow_across: Some(10.0),
            response: 0.4,
            damping: 1.0,
            ..Spec::default()
        };
        motion.sync(spec, look, false, 100.0, 40.0, now);
        let frame = motion.frame();
        assert_eq!(frame.size, 1.2);
        assert!((frame.across - 1.2).abs() < 1e-9);
        assert!((frame.down - 1.25).abs() < 1e-9);
    }

    #[test]
    fn opacity_fades_with_reduced_motion_and_snaps_without_spring() {
        let now = Instant::now();
        let mut motion = RootMotion::new(now);
        let look = touch_look(false, false, None);
        let spec = |opacity| Spec {
            opacity,
            response: 0.4,
            damping: 1.0,
            ..Spec::default()
        };
        motion.sync(spec(1.0), look, true, 100.0, 40.0, now);
        motion.sync(spec(0.5), look, true, 100.0, 40.0, now);
        assert!(motion.fades());
        let frame = motion.step(now + Duration::from_millis(100), true, 100.0, 40.0);
        assert!(frame.opacity < 1.0);
        assert!(frame.opacity > 0.0);
        let snap = Spec {
            opacity: 0.2,
            response: 0.0,
            damping: 1.0,
            ..Spec::default()
        };
        motion.sync(snap, look, false, 100.0, 40.0, now);
        assert_eq!(motion.opacity, 0.2);
    }

    #[test]
    fn pull_and_light_follow_a_primary_pointer() {
        let now = Instant::now();
        let mut motion = RootMotion::new(now);
        let look = touch_look(false, false, None);
        let spec = Spec {
            pull: Some(1.0),
            light: Some(1.0),
            response: 0.4,
            damping: 1.0,
            ..Spec::default()
        };
        motion.sync(spec, look, false, 100.0, 40.0, now);
        assert!(motion.pointer_down(50.0, 20.0, look, now));
        assert!(motion.glow().on());
        assert!(motion.pointer_move(70.0, 20.0, now));
        let frame = motion.step(now + Duration::from_millis(100), false, 100.0, 40.0);
        assert!(frame.offset_x > 0.0);
        assert!(frame.lit);
        assert!(motion.pointer_up(now + Duration::from_millis(200)));
        assert!(!motion.has_contact());
        assert!(motion.glow().on());
        let mut time = now + Duration::from_millis(200);
        for _ in 0..100 {
            time += Duration::from_millis(16);
            motion.step(time, false, 100.0, 40.0);
        }
        assert!(!motion.glow().on());
    }

    #[test]
    fn touch_white_matches_the_web_values() {
        let look = touch_look(false, false, None);
        let (color, opacity) = touch_white(&look, 0.0, 1.0, 1.0);
        for channel in color {
            assert!(channel <= 255.0 && channel >= look.base[0]);
        }
        assert!(opacity > 0.0);
        let (_, far) = touch_white(&look, 3.0, 1.0, 1.0);
        assert!(far < opacity);
        let tinted = touch_look(false, true, Some([20.0, 90.0, 200.0]));
        assert_eq!(tinted.even, 0.0);
        assert!(tinted.filled);
        assert_eq!(tinted.base, [22.5, 101.25, 225.0]);
    }

    #[test]
    fn touch_pull_uses_javascript_signs() {
        assert_eq!(touch_pull(0.0, 100.0, 100.0, 1.0, 0.0), 0.0);
        assert!(touch_pull(20.0, 100.0, 100.0, 1.0, 0.0) > 0.0);
        assert!(touch_pull(-20.0, 100.0, 100.0, 1.0, 0.0) < 0.0);
        assert_eq!(js_sign(0.0), 0.0);
        assert_eq!(js_sign(-0.0), 0.0);
        assert_eq!(js_sign(3.0), 1.0);
        assert_eq!(js_sign(-3.0), -1.0);
    }
}
