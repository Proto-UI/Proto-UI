use super::*;

pub(super) type Families<'a> = HashMap<&'a str, HashMap<&'a str, &'a Role>>;

fn scalar(ty: Type, at: &Source) -> Result<()> {
    if matches!(ty, Type::Bool | Type::Number | Type::Text) {
        Ok(())
    } else {
        Err(error(at, "a public part member requires a scalar type"))
    }
}

pub(super) fn families(unit: &Unit) -> Result<Families<'_>> {
    let mut families = HashMap::new();
    for family in &unit.families {
        source(&family.source)?;
        if family.debug_name.is_empty() {
            return Err(error(&family.source, "empty anatomy family label"));
        }
        let mut roles = HashMap::new();
        for role in &family.roles {
            source(&role.source)?;
            insert(&mut roles, &role.name, role, &role.source, "anatomy role")?;
            let mut members = HashMap::new();
            if role.focus_self {
                members.insert("focusSelf", ());
            }
            for field in &role.states {
                source(&field.source)?;
                insert(
                    &mut members,
                    &field.name,
                    (),
                    &field.source,
                    "public part member",
                )?;
                scalar(field.ty, &field.source)?;
            }
            for action in &role.actions {
                source(&action.source)?;
                insert(
                    &mut members,
                    &action.name,
                    (),
                    &action.source,
                    "public part member",
                )?;
                for &ty in &action.params {
                    scalar(ty, &action.source)?;
                }
            }
        }
        if !roles.contains_key("root") {
            return Err(error(&family.source, "anatomy family requires a root role"));
        }
        insert(
            &mut families,
            &family.id,
            roles,
            &family.source,
            "anatomy family",
        )?;
    }
    Ok(families)
}

pub(super) fn role<'a>(
    families: &Families<'a>,
    family: &str,
    name: &str,
    at: &Source,
) -> Result<&'a Role> {
    source(at)?;
    let roles = families
        .get(family)
        .ok_or_else(|| error(at, format_args!("unknown anatomy family {family:?}")))?;
    lookup(roles, name, at, "anatomy role")
}

fn part_type(unit: &Unit, ty: Type, family: &str, role: &str, plural: bool) -> bool {
    let Type::Data(i) = ty else { return false };
    match unit.types.get(i) {
        Some(Data::Parts {
            family: f, role: r, ..
        }) if plural => f == family && r == role,
        Some(Data::Part {
            family: f, role: r, ..
        }) if !plural => f == family && r == role,
        _ => false,
    }
}

pub(super) fn data(unit: &Unit, ty: Type) -> Option<&Data> {
    let Type::Data(i) = ty else { return None };
    unit.types.get(i)
}

fn is_handle(unit: &Unit, ty: Type) -> bool {
    matches!(data(unit, ty), Some(Data::Part { .. } | Data::Parts { .. }))
}

pub(super) fn storable(unit: &Unit, ty: Type, at: &Source) -> Result<()> {
    if is_handle(unit, ty) {
        return Err(error(at, "a part handle is local to its anatomy domain"));
    }
    Ok(())
}

fn signature(unit: &Unit, e: &PartEdge, r: &Role, claimed: &str) -> bool {
    use PartOp::*;
    let named = matches!(e.op, Get | Call | Where | IndexOfState);
    if named != e.member.is_some() {
        return false;
    }
    let field = r.states.iter().find(|m| Some(&m.name) == e.member.as_ref());
    let action = r
        .actions
        .iter()
        .find(|m| Some(&m.name) == e.member.as_ref());
    let part = |ty, many| part_type(unit, ty, &e.family, &e.role, many);
    let out = e.result;
    match (e.op, e.params.as_slice()) {
        (PartsOf, []) => part(out, true),
        (IndexOfSelf, []) => claimed == r.name && out == Type::Number,
        (Length, [p]) => part(*p, true) && out == Type::Number,
        (At, [p, Type::Number]) => part(*p, true) && part(out, false),
        (Where | IndexOfState, [p, t]) => {
            part(*p, true)
                && field.is_some_and(|m| m.ty == *t)
                && (if e.op == Where {
                    part(out, true)
                } else {
                    out == Type::Number
                })
        }
        (Get, [p]) => part(*p, false) && field.is_some_and(|m| m.ty == out),
        (Call, [p, args @ ..]) => {
            part(*p, false) && out == Type::Unit && action.is_some_and(|m| m.params == args)
        }
        (FocusSelf, [p] | [p, Type::Bool, Type::Text]) => {
            part(*p, false) && r.focus_self && out == Type::Unit
        }
        _ => false,
    }
}

