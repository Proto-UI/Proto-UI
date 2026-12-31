//! What a generated demo calls, and what the page of the frame calls.
use gpui::*;
use proto_ui_gpui_support::{
    glass, page_box,
    style::{Cascade, Record},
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
    /// What the setup has set of each part.
    values: RefCell<HashMap<String, js_sys::Object>>,
    setters: RefCell<HashMap<&'static str, Setter>>,
    reports: RefCell<Vec<Report>>,
    /// How many boxes there are, so that each has an id of its own.
    boxes: Cell<usize>,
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
            values: RefCell::default(),
            setters: RefCell::default(),
            reports: RefCell::default(),
            boxes: Cell::default(),
        })
    }

    /// The style resolver of the compiled parts.
    pub fn tokens(&self) -> impl Fn(&str, &mut StyleRefinement) + 'static {
        let ((light, dark), scheme) = (self.styles, self.dark.clone());
        let (viewport, cascade) = (self.viewport.clone(), Cascade::default());
        move |token, style| {
            let table = if scheme.get() { dark } else { light };
            // The `*` rule of the website is also under the style of each element of a part.
            for token in ["~*", token] {
                cascade.apply(table, viewport.get(), token, style);
            }
        }
    }

    /// Adds the classes of a demo to a style that the part has made. They come in their order.
    pub fn classes(
        &self,
        tokens: &'static [&'static str],
    ) -> impl Fn(&mut StyleRefinement) + 'static {
        let ((light, dark), scheme) = (self.styles, self.dark.clone());
        let viewport = self.viewport.clone();
        move |style| {
            let table = if scheme.get() { dark } else { light };
            let cascade = Cascade::default();
            for token in tokens {
                cascade.apply(table, viewport.get(), token, style);
            }
        }
    }

    pub fn set_text(&self, name: &str, text: impl Into<SharedString>) {
        self.texts.borrow_mut().insert(name.into(), text.into());
    }

    /// A text that the setup can change.
    pub fn text(&self, name: &'static str) -> Node {
        let texts = self.texts.clone();
        Rc::new(move |_, _| words(&texts.borrow()[name]).into_any_element())
    }

    pub fn on_props(
        &self,
        name: &'static str,
        set: impl Fn(&JsValue, &mut App) + 'static,
        cx: &mut App,
    ) {
        if let Some(values) = self.values.borrow().get(name) {
            set(values, cx);
        }
        self.setters.borrow_mut().insert(name, Box::new(set));
    }

    /// Adds `json` to what the setup has set before, and gives the part all of it. The setup can run
    /// before GPUI has mounted the demo, so the part also reads it then.
    pub fn set_props(&self, name: &str, json: &str, cx: &mut App) -> Result<(), JsValue> {
        let next = js_sys::JSON::parse(json)?;
        let mut all = self.values.borrow_mut();
        let values = all.entry(name.into()).or_default().clone();
        drop(all);
        js_sys::Object::assign(&values, next.unchecked_ref::<js_sys::Object>());
        if let Some(set) = self.setters.borrow().get(name) {
            set(&values, cx);
        }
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
    Rc::new(move |_, _| words(value).into_any_element())
}

/// CSS joins the spaces and the line breaks of the source.
fn words(text: &str) -> SharedString {
    let words: Vec<_> = text.split_ascii_whitespace().collect();
    words.join(" ").into()
}

pub fn view<V: Render>(view: &Entity<V>) -> Node {
    let view = view.clone();
    Rc::new(move |_, _| view.clone().into_any_element())
}

/// CSS lets a flex item get as narrow as its longest word. GPUI measures a text that has to be
/// narrow as one line, so an item could not shrink at all.
fn shrink(style: &mut StyleRefinement) {
    let one_line = style.text.white_space == Some(WhiteSpace::Nowrap);
    if style.min_size.width.is_none() && style.flex_shrink != Some(0.) && !one_line {
        style.min_size.width = Some(px(0.).into());
    }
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
    let id = host.boxes.replace(host.boxes.get() + 1);
    Rc::new(move |window, cx| {
        let mut element = div();
        for token in tokens {
            resolve(token, element.style());
        }
        shrink(element.style());
        let children: Vec<_> = children.iter().map(|child| child(window, cx)).collect();
        page_box(element.children(children), ("box", id), live, hidden).into_any_element()
    })
}

/// The classes that a demo gives to the root of a part, and the content that it gives to the part.
pub struct Layout {
    restyle: Box<dyn Fn(&mut StyleRefinement)>,
    children: Vec<Node>,
    style: RefCell<StyleRefinement>,
}
impl Layout {
    pub fn new(host: &Host, classes: &'static [&'static str], children: Vec<Node>) -> Rc<Self> {
        Rc::new(Self {
            restyle: Box::new(host.classes(classes)),
            children,
            style: RefCell::default(),
        })
    }

    /// Runs when the part has made its own style.
    pub fn restyle(&self, style: &mut StyleRefinement) {
        (self.restyle)(style);
        shrink(style);
        *self.style.borrow_mut() = style.clone();
    }

    /// A part has one slot, so several children need a box in it that lays them out as the part's
    /// own style says.
    pub fn content(&self, window: &mut Window, cx: &mut App) -> AnyElement {
        content(&self.children, &self.style.borrow(), window, cx)
    }
}

fn content(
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
pub fn read_texts(values: &JsValue, name: &str) -> Option<Option<Vec<String>>> {
    read(values, name).map(|value| {
        let items = value.dyn_ref::<js_sys::Array>()?;
        items.iter().map(|item| item.as_string()).collect()
    })
}
pub fn texts(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| item.to_string()).collect()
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
impl Json for Vec<String> {
    fn json(&self) -> String {
        let items: Vec<_> = self.iter().map(Json::json).collect();
        format!("[{}]", items.join(","))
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
