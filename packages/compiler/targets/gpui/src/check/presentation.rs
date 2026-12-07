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
        "overlay" => Schema {
            modes: &[],
            inputs: &[("open", Bool), ("portal", Bool), ("container", Text)],
            required: &["open"],
            facts: &[],
        },
        "positioning" => Schema {
            modes: &[],
            inputs: &[
                ("x", Number),
                ("y", Number),
                ("sideOffset", Number),
                ("alignOffset", Number),
                ("avoidCollisions", Bool),
                ("collisionPadding", Number),
            ],
            required: &[],
            facts: &[
                ("x", Number),
                ("y", Number),
                ("placement", Text),
                ("align", Text),
                ("availableWidth", Number),
                ("availableHeight", Number),
                ("anchored", Bool),
            ],
        },
        "focusScope" => Schema {
            modes: &[],
            inputs: &[("trap", Bool), ("loop", Bool)],
            required: &[],
            facts: &[],
        },
        "boundary" => Schema {
            modes: &[],
            inputs: &[
                ("closeOnEscape", Bool),
                ("closeOnOutsidePress", Bool),
                ("closeOnFocusOutside", Bool),
            ],
            required: &[],
            facts: &[],
        },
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
        "material" => Schema {
            modes: &[],
            inputs: &[],
            required: &[],
            facts: &[],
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
        if op.kind == "material" {
            material::validate_slot(unit, body, op, &functions)?;
            continue;
        }
        if op.material.is_some() {
            return Err(shape("only material declarations carry a material slot"));
        }
        if op.kind == "window" && (!children.is_empty() || !ops.iter().any(|b| b.kind == "scroll"))
        {
            return Err(shape("a window owns the children of its scroll surface"));
        }
        if let Some(policies) = &op.policies {
            if !matches!(op.kind.as_str(), "positioning" | "focusScope") {
                return Err(shape("unexpected policies"));
            }
            for (key, value) in policies {
                let valid = matches!(
                    (op.kind.as_str(), key.as_str(), value.as_str()),
                    (
                        "positioning",
                        "placement",
                        "top" | "right" | "bottom" | "left"
                    ) | ("positioning", "align", "start" | "center" | "end")
                        | ("positioning", "strategy", "fixed" | "absolute")
                        | ("focusScope", "entry", "first" | "container" | "manual")
                        | ("focusScope", "restore", "trigger" | "previous" | "none")
                );
                if !valid {
                    return Err(shape("invalid view policy"));
                }
            }
        }
        if let Some(regions) = &op.regions {
            let Some(family) = unit.families.iter().find(|f| f.id == regions.family) else {
                return Err(shape("unknown overlay region family"));
            };
            if op.kind != "overlay"
                || !body
                    .anatomy
                    .as_ref()
                    .is_some_and(|a| a.claims.iter().any(|c| c.family == regions.family))
                || (regions.anchor.is_none() && regions.trigger.is_none())
                || !regions
                    .anchor
                    .iter()
                    .chain(&regions.trigger)
                    .all(|role| family.roles.iter().any(|r| &r.name == role))
            {
                return Err(shape("invalid overlay region"));
            }
        }
        if matches!(op.kind.as_str(), "positioning" | "boundary" | "focusScope")
            && !ops.iter().any(|b| b.kind == "overlay")
        {
            return Err(shape("missing overlay owner"));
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
        if op.kind == "positioning" && names.contains("x") != names.contains("y") {
            return Err(shape("incomplete point"));
        }
        if let Some(callback) = &op.callback {
            if matches!(op.kind.as_str(), "overlay" | "focusScope") {
                return Err(shape("unexpected callback"));
            }
            let invalid = || error(at, "type-mismatch: invalid presentation callback");
            let f = functions.get(callback.as_str()).ok_or_else(invalid)?;
            if f.phase != Phase::Action || f.binding.ty != Type::Unit || f.params.len() != 1 {
                return Err(invalid());
            }
            if op.kind == "boundary" {
                if f.params[0].ty != Type::Text {
                    return Err(invalid());
                }
                continue;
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
        } else if matches!(op.kind.as_str(), "axis" | "boundary") {
            return Err(shape("missing required view callback"));
        }
    }
    Ok(())
}
