//! What a generated demo calls, and what the page of the frame calls.
use gpui::*;
use proto_ui_gpui_support::{
    glass,
    style::{self, Record},
};
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
    rc::Rc,
    sync::Arc,
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    /// `host.ts`, which runs in the page of the frame.
    #[wasm_bindgen(js_namespace = protoHost)]
    pub fn ready();
    #[wasm_bindgen(js_namespace = protoHost)]
    pub fn fail(message: &str);
    #[wasm_bindgen(js_namespace = protoHost)]
    pub fn material(state: &str);
    #[wasm_bindgen(js_namespace = protoHost)]
    fn signal(part: &str, source: &str, name: &str, detail: &str);
}

/// The records of the light and the dark scheme.
pub type Styles = (&'static [Record], &'static [Record]);
pub type Build = fn(&Rc<Host>, &mut App) -> Result<Node, String>;
/// A piece of a demo. It draws itself again for each frame that needs it.
pub type Node = Rc<dyn Fn(&mut Window, &mut App) -> AnyElement>;
type Setter = Box<dyn Fn(&JsValue, &mut App)>;
type Report = Box<dyn Fn(&App) -> Option<glass::Report>>;

pub struct Host {
    pub styles: Styles,
    pub dark: Rc<Cell<bool>>,
    /// The width of the page around the frame, which the classes of a page are written for.
    pub viewport: Rc<Cell<f32>>,
    /// The picture behind the demo, and how many there were. The page can give the first one before
    /// the window exists.
    pub picture: RefCell<Option<Arc<glass::Source>>>,
    pub pictures: Cell<usize>,
    texts: Rc<RefCell<HashMap<String, SharedString>>>,
    setters: RefCell<HashMap<&'static str, (js_sys::Object, Setter)>>,
    reports: RefCell<Vec<Report>>,
}

impl Host {
    pub fn new(styles: Styles) -> Rc<Self> {
        Rc::new(Self {
            styles,
            dark: Rc::default(),
            viewport: Rc::default(),
            picture: RefCell::default(),
            pictures: Cell::default(),
            texts: Rc::default(),
            setters: RefCell::default(),
            reports: RefCell::default(),
        })
    }

    /// The style resolver of the compiled parts.
    pub fn tokens(&self) -> impl Fn(&str, &mut StyleRefinement) + 'static {
        let ((light, dark), scheme) = (self.styles, self.dark.clone());
        let viewport = self.viewport.clone();
        move |token, style| {
            let table = if scheme.get() { dark } else { light };
            style::apply(table, viewport.get(), token, style)
        }
    }

    pub fn set_text(&self, name: &str, text: impl Into<SharedString>) {
        self.texts.borrow_mut().insert(name.into(), text.into());
    }

    /// A text that the setup can change.
    pub fn text(&self, name: &'static str) -> Node {
        let texts = self.texts.clone();
        Rc::new(move |_, _| texts.borrow()[name].clone().into_any_element())
    }

    pub fn on_props(&self, name: &'static str, set: impl Fn(&JsValue, &mut App) + 'static) {
        let values = js_sys::Object::new();
        self.setters
            .borrow_mut()
            .insert(name, (values, Box::new(set)));
    }

    /// Adds `json` to what the setup has set before, and gives the part all of it.
    pub fn set_props(&self, name: &str, json: &str, cx: &mut App) -> Result<(), JsValue> {
        let next = js_sys::JSON::parse(json)?;
        let setters = self.setters.borrow();
        let (values, set) = setters
            .get(name)
            .ok_or_else(|| JsValue::from_str("The demo has no such part."))?;
        js_sys::Object::assign(values, next.unchecked_ref::<js_sys::Object>());
        set(values, cx);
        Ok(())
    }

    pub fn on_paint(&self, report: impl Fn(&App) -> Option<glass::Report> + 'static) {
        self.reports.borrow_mut().push(Box::new(report));
    }

    /// Why the first glass part shows no glass, or `glass`. Nothing for a demo without glass.
    pub fn material(&self, cx: &App) -> Option<String> {
        let reports = self.reports.borrow();
        let report = reports.first()?(cx);
        Some(match report.map(|report| report.outcome) {
            Some(Ok(_)) => "glass".into(),
            Some(Err(reason)) => reason.to_string(),
            None => "GPUI did not paint a material".into(),
        })
    }
}

pub fn text(value: &'static str) -> Node {
    Rc::new(move |_, _| value.into_any_element())
}

pub fn view<V: Render>(view: &Entity<V>) -> Node {
    let view = view.clone();
    Rc::new(move |_, _| view.clone().into_any_element())
}

