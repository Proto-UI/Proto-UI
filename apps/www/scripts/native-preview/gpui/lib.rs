//! One GPUI Web bundle. The mounted component owns all input and selection logic.
mod button;
mod toggle;

use button::{LiquidGlassButton, LiquidGlassButtonProps, LiquidGlassButtonSignal};
use gpui::*;
use gpui_platform_web::WebPlatform;
use image::{Rgba, RgbaImage};
use proto_ui_gpui_support::glass::{
    self, Performance, Preference, Preferences, Quality, Scheme, Source,
};
use std::{borrow::Cow, cell::Cell, rc::Rc, sync::Arc};
use toggle::{LiquidGlassToggle, LiquidGlassToggleProps, LiquidGlassToggleSignal};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = window, js_name = protoUIReport)]
    fn report(event: &str, pressed: bool, detail: &str);
}

// The same opaque picture is painted by scene() and sampled by the official glass lens.
fn backdrop(dark: bool) -> Arc<Source> {
    let [sky, sand] = if dark {
        [[44., 66., 108.], [83., 54., 73.]]
    } else {
        [[169., 207., 250.], [255., 221., 192.]]
    };
    Source::image(RgbaImage::from_fn(320, 160, |x, y| {
        let (x, y) = (x as f32 / 320., y as f32 / 160.);
        let edge = y - 0.5 + (x * 5. - 2.5).sin() * 0.24;
        let light = (1. - edge.abs() * 6.).max(0.) * 28.;
        let mix = (edge * 64. + 0.5).clamp(0., 1.);
        let [r, g, b] = std::array::from_fn(|i| (sky[i] + mix * (sand[i] - sky[i]) + light) as u8);
        Rgba([r, g, b, 255])
    }))
    .unwrap()
}

#[derive(Clone)]
enum Demo {
    Button(Entity<LiquidGlassButton>),
    Toggle(Entity<LiquidGlassToggle>),
}

impl Demo {
    // Only Toggle has a persistent selection. Button clicks are separate events.
    fn active(&self, cx: &App) -> bool {
        match self {
            Self::Button(_) => false,
            Self::Toggle(toggle) => toggle.read(cx).projection().active(),
        }
    }

    fn glass_report(&self, cx: &App) -> Option<glass::Report> {
        match self {
            Self::Button(button) => button.read(cx).glass_report(),
            Self::Toggle(toggle) => toggle.read(cx).glass_report(),
        }
    }
}

struct Scene {
    demo: Demo,
    source: Arc<Source>,
    dark: bool,
    last: Option<(Preferences, Performance, bool)>,
}

impl Render for Scene {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let preferences = *cx.global::<Preferences>();
        let dark = preferences.scheme == Some(Scheme::Dark);
        if dark != self.dark {
            self.dark = dark;
            self.source = backdrop(dark);
        }
        // A just-created Web window may still have a zero-sized surface. Only report a
        // material after a real paint, including preference and selection changes.
        let policy = cx.try_global::<Performance>().copied().unwrap_or_default();
        let sample = (preferences, policy, self.demo.active(cx));
        let size = window.viewport_size();
        if self.last != Some(sample) && size.width > px(0.) && size.height > px(0.) {
            let first = self.last.replace(sample).is_none();
            let demo = self.demo.clone();
            window.on_next_frame(move |_, cx| {
                let Some(glass) = demo.glass_report(cx) else {
                    report("error", false, "GPUI did not paint a material");
                    return;
                };
                let outcome = glass.outcome;
                let detail = match outcome {
                    Ok(_) => "glass".to_string(),
                    Err(reason) => reason.to_string(),
                };
                report(
                    if first { "ready" } else { "material" },
                    demo.active(cx),
                    &detail,
                );
            });
        }
        let surface = div()
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .font_family("Geist")
            .text_size(px(16.));
        let content = match &self.demo {
            Demo::Button(button) => surface.child(button.clone()),
            Demo::Toggle(toggle) => surface.child(toggle.clone()),
        };
        glass::scene(self.source.clone(), content)
    }
}

fn layout(style: &mut StyleRefinement) {
    style.size.width = Some(px(96.).into());
    style.size.height = Some(px(48.).into());
}

