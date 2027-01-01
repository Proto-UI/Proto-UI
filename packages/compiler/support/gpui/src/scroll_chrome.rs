//! The scrollbars that a family draws for one scrolling part.
//!
//! A scrollbar and its thumb are parts of their own and know nothing of the surface. The surface
//! tells the root's tree which roles they have, and the tree fits each of them while it is drawn:
//! - The thumb is laid out in a box of its own, because its length follows the surface, which has
//!   its extent only when the frame is prepainted.
//! - A scrollbar leaves the corner to the other one, when the family draws both.
//! - A surface that shows no scrollbars takes both parts out of the frame.
use crate::{
    anatomy::{Parts, Tree},
    scroll::ProtoScrollHandle,
};
use gpui::*;
use std::{
    any::{Any, TypeId},
    cell::RefCell,
    collections::HashMap,
    rc::Rc,
};

/// The shortest thumb, as on the Web.
const THUMB: Pixels = px(18.);

struct Link {
    surface: ProtoScrollHandle,
    /// The view that a new offset redraws.
    owner: EntityId,
    track: TypeId,
    thumb: TypeId,
    across: Box<dyn Fn(&dyn Any) -> bool>,
    shown: bool,
}

/// What a thumb shows: the offset of the surface, how far it goes and how much of it is visible.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Extent {
    offset: Pixels,
    range: Pixels,
    view: Pixels,
}

impl Extent {
    fn of(surface: &ProtoScrollHandle, across: bool) -> Self {
        let scroll = surface.gpui_handle();
        let (offset, range, view) = (scroll.offset(), scroll.max_offset(), scroll.bounds().size);
        let (offset, range, view) = if across {
            (offset.x, range.x, view.width)
        } else {
            (offset.y, range.y, view.height)
        };
        let range = range.max(px(0.));
        Self {
            offset: (-offset).clamp(px(0.), range),
            range,
            view: view.max(px(0.)),
        }
    }

    /// Where the thumb begins on a track of this length, and how long it is.
    fn thumb(self, length: Pixels) -> Option<(Pixels, Pixels)> {
        if self.range <= px(0.) || self.view <= px(0.) || length <= px(0.) {
            return None;
        }
        let long = (length * (self.view / (self.view + self.range)))
            .max(THUMB)
            .min(length);
        Some(((length - long) * (self.offset / self.range), long))
    }
}

struct Drag {
    thumb: EntityId,
    /// How far from its start the thumb was taken.
    grab: Pixels,
    touch: bool,
}

#[derive(Default)]
struct State {
    link: Option<Link>,
    /// The thickness of the last drawn scrollbar down and across.
    thickness: [Option<(EntityId, Pixels)>; 2],
    /// The scrollbar that is being prepainted.
    within: Option<bool>,
    /// What each thumb showed when it was drawn.
    thumbs: HashMap<EntityId, (bool, Extent)>,
    drag: Option<Drag>,
}

impl State {
    /// What a scrollbar leaves to the other one at its end.
    fn corner(&self, across: bool) -> Pixels {
        self.thickness[usize::from(!across)].map_or(px(0.), |(_, thick)| thick)
    }
}

#[derive(Clone, Default)]
pub(crate) struct Chrome(Rc<RefCell<State>>);

/// How the frame has to fit a part.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Fit {
    Track { across: bool },
    Thumb,
    Hidden,
}

/// A thumb in its place, with what a hand on it needs.
pub(crate) struct Fitted {
    pub bounds: Bounds<Pixels>,
    across: bool,
    /// Where the thumb begins at the start of the surface, and how far it goes.
    start: Pixels,
    travel: Pixels,
}

