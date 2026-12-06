use super::*;
use anatomy::data;

#[derive(Clone, Copy)]
enum Domain {
    Scalar(Type),
    Selection,
    MaybeText,
    MaybeSelection,
    Edit,
    Files,
    Names,
    OptionalText,
    DurationError,
    Delay,
}

fn matches(unit: &Unit, ty: Type, domain: Domain) -> bool {
    use Domain::*;
    let decl = data(unit, ty);
    let fields = |ty, wanted: &[(&str, Domain)]| {
        let Some(Data::Record { fields, .. }) = data(unit, ty) else {
            return false;
        };
        fields.len() == wanted.len()
            && wanted.iter().all(|(name, domain)| {
                fields
                    .iter()
                    .any(|f| f.name == *name && matches(unit, f.ty, *domain))
            })
    };
    let cases = |wanted: &[(&str, &[(&str, Domain)])]| {
        let Some(Data::Tagged {
            discriminant,
            cases,
            ..
        }) = decl
        else {
            return false;
        };
        discriminant == "kind"
            && cases.len() == wanted.len()
            && wanted.iter().all(|(tag, payload)| {
                cases
                    .iter()
                    .any(|c| c.tag == *tag && fields(c.payload, payload))
            })
    };
    let text = Scalar(Type::Text);
    let number = Scalar(Type::Number);
    match domain {
        Scalar(expected) => ty == expected,
        Names => matches!(decl, Some(Data::TextList { .. })),
        OptionalText => matches!(
            decl,
            Some(Data::Presence {
                value: Type::Text,
                ..
            })
        ),
        DurationError => {
            matches!(decl, Some(Data::TextLiteral { value, .. }) if value == "invalid-duration")
        }
        Selection => fields(
            ty,
            &[("start", number), ("end", number), ("direction", text)],
        ),
        MaybeText | MaybeSelection => cases(&[
            ("none", &[]),
            (
                "some",
                &[(
                    "value",
                    if matches!(domain, MaybeText) {
                        text
                    } else {
                        Selection
                    },
                )],
            ),
        ]),
        Edit => fields(
            ty,
            &[
                ("type", text),
                ("value", text),
                ("composing", Scalar(Type::Bool)),
                ("data", MaybeText),
                ("inputType", MaybeText),
                ("selection", MaybeSelection),
            ],
        ),
        Files => fields(
            ty,
            &[("count", number), ("names", Names), ("totalBytes", number)],
        ),
        Delay => cases(&[
            ("ok", &[("value", number)]),
            ("err", &[("error", DurationError)]),
        ]),
    }
}

pub(super) fn check_delay(unit: &Unit, external: &Extern) -> Result<()> {
    if let Some(intrinsic) = &external.intrinsic {
        if intrinsic != "delay"
            || external.name != "delay"
            || external.targets.len() != 5
            || external.params.len() != 1
            || external.params[0].ty != Type::Number
            || !matches(unit, external.binding.ty, Domain::Delay)
        {
            return Err(error(
                &external.binding.source,
                "delay takes milliseconds and returns Result<number, invalid-duration>",
            ));
        }
    }
    Ok(())
}

fn delay_site<'a>(unit: &Unit, f: &'a Behavior) -> Option<&'a Source> {
    f.blocks.iter().find_map(|b| match &b.end {
        End::Await {
            external, source, ..
        } if unit
            .externs
            .iter()
            .any(|e| e.binding.id == *external && e.intrinsic.as_deref() == Some("delay")) =>
        {
            Some(source)
        }
        _ => None,
    })
}

