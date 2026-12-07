use crate::ir::*;
mod anatomy;
mod material;
mod native_controls;
mod presentation;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

pub type Result<T, E = String> = std::result::Result<T, E>;

fn error(at: &Source, message: impl std::fmt::Display) -> String { format!("{at}: invalid-ir: {message}") }
fn source(at: &Source) -> Result<()> {
    if at.file.is_empty() || at.start > at.end || at.end > (1_u64 << 53) - 1 {
        Err(error(at, "a source span needs a file and ordered safe-integer offsets"))
    } else { Ok(()) }
}
fn type_bound(ty: Type, limit: usize, at: &Source) -> Result<()> {
    if let Type::Data(i) = ty { if i >= limit { return Err(error(at, format_args!("data:{i} must reference an earlier declared type (limit {limit})"))); } }
    Ok(())
}
fn binding(b: &Binding, type_count: usize) -> Result<()> {
    source(&b.source)?;
    type_bound(b.ty, type_count, &b.source)?;
    if b.id.is_empty() || b.name.is_empty() { Err(error(&b.source, "binding ID and name must be nonempty")) } else { Ok(()) }
}
fn expect(actual: Type, expected: Type, at: &Source, label: &str) -> Result<()> {
    if actual == expected { Ok(()) } else { Err(error(at, format_args!("{label}: expected {expected:?}, received {actual:?}"))) }
}
fn literal_type(v: &Value, at: &Source) -> Result<Option<Type>> {
    Ok(Some(match v {
        Value::Bool { .. } => Type::Bool,
        Value::Number { bits } => {
            if bits.len() != 16 || !bits.bytes().all(|b| b.is_ascii_hexdigit()) { return Err(error(at, "number bits must contain exactly sixteen hexadecimal digits")); }
            Type::Number
        }
        Value::Text { .. } => Type::Text,
        Value::Tokens { .. } => Type::Tokens,
        _ => return Ok(None),
    }))
}
fn lookup<T: Copy>(map: &HashMap<&str, T>, id: &str, at: &Source, kind: &str) -> Result<T> {
    map.get(id).copied().ok_or_else(|| error(at, format_args!("unknown {kind} {id:?}; supply a resolved {kind} binding")))
}
fn insert<'a, T>(map: &mut HashMap<&'a str, T>, id: &'a str, item: T, at: &Source, kind: &str) -> Result<()> {
    if id.is_empty() || map.insert(id, item).is_some() { Err(error(at, format_args!("empty or duplicate {kind} ID {id:?}"))) } else { Ok(()) }
}

#[derive(Clone, Copy, Eq, PartialEq, PartialOrd, Ord, Debug)]
pub enum Place { Prop(usize), Field(usize), Context(usize) }

#[derive(Default)]
pub struct Facts {
    pub reads: Vec<Place>,
    pub writes: BTreeSet<usize>,
    pub calls: Vec<usize>,
    pub emits: bool,
    pub task_effects: bool,
}

impl Facts {
    pub fn inputs(&self) -> impl Iterator<Item = Place> + '_ {
        self.reads.iter().copied().filter(|p| !matches!(p, Place::Field(i) if self.writes.contains(i)))
    }
}

pub struct Function<'a> {
    pub blocks: HashMap<&'a str, usize>,
    pub entry: usize,
    pub live_blocks: Vec<usize>,
    pub facts: Facts,
    pub form: &'a BehaviorForm,
    pub segment: Option<&'a ResolvedSegment>,
}

pub struct Checked<'a> {
    pub ir: &'a Component,
    pub unit: &'a Unit,
    pub lowering: &'a BodyLowering,
    pub general_actions: BTreeSet<usize>,
    pub links: &'a Links<'a>,
    pub index: usize,
    pub places: HashMap<&'a str, Place>,
    pub signals: HashMap<&'a str, usize>,
    pub functions: HashMap<&'a str, usize>,
    pub bodies: Vec<Function<'a>>,
    pub reached: Vec<usize>,
    pub derived: BTreeSet<usize>,
    pub actions: BTreeSet<usize>,
    pub tasks: BTreeSet<usize>,
    pub has_styles: bool,
    pub members: &'a [HashMap<&'a str, usize>],
}

pub struct Links<'a> {
    pub components: HashMap<&'a str, usize>,
    pub keys: HashMap<&'a str, usize>,
    pub externs: HashMap<&'a str, usize>,
    pub children: Vec<Vec<&'a View>>,
    pub required: Vec<BTreeMap<usize, &'a Source>>,
    text_sites: Vec<Option<(&'a str, &'a Source)>>,
    pub required_style: Vec<Option<&'a Source>>,
    pub scoped: bool,
    pub styled: bool,
    members: Vec<HashMap<&'a str, usize>>,
}

struct Walk {
    order: Vec<usize>,
    cycle: Option<Vec<usize>>,
}

