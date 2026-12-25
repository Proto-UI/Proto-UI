//! Portable values of the preferences that GPUI knows.
use gpui::*;

/// The application sets this one. GPUI does not read it from the platform.
pub fn reduced_motion(cx: &App) -> &'static str {
    if cx.reduce_motion() {
        "reduce"
    } else {
        "no-preference"
    }
}

/// The window's appearance. GPUI does not draw again when it changes, so the view asks for that
/// in each window that shows it.
#[derive(Default)]
pub struct ColorScheme(Option<(AnyWindowHandle, Subscription)>);

impl ColorScheme {
    pub fn read<T: 'static>(
        &mut self,
        window: &mut Window,
        cx: &mut Context<T>,
    ) -> &'static str {
        let shown_in = window.window_handle();
        if self.0.as_ref().is_none_or(|(window, _)| *window != shown_in) {
            let changed = cx.observe_window_appearance(window, |_, _, cx| cx.notify());
            self.0 = Some((shown_in, changed));
        }
        match window.appearance() {
            WindowAppearance::Dark | WindowAppearance::VibrantDark => "dark",
            WindowAppearance::Light | WindowAppearance::VibrantLight => "light",
        }
    }
}