fn resolve(token: &str, style: &mut StyleRefinement, dark: bool) {
    match token {
        "inline-flex" => style.display = Some(Display::Flex),
        "items-center" => style.align_items = Some(AlignItems::Center),
        "justify-center" => style.justify_content = Some(JustifyContent::Center),
        "cursor-pointer" => style.mouse_cursor = Some(CursorStyle::PointingHand),
        "rounded-full" => {
            let radius = Some(px(24.).into());
            style.corner_radii.top_left = radius;
            style.corner_radii.top_right = radius;
            style.corner_radii.bottom_right = radius;
            style.corner_radii.bottom_left = radius;
        }
        "bg-secondary" | "bg-fill" => {
            style.background = Some(rgb(if dark { 0x323236 } else { 0xf2f2f7 }).into())
        }
        "text-secondary-foreground" | "text-foreground" => {
            style.text.color = Some(rgb(if dark { 0xffffff } else { 0x121216 }).into())
        }
        "bg-primary" => style.background = Some(rgb(0x0066cc).into()),
        "text-primary-foreground" => style.text.color = Some(rgb(0xffffff).into()),
        "ring-ring" => {
            style.border_color = Some(rgb(0x007aff).into());
            let width = Some(px(2.).into());
            style.border_widths.top = width;
            style.border_widths.right = width;
            style.border_widths.bottom = width;
            style.border_widths.left = width;
        }
        _ => {}
    }
}

#[wasm_bindgen]
pub struct Preview {
    app: ApplicationHandle,
    dark: Rc<Cell<bool>>,
}

#[wasm_bindgen]
impl Preview {
    pub fn preferences(
        &self,
        dark: bool,
        reduced_transparency: bool,
        contrast: bool,
        forced_colors: bool,
        quality: &str,
        adaptive: bool,
    ) {
        self.dark.set(dark);
        let pref = |restricted| {
            if restricted {
                Preference::Restricted
            } else {
                Preference::NoPreference
            }
        };
        self.app.to_async().update(|cx| {
            Performance {
                quality: match quality {
                    "balanced" => Quality::Balanced,
                    "economy" => Quality::Economy,
                    _ => Quality::Full,
                },
                adaptive,
                ..Performance::default()
            }
            .state(cx);
            Preferences {
                scheme: Some(if dark { Scheme::Dark } else { Scheme::Light }),
                transparency: pref(reduced_transparency),
                contrast: pref(contrast),
                forced_colors,
            }
            .state(cx)
        });
    }
}

#[wasm_bindgen]
pub fn start(is_button: bool) -> Preview {
    gpui_platform_web::init_logging();
    let dark = Rc::new(Cell::new(false));
    let theme = dark.clone();
    let app =
        Application::with_platform(Rc::new(WebPlatform::new(false))).run_embedded(move |cx| {
            cx.text_system()
                .add_fonts(vec![Cow::Borrowed(include_bytes!("Geist.ttf"))])
                .unwrap();
            let initial_dark = theme.get();
            let tokens =
                move |token: &str, style: &mut StyleRefinement| resolve(token, style, theme.get());
            let demo = if is_button {
                let scope = button::ContextScope::new(tokens);
                let button =
                    LiquidGlassButton::mount(LiquidGlassButtonProps::new(), &scope, cx).unwrap();
                button.update(cx, |view, cx| {
                    view.set_content(|_, _| "Share".into_any_element(), cx);
                    view.set_style_projection(|_, style| layout(style), cx);
                });
                Demo::Button(button)
            } else {
                let scope = toggle::ContextScope::new(tokens);
                let toggle =
                    LiquidGlassToggle::mount(LiquidGlassToggleProps::new(), &scope, cx).unwrap();
                toggle.update(cx, |view, cx| {
                    view.set_content(|_, _| "Bold".into_any_element(), cx);
                    view.set_style_projection(|_, style| layout(style), cx);
                });
                Demo::Toggle(toggle)
            };
            let window = cx.open_window(WindowOptions::default(), move |_, cx| {
                cx.new(|cx| {
                    match &demo {
                        Demo::Button(button) => cx.subscribe(button, |_, _, event, _| {
                            let LiquidGlassButtonSignal::click(()) = event;
                            report("activate", false, "");
                        }),
                        Demo::Toggle(toggle) => cx.subscribe(toggle, |_, _, event, cx| {
                            let LiquidGlassToggleSignal::activeChange(value) = event;
                            report("change", value.active, "");
                            cx.notify();
                        }),
                    }
                    .detach();
                    Scene {
                        demo,
                        source: backdrop(initial_dark),
                        dark: initial_dark,
                        last: None,
                    }
                })
            });
            cx.spawn(async move |_| {
                if let Err(error) = window.await {
                    report("error", false, &error.to_string());
                }
            })
            .detach();
        });
    Preview { app, dark }
}