pub(super) fn validate<'a>(
    unit: &Unit,
    families: &Families<'_>,
    body: &'a Component,
) -> Result<Option<(&'a str, &'a Source)>> {
    let mut text_site = None;
    let functions: HashMap<_, _> = body
        .behaviors
        .iter()
        .map(|f| (f.binding.id.as_str(), f))
        .collect();
    let mut edges = HashMap::new();
    let mut claims = HashMap::new();
    if let Some(a) = &body.anatomy {
        if a.claims.is_empty() && a.subscriptions.is_empty() && a.edges.is_empty() {
            return Err(error(&body.source, "omit empty component anatomy"));
        }
        for claim in &a.claims {
            let at = &claim.source;
            let r = role(families, &claim.family, &claim.role, at)?;
            insert(
                &mut claims,
                &claim.family,
                claim.role.as_str(),
                at,
                "family claim",
            )?;
            for field in &r.states {
                let f = body
                    .projections
                    .iter()
                    .find(|p| p.name == field.name)
                    .and_then(|p| functions.get(p.function.as_str()));
                if !f.is_some_and(|f| {
                    f.phase == Phase::Pure && f.params.is_empty() && f.binding.ty == field.ty
                }) {
                    return Err(error(
                        at,
                        format_args!(
                            "role {:?} requires exposed state {:?} with its declared type",
                            r.name, field.name
                        ),
                    ));
                }
            }
            for action in &r.actions {
                let f = body
                    .actions
                    .iter()
                    .find(|p| p.name == action.name)
                    .and_then(|p| functions.get(p.function.as_str()));
                if !f.is_some_and(|f| {
                    f.phase == Phase::Action
                        && f.binding.ty == Type::Unit
                        && f.params
                            .iter()
                            .map(|p| p.ty)
                            .eq(action.params.iter().copied())
                }) {
                    return Err(error(
                        at,
                        format_args!(
                            "role {:?} requires exposed action {:?} with its declared signature",
                            r.name, action.name
                        ),
                    ));
                }
            }
            if r.focus_self
                && body
                    .traits
                    .as_ref()
                    .and_then(|t| t.focus.as_ref())
                    .and_then(|f| f.command.as_deref())
                    != Some("focusSelf")
            {
                return Err(error(at, "the role requires the exposed focusSelf command"));
            }
        }
        for s in &a.subscriptions {
            role(families, &s.family, &s.role, &s.source)?;
            lookup(&claims, &s.family, &s.source, "subscriber family claim")?;
            let f = lookup(&functions, &s.function, &s.source, "parts subscriber")?;
            let args_ok = match f.params.as_slice() {
                [] => true,
                [p] => part_type(unit, p.ty, &s.family, &s.role, true),
                _ => false,
            };
            if f.phase != Phase::Action || f.binding.ty != Type::Unit || !args_ok {
                return Err(error(&s.source, "invalid parts subscriber signature"));
            }
        }
        for e in &a.edges {
            let r = role(families, &e.family, &e.role, &e.source)?;
            let claimed = lookup(&claims, &e.family, &e.source, "part edge family claim")?;
            if !signature(unit, e, r, claimed) {
                return Err(error(
                    &e.source,
                    format_args!(
                        "invalid {:?} part edge signature or member of {:?}",
                        e.op, e.role
                    ),
                ));
            }
            insert(&mut edges, &e.id, e, &e.source, "part edge")?;
        }
    }
    for b in body
        .props
        .iter()
        .map(|p| &p.binding)
        .chain(body.fields.iter().map(|f| &f.binding))
        .chain(&body.signals)
    {
        storable(unit, b.ty, &b.source)?;
    }
    for named in body.actions.iter().chain(&body.projections) {
        if let Some(f) = functions.get(named.function.as_str()) {
            for p in std::iter::once(&f.binding).chain(&f.params) {
                storable(unit, p.ty, &p.source)?;
            }
        }
    }
    for f in &body.behaviors {
        if f.phase == Phase::Task {
            for p in std::iter::once(&f.binding).chain(&f.params) {
                storable(unit, p.ty, &p.source)?;
            }
        }
        for block in &f.blocks {
            let mut locals: HashMap<_, _> = f
                .params
                .iter()
                .chain(&block.params)
                .map(|p| (p.id.as_str(), p.ty))
                .collect();
            let mut visit = |mut values: Vec<&'a Value>,
                             at: &Source,
                             locals: &HashMap<&str, Type>,
                             sample: Option<&Value>|
             -> Result<()> {
                while let Some(v) = values.pop() {
                    match v {
                        Value::TextFold {
                            source: site,
                            value,
                        } => {
                            source(site)?;
                            text_site.get_or_insert(("text-fold", site));
                            if operand(value, &edges, locals, body, unit) != Some(Type::Text) {
                                return Err(error(site, "type-mismatch: text-fold requires Text"));
                            }
                            values.push(value);
                        }
                        Value::TextContains {
                            source: site,
                            left,
                            right,
                        } => {
                            source(site)?;
                            text_site.get_or_insert(("text-contains", site));
                            if [left, right]
                                .iter()
                                .any(|v| operand(v, &edges, locals, body, unit) != Some(Type::Text))
                            {
                                return Err(error(
                                    site,
                                    "type-mismatch: text-contains requires two Text operands",
                                ));
                            }
                            values.push(left);
                            values.push(right);
                        }
                        Value::ClockNow { source: clock } => {
                            source(clock)?;
                            if !sample.is_some_and(|root| std::ptr::eq(root, v))
                                || !matches!(f.phase, Phase::Action | Phase::Task)
                            {
                                return Err(error(
                                    clock,
                                    "a clock read requires an action or task segment",
                                ));
                            }
                        }
                        Value::PartRead { edge, args } => {
                            check_use(&edges, edge, args, f, false, at, locals, body, unit)?;
                            values.extend(args);
                        }
                        Value::Call { args, .. } => values.extend(args),
                        Value::Record { fields, .. } => {
                            values.extend(fields.iter().map(|f| &f.value))
                        }
                        Value::Tagged { payload, .. } => values.push(payload),
                        Value::Binary { left, right, .. } => {
                            values.push(left);
                            values.push(right);
                        }
                        Value::Member { value, .. }
                        | Value::Not { value }
                        | Value::Tag { value }
                        | Value::HasValue { value }
                        | Value::WidenText { value } => values.push(value),
                        _ => (),
                    }
                }
                Ok(())
            };
            for i in &block.instructions {
                match i {
                    Instruction::PartEffect { edge, args, source } => {
                        check_use(&edges, edge, args, f, true, source, &locals, body, unit)?;
                        visit(args.iter().collect(), source, &locals, None)?;
                    }
                    Instruction::Let {
                        binding,
                        value,
                        source,
                    } => {
                        visit(vec![value], source, &locals, Some(value))?;
                        if let Value::ClockNow { source: at } = value {
                            expect(binding.ty, Type::Number, at, "clock sample")?;
                        }
                        if matches!(value, Value::PartRead { .. }) || is_handle(unit, binding.ty) {
                            expect(
                                operand(value, &edges, &locals, body, unit)
                                    .ok_or_else(|| error(source, "invalid part initializer"))?,
                                binding.ty,
                                source,
                                "part initializer",
                            )?;
                        }
                        locals.insert(&binding.id, binding.ty);
                    }
                    Instruction::Write { value, source, .. }
                    | Instruction::Emit { value, source, .. } => {
                        visit(vec![value], source, &locals, None)?
                    }
                    Instruction::Start { task, args, source } => {
                        let target = lookup(&functions, task, source, "started task")?;
                        if target.phase != Phase::Task
                            || !body.tasks.iter().any(|t| t.function == *task)
                        {
                            return Err(error(source, "unknown owned task"));
                        }
                        if target.params.len() != args.len()
                            || !target
                                .params
                                .iter()
                                .zip(args)
                                .all(|(p, a)| operand(a, &edges, &locals, body, unit) == Some(p.ty))
                        {
                            return Err(error(source, "invalid task start operands"));
                        }
                        visit(args.iter().collect(), source, &locals, None)?;
                    }
                    Instruction::Invoke { args, source, .. } => {
                        visit(args.iter().collect(), source, &locals, None)?
                    }
                    Instruction::Cancel { task, source } => {
                        if !body.tasks.iter().any(|t| t.function == *task) {
                            return Err(error(source, "unknown cancellation target"));
                        }
                    }
                }
            }
            let mut values = Vec::new();
            match &block.end {
                End::Return { value, .. } => values.extend(value),
                End::Fail { .. } => (),
                End::Jump { to, .. } => values.extend(&to.args),
                End::Branch {
                    condition, yes, no, ..
                } => {
                    values.push(condition);
                    values.extend(&yes.args);
                    values.extend(&no.args);
                }
                End::Presence {
                    value,
                    present,
                    omitted,
                    ..
                } => {
                    values.push(value);
                    values.extend(&present.args);
                    values.extend(&omitted.args);
                }
                End::Match { value, cases, .. } => {
                    values.push(value);
                    for c in cases {
                        values.extend(&c.to.args);
                    }
                }
                End::Await {
                    external,
                    args,
                    resume,
                    source: at,
                } => {
                    let command = unit
                        .externs
                        .iter()
                        .find(|e| e.binding.id == *external)
                        .ok_or_else(|| error(at, "unknown await command"))?;
                    if command.intrinsic.is_some() {
                        let resumed = f.blocks.iter().find(|b| b.id == resume.block);
                        if f.phase != Phase::Task
                            || args.len() != 1
                            || operand(&args[0], &edges, &locals, body, unit) != Some(Type::Number)
                            || !resumed.is_some_and(|b| {
                                b.params.len() == resume.args.len() + 1
                                    && b.params[0].ty == command.binding.ty
                                    && b.params[1..].iter().zip(&resume.args).all(|(p, a)| {
                                        operand(a, &edges, &locals, body, unit) == Some(p.ty)
                                    })
                            })
                        {
                            return Err(error(
                                at,
                                "invalid delay duration, task phase or resume operand",
                            ));
                        }
                    }
                    values.extend(args);
                    values.extend(&resume.args);
                }
            }
            visit(values, block.end.source(), &locals, None)?;
        }
    }
    Ok(text_site)
}