impl Chrome {
    pub(crate) fn fit<P: 'static>(&self, part: &P) -> Option<Fit> {
        let state = self.0.borrow();
        let link = state.link.as_ref().filter(|link| link.surface.is_shown())?;
        let track = TypeId::of::<P>() == link.track;
        match () {
            _ if !track && TypeId::of::<P>() != link.thumb => None,
            _ if !link.shown => Some(Fit::Hidden),
            _ if track => Some(Fit::Track {
                across: (link.across)(part),
            }),
            _ => Some(Fit::Thumb),
        }
    }

    /// Runs `draw` with the place of a scrollbar that was laid out along the whole surface.
    pub(crate) fn track<R>(
        &self,
        part: EntityId,
        across: bool,
        bounds: Bounds<Pixels>,
        app: &mut App,
        draw: impl FnOnce(Bounds<Pixels>, &mut App) -> R,
    ) -> R {
        let thick = if across {
            bounds.size.height
        } else {
            bounds.size.width
        };
        let (outer, turned, corner) = {
            let mut state = self.0.borrow_mut();
            let other = &mut state.thickness[usize::from(!across)];
            // A scrollbar that turned no longer takes the corner of the other axis.
            if other.is_some_and(|(owner, _)| owner == part) {
                *other = None;
            }
            let mine = Some((part, thick));
            let known = std::mem::replace(&mut state.thickness[usize::from(across)], mine);
            (
                state.within.replace(across),
                known != mine,
                state.corner(across),
            )
        };
        if turned {
            // The other scrollbar and its thumb may have been drawn without this corner.
            let chrome = self.clone();
            app.defer(move |app| {
                let state = chrome.0.borrow();
                let other = state.thumbs.iter().filter(|(_, shown)| shown.0 != across);
                let other = other.map(|(thumb, _)| *thumb);
                let track = state.thickness[usize::from(!across)].map(|(track, _)| track);
                let other: Vec<_> = other.chain(track).collect();
                drop(state);
                other.into_iter().for_each(|part| app.notify(part));
            });
        }
        let mut bounds = bounds;
        if across {
            bounds.size.width = (bounds.size.width - corner).max(px(0.));
        } else {
            bounds.size.height = (bounds.size.height - corner).max(px(0.));
        }
        let drawn = draw(bounds, app);
        self.0.borrow_mut().within = outer;
        drawn
    }

    /// The place of a thumb in the free space of its scrollbar. `None`: there is nothing to scroll.
    pub(crate) fn thumb(&self, part: EntityId, space: Bounds<Pixels>) -> Option<Fitted> {
        let mut state = self.0.borrow_mut();
        let across = state.within.unwrap_or(false);
        let extent = Extent::of(&state.link.as_ref()?.surface, across);
        state.thumbs.insert(part, (across, extent));
        let corner = state.corner(across);
        let (start, length) = if across {
            (space.origin.x, space.size.width - corner)
        } else {
            (space.origin.y, space.size.height - corner)
        };
        let (at, long) = extent.thumb(length)?;
        let bounds = if across {
            Bounds::new(
                point(start + at, space.origin.y),
                size(long, space.size.height),
            )
        } else {
            Bounds::new(
                point(space.origin.x, start + at),
                size(space.size.width, long),
            )
        };
        Some(Fitted {
            bounds,
            across,
            start,
            travel: length - long,
        })
    }

    /// Draws the thumbs again that show something else than the surface does now.
    pub(crate) fn sync(&self, app: &mut App) {
        let state = self.0.borrow();
        let Some(link) = &state.link else { return };
        let stale =
            |(across, extent): &(bool, Extent)| Extent::of(&link.surface, *across) != *extent;
        let stale: Vec<_> = state
            .thumbs
            .iter()
            .filter(|(_, shown)| stale(shown))
            .collect();
        let stale: Vec<_> = stale.into_iter().map(|(thumb, _)| *thumb).collect();
        drop(state);
        stale.into_iter().for_each(|thumb| app.notify(thumb));
    }

    fn take(&self, thumb: EntityId, fitted: &Fitted, at: Point<Pixels>, touch: bool) {
        let from = if fitted.across {
            at.x - fitted.bounds.origin.x
        } else {
            at.y - fitted.bounds.origin.y
        };
        self.0.borrow_mut().drag = Some(Drag {
            thumb,
            grab: from,
            touch,
        });
    }

    fn holds(&self, thumb: EntityId, touch: bool) -> bool {
        let state = self.0.borrow();
        let drag = state.drag.as_ref();
        drag.is_some_and(|drag| drag.thumb == thumb && drag.touch == touch)
    }

    fn release(&self) {
        self.0.borrow_mut().drag = None;
    }

    /// Scrolls the surface to where the hand holds the thumb.
    fn lead(&self, fitted: &Fitted, at: Point<Pixels>, app: &mut App) {
        let state = self.0.borrow();
        let (Some(drag), Some(link)) = (&state.drag, &state.link) else {
            return;
        };
        if fitted.travel <= px(0.) {
            return;
        }
        let at = if fitted.across { at.x } else { at.y };
        let part = ((at - fitted.start - drag.grab) / fitted.travel).clamp(0., 1.);
        let scroll = link.surface.gpui_handle();
        let (mut offset, range) = (scroll.offset(), scroll.max_offset());
        if fitted.across {
            offset.x = -range.x * part;
        } else {
            offset.y = -range.y * part;
        }
        let owner = link.owner;
        drop(state);
        if offset != scroll.offset() {
            scroll.set_offset(offset);
            app.notify(owner);
        }
    }

    /// A hand on the thumb. Call it before the thumb paints, so that a control in it comes first.
    pub(crate) fn listen(
        &self,
        thumb: EntityId,
        fitted: Fitted,
        hitbox: Hitbox,
        window: &mut Window,
    ) {
        let fitted = Rc::new(fitted);
        let (chrome, place, area) = (self.clone(), fitted.clone(), hitbox.clone());
        window.on_mouse_event(move |event: &MouseDownEvent, phase, window, app| {
            if phase == DispatchPhase::Bubble
                && event.button == MouseButton::Left
                && area.is_hovered(window)
                && !window.default_prevented()
            {
                chrome.take(thumb, &place, event.position, false);
                window.prevent_default();
                app.stop_propagation();
            }
        });
        let (chrome, place) = (self.clone(), fitted.clone());
        window.on_mouse_event(move |event: &MouseMoveEvent, phase, _, app| {
            if phase != DispatchPhase::Capture || !chrome.holds(thumb, false) {
                return;
            }
            // Without a button the release went somewhere else, such as to another window.
            if event.pressed_button.is_none() {
                chrome.release();
            } else {
                chrome.lead(&place, event.position, app);
                app.stop_propagation();
            }
        });
        let (chrome, place) = (self.clone(), fitted.clone());
        window.on_mouse_event(move |event: &MouseUpEvent, phase, _, app| {
            if phase == DispatchPhase::Capture
                && event.button == MouseButton::Left
                && chrome.holds(thumb, false)
            {
                chrome.lead(&place, event.position, app);
                chrome.release();
            }
        });
        let (chrome, place) = (self.clone(), fitted);
        window.on_mouse_event(move |event: &TouchDragEvent, phase, window, app| {
            if event.phase == TouchPhase::Started {
                if phase == DispatchPhase::Bubble
                    && !window.default_prevented()
                    && hitbox.is_hovered_at(event.position, window)
                {
                    chrome.take(thumb, &place, event.position, true);
                    window.prevent_default();
                    app.stop_propagation();
                }
                return;
            }
            if phase != DispatchPhase::Capture || !chrome.holds(thumb, true) {
                return;
            }
            app.stop_propagation();
            if matches!(event.phase, TouchPhase::Moved | TouchPhase::Ended) {
                chrome.lead(&place, event.position, app);
            }
            if event.phase != TouchPhase::Moved {
                chrome.release();
            }
        });
    }
}