/// A box of the demo with its own tokens.
pub fn boxed(
    host: &Rc<Host>,
    tokens: &'static [&'static str],
    children: Vec<Node>,
    live: bool,
    hidden: bool,
) -> Node {
    let resolve = host.tokens();
    Rc::new(move |window, cx| {
        let mut element = div();
        for token in tokens {
            resolve(token, element.style());
        }
        let children: Vec<_> = children.iter().map(|child| child(window, cx)).collect();
        let element = element.children(children);
        if live && !hidden {
            element
                .id("status")
                .role(accesskit::Role::Status)
                .into_any_element()
        } else {
            element.into_any_element()
        }
    })
}

/// Gives the root of a part the classes of the demo, and gives the part its content. A part has one
/// slot, so several children need a box in it that lays them out as the part's own style says.
macro_rules! fill {
    ($host:expr, $view:expr, $cx:expr, $tokens:expr, $children:expr, $slot:tt) => {{
        let tokens: &'static [&'static str] = $tokens;
        let resolve = $host.tokens();
        let children: Vec<$crate::host::Node> = $children;
        let layout = std::rc::Rc::new(std::cell::RefCell::new(gpui::StyleRefinement::default()));
        let seen = layout.clone();
        $view.update($cx, |view, cx| {
            view.set_style_projection(
                move |_, style| {
                    for token in tokens {
                        resolve(token, style);
                    }
                    *seen.borrow_mut() = style.clone();
                },
                cx,
            );
            $crate::host::fill!(@slot $slot, view, children, layout, cx);
        });
    }};
    (@slot true, $view:ident, $children:ident, $layout:ident, $cx:ident) => {
        if !$children.is_empty() {
            $view.set_content(
                move |window, cx| $crate::host::content(&$children, &$layout.borrow(), window, cx),
                $cx,
            );
        }
    };
    (@slot false, $view:ident, $children:ident, $layout:ident, $cx:ident) => {
        let _ = (&$children, &$layout);
    };
}
pub(crate) use fill;

pub fn content(
    children: &[Node],
    part: &StyleRefinement,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    if let [only] = children {
        return only(window, cx);
    }
    let mut element = div();
    let style = element.style();
    style.display = part.display;
    style.flex_direction = part.flex_direction;
    style.flex_wrap = part.flex_wrap;
    style.align_items = part.align_items;
    style.justify_content = part.justify_content;
    style.gap = part.gap.clone();
    style.grid_cols = part.grid_cols;
    // The wrapper takes the room of the part's content box, whatever container the part is.
    style.flex_grow = Some(1.);
    style.align_self = Some(AlignItems::Stretch);
    style.min_size.width = Some(px(0.).into());
    if part.display == Some(Display::Grid) {
        style.grid_location = Some(GridLocation {
            column: GridPlacement::Line(1)..GridPlacement::Line(-1),
            ..Default::default()
        });
    }
    let children: Vec<_> = children.iter().map(|child| child(window, cx)).collect();
    element.children(children).into_any_element()
}

/// What the setup has set of one property: nothing, `null`, or a value.
fn read(values: &JsValue, name: &str) -> Option<JsValue> {
    if !values.is_object() {
        return None;
    }
    let key = JsValue::from_str(name);
    js_sys::Reflect::has(values, &key)
        .ok()?
        .then(|| js_sys::Reflect::get(values, &key).unwrap_or(JsValue::NULL))
}
pub fn read_bool(values: &JsValue, name: &str) -> Option<Option<bool>> {
    read(values, name).map(|value| value.as_bool())
}
pub fn read_number(values: &JsValue, name: &str) -> Option<Option<f64>> {
    read(values, name).map(|value| value.as_f64())
}
pub fn read_text(values: &JsValue, name: &str) -> Option<Option<String>> {
    read(values, name).map(|value| value.as_string())
}

/// The detail of a signal as JSON, for the page.
pub trait Json {
    fn json(&self) -> String;
}
impl Json for bool {
    fn json(&self) -> String {
        self.to_string()
    }
}
impl Json for f64 {
    fn json(&self) -> String {
        if self.is_finite() {
            self.to_string()
        } else {
            "null".into()
        }
    }
}
impl Json for String {
    fn json(&self) -> String {
        js_sys::JSON::stringify(&JsValue::from_str(self))
            .map(String::from)
            .unwrap_or_default()
    }
}
impl Json for SharedString {
    fn json(&self) -> String {
        self.to_string().json()
    }
}
impl<T: Json> Json for Option<T> {
    fn json(&self) -> String {
        self.as_ref().map_or("null".into(), Json::json)
    }
}
pub fn object(fields: &[(&str, String)]) -> String {
    let fields: Vec<_> = fields
        .iter()
        .map(|(name, value)| format!("\"{name}\":{value}"))
        .collect();
    format!("{{{}}}", fields.join(","))
}
pub fn report_signal(part: &str, source: &str, name: &str, detail: &str) {
    signal(part, source, name, detail);
}
