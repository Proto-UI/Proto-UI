use super::*;
use anatomy::data;

#[derive(Clone, Copy)]
enum FieldDomain {
    Number,
    Text,
    OptionText,
    TextList,
}

fn matches_domain(unit: &Unit, ty: Type, domain: FieldDomain) -> bool {
    match domain {
        FieldDomain::Number => ty == Type::Number,
        FieldDomain::Text => ty == Type::Text,
        FieldDomain::TextList => matches!(data(unit, ty), Some(Data::TextList { .. })),
        FieldDomain::OptionText => {
            let Some(Data::Tagged { discriminant, cases, .. }) = data(unit, ty) else {
                return false;
            };
            if discriminant != "kind" || cases.len() != 2 {
                return false;
            }
            cases.iter().any(|c| {
                c.tag == "none"
                    && matches!(data(unit, c.payload), Some(Data::Record { fields, .. }) if fields.is_empty())
            }) && cases.iter().any(|c| {
                c.tag == "some"
                    && matches!(
                        data(unit, c.payload),
                        Some(Data::Record { fields, .. })
                            if fields.len() == 1 && fields[0].name == "value" && fields[0].ty == Type::Text
                    )
            })
        }
    }
}

fn matches_material_sample(unit: &Unit, ty: Type) -> bool {
    let Some(Data::Record { fields, .. }) = data(unit, ty) else {
        return false;
    };
    let expected = [
        ("generation", FieldDomain::Number),
        ("revision", FieldDomain::Number),
        ("decision", FieldDomain::Text),
        ("requestedIntent", FieldDomain::OptionText),
        ("selectedBackend", FieldDomain::OptionText),
        ("selectedProfile", FieldDomain::OptionText),
        ("effectiveMotion", FieldDomain::OptionText),
        ("diagnostics", FieldDomain::TextList),
    ];
    fields.len() == expected.len()
        && expected.iter().all(|(name, domain)| {
            fields
                .iter()
                .any(|f| f.name == *name && matches_domain(unit, f.ty, *domain))
        })
}

pub fn validate_slot(
    unit: &Unit,
    body: &Component,
    op: &Presentation,
    functions: &HashMap<&str, &Behavior>,
) -> Result<()> {
    let at = &op.source;
    let shape = |msg: &str| error(at, format_args!("ir-shape: {msg}"));
    let Some(slot) = &op.material else {
        return Err(shape("material declaration requires a slot"));
    };
    if !op.inputs.is_empty()
        || op.mode.is_some()
        || op.policies.is_some()
        || op.regions.is_some()
    {
        return Err(shape("material declaration takes no inputs, mode, policies or regions"));
    }
    if slot.version != 2
        || slot.shape.kind != "rounded-rect"
        || slot.shape.geometry != "style"
        || slot.fallback.fill != "style"
        || slot.fallback.foreground != "style"
        || slot
            .paint_reservation
            .as_deref()
            .is_some_and(|v| v != "required")
    {
        return Err(shape("invalid material slot"));
    }
    if let MaterialSource::OwnedScene { slot: scene_slot } = &slot.source {
        if scene_slot.trim().is_empty() {
            return Err(shape("owned-scene material source requires a nonempty slot"));
        }
    }
    if let Some(callback) = &op.callback {
        let invalid = || error(at, "type-mismatch: invalid material sample callback");
        let f = functions.get(callback.as_str()).ok_or_else(invalid)?;
        if f.phase != Phase::Action
            || f.binding.ty != Type::Unit
            || f.params.len() != 1
            || !matches_material_sample(unit, f.params[0].ty)
        {
            return Err(invalid());
        }
    }
    let _ = body;
    Ok(())
}

pub fn validate_candidate(candidate: &MaterialCandidate, at: &Source) -> Result<()> {
    let shape = |msg: &str| error(at, format_args!("ir-shape: {msg}"));
    match candidate {
        MaterialCandidate::LiquidGlass {
            variant,
            tint,
            deformation,
        } => {
            if variant
                .as_deref()
                .is_some_and(|v| !matches!(v, "regular" | "clear"))
            {
                return Err(shape("invalid liquid-glass variant"));
            }
            if tint.as_deref().is_some_and(|t| t != "style-fill") {
                return Err(shape("invalid liquid-glass tint"));
            }
            if let Some(def) = deformation {
                if def.kind != "press"
                    || !matches!(def.phase.as_str(), "rest" | "pressed")
                    || def.contact.as_deref().is_some_and(|c| c != "pointer")
                {
                    return Err(shape("invalid liquid-glass press deformation"));
                }
            }
        }
        MaterialCandidate::AdaptiveBlur { tone } => {
            if tone
                .as_deref()
                .is_some_and(|t| !matches!(t, "system" | "light" | "dark"))
            {
                return Err(shape("invalid adaptive-blur tone"));
            }
        }
    }
    Ok(())
}
