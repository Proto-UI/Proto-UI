//! 原生媒体控件。窗口持有挂载期间的请求，组件只保留弱引用。
use gpui::{
    img, App, Asset, Context, Div, Entity, ImageAssetLoader, ImageSource, ObjectFit, ParentElement,
    RenderImage, Role, Stateful, StatefulInteractiveElement, Styled, StyledImage, Task, WeakEntity,
    Window,
};
use std::{path::PathBuf, sync::Arc};

type Callback<T, F> = fn(&mut T, &mut Context<T>, F);

#[derive(Default)]
struct Request {
    generation: u64,
    task: Option<Task<()>>,
    image: Option<Arc<RenderImage>>,
    names: Vec<String>,
}

impl Request {
    fn cancel(&mut self, app: &mut App) {
        self.generation += 1;
        self.task = None;
        if let Some(image) = self.image.take() {
            app.drop_image(image, None);
        }
    }
}

#[derive(Default)]
struct Attachment(Option<WeakEntity<Request>>);

impl Attachment {
    fn mount<T: 'static>(&mut self, window: &mut Window, cx: &mut Context<T>) -> Entity<Request> {
        let state = window.use_keyed_state(("proto-media", cx.entity_id()), cx, |_, cx| {
            cx.on_release(Request::cancel).detach();
            Request::default()
        });
        self.0 = Some(state.downgrade());
        state
    }

    fn cancel(&self, app: &mut App, clear: bool) {
        if let Some(state) = self.0.as_ref().and_then(WeakEntity::upgrade) {
            state.update(app, |request, cx| {
                request.cancel(cx);
                if clear {
                    request.names.clear();
                }
                cx.notify();
            });
        }
    }
}

#[derive(Default)]
pub struct ImageViewConfig {
    pub src: String,
    pub alt: String,
    pub decorative: bool,
    pub fit: String,
}

impl ImageViewConfig {
    fn source(&self) -> Option<&str> {
        (!self.src.trim().is_empty() && self.alt.trim().is_empty() == self.decorative)
            .then_some(&self.src)
    }
}

#[derive(Default)]
pub struct ImageView {
    config: ImageViewConfig,
    attachment: Attachment,
}

impl ImageView {
    pub fn sync(&mut self, config: ImageViewConfig, app: &mut App) {
        if self.config.source() != config.source() {
            self.attachment.cancel(app, true);
        }
        self.config = config;
    }

    pub fn dispose(&mut self, app: &mut App) {
        self.attachment.cancel(app, true);
    }

    pub fn render<T: 'static>(
        &mut self,
        mut node: Stateful<Div>,
        window: &mut Window,
        cx: &mut Context<T>,
        callback: Option<Callback<T, String>>,
    ) -> Stateful<Div> {
        let state = self.attachment.mount(window, cx);
        let source = self.config.source();
        if source.is_some() && !self.config.decorative {
            node = node.role(Role::Image).aria_label(self.config.alt.clone());
        }
        if state.read(cx).task.is_none() {
            let owner = cx.weak_entity();
            let source = source.map(ImageSource::from);
            state.update(cx, |request, cx| {
                let generation = request.generation;
                request.task = Some(cx.spawn(async move |weak, cx| {
                    if !cx.update(|app| {
                        weak.upgrade()
                            .is_some_and(|state| state.read(app).generation == generation)
                    }) {
                        return;
                    }
                    let status = if source.is_some() { "loading" } else { "idle" };
                    if let Some(report) = callback {
                        let _ = owner.update(cx, |view, cx| report(view, cx, status.into()));
                    }
                    let Some(ImageSource::Resource(resource)) = source else {
                        return;
                    };
                    // loading 回调本身也可能替换源。发起解码和交付结果前均核对当前挂载。
                    let Some(load) = cx.update(|app| {
                        if weak.upgrade()?.read(app).generation != generation {
                            return None;
                        }
                        let decode = ImageAssetLoader::load(resource, app);
                        Some(app.background_executor().spawn(decode))
                    }) else {
                        return;
                    };
                    let image = load.await.ok();
                    let status = if image.is_some() { "loaded" } else { "error" };
                    let current = weak.update(cx, |request, cx| {
                        if request.generation != generation {
                            return false;
                        }
                        request.image = image;
                        cx.notify();
                        true
                    });
                    if let (Ok(true), Some(report)) = (current, callback) {
                        let _ = owner.update(cx, |view, cx| report(view, cx, status.into()));
                    }
                }));
            });
        }
        if let Some(image) = &state.read(cx).image {
            let fit = match self.config.fit.as_str() {
                "cover" => ObjectFit::Cover,
                "fill" => ObjectFit::Fill,
                _ => ObjectFit::Contain,
            };
            node = node.child(img(image.clone()).object_fit(fit).size_full());
        }
        node
    }
}