// Children precede their parents when propagating linked host requirements.
fn postorder(roots: impl IntoIterator<Item = usize>, edges: &[Vec<usize>]) -> Walk {
    let mut marks = vec![0; edges.len()];
    let mut order = Vec::new();
    let mut cycle = None;
    for root in roots {
        if marks[root] != 0 { continue; }
        marks[root] = 1;
        let mut path = vec![(root, 0)];
        while let Some((id, next)) = path.last_mut() {
            if let Some(&child) = edges[*id].get(*next) {
                *next += 1;
                match marks[child] {
                    0 => { marks[child] = 1; path.push((child, 0)); }
                    1 if cycle.is_none() => {
                        let mut witness: Vec<_> = path.iter().map(|(n, _)| *n).skip_while(|n| *n != child).collect();
                        witness.push(child);
                        cycle = Some(witness);
                    }
                    _ => {}
                }
            } else {
                marks[*id] = 2;
                order.push(*id);
                path.pop();
            }
        }
    }
    Walk { order, cycle }
}

impl<'a> Links<'a> {
    pub fn new(unit: &'a Unit) -> Result<Self> {
        if unit.version != 5 { return Err(error(&unit.bodies[0].source, "expected ComponentIR version 5")); }
        let families = anatomy::families(unit)?;
        // Record fields and tagged cases both have exact string names local to their type.
        let mut members: Vec<HashMap<&str, usize>> = Vec::with_capacity(unit.types.len());
        for (i, data) in unit.types.iter().enumerate() {
            let mut by_name = HashMap::new();
            match data {
                Data::Part { family, role, source: at } | Data::Parts { family, role, source: at } => { anatomy::role(&families, family, role, at)?; }
                Data::TextLiteral { source: at, .. } | Data::TextList { source: at } => source(at)?,
                Data::Presence { value, source: at } => { source(at)?; type_bound(*value, i, at)?; anatomy::storable(unit, *value, at)?; }
                Data::Tagged { discriminant, cases, source: at } => {
                    source(at)?;
                    if cases.is_empty() { return Err(error(at, format_args!("data:{i} requires at least one tagged case"))); }
                    for (j, case) in cases.iter().enumerate() {
                        source(&case.source)?;
                        if by_name.insert(case.tag.as_str(), j).is_some() {
                            return Err(error(&case.source, format_args!("duplicate tag {:?} in data:{i}", case.tag)));
                        }
                        let p = match case.payload {
                            Type::Data(p) if p < i && matches!(&unit.types[p], Data::Record { .. }) => p,
                            _ => return Err(error(&case.source, "a tagged payload must be an earlier closed record")),
                        };
                        if members[p].contains_key(discriminant.as_str()) {
                            return Err(error(&case.source, format_args!("payload for {:?} already contains the discriminant {discriminant:?}", case.tag)));
                        }
                    }
                }
                Data::Record { fields, source: at } => {
                    source(at)?;
                    for (j, field) in fields.iter().enumerate() {
                        source(&field.source)?;
                        type_bound(field.ty, i, &field.source)?;
                        anatomy::storable(unit, field.ty, &field.source)?;
                        // Record keys are strings. Exact public Rust spelling is
                        // checked separately from record identity and uniqueness.
                        if by_name.insert(field.name.as_str(), j).is_some() {
                            return Err(error(&field.source, format_args!("duplicate record field {:?}", field.name)));
                        }
                    }
                }
            }
            members.push(by_name);
        }
        let mut externs = HashMap::with_capacity(unit.externs.len());
        for (i, external) in unit.externs.iter().enumerate() {
            let at = &external.binding.source;
            for p in std::iter::once(&external.binding).chain(&external.params) { anatomy::storable(unit, p.ty, &p.source)?; }
            binding(&external.binding, unit.types.len())?;
            insert(&mut externs, &external.binding.id, i, at, "extern")?;
            if external.name.is_empty() { return Err(error(at, "an extern needs a registration name")); }
            if external.effect != "after-state-commit" || external.lifetime != "task" || !external.asynchronous {
                return Err(error(at, "an async extern requires the after-state-commit effect and task lifetime"));
            }
            let mut targets = [false; 5];
            for target in &external.targets {
                let index = match target.as_str() {
                    "react" => 0, "gpui" => 1, "vue2" => 2, "vue3" => 3, "web-components" => 4,
                    _ => return Err(error(at, format_args!("unknown extern target {target:?}"))),
                };
                if std::mem::replace(&mut targets[index], true) { return Err(error(at, format_args!("duplicate extern target {target:?}"))); }
            }
            let mut params = HashSet::with_capacity(external.params.len());
            for p in &external.params {
                binding(p, unit.types.len())?;
                if !params.insert(p.id.as_str()) { return Err(error(&p.source, format_args!("duplicate extern parameter {:?}", p.id))); }
            }
        }
        for external in &unit.externs { native_controls::check_delay(unit, external)?; }
        let text_sites = unit.bodies.iter()
            .map(|body| anatomy::validate(unit, &families, body))
            .collect::<Result<Vec<_>>>()?;
        for body in &unit.bodies { presentation::validate(unit, body)?; native_controls::validate(unit, body)?; }
        let mut keys = HashMap::new();
        let mut exports = HashSet::new();
        for (i, k) in unit.keys.iter().enumerate() {
            binding(&k.binding, unit.types.len())?;
            anatomy::storable(unit, k.binding.ty, &k.binding.source)?;
            insert(&mut keys, &k.binding.id, i, &k.binding.source, "nominal key")?;
            if let Some(n) = &k.export_name {
                if n.is_empty() || !exports.insert(n) { return Err(error(&k.binding.source, format_args!("empty or duplicate export {n:?}"))); }
            }
        }
        let mut components = HashMap::new();
        for (i, b) in unit.bodies.iter().enumerate() {
            source(&b.source)?;
            insert(&mut components, &b.id, i, &b.source, "component")?;
            if b.name.is_empty() || !exports.insert(&b.name) { return Err(error(&b.source, format_args!("empty or duplicate exported component {:?}", b.name))); }
            if b.prototype_name.as_deref() == Some("") { return Err(error(&b.source, "prototype metadata name must be nonempty")); }
        }
        let mut children = Vec::new();
        let mut edges = Vec::new();
        let mut required = Vec::new();
        let mut provided = Vec::new();
        let mut required_style = Vec::new();
        let mut scoped = unit.bodies.len() > 1 || !unit.keys.is_empty();
        for b in &unit.bodies {
            scoped |= !b.tasks.is_empty() || !b.created.is_empty();
            let mut needs = BTreeMap::new();
            for c in &b.consumes {
                let k = lookup(&keys, &c.key, &c.binding.source, "Context key")?;
                expect(c.binding.ty, unit.keys[k].binding.ty, &c.binding.source, "consumed Context")?;
                needs.insert(k, &c.binding.source);
            }
            let mut own = BTreeSet::new();
            for p in &b.provides {
                source(&p.source)?;
                let k = lookup(&keys, &p.key, &p.source, "Context key")?;
                if !own.insert(k) { return Err(error(&p.source, format_args!("duplicate provider for {:?}", p.key))); }
            }
            let mut sites = Vec::new();
            let mut targets = Vec::new();
            let mut style_source = None;
            let mut nodes = vec![&b.view];
            while let Some(node) = nodes.pop() {
                match node {
                    View::Child { component, source: at, .. } => { targets.push(lookup(&components, component, at, "child component")?); sites.push(node); }
                    View::Element { children, style, source: at, .. } => {
                        if let (None, Some(id)) = (style_source, style) {
                            let binding = b.behaviors.iter().find(|f| f.binding.id == *id);
                            style_source = Some(binding.map_or(at, |f| &f.binding.source));
                        }
                        nodes.extend(children.iter().rev());
                    }
                    View::Svg { children, .. } => nodes.extend(children.iter().rev()),
                    View::GeometryChoice { cases, .. } => nodes.extend(cases.iter().flat_map(|arm| &arm.children)),
                    View::Slot { .. } | View::Text { .. } => {}
                }
            }
            children.push(sites); edges.push(targets); required.push(needs); provided.push(own);
            required_style.push(style_source);
        }
        let walk = postorder(0..unit.bodies.len(), &edges);
        if let Some(cycle) = walk.cycle {
            return Err(error(&unit.bodies[cycle[0]].source, format_args!("cyclic component composition: {}", cycle.iter().map(|&i| unit.bodies[i].id.as_str()).collect::<Vec<_>>().join(" -> "))));
        }
        for i in walk.order {
            for &child in &edges[i] {
                let inherited: Vec<_> = required[child].iter().filter(|(key, _)| !provided[i].contains(*key)).map(|(&k, &at)| (k, at)).collect();
                required[i].extend(inherited);
                if required_style[i].is_none() { required_style[i] = required_style[child]; }
            }
        }
        let styled = required_style.iter().any(Option::is_some);
        Ok(Self { components, keys, externs, children, text_sites, required, required_style, scoped, styled, members })
    }
}

