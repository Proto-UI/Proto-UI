use super::*;
use anatomy::data;

#[derive(Clone, Copy)]
enum Domain {
    Number,
    Bool,
    Text,
    Keys,
}
impl Domain {
    fn accepts(self, unit: &Unit, ty: Type) -> bool {
        match self {
            Self::Number => ty == Type::Number,
            Self::Bool => ty == Type::Bool,
            Self::Text => ty == Type::Text,
            Self::Keys => matches!(data(unit, ty), Some(Data::TextList { .. })),
        }
    }
}
struct Schema {
    modes: &'static [&'static str],
    inputs: &'static [(&'static str, Domain)],
    required: &'static [&'static str],
    facts: &'static [(&'static str, Domain)],
}
fn schema(kind: &str) -> Option<Schema> {
    use Domain::*;
    Some(match kind {
        "geometry" => Schema {
            modes: &["exact", "at-least"],
            inputs: &[("revision", Number), ("request", Number)],
            required: &["revision"],
            facts: &[
                ("requested", Number),
                ("status", Text),
                ("measurable", Bool),
                ("width", Number),
                ("height", Number),
            ],
        },
        "axis" => Schema {
            modes: &["vertical", "horizontal", "both"],
            inputs: &[("reverse", Bool), ("disabled", Bool)],
            required: &[],
            facts: &[
                ("phase", Text),
                ("reason", Text),
                ("ratioX", Number),
                ("ratioY", Number),
                ("deltaX", Number),
                ("deltaY", Number),
                ("totalX", Number),
                ("totalY", Number),
            ],
        },
        "scroll" => Schema {
            modes: &["vertical", "horizontal"],
            inputs: &[("position", Number), ("preserveAnchor", Bool)],
            required: &[],
            facts: &[
                ("position", Number),
                ("viewportRatio", Number),
                ("atStart", Bool),
                ("atEnd", Bool),
            ],
        },
        "window" => Schema {
            modes: &[],
            inputs: &[
                ("keys", Keys),
                ("itemExtent", Number),
                ("overscan", Number),
                ("limit", Number),
            ],
            required: &["keys", "itemExtent"],
            facts: &[
                ("start", Number),
                ("end", Number),
                ("keys", Keys),
                ("available", Bool),
            ],
        },
        "presence" => Schema {
            modes: &["transition", "immediate"],
            inputs: &[("present", Bool), ("duration", Number)],
            required: &["present"],
            facts: &[("phase", Text)],
        },
        _ => return None,
    })
}

pub(super) fn validate(unit: &Unit, body: &Component) -> Result<()> {
    let Some(ops) = &body.presentation else {
        return Ok(());
    };
    let Some(first) = ops.first() else {
        return Err(error(&body.source, "ir-shape: empty presentation"));
    };
    let View::Element { tag, children, .. } = &body.view else {
        return Err(error(
            &first.source,
            "ir-shape: presentation needs an HTML root",
        ));
    };
    if *tag == Tag::NativeControl || body.native_control.is_some() {
        return Err(error(
            &first.source,
            "ir-shape: presentation needs a plain HTML root",
        ));
    }
    let functions: HashMap<_, _> = body
        .behaviors
        .iter()
        .map(|f| (f.binding.id.as_str(), f))
        .collect();
    let mut kinds = HashSet::new();
    for op in ops {
        let at = &op.source;
        source(at)?;
        let shape = |s: &str| error(at, format_args!("ir-shape: {s}"));
        let s = schema(&op.kind).ok_or_else(|| shape("unknown presentation operation"))?;
        if !kinds.insert(&op.kind)
            || op
                .mode
                .as_deref()
                .map_or(!s.modes.is_empty(), |mode| !s.modes.contains(&mode))
        {
            return Err(shape("duplicate operation or invalid mode"));
        }
        if op.kind == "window" && (!children.is_empty() || !ops.iter().any(|b| b.kind == "scroll"))
        {
            return Err(shape("a window owns the children of its scroll surface"));
        }
        let mut names = HashSet::new();
        for input in &op.inputs {
            source(&input.source)?;
            let invalid = || error(&input.source, "type-mismatch: invalid presentation input");
            let Some((_, domain)) = s.inputs.iter().find(|(name, _)| *name == input.name) else {
                return Err(invalid());
            };
            let f = functions.get(input.function.as_str()).ok_or_else(invalid)?;
            if !names.insert(input.name.as_str())
                || f.phase != Phase::Pure
                || !f.params.is_empty()
                || !domain.accepts(unit, f.binding.ty)
            {
                return Err(invalid());
            }
        }
        if !s.required.iter().all(|n| names.contains(n)) {
            return Err(shape("missing required input"));
        }
        if let Some(callback) = &op.callback {
            let invalid = || error(at, "type-mismatch: invalid presentation callback");
            let f = functions.get(callback.as_str()).ok_or_else(invalid)?;
            if f.phase != Phase::Action || f.binding.ty != Type::Unit || f.params.len() != 1 {
                return Err(invalid());
            }
            let Some(Data::Record { fields, .. }) = data(unit, f.params[0].ty) else {
                return Err(invalid());
            };
            let stamp = [("generation", Domain::Number), ("revision", Domain::Number)];
            if fields.len() != s.facts.len() + stamp.len()
                || !stamp
                    .iter()
                    .chain(s.facts)
                    .all(|(n, d)| fields.iter().any(|f| f.name == *n && d.accepts(unit, f.ty)))
            {
                return Err(invalid());
            }
        } else if op.kind == "axis" {
            return Err(shape("axis needs a sample callback"));
        }
    }
    Ok(())
}