pub(super) fn validate(unit: &Unit, body: &Component) -> Result<()> {
    use Domain::*;
    use NativeKind::*;
    let functions: HashMap<_, _> = body
        .behaviors
        .iter()
        .map(|f| (f.binding.id.as_str(), f))
        .collect();
    for t in &body.tasks {
        let f = lookup(&functions, &t.function, &t.source, "task")?;
        if delay_site(unit, f).is_some() != (t.lifetime.as_deref() == Some("view"))
            || t.lifetime.as_deref().is_some_and(|s| s != "view")
            || f.phase != Phase::Task
        {
            return Err(error(
                &t.source,
                "a timer task requires the lifetime of its view",
            ));
        }
    }
    for f in &body.behaviors {
        if let Some(at) = delay_site(unit, f) {
            if body
                .tasks
                .iter()
                .filter(|t| t.function == f.binding.id)
                .count()
                != 1
            {
                return Err(error(at, "a delay requires its owned task declaration"));
            }
        }
    }
    let mut nodes = vec![&body.view];
    while let Some(node) = nodes.pop() {
        match node {
            View::Element {
                tag,
                children,
                style,
                disabled,
                activate,
                tab_index,
                source: at,
            } => {
                if *tag == Tag::NativeControl
                    && (!std::ptr::eq(node, &body.view)
                        || body.native_control.is_none()
                        || !children.is_empty()
                        || style.is_some()
                        || disabled.is_some()
                        || activate.is_some()
                        || tab_index.is_some())
                {
                    return Err(error(
                        at,
                        "a native control requires its exclusive declared root",
                    ));
                }
                nodes.extend(children);
            }
            View::Svg { children, .. } => nodes.extend(children),
            View::GeometryChoice { cases, .. } => {
                nodes.extend(cases.iter().flat_map(|c| &c.children))
            }
            _ => (),
        }
    }
    let Some(native) = &body.native_control else {
        return Ok(());
    };
    let at = &native.source;
    source(at)?;
    if !matches!(
        &body.view,
        View::Element {
            tag: Tag::NativeControl,
            ..
        }
    ) {
        return Err(error(at, "native declaration requires its root"));
    }
    match (native.kind, native.line_mode.as_deref()) {
        (TextControl, Some("single" | "multiline")) | (ImageView | FilePicker, None) => (),
        _ => return Err(error(at, "invalid native line mode")),
    }
    let mut seen = HashSet::new();
    for input in &native.inputs {
        let at = &input.source;
        source(at)?;
        let f = lookup(&functions, &input.function, at, "native input")?;
        let domain = match (native.kind, input.name.as_str()) {
            (TextControl, "value") => OptionalText,
            (TextControl, "defaultValue" | "name" | "placeholder")
            | (ImageView, "src" | "alt" | "fit")
            | (FilePicker, "accept") => Scalar(Type::Text),
            (TextControl, "readOnly" | "disabled")
            | (ImageView, "decorative")
            | (FilePicker, "multiple" | "disabled") => Scalar(Type::Bool),
            (TextControl, "maxLength") => Scalar(Type::Number),
            _ => return Err(error(at, "unknown native input")),
        };
        if !seen.insert(input.name.as_str())
            || f.phase != Phase::Pure
            || !f.params.is_empty()
            || !matches(unit, f.binding.ty, domain)
        {
            return Err(error(at, "invalid native input binding"));
        }
    }
    if native.kind == ImageView && !seen.contains("src") {
        return Err(error(at, "an image needs a source binding"));
    }
    if let Some(id) = &native.callback {
        let f = lookup(&functions, id, at, "native callback")?;
        let facts = match native.kind {
            TextControl => Edit,
            ImageView => Scalar(Type::Text),
            FilePicker => Files,
        };
        if f.phase != Phase::Action
            || f.binding.ty != Type::Unit
            || f.params.len() != 1
            || !matches(unit, f.params[0].ty, facts)
        {
            return Err(error(at, "invalid native facts callback"));
        }
    }
    if let Some(name) = &native.reset {
        if native.kind != FilePicker
            || name.is_empty()
            || body
                .actions
                .iter()
                .chain(&body.projections)
                .any(|m| &m.name == name)
            || body
                .traits
                .as_ref()
                .and_then(|t| t.focus.as_ref())
                .and_then(|f| f.command.as_ref())
                == Some(name)
        {
            return Err(error(at, "invalid native reset method"));
        }
    }
    Ok(())
}

pub(super) fn missing<'a>(
    unit: &Unit,
    body: &'a Component,
) -> Option<(&'a str, &'a Source, &'static str)> {
    if let Some(control) = &body.native_control {
        let name = match control.kind {
            NativeKind::TextControl => "text-control",
            NativeKind::ImageView => "image-view",
            NativeKind::FilePicker => "file-picker",
        };
        return Some((name, &control.source, name));
    }
    for f in &body.behaviors {
        if let Some(at) = delay_site(unit, f) {
            return Some((&f.binding.id, at, "owned delay"));
        }
        for b in &f.blocks {
            for op in &b.instructions {
                if let Instruction::Let {
                    value: Value::ClockNow { source },
                    ..
                } = op
                {
                    return Some((&f.binding.id, source, "monotonic clock"));
                }
            }
        }
    }
    None
}
