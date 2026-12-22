//! Publishes one focus handle's state to the view that owns it.
use gpui::*;

/// The owner's focus listeners. They need a window, so the first render in each one adds them.
#[derive(Default)]
pub struct FocusEvents(Option<(AnyWindowHandle, [Subscription; 2])>);

impl FocusEvents {
    /// `publish` receives whether the handle has focus in an active window, and whether to show
    /// it, which GPUI does after keyboard input only.
    pub fn watch<T: 'static>(
        &mut self,
        handle: &FocusHandle,
        window: &mut Window,
        cx: &mut Context<T>,
        publish: fn(&mut T, bool, bool, &mut Context<T>),
    ) {
        let shown_in = window.window_handle();
        if self.0.as_ref().is_some_and(|(window, _)| *window == shown_in) {
            return;
        }
        let gained = cx.on_focus(handle, window, move |view, window, cx| {
            publish(view, true, window.last_input_was_keyboard(), cx)
        });
        let lost = cx.on_blur(handle, window, move |view, _, cx| publish(view, false, false, cx));
        self.0 = Some((shown_in, [gained, lost]));
        // The listeners report changes after this frame, and the handle can already have focus.
        let handle = handle.clone();
        cx.defer_in(window, move |view, window, cx| {
            if window.is_window_active() && handle.is_focused(window) {
                publish(view, true, window.last_input_was_keyboard(), cx);
            }
        });
    }
}