fn check_use(
    edges: &HashMap<&str, &PartEdge>,
    id: &str,
    args: &[Value],
    f: &Behavior,
    effect: bool,
    at: &Source,
    locals: &HashMap<&str, Type>,
    body: &Component,
    unit: &Unit,
) -> Result<()> {
    let e = lookup(edges, id, at, "part edge")?;
    if matches!(e.op, PartOp::Call | PartOp::FocusSelf) != effect
        || matches!(f.phase, Phase::Init | Phase::Task)
        || (effect && f.phase != Phase::Action)
    {
        return Err(error(at, "invalid part operation phase"));
    }
    if args.len() != e.params.len() {
        return Err(error(&e.source, "wrong part operand count"));
    }
    for (arg, &ty) in args.iter().zip(&e.params) {
        expect(
            operand(arg, edges, locals, body, unit)
                .ok_or_else(|| error(&e.source, "unknown part operand"))?,
            ty,
            &e.source,
            "part operand",
        )?;
    }
    Ok(())
}
fn operand(
    v: &Value,
    edges: &HashMap<&str, &PartEdge>,
    locals: &HashMap<&str, Type>,
    body: &Component,
    unit: &Unit,
) -> Option<Type> {
    let ty_of = |v: &Value| operand(v, edges, locals, body, unit);
    match v {
        Value::TextFold { .. } => Some(Type::Text),
        Value::TextContains { .. } => Some(Type::Bool),
        Value::ClockNow { .. } => Some(Type::Number),
        Value::PartRead { edge, .. } => Some(edges.get(edge.as_str())?.result),
        Value::Local { id } => locals.get(id.as_str()).copied(),
        Value::Prop { id } => Some(body.props.iter().find(|p| p.binding.id == *id)?.binding.ty),
        Value::State { id } | Value::Capture { id } => {
            let kind = if matches!(v, Value::State { .. }) {
                FieldKind::State
            } else {
                FieldKind::Capture
            };
            Some(
                body.fields
                    .iter()
                    .find(|f| f.binding.id == *id && f.kind == kind)?
                    .binding
                    .ty,
            )
        }
        Value::Context { id } => Some(
            body.consumes
                .iter()
                .find(|p| p.binding.id == *id)?
                .binding
                .ty,
        ),
        Value::LiteralText { ty } => {
            matches!(data(unit, *ty), Some(Data::TextLiteral { .. })).then_some(*ty)
        }
        Value::Record { ty, fields } => {
            let Data::Record {
                fields: declared, ..
            } = data(unit, *ty)?
            else {
                return None;
            };
            let mut seen = HashSet::new();
            (fields.len() == declared.len()
                && fields.iter().all(|f| {
                    seen.insert(&f.name)
                        && declared
                            .iter()
                            .any(|d| d.name == f.name && Some(d.ty) == ty_of(&f.value))
                }))
            .then_some(*ty)
        }
        Value::Tagged { ty, tag, payload } => {
            let Data::Tagged { cases, .. } = data(unit, *ty)? else {
                return None;
            };
            cases
                .iter()
                .any(|c| c.tag == *tag && Some(c.payload) == ty_of(payload))
                .then_some(*ty)
        }
        Value::Call { function, args } => {
            let f = body
                .behaviors
                .iter()
                .find(|f| f.binding.id == *function && f.phase == Phase::Pure)?;
            (args.len() == f.params.len()
                && args
                    .iter()
                    .zip(&f.params)
                    .all(|(a, p)| ty_of(a) == Some(p.ty)))
            .then_some(f.binding.ty)
        }
        Value::Member { value, field } => {
            let Data::Record { fields, .. } = data(unit, ty_of(value)?)? else {
                return None;
            };
            Some(fields.iter().find(|f| f.name == *field)?.ty)
        }
        Value::Bool { .. } => Some(Type::Bool),
        Value::Text { .. } => Some(Type::Text),
        Value::Tokens { .. } => Some(Type::Tokens),
        Value::Number { bits } => (bits.len() == 16 && bits.bytes().all(|b| b.is_ascii_hexdigit()))
            .then_some(Type::Number),
        Value::Not { value } => (ty_of(value)? == Type::Bool).then_some(Type::Bool),
        Value::HasValue { value } => {
            matches!(data(unit, ty_of(value)?), Some(Data::Presence { .. })).then_some(Type::Bool)
        }
        Value::Tag { value } => {
            matches!(data(unit, ty_of(value)?), Some(Data::Tagged { .. })).then_some(Type::Text)
        }
        Value::WidenText { value } => {
            matches!(data(unit, ty_of(value)?), Some(Data::TextLiteral { .. }))
                .then_some(Type::Text)
        }
        Value::Binary { op, left, right } => {
            let (left, right) = (ty_of(left)?, ty_of(right)?);
            match op {
                Op::Equal => (left == right).then_some(Type::Bool),
                Op::Add | Op::Multiply => {
                    (left == Type::Number && right == left).then_some(Type::Number)
                }
                Op::Concat => (left == Type::Text && right == left).then_some(Type::Text),
            }
        }
    }
}