/// `element`, a surface that scrolls, with the scrollbars and thumbs of its family. `across` tells
/// a horizontal scrollbar, and `shown` whether the surface shows any.
pub fn with_chrome<T, H, E>(
    element: E,
    surface: ProtoScrollHandle,
    tracks: Option<Entity<Parts<T>>>,
    thumbs: Option<Entity<Parts<H>>>,
    across: fn(&T) -> bool,
    shown: bool,
    owner: EntityId,
    app: &mut App,
) -> E
where
    T: Clone + PartialEq + 'static,
    H: Clone + PartialEq + 'static,
{
    let (Some(tracks), Some(thumbs)) = (tracks, thumbs) else {
        return element;
    };
    let tree: &Tree = tracks.read(app).tree();
    let chrome = tree.chrome();
    let link = Link {
        surface: surface.clone(),
        owner,
        track: TypeId::of::<T>(),
        thumb: TypeId::of::<H>(),
        across: Box::new(move |part| part.downcast_ref().is_some_and(across)),
        shown,
    };
    let known = chrome.0.borrow_mut().link.replace(link);
    surface.lead(&chrome);
    if known.is_none_or(|known| known.owner != owner || known.shown != shown) {
        // A part that this frame drew before the surface did not know of it.
        app.defer(move |app| {
            let parts = tracks.read(app).members().chain(thumbs.read(app).members());
            let parts: Vec<_> = parts.collect();
            parts.into_iter().for_each(|part| app.notify(part));
        });
    }
    element
}