#[derive(Default, PartialEq)]
pub struct FilePickerConfig {
    pub accept: String,
    pub multiple: bool,
    pub disabled: bool,
}

pub struct FileSelection {
    pub count: f64,
    pub names: Vec<String>,
    pub total_bytes: f64,
}

impl FileSelection {
    fn read(paths: Vec<PathBuf>) -> Option<Self> {
        let mut names = Vec::with_capacity(paths.len());
        let mut bytes = 0u64;
        for path in paths {
            let metadata = path.metadata().ok()?;
            if !metadata.is_file() {
                return None;
            }
            names.push(path.file_name()?.to_string_lossy().into_owned());
            bytes = bytes.checked_add(metadata.len())?;
        }
        Some(Self {
            count: names.len() as f64,
            names,
            total_bytes: bytes as f64,
        })
    }
}

#[derive(Default)]
pub struct FilePicker {
    config: FilePickerConfig,
    attachment: Attachment,
}

impl FilePicker {
    pub fn sync(&mut self, config: FilePickerConfig, app: &mut App) {
        if self.config != config {
            self.attachment.cancel(app, false);
        }
        self.config = config;
    }

    pub fn reset(&self, app: &mut App) {
        self.attachment.cancel(app, true);
    }

    pub fn dispose(&mut self, app: &mut App) {
        self.reset(app);
    }

    pub fn render<T: 'static>(
        &mut self,
        mut node: Stateful<Div>,
        window: &mut Window,
        cx: &mut Context<T>,
        callback: Option<Callback<T, FileSelection>>,
    ) -> Stateful<Div> {
        let state = self.attachment.mount(window, cx);
        let current = state.read(cx);
        let multiple = self.config.multiple;
        let label = if multiple {
            "Choose files"
        } else {
            "Choose file"
        };
        node = node.child(label);
        if !current.names.is_empty() {
            node = node.child(current.names.join(", "));
        }
        if self.config.disabled {
            return node;
        }
        let generation = current.generation;
        let weak = state.downgrade();
        let owner = cx.weak_entity();
        // GPUI 的 PathPromptOptions 只允许设置提示文字，不提供 MIME 过滤器。
        let prompt = (!self.config.accept.is_empty())
            .then(|| format!("{label} ({})", self.config.accept).into());
        node.on_click(move |_, _, app| {
            let _ = weak.update(app, |request, cx| {
                if request.generation != generation {
                    return;
                }
                request.cancel(cx);
                cx.notify();
                let generation = request.generation;
                let owner = owner.clone();
                let dialog = cx.prompt_for_paths(gpui::PathPromptOptions {
                    files: true,
                    directories: false,
                    multiple,
                    prompt: prompt.clone(),
                });
                request.task = Some(cx.spawn(async move |weak, cx| {
                    let Ok(Ok(Some(paths))) = dialog.await else {
                        return;
                    };
                    if paths.is_empty() || (!multiple && paths.len() > 1) {
                        return;
                    }
                    let Some(selection) = cx
                        .background_executor()
                        .spawn(async move { FileSelection::read(paths) })
                        .await
                    else {
                        return;
                    };
                    let current = weak.update(cx, |request, cx| {
                        if request.generation != generation {
                            return false;
                        }
                        request.names.clone_from(&selection.names);
                        cx.notify();
                        true
                    });
                    if let (Ok(true), Some(report)) = (current, callback) {
                        let _ = owner.update(cx, |view, cx| report(view, cx, selection));
                    }
                }));
            });
        })
    }
}
