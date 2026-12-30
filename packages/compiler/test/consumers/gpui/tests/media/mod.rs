//! 同一组 authoring 声明在 GPUI 测试窗口里挂载、更新和卸载。
use generated_gpui_consumer::{
    picker::{Picker, PickerProps, PickerSignal},
    picture::{Picture, PictureProps, PictureSignal},
};
use gpui::{
    div,
    http_client::{AsyncBody, FakeHttpClient, Response},
    point,
    prelude::*,
    px, AnyView, Modifiers, TestAppContext, VisualTestContext, Window,
};
use std::{cell::RefCell, path::PathBuf, rc::Rc};

struct Surface(Option<AnyView>);

impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().children(self.0.clone())
    }
}

#[gpui::test]
fn image_tracks_source_validity_and_physical_mount(cx: &mut TestAppContext) {
    cx.update(|app| {
        app.set_http_client(FakeHttpClient::create(|request| async move {
            if request.uri().path() == "/pending" {
                std::future::pending::<()>().await;
            }
            let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2"/></svg>"#;
            let status = if request.uri().path() == "/ok" { 200 } else { 404 };
            Ok(Response::builder().status(status).body(AsyncBody::from(svg.to_vec()))?)
        }));
    });
    let mut props = PictureProps {
        uri: "https://example.com/ok".into(),
        ..Default::default()
    };
    let picture = cx.new(|_| Picture::new(props.clone()));
    let statuses = Rc::new(RefCell::new(Vec::new()));
    let log = statuses.clone();
    let _subscription = cx.update(|app| {
        app.subscribe(&picture, move |_, signal: &PictureSignal, _| {
            let PictureSignal::status(status) = signal;
            log.borrow_mut().push(status.clone());
        })
    });
    let window = cx.add_window(|_, _| Surface(Some(picture.clone().into())));
    cx.run_until_parked();
    assert_eq!(&*statuses.borrow(), &["idle"]);
    props.description = "Preview".into();
    picture.update(cx, |view, cx| view.set_props(props.clone(), cx));
    cx.run_until_parked();
    assert_eq!(&*statuses.borrow(), &["idle", "loading", "loaded"]);
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    let aria = super::text_control::find_a11y_node(&mut ui, "Image");
    assert_eq!(aria["label"], "Preview");
    props.fit = "cover".into();
    picture.update(cx, |view, cx| view.set_props(props.clone(), cx));
    cx.run_until_parked();
    assert_eq!(statuses.borrow().len(), 3);
    props.uri = "https://example.com/pending".into();
    picture.update(cx, |view, cx| view.set_props(props.clone(), cx));
    cx.run_until_parked();
    assert_eq!(&statuses.borrow()[3..], &["loading"]);
    props.uri = "https://example.com/missing".into();
    picture.update(cx, |view, cx| view.set_props(props.clone(), cx));
    cx.run_until_parked();
    assert_eq!(&statuses.borrow()[3..], &["loading", "loading", "error"]);
    statuses.borrow_mut().clear();
    for child in [None, Some(picture.clone().into())] {
        window
            .update(cx, |surface, _, cx| {
                surface.0 = child;
                cx.notify();
            })
            .unwrap();
        cx.run_until_parked();
    }
    assert_eq!(&*statuses.borrow(), &["loading", "error"]);
}

#[gpui::test]
fn picker_reports_metadata_and_retires_pending_dialogs(cx: &mut TestAppContext) {
    let mut props = PickerProps {
        accept: ".rs,.toml".into(),
        multiple: true,
        ..Default::default()
    };
    let picker = cx.new(|cx| Picker::new(props.clone(), cx));
    let events = Rc::new(RefCell::new(Vec::new()));
    let log = events.clone();
    let _subscription = cx.update(|app| {
        app.subscribe(&picker, move |_, signal: &PickerSignal, _| {
            let PickerSignal::selected(facts) = signal;
            log.borrow_mut()
                .push((facts.count, facts.names.clone(), facts.totalBytes));
        })
    });
    let window = cx.add_window(|_, _| Surface(Some(picker.clone().into())));
    let mut ui = VisualTestContext::from_window(window.into(), cx);
    ui.simulate_accessibility_activation();
    ui.update(|window, _| window.activate_window());
    super::text_control::find_a11y_node(&mut ui, "Button");
    let click = |ui: &mut VisualTestContext| {
        ui.run_until_parked();
        ui.simulate_click(point(px(4.), px(4.)), Modifiers::default());
        ui.run_until_parked();
    };
    let files = || vec![PathBuf::from("Cargo.toml"), PathBuf::from("src/lib.rs")];
    let bytes: u64 = files()
        .iter()
        .map(|path| path.metadata().unwrap().len())
        .sum();
    click(&mut ui);
    cx.simulate_path_prompt_response(|options| {
        assert!(options.files && options.multiple && !options.directories);
        assert!(options.prompt.as_ref().unwrap().contains(".rs,.toml"));
        Some(files())
    });
    cx.run_until_parked();
    assert_eq!(
        &*events.borrow(),
        &[(2., vec!["Cargo.toml".into(), "lib.rs".into()], bytes as f64)]
    );
    click(&mut ui);
    picker.update(cx, |view, cx| view.actions(cx).resetSelection());
    cx.simulate_path_prompt_response(|_| Some(files()));
    cx.run_until_parked();
    click(&mut ui);
    cx.simulate_path_prompt_response(|_| None);
    cx.run_until_parked();
    click(&mut ui);
    props.disabled = true;
    picker.update(cx, |view, cx| view.set_props(props.clone(), cx));
    cx.simulate_path_prompt_response(|_| Some(files()));
    click(&mut ui);
    assert!(!cx.did_prompt_for_paths());
    props.disabled = false;
    picker.update(cx, |view, cx| view.set_props(props, cx));
    click(&mut ui);
    window
        .update(cx, |surface, _, cx| {
            surface.0 = None;
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    cx.simulate_path_prompt_response(|_| Some(files()));
    cx.run_until_parked();
    assert_eq!(events.borrow().len(), 1);
}