impl<'a> Checked<'a> {
    pub fn new(unit: &'a Unit, links: &'a Links<'a>, index: usize, lowering: &'a BodyLowering) -> Result<Self> {
        let ir = &unit.bodies[index];
        let mut checked = Self { ir, unit, links, index, lowering, general_actions: BTreeSet::new(), places: HashMap::new(), signals: HashMap::new(), functions: HashMap::new(), bodies: Vec::new(), reached: Vec::new(), derived: BTreeSet::new(), actions: BTreeSet::new(), tasks: BTreeSet::new(), has_styles: false, members: &links.members };
        let mut global = HashSet::new();
        for b in ir.props.iter().map(|p| &p.binding).chain(ir.fields.iter().map(|f| &f.binding)).chain(ir.consumes.iter().map(|c| &c.binding)).chain(&ir.signals).chain(ir.behaviors.iter().map(|f| &f.binding)) {
            binding(b, unit.types.len())?;
            if !global.insert(&b.id) { return Err(error(&b.source, format_args!("duplicate component binding {:?}", b.id))); }
        }
        for (i, prop) in ir.props.iter().enumerate() {
            let b = &prop.binding;
            if prop.control_mode.is_some() && checked.payload(b.ty).is_none() { return Err(error(&b.source, format_args!("controlled input {:?} requires a presence type", b.id))); }
            if let Some(options) = &prop.options {
                let keys: HashSet<_> = options.iter().collect();
                if b.ty != Type::Text || keys.is_empty() || keys.len() != options.len() || prop.default.as_ref().is_some_and(|v| !matches!(v, Value::Text { value } if keys.contains(value))) {
                    return Err(error(&b.source, "invalid finite text input options or default"));
                }
            }
            if let Some(v) = &prop.default {
                let actual = literal_type(v, &b.source)?.ok_or_else(|| error(&b.source, "an input default must be a literal"))?;
                expect(actual, b.ty, &b.source, "input default")?;
            }
            checked.places.insert(&b.id, Place::Prop(i));
        }
        for (i, f) in ir.fields.iter().enumerate() { checked.places.insert(&f.binding.id, Place::Field(i)); }
        for (i, c) in ir.consumes.iter().enumerate() { checked.places.insert(&c.binding.id, Place::Context(i)); }
        for (i, b) in ir.signals.iter().enumerate() { checked.signals.insert(&b.id, i); }
        if let Some(pairs) = &ir.controlled {
            if pairs.is_empty() { return Err(error(&ir.source, "omit controlled when a component has none")); }
            let mut paired_props = HashSet::with_capacity(pairs.len());
            let mut paired_signals = HashSet::with_capacity(pairs.len());
            let mut paired_states = HashSet::new();
            for pair in pairs {
                source(&pair.source)?;
                let Place::Prop(p) = lookup(&checked.places, &pair.prop, &pair.source, "controlled prop")? else {
                    return Err(error(&pair.source, format_args!("controlled prop {:?} must reference a prop", pair.prop)));
                };
                let Some(value_ty) = checked.payload(ir.props[p].binding.ty) else {
                    return Err(error(&pair.source, format_args!("controlled prop {:?} requires an optional presence type", pair.prop)));
                };
                if let Some(local) = &pair.local {
                    let Place::Field(i) = lookup(&checked.places, local, &pair.source, "controlled state")? else { return Err(error(&pair.source, "controlled binding requires state")); };
                    if !matches!(ir.props[p].control_mode, Some(ControlMode::Dynamic)) || ir.fields[i].kind != FieldKind::State || !paired_states.insert(i) {
                        return Err(error(&pair.source, "a dynamic input requires its own local state"));
                    }
                    expect(ir.fields[i].binding.ty, value_ty, &pair.source, "controlled local state")?;
                }
                let s = lookup(&checked.signals, &pair.signal, &pair.source, "controlled signal")?;
                expect(ir.signals[s].ty, value_ty, &pair.source, "controlled signal payload")?;
                if !paired_props.insert(p) { return Err(error(&pair.source, format_args!("duplicate controlled prop {:?}", pair.prop))); }
                if !paired_signals.insert(s) { return Err(error(&pair.source, format_args!("duplicate controlled signal {:?}", pair.signal))); }
            }
        }
        for (i, f) in ir.behaviors.iter().enumerate() { checked.functions.insert(&f.binding.id, i); }
        let written = lowering.facts.written.iter().map(|id| match lookup(&checked.places, id, &ir.source, "written field")? {
            Place::Field(i) => Ok(i), _ => Err(error(&ir.source, "only a field can be written")),
        }).collect::<Result<BTreeSet<_>>>()?;
        for (i, f) in ir.behaviors.iter().enumerate() {
            let id = &f.binding.id;
            let at = &f.binding.source;
            let form = lowering.behaviors.get(id).ok_or_else(|| error(at, format_args!("missing behavior form for {id:?}")))?;
            let blocks: HashMap<_, _> = f.blocks.iter().enumerate().map(|(b, block)| (block.id.as_str(), b)).collect();
            let entry = lookup(&blocks, &f.entry, at, "entry block")?;
            let live_blocks = form.blocks.iter().flatten().rev().map(|id| lookup(&blocks, id, at, "ordered block")).collect::<Result<_>>()?;
            let mut facts = Facts::default();
            if let Some(known) = lowering.facts.behaviors.get(id) {
                checked.reached.push(i);
                if f.phase == Phase::Task { checked.tasks.insert(i); }
                facts.reads = known.reads.iter().map(|id| lookup(&checked.places, id, at, "read")).collect::<Result<_>>()?;
                facts.calls = known.calls.iter().map(|id| lookup(&checked.functions, id, at, "callee")).collect::<Result<_>>()?;
                // A general transaction shares the body's writable locations with its helpers.
                if known.writes { facts.writes.clone_from(&written); }
                facts.emits = known.emits;
                facts.task_effects = known.schedules_tasks;
            }
            let segment = match lowering.segments.get(id) {
                Some(SegmentResolution::Resolved { segment }) => Some(segment), _ => None,
            };
            checked.bodies.push(Function { blocks, entry, live_blocks, facts, form, segment });
        }
        for p in &ir.provides {
            let ty = unit.keys[links.keys[p.key.as_str()]].binding.ty;
            checked.derived.insert(checked.endpoint(&p.function, Phase::Pure, Some(ty), true, &p.source)?);
        }
        for projection in &ir.projections {
            let f = checked.endpoint(&projection.function, Phase::Pure, None, true, &ir.source)?;
            checked.derived.insert(f);
        }
        for action in &ir.actions {
            let f = checked.endpoint(&action.function, Phase::Action, None, false, &ir.source)?;
            if ir.behaviors[f].binding.ty != Type::Unit { return Err(format!("{}: backend-missing [action-result]: exposed action {:?} needs a queued result transport for its non-unit return", ir.behaviors[f].binding.source, action.name)); }
            checked.actions.insert(f);
        }
        for created in &ir.created {
            let f = lookup(&checked.functions, created, &ir.source, "created action")?;
            let action = &ir.behaviors[f];
            if action.phase != Phase::Action || !action.params.is_empty() {
                return Err(error(&action.binding.source, format_args!("created behavior {created:?} must be an action with zero arguments")));
            }
            checked.actions.insert(f);
        }
        let mut missing = None;
        if let Some(connections) = &ir.connections {
            if connections.is_empty() { return Err(error(&ir.source, "omit empty connections")); }
            for connection in connections {
                let at = &connection.source;
                source(at)?;
                if connection.scope.as_deref().is_some_and(|scope| scope != "global" || connection.event.starts_with("press.")) {
                    return Err(error(at, "global scope requires a key or pointer event"));
                }
                let entry = checked.endpoint(&connection.function, Phase::Action, Some(Type::Unit), false, at)?;
                let mut entries = vec![entry];
                if let Some(response) = &connection.response {
                    if response.kind != "prevent-default" { return Err(error(at, "unknown input response")); }
                    entries.push(checked.endpoint(&response.when, Phase::Pure, Some(Type::Bool), false, at)?);
                }
                for entry in entries {
                    let params = &ir.behaviors[entry].params;
                    if params.len() > 1 || params.first().is_some_and(|p| Some(p.ty) != connection.payload) {
                        return Err(error(at, "input entry requires its declared facts record"));
                    }
                }
                missing.get_or_insert((connection.function.as_str(), at, connection.event.as_str()));
            }
        }
        if let Some(cleanups) = &ir.unmounted {
            if cleanups.is_empty() { return Err(error(&ir.source, "omit empty unmounted")); }
            for id in cleanups {
                let i = checked.endpoint(id, Phase::Action, Some(Type::Unit), true, &ir.source)?;
                missing = Some((id.as_str(), &ir.behaviors[i].binding.source, "view-epoch cleanup"));
            }
        }
        if let Some(observers) = &ir.observers {
            if observers.is_empty() { return Err(error(&ir.source, "omit empty observers")); }
            for observer in observers {
                source(&observer.source)?;
                checked.endpoint(&observer.function, Phase::Action, Some(Type::Unit), true, &observer.source)?;
                if observer.watched.is_empty() { return Err(error(&observer.source, "an observer needs a watched value")); }
                for read in &observer.watched { checked.endpoint(read, Phase::Pure, None, true, &observer.source)?; }
                missing = Some((observer.function.as_str(), &observer.source, "change observer"));
            }
        }
        if let Some(p) = ir.props.iter().find(|p| matches!(p.control_mode, Some(ControlMode::Dynamic))) {
            missing = Some((p.binding.id.as_str(), &p.binding.source, "dynamic controlled input"));
        }
        missing = checked.check_traits()?.or(missing);
        if let Some(prop) = ir.props.iter().find(|p| p.options.is_some()) {
            missing.get_or_insert((&prop.binding.id, &prop.binding.source, "enum input"));
        }
        missing = checked.view(&ir.view)?.or(missing);
        if let Some(claim) = ir.anatomy.as_ref().and_then(|a| a.claims.first()) {
            missing = Some((&claim.family, &claim.source, "anatomy role claim"));
        }
        if let Some((name, at)) = links.text_sites[index] {
            missing = Some((name, at, name));
        }
        missing = native_controls::missing(unit, ir).or(missing);
        if let Some(op) = ir.presentation.as_ref().and_then(|ops| ops.first()) {
            missing = Some((&op.kind, &op.source, "view presentation"));
        }
        if let Some((binding, at, capability)) = missing {
            return Err(serde_json::json!({ "code": "host-lowering", "category": "backend-missing", "bindings": [&ir.id, binding],
                "source": { "file": at.file, "start": at.start, "end": at.end },
                "message": format!("GPUI component {} requires a native realization for {capability} ({binding}).", ir.name) }).to_string());
        }
        // A blocked entry can invoke a resolved entry as an ordinary helper. Emit its
        // shared-transaction function only along these fallback call paths.
        let mut helpers: Vec<_> = checked.actions.iter().copied().filter(|&f| checked.bodies[f].segment.is_none()).collect();
        for &f in &checked.actions {
            let id = &ir.behaviors[f].binding.id;
            if !lowering.segments.contains_key(id) { return Err(error(&ir.source, format_args!("missing segment for {id:?}"))); }
        }
        while let Some(f) = helpers.pop() {
            if checked.general_actions.insert(f) {
                helpers.extend(checked.bodies[f].facts.calls.iter().copied().filter(|&i| ir.behaviors[i].phase == Phase::Action));
            }
        }
        Ok(checked)
    }

