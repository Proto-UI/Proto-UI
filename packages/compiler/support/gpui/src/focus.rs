//! Publishes one focus handle's state to the view that owns it.
use gpui::*;
use std::{cell::Cell, rc::Rc};

/// Focuses the view in the window that shows it. An action also runs without a window, and GPUI
/// lends the one that is handling an event to nobody else until the event is over.
pub fn focus_self<T: 'static>(handle: &FocusHandle, cx: &mut Context<T>) {
    let (view, handle) = (cx.entity_id(), handle.clone());
    cx.defer(move |app| {
        app.with_window(view, |window, app| window.focus(&handle, app));
    });
}

/// Passes the focus that the keyboard gives a region on to the first stop in it. A region with a
/// stop in it is none itself, and GPUI tells nobody whether there is one before it has painted.
#[derive(Default)]
pub struct FocusEntry(Option<[Subscription; 2]>);

impl FocusEntry {
    pub fn watch(&mut self, handle: &FocusHandle, app: &mut App) {
        if self.0.is_some() {
            return;
        }
        let (region, was) = (handle.clone(), Rc::new(Cell::new((false, false))));
        let before = was.clone();
        let typed = app.intercept_keystrokes(move |_, window, app| {
            before.set((
                region.is_focused(window),
                region.contains_focused(window, app),
            ));
        });
        // This runs when the key has moved the focus and before the frame that shows it.
        let region = handle.clone();
        let moved = app.observe_keystrokes(move |event, window, app| {
            let (itself, inside) = was.get();
            if itself || !region.is_focused(window) {
                return;
            }
            // Backwards, only a region without a stop is met before what is in it.
            if event.keystroke.modifiers.shift {
                if inside {
                    window.focus_prev(app);
                }
                return;
            }
            window.focus_next(app);
            if !region.contains_focused(window, app) {
                window.focus(&region, app);
            }
        });
        self.0 = Some([typed, moved]);
    }
}

/// The owner's focus listeners. They need a window, so the first render in each one adds them.
/// A view that two windows show at once publishes only the focus of the window drawn last.
#[derive(Default)]
pub struct FocusEvents(Option<(AnyWindowHandle, [Subscription; 3])>);

impl FocusEvents {
    /// `publish` receives whether the handle has focus in an active window, and whether to show
    /// it: focus that keyboard input gave, or that has received a key since.
    pub fn watch<T: 'static>(
        &mut self,
        handle: &FocusHandle,
        window: &mut Window,
        cx: &mut Context<T>,
        publish: fn(&mut T, bool, bool, &mut Context<T>),
    ) {
        let shown_in = window.window_handle();
        if self
            .0
            .as_ref()
            .is_some_and(|(window, _)| *window == shown_in)
        {
            return;
        }
        // The state reported last. A hidden view keeps its handle, which can still have the focus.
        let last = Rc::new(Cell::new((false, false)));
        let report = {
            let last = last.clone();
            move |view: &mut T, focused, window: &Window, cx: &mut Context<T>| {
                let visible = focused && window.last_input_was_keyboard();
                last.set((focused, visible));
                publish(view, focused, visible, cx);
            }
        };
        let (gain, lose) = (report.clone(), report.clone());
        // GPUI calls these while it still draws, when a change cannot ask for the next frame.
        let gained = cx.on_focus(handle, window, move |_, window, cx| {
            let gain = gain.clone();
            cx.defer_in(window, move |view, window, cx| gain(view, true, window, cx));
        });
        let lost = cx.on_blur(handle, window, move |_, window, cx| {
            let lose = lose.clone();
            cx.defer_in(window, move |view, window, cx| {
                lose(view, false, window, cx)
            });
        });
        let (view, focus) = (cx.weak_entity(), handle.clone());
        let typed = cx.intercept_keystrokes(move |_, window, app| {
            let here = window.window_handle() == shown_in && focus.is_focused(window);
            if here && last.get() == (true, false) {
                last.set((true, true));
                view.update(app, |view, cx| publish(view, true, true, cx))
                    .ok();
            }
        });
        let moved = self.0.replace((shown_in, [gained, lost, typed])).is_some();
        // The listeners report changes after this frame, and the handle can already have focus.
        // A view that comes from another window may still hold the state it had there.
        let handle = handle.clone();
        cx.defer_in(window, move |view, window, cx| {
            let focused = window.is_window_active() && handle.is_focused(window);
            if focused || moved {
                report(view, focused, window, cx);
            }
        });
    }
}
