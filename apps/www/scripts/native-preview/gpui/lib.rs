//! One GPUI Web engine for the demos of the website. The compiled parts own all input and state.
mod demos;
mod fonts;
mod host;
mod parts;

use fonts::FONTS;
use gpui::*;
use gpui_platform_web::WebPlatform;
use host::{fail, material, ready, Host, Node};
use image::RgbaImage;
use proto_ui_gpui_support::glass::{self, Preference, Preferences, Scheme, Source};
use std::{borrow::Cow, cell::RefCell, rc::Rc, sync::Arc};
use wasm_bindgen::prelude::*;

struct Stage {
    host: Rc<Host>,
    root: Node,
    font: &'static str,
    /// Glass needs a source before the page has given the picture.
    empty: Arc<Source>,
    /// What the last report was made for.
    seen: Option<(Preferences, usize)>,
}

impl Render for Stage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // A Web window that was just made can still have no size. The report waits for a real paint.
        let state = (*cx.global::<Preferences>(), self.host.pictures.get());
        let size = window.viewport_size();
        if self.seen != Some(state) && state.1 > 0 && size.width > px(0.) {
            let first = self.seen.replace(state).is_none();
            let host = self.host.clone();
            window.on_next_frame(move |_, cx| {
                if let Some(state) = host.material(cx) {
                    material(&state);
                }
                if first {
                    ready();
                }
            });
        }
        let dark = self.host.dark.get();
        let picture = self.host.picture.borrow().clone();
        glass::scene(
            picture.unwrap_or_else(|| self.empty.clone()),
            div()
                .size_full()
                .flex()
                .items_center()
                .justify_center()
                .font_family(self.font)
                .text_size(px(16.))
                .line_height(relative(1.5))
                .text_color(rgb(if dark { 0xffffff } else { 0x121216 }))
                .child((self.root)(window, cx)),
        )
    }
}

#[wasm_bindgen]
pub struct Engine {
    app: ApplicationHandle,
    host: Rc<Host>,
    stage: Rc<RefCell<Option<Entity<Stage>>>>,
}

impl Engine {
    /// Nothing before the window exists. Its first frame then reads the same state.
    fn redraw(&self) {
        let stage = self.stage.borrow().clone();
        if let Some(stage) = stage {
            self.app.to_async().update(|cx| {
                stage.update(cx, |_, cx| cx.notify());
            });
        }
    }
}

#[wasm_bindgen]
impl Engine {
    /// The width of the page around the frame.
    pub fn viewport(&self, width: f32) {
        self.host.viewport.set(width);
        self.redraw();
    }

    pub fn preferences(&self, dark: bool, opaque: bool, contrast: bool, forced_colors: bool) {
        self.host.dark.set(dark);
        let pref = |restricted| {
            if restricted {
                Preference::Restricted
            } else {
                Preference::NoPreference
            }
        };
        self.app.to_async().update(|cx| {
            Preferences {
                scheme: Some(if dark { Scheme::Dark } else { Scheme::Light }),
                transparency: pref(opaque),
                contrast: pref(contrast),
                forced_colors,
            }
            .state(cx)
        });
        self.redraw();
    }

    /// The picture has the size of the frame, so nothing scales it.
    pub fn scene(&self, pixels: Vec<u8>, width: u32, height: u32) {
        let picture =
            RgbaImage::from_raw(width, height, pixels).and_then(|image| Source::image(image).ok());
        match picture {
            Some(source) => {
                self.host.picture.replace(Some(source));
                self.host.pictures.set(self.host.pictures.get() + 1);
                self.redraw();
            }
            None => fail("The picture behind the demo is not valid."),
        }
    }

    #[wasm_bindgen(js_name = setText)]
    pub fn set_text(&self, name: &str, text: &str) {
        self.host.set_text(name, text.to_owned());
        self.redraw();
    }

    #[wasm_bindgen(js_name = setProps)]
    pub fn set_props(&self, name: &str, json: &str) -> Result<(), JsValue> {
        self.app
            .to_async()
            .update(|cx| self.host.set_props(name, json, cx))
    }
}

#[wasm_bindgen]
pub fn start(demo: &str) -> Result<Engine, JsValue> {
    gpui_platform_web::init_logging();
    let (styles, font, build) =
        demos::find(demo).ok_or_else(|| JsValue::from_str("This engine has no such demo."))?;
    let host = Host::new(styles);
    let stage: Rc<RefCell<Option<Entity<Stage>>>> = Rc::default();
    let (own, slot) = (host.clone(), stage.clone());
    let app =
        Application::with_platform(Rc::new(WebPlatform::new(false))).run_embedded(move |cx| {
            cx.text_system()
                .add_fonts(FONTS.iter().map(|font| Cow::Borrowed(*font)).collect())
                .unwrap();
            let root = match build(&own, cx) {
                Ok(root) => root,
                Err(message) => return fail(&message),
            };
            let window = cx.open_window(WindowOptions::default(), move |_, cx| {
                let view = cx.new(|_| Stage {
                    host: own,
                    root,
                    font,
                    empty: Source::image(RgbaImage::from_pixel(1, 1, image::Rgba([0, 0, 0, 255])))
                        .unwrap(),
                    seen: None,
                });
                *slot.borrow_mut() = Some(view.clone());
                view
            });
            cx.spawn(async move |_| {
                if let Err(error) = window.await {
                    fail(&error.to_string());
                }
            })
            .detach();
        });
    Ok(Engine { app, host, stage })
}