    fn check_traits(&self) -> Result<Option<(&'a str, &'a Source, &'a str)>> {
        let ir = self.ir;
        let mut missing = None;
        if let Some(traits) = &ir.traits {
            if let Some(f) = &traits.focus {
                let at = &f.source;
                source(at)?;
                if f.focused == f.focus_visible { return Err(error(at, "focus facts require distinct states")); }
                let publish = self.endpoint(&f.publish, Phase::Action, Some(Type::Unit), false, at)?;
                let action = &ir.behaviors[publish];
                if action.params.len() != 2 || action.params.iter().any(|p| p.ty != Type::Bool) { return Err(error(at, "focus publication takes two bools")); }
                let facts = [&f.focused, &f.focus_visible];
                for (n, id) in facts.iter().enumerate() {
                    let Place::Field(i) = lookup(&self.places, id, at, "focus state")? else { return Err(error(at, "focus facts require instance state")); };
                    let field = &ir.fields[i];
                    if field.kind != FieldKind::State { return Err(error(at, "focus facts require owned state")); }
                    expect(field.binding.ty, Type::Bool, at, "focus state")?;
                    if ir.controlled.iter().flatten().any(|pair| pair.local.as_ref() == Some(*id)) { return Err(error(at, "a focus fact cannot also be controlled")); }
                    if action.blocks.len() != 1 || action.blocks[0].instructions.len() != 2 || !matches!(action.blocks[0].end, End::Return { value: None, .. }) ||
                        !matches!(&action.blocks[0].instructions[n], Instruction::Write { target, value: Value::Local { id: param }, .. } if target == *id && param == &action.params[n].id) {
                        return Err(error(at, "focus publication must store both observed facts together"));
                    }
                }
                if ir.actions.iter().any(|entry| entry.function == f.publish) { return Err(error(at, "focus publication is private")); }
                for other in ir.behaviors.iter().filter(|other| other.binding.id != f.publish) {
                    for op in other.blocks.iter().flat_map(|block| &block.instructions) {
                        match op {
                            Instruction::Write { target, source, .. } if facts.contains(&target) => return Err(error(source, "only host observation may write focus facts")),
                            Instruction::Invoke { function, source, .. } if function == &f.publish => return Err(error(source, "focus publication is private")),
                            _ => (),
                        }
                    }
                }
                if let Some(id) = &f.disabled { self.endpoint(id, Phase::Pure, Some(Type::Bool), true, at)?; }
                if let Some(command) = &f.command {
                    if command.is_empty() || ir.actions.iter().chain(&ir.projections).any(|p| &p.name == command) { return Err(error(at, "invalid public focus command")); }
                }
                missing = Some((f.publish.as_str(), at, "focus observation and requests"));
            }
            if let Some(a) = &traits.accessible {
                let at = &a.source;
                source(at)?;
                if a.role.as_ref().is_some_and(String::is_empty) { return Err(error(at, "empty accessibility role")); }
                for (id, ty) in [(&a.name, Type::Text), (&a.disabled, Type::Bool), (&a.pressed, Type::Bool)] {
                    if let Some(id) = id { self.endpoint(id, Phase::Pure, Some(ty), true, at)?; }
                }
                if let Some(id) = &a.activate { self.endpoint(id, Phase::Action, Some(Type::Unit), true, at)?; }
                missing.get_or_insert(("asAccessible", at, "accessibility projection"));
            }
            if let Some(t) = &traits.trigger { source(&t.source)?; missing.get_or_insert(("asTrigger", &t.source, "trigger group")); }
            if let Some(label) = &traits.control_label {
                let at = match label {
                    ControlLabelTrait::Label { source: at, .. } => at,
                    ControlLabelTrait::Target { source: at, activate } => { self.endpoint(activate, Phase::Action, Some(Type::Unit), true, at)?; at }
                };
                source(at)?;
                missing.get_or_insert(("asControlLabel", at, "control label association"));
            }
            if let Some(prefs) = &traits.preferences {
                let at = &prefs.source;
                source(at)?;
                if prefs.items.is_empty() { return Err(error(at, "preference items required")); }
                let publish = self.endpoint(&prefs.publish, Phase::Action, Some(Type::Unit), false, at)?;
                let action = &ir.behaviors[publish];
                if action.params.len() != prefs.items.len() || action.params.iter().any(|p| p.ty != Type::Text) {
                    return Err(error(at, "preference publication takes one text per item"));
                }
                if action.blocks.len() != 1 || action.blocks[0].instructions.len() != prefs.items.len() || !matches!(action.blocks[0].end, End::Return { value: None, .. }) {
                    return Err(error(at, "preference publication must store all observed facts together"));
                }
                let mut seen_keys = HashSet::new();
                let mut facts = HashSet::new();
                for (n, item) in prefs.items.iter().enumerate() {
                    source(&item.source)?;
                    if !matches!(item.key.as_str(), "preference.reducedMotion" | "preference.reducedTransparency" | "preference.contrast" | "preference.forcedColors") {
                        return Err(error(&item.source, "unknown preference key"));
                    }
                    if !seen_keys.insert(item.key.as_str()) { return Err(error(&item.source, "duplicate preference key")); }
                    if !facts.insert(item.binding.as_str()) { return Err(error(&item.source, "preference facts require distinct states")); }
                    let Place::Field(i) = lookup(&self.places, &item.binding, &item.source, "preference state")? else { return Err(error(&item.source, "preference facts require instance state")); };
                    let field = &ir.fields[i];
                    if field.kind != FieldKind::State { return Err(error(&item.source, "preference facts require owned state")); }
                    expect(field.binding.ty, Type::Text, &item.source, "preference state")?;
                    if ir.controlled.iter().flatten().any(|pair| pair.local.as_deref() == Some(item.binding.as_str())) {
                        return Err(error(&item.source, "a preference fact cannot also be controlled"));
                    }
                    if !matches!(&action.blocks[0].instructions[n], Instruction::Write { target, value: Value::Local { id: param }, .. } if target == &item.binding && param == &action.params[n].id) {
                        return Err(error(at, "preference publication must store all observed facts together"));
                    }
                }
                if ir.actions.iter().any(|entry| entry.function == prefs.publish) { return Err(error(at, "preference publication is private")); }
                for other in ir.behaviors.iter().filter(|other| other.binding.id != prefs.publish) {
                    for op in other.blocks.iter().flat_map(|block| &block.instructions) {
                        match op {
                            Instruction::Write { target, source, .. } if facts.contains(target.as_str()) => return Err(error(source, "only host observation may write preference facts")),
                            Instruction::Invoke { function, source, .. } if function == &prefs.publish => return Err(error(source, "preference publication is private")),
                            _ => (),
                        }
                    }
                }
                missing.get_or_insert((prefs.publish.as_str(), at, "host preference observation"));
            }
            if missing.is_none() { return Err(error(&ir.source, "omit empty traits")); }
        }
        if let Some(rules) = &ir.rules {
            if rules.is_empty() { return Err(error(&ir.source, "omit empty rules")); }
            for rule in rules {
                source(&rule.source)?;
                self.endpoint(&rule.when, Phase::Pure, Some(Type::Bool), true, &rule.source)?;
                self.endpoint(&rule.style, Phase::Pure, Some(Type::Tokens), true, &rule.source)?;
                missing.get_or_insert((&rule.when, &rule.source, "ordered style rules"));
            }
        }
        if let Some(rules) = &ir.material_rules {
            if rules.is_empty() { return Err(error(&ir.source, "omit empty material rules")); }
            if !ir.presentation.as_ref().is_some_and(|ops| ops.iter().any(|op| op.kind == "material")) {
                return Err(error(&rules[0].source, "material rules require a material declaration"));
            }
            for rule in rules {
                source(&rule.source)?;
                self.endpoint(&rule.when, Phase::Pure, Some(Type::Bool), true, &rule.source)?;
                material::validate_candidate(&rule.candidate, &rule.source)?;
                missing.get_or_insert((&rule.when, &rule.source, "material feedback rules"));
            }
        }
        Ok(missing)
    }

    pub fn field(&self, id: &str) -> usize {
        let Place::Field(i) = self.places[id] else { unreachable!("validated field") };
        i
    }

    pub fn binding(&self, p: Place) -> &'a Binding {
        match p { Place::Prop(i) => &self.ir.props[i].binding, Place::Field(i) => &self.ir.fields[i].binding, Place::Context(i) => &self.ir.consumes[i].binding }
    }

    pub fn payload(&self, ty: Type) -> Option<Type> {
        let Type::Data(i) = ty else { return None; };
        match self.unit.types.get(i)? { Data::Presence { value, .. } => Some(*value), _ => None }
    }

    fn view(&mut self, root: &'a View) -> Result<Option<(&'a str, &'a Source, &'a str)>> {
        if !matches!(root, View::Element { .. } | View::Svg { .. } | View::Slot { .. }) { return Err(error(&self.ir.source, "the component view root must be an element or the default content slot")); }
        let mut missing = None;
        let mut slot = false;
        let mut nodes = vec![(root, false)];
        while let Some((node, geometry)) = nodes.pop() {
            let at = match node {
                View::Slot { source } | View::Svg { source, .. } | View::GeometryChoice { source, .. } |
                View::Element { source, .. } | View::Text { source, .. } | View::Child { source, .. } => source,
            };
            source(at)?;
            if geometry && !matches!(node, View::Svg { .. } | View::GeometryChoice { .. }) { return Err(error(at, "SVG children must be vector geometry")); }
            match node {
                View::Slot { .. } => {
                    if slot { return Err(error(at, "duplicate default content slot")); }
                    slot = true;
                    missing.get_or_insert(("view.slot", at, "default content slot"));
                }
                View::Svg { tag, attributes, children, .. } => {
                    let (required, optional): (&[&str], &[&str]) = match tag.as_str() {
                        "svg" => (&["viewBox"], &["width", "height", "aria-hidden"]), "g" => (&[], &[]),
                        "path" => (&["d"], &[]), "circle" => (&["cx", "cy", "r"], &[]),
                        "rect" => (&["width", "height"], &["x", "y", "rx", "ry"]), "line" => (&["x1", "y1", "x2", "y2"], &[]),
                        "ellipse" => (&["cx", "cy", "rx", "ry"], &[]), "polygon" | "polyline" => (&["points"], &[]),
                        _ => return Err(error(at, format_args!("unknown SVG tag {tag}"))),
                    };
                    if (tag == "svg") == geometry || (!children.is_empty() && tag != "g" && tag != "svg") { return Err(error(at, "invalid SVG nesting")); }
                    let mut names = HashSet::new();
                    for attr in attributes {
                        source(&attr.source)?;
                        let key = attr.name.as_str();
                        let shared = matches!(key, "fill" | "stroke" | "strokeWidth" | "strokeLinecap" | "strokeLinejoin" | "fillRule" | "clipRule" | "opacity" | "transform");
                        if !names.insert(key) || !(shared || required.contains(&key) || optional.contains(&key)) { return Err(error(&attr.source, format_args!("invalid {tag} attribute {key}"))); }
                        let f = self.endpoint(&attr.function, Phase::Pure, None, true, &attr.source)?;
                        let ty = self.ir.behaviors[f].binding.ty;
                        let valid = match key {
                            "d" | "viewBox" | "points" | "transform" => ty == Type::Text,
                            _ if tag == "ellipse" && required.contains(&key) => ty == Type::Number,
                            _ => matches!(ty, Type::Number | Type::Text),
                        };
                        if !valid { return Err(error(&attr.source, format_args!("invalid {key} attribute type"))); }
                        self.derived.insert(f);
                    }
                    if required.iter().any(|key| !names.contains(key)) { return Err(error(at, "missing required SVG geometry")); }
                    missing.get_or_insert(("view.svg.root", at, "SVG geometry"));
                    nodes.extend(children.iter().rev().map(|child| (child, true)));
                }
                View::GeometryChoice { selector, cases, .. } => {
                    let function = self.endpoint(selector, Phase::Pure, Some(Type::Text), true, at)?;
                    self.derived.insert(function);
                    let keys: HashSet<_> = cases.iter().map(|arm| &arm.key).collect();
                    if !geometry || keys.is_empty() || keys.len() != cases.len() { return Err(error(at, "invalid finite geometry choice")); }
                    for block in &self.ir.behaviors[function].blocks {
                        let End::Return { value: Some(value), .. } = &block.end else { continue; };
                        let mut returned = value;
                        while let Value::WidenText { value } = returned { returned = value; }
                        let covered = match returned {
                            Value::Prop { id } => match self.places.get(id.as_str()) {
                                Some(Place::Prop(i)) => self.ir.props[*i].options.as_ref().is_some_and(|options| options.iter().all(|key| keys.contains(key))),
                                _ => false,
                            },
                            Value::Text { value } => keys.contains(value),
                            Value::LiteralText { ty: Type::Data(i) } => matches!(self.unit.types.get(*i), Some(Data::TextLiteral { value, .. }) if keys.contains(value)),
                            _ => continue,
                        };
                        if !covered { return Err(error(at, "geometry alternatives must cover every possible selector key")); }
                    }
                    nodes.extend(cases.iter().flat_map(|arm| arm.children.iter().map(|child| (child, true))));
                }
                View::Child { component, key, props, source: at } => {
                    source(at)?;
                    let f = self.endpoint(key, Phase::Pure, None, true, at)?;
                    let ty = self.ir.behaviors[f].binding.ty;
                    if ty == Type::Number {
                        return Err(format!("{at}: backend-missing [numeric-child-key]: child {component:?} key {key:?} requires numeric identity lowering"));
                    }
                    expect(ty, Type::Text, at, "child key")?;
                    self.derived.insert(f);
                    let child = &self.unit.bodies[self.links.components[component.as_str()]];
                    let mut supplied = HashSet::new();
                    for prop in props {
                        source(&prop.source)?;
                        let field = child.props.iter().find(|p| p.binding.name == prop.name).ok_or_else(|| error(&prop.source, format_args!("unknown child prop {:?} on {component:?}", prop.name)))?;
                        if !supplied.insert(prop.name.as_str()) { return Err(error(&prop.source, format_args!("duplicate child prop {:?}", prop.name))); }
                        let ty = self.payload(field.binding.ty).unwrap_or(field.binding.ty);
                        self.derived.insert(self.endpoint(&prop.function, Phase::Pure, Some(ty), true, &prop.source)?);
                    }
                    for field in &child.props {
                        if field.default.is_none() && self.payload(field.binding.ty).is_none() && !supplied.contains(field.binding.name.as_str()) { return Err(error(at, format_args!("missing required child prop {:?}", field.binding.name))); }
                    }
                }
                View::Text { value, source: at } => {
                    source(at)?;
                    self.derived.insert(self.endpoint(value, Phase::Pure, Some(Type::Text), true, at)?);
                }
                View::Element { tag, source: at, style, disabled, activate, children, tab_index } => {
                    source(at)?;
                    if *tag != Tag::Button && (disabled.is_some() || activate.is_some()) {
                        return Err(format!("{at}: backend-missing [interactive-text]: non-button press or disabled lowering is unavailable"));
                    }
                    self.has_styles |= style.is_some();
                    for (id, ty) in [(style, Type::Tokens), (disabled, Type::Bool)] {
                        if let Some(id) = id { self.derived.insert(self.endpoint(id, Phase::Pure, Some(ty), true, at)?); }
                    }
                    if let Some(id) = tab_index {
                        let f = self.endpoint(id, Phase::Pure, Some(Type::Number), true, at)?;
                        missing.get_or_insert((id, &self.ir.behaviors[f].binding.source, "tabIndex"));
                    }
                    if let Some(id) = activate { self.actions.insert(self.endpoint(id, Phase::Action, Some(Type::Unit), true, at)?); }
                    nodes.extend(children.iter().rev().map(|child| (child, false)));
                }
            }
        }
        Ok(missing)
    }

    fn endpoint(&self, id: &str, phase: Phase, ty: Option<Type>, no_args: bool, at: &Source) -> Result<usize> {
        let i = lookup(&self.functions, id, at, "behavior")?;
        let f = &self.ir.behaviors[i];
        if f.phase != phase || (no_args && !f.params.is_empty()) { return Err(error(at, format_args!("invalid signature of {id:?}: expected phase {phase:?}{}", if no_args { " and zero arguments" } else { "" }))); }
        if let Some(ty) = ty { expect(f.binding.ty, ty, at, id)?; }
        Ok(i)
    }
}
