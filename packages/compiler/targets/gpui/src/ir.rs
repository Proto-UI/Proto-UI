use serde::{Deserialize, Deserializer};
use serde::de::{DeserializeSeed, MapAccess, Visitor, value::{BorrowedStrDeserializer, MapAccessDeserializer, StrDeserializer}};
use std::{collections::{HashMap, HashSet}, fmt};

#[derive(Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase", deny_unknown_fields)]
pub struct Envelope {
    pub wire_version: u32,
    pub ir: Unit,
    pub bodies: HashMap<String, BodyLowering>,
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct BodyLowering {
    pub facts: BodyFacts,
    pub behaviors: HashMap<String, BehaviorForm>,
    pub segments: HashMap<String, SegmentResolution>,
    pub reentry: ReentryFacts,
}

#[derive(Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase", deny_unknown_fields)]
pub struct ReentryFacts { pub may_reenter: HashSet<String>, pub needs_queue: bool }

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct BodyFacts {
    pub behaviors: HashMap<String, BehaviorFacts>,
    pub written: Vec<String>,
    pub emitted: Vec<String>,
}

#[derive(Deserialize)]
#[serde(remote = "Self", rename_all = "camelCase", deny_unknown_fields)]
pub struct BehaviorFacts {
    pub reads: Vec<String>, pub calls: Vec<String>, pub writes: bool, pub emits: bool,
    pub reads_inputs: bool, pub touches_fields: bool, pub schedules_tasks: bool,
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct BehaviorForm {
    #[serde(default, deserialize_with = "present")] pub structured: Option<StructuredBody>,
    #[serde(default, deserialize_with = "present")] pub inline: Option<Value>,
    #[serde(default, deserialize_with = "present")] pub blocks: Option<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(remote = "Self", tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum SegmentResolution {
    Resolved { segment: ResolvedSegment },
    OrderedEffects { segment: ResolvedSegment, #[serde(rename = "taskEffects")] task_effects: bool, reason: String, source: Source },
    Blocked { reason: String, source: Source },
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct ResolvedSegment {
    pub params: Vec<Binding>, pub joins: Vec<Binding>, pub staged: Vec<String>, pub statements: Vec<Statement>,
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct StructuredBody { pub joins: Vec<Binding>, pub statements: Vec<Statement> }

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Arm { pub tag: String, pub payload: Binding, pub body: Vec<Statement> }

#[derive(Deserialize)]
#[serde(remote = "Self", tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Statement {
    Assign { target: Binding, value: Value, source: Source },
    If { condition: Value, then: Vec<Statement>, #[serde(rename = "else")] otherwise: Vec<Statement>, source: Source },
    Presence { value: Value, payload: Binding, present: Vec<Statement>, omitted: Vec<Statement>, source: Source },
    Match { value: Value, cases: Vec<Arm>, source: Source },
    Return { #[serde(default, deserialize_with = "present")] value: Option<Value>, source: Source },
    Fail { reason: String, source: Source },
    Publish { target: String, value: Value, source: Source },
    Stage { target: String, value: Value, source: Source },
    Commit { fields: Vec<String>, source: Source },
    PostCommit { fields: Vec<String>, effects: Vec<Instruction>, source: Source },
    #[serde(untagged)] Op(Instruction),
}

// Internally tagged enum derives buffer nested values. Serde's buffered
// identifier reader accepts integer variant indices, which this wire forbids.
// Require an actual string before forwarding each discriminator to the derive.
struct TextSeed<'a, S> { seed: S, is_kind: Option<&'a mut bool> }

impl<'de, S: DeserializeSeed<'de>> DeserializeSeed<'de> for TextSeed<'_, S> {
    type Value = S::Value;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<Self::Value, D::Error> {
        d.deserialize_str(self)
    }
}

impl<'de, S: DeserializeSeed<'de>> Visitor<'de> for TextSeed<'_, S> {
    type Value = S::Value;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.write_str("a string field name or kind") }
    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<S::Value, E> {
        if let Some(flag) = self.is_kind { *flag = text == "kind"; }
        self.seed.deserialize(StrDeserializer::new(text))
    }
    fn visit_borrowed_str<E: serde::de::Error>(self, text: &'de str) -> Result<S::Value, E> {
        if let Some(flag) = self.is_kind { *flag = text == "kind"; }
        self.seed.deserialize(BorrowedStrDeserializer::new(text))
    }
}

struct Fields<M> { inner: M, is_kind: bool }

impl<'de, M: MapAccess<'de>> MapAccess<'de> for Fields<M> {
    type Error = M::Error;
    fn next_key_seed<S: DeserializeSeed<'de>>(&mut self, seed: S) -> Result<Option<S::Value>, M::Error> {
        self.inner.next_key_seed(TextSeed { seed, is_kind: Some(&mut self.is_kind) })
    }
    fn next_value_seed<S: DeserializeSeed<'de>>(&mut self, seed: S) -> Result<S::Value, M::Error> {
        if self.is_kind { self.inner.next_value_seed(TextSeed { seed, is_kind: None }) }
        else { self.inner.next_value_seed(seed) }
    }
    fn size_hint(&self) -> Option<usize> { self.inner.size_hint() }
}

// Serde's ordinary struct derives also accept positional sequences. Keep their
// field and duplicate checks while requiring an object at every record boundary.
macro_rules! object_only {
    ($($ty:ident),+ $(,)?) => { $(
        impl<'de> Deserialize<'de> for $ty {
            fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                struct Object;
                impl<'de> serde::de::Visitor<'de> for Object {
                    type Value = $ty;
                    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                        write!(f, "a {} object", stringify!($ty))
                    }
                    fn visit_map<M: serde::de::MapAccess<'de>>(self, map: M) -> Result<$ty, M::Error> {
                        $ty::deserialize(MapAccessDeserializer::new(Fields { inner: map, is_kind: false }))
                    }
                }
                d.deserialize_map(Object)
            }
        }
    )+ };
}

object_only!(Envelope, BodyLowering, BodyFacts, BehaviorFacts, ReentryFacts, BehaviorForm, SegmentResolution, ResolvedSegment, StructuredBody, Arm, Statement);
object_only!(Source, DataField, Data, TagCase, RecordValue, Binding, InputFields, Controlled, ChangeObserver, Value, Instruction, Edge, MatchCase, End, Block, Behavior, Named, Field, View, GeometryCase, ChildProp, Component, RootFields, Key, Consume, Provide, Extern, TaskDef);

// An externally tagged Serde unit variant normally also accepts {"tag":null}.
// The IR spells types, phases, operators and element tags exclusively as strings.
macro_rules! string_only {
    ($($ty:ident),+ $(,)?) => { $(
        impl<'de> Deserialize<'de> for $ty {
            fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                // Bind the module's enum explicitly. A generated visitor name
                // must never capture the wire type, including the `Tag` enum.
                struct StringVisitor;
                impl<'de> serde::de::Visitor<'de> for StringVisitor {
                    type Value = self::$ty;
                    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                        write!(f, "a {} string", stringify!($ty))
                    }
                    fn visit_str<E: serde::de::Error>(self, text: &str) -> Result<Self::Value, E> {
                        self::$ty::deserialize(serde::de::value::StrDeserializer::new(text))
                    }
                }
                d.deserialize_str(StringVisitor)
            }
        }
    )+ };
}

string_only!(Op, Phase, FieldKind, Tag, ControlMode, Policy);

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Type { Bool, Number, Text, Unit, Tokens, Data(usize) }

impl<'de> Deserialize<'de> for Type {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct TypeName;
        impl<'de> Visitor<'de> for TypeName {
            type Value = Type;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.write_str("a scalar name or a canonical data:<index> reference") }
            fn visit_str<E: serde::de::Error>(self, name: &str) -> Result<Type, E> {
                Ok(match name {
                    "bool" => Type::Bool, "number" => Type::Number, "text" => Type::Text, "unit" => Type::Unit, "tokens" => Type::Tokens,
                    _ => {
                        let index = name.strip_prefix("data:").filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) && (!s.starts_with('0') || *s == "0"))
                            .and_then(|s| s.parse::<usize>().ok()).ok_or_else(|| E::invalid_value(serde::de::Unexpected::Str(name), &self))?;
                        Type::Data(index)
                    }
                })
            }
        }
        d.deserialize_str(TypeName)
    }
}

#[derive(Deserialize)]
#[serde(remote = "Self", tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Data {
    #[serde(rename = "text-list")] TextList { source: Source },
    Part { family: String, role: String, source: Source },
    Parts { family: String, role: String, source: Source },
    Presence { value: Type, source: Source },
    Record { fields: Vec<DataField>, source: Source },
    #[serde(rename = "text-literal")] TextLiteral { value: String, source: Source },
    Tagged { discriminant: String, cases: Vec<TagCase>, source: Source },
}

#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct TagCase { pub tag: String, pub payload: Type, pub source: Source }

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct DataField { pub name: String, #[serde(rename = "type")] pub ty: Type, pub source: Source }

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct RecordValue { pub name: String, pub value: Value }

#[derive(Debug, Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Source {
    pub file: String,
    pub start: u64,
    pub end: u64,
}

impl fmt::Display for Source {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{}-{}", self.file, self.start, self.end)
    }
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Binding {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub ty: Type,
    pub source: Source,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(remote = "Self", rename_all = "kebab-case")]
pub enum ControlMode { FixedInstance, Dynamic }

pub struct Input { pub binding: Binding, pub default: Option<Value>, pub options: Option<Vec<String>>, pub control_mode: Option<ControlMode> }

// The public wire places `default` beside the ordinary binding members. Keep
// other binding roles strict and preserve duplicate-key checks on every input.
#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
struct InputFields {
    id: String,
    name: String,
    #[serde(rename = "type")]
    ty: Type,
    source: Source,
    #[serde(default, deserialize_with = "present")]
    default: Option<Value>,
    #[serde(default, rename = "controlMode", deserialize_with = "present")]
    control_mode: Option<ControlMode>,
    #[serde(default, deserialize_with = "present")]
    options: Option<Vec<String>>,
}

impl<'de> Deserialize<'de> for Input {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let InputFields { id, name, ty, source, default, options, control_mode } = <InputFields as Deserialize>::deserialize(d)?;
        Ok(Self { binding: Binding { id, name, ty, source }, default, options, control_mode })
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(remote = "Self", rename_all = "lowercase")]
pub enum Op { Add, Multiply, Equal, Concat }

#[derive(Deserialize)]
#[serde(remote = "Self", tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Value {
    #[serde(rename = "text-fold")] TextFold { value: Box<Value>, source: Source },
    #[serde(rename = "text-contains")] TextContains { left: Box<Value>, right: Box<Value>, source: Source },
    #[serde(rename = "clock-now")] ClockNow { source: Source },
    #[serde(rename = "part-read")] PartRead { edge: String, args: Vec<Value> },
    Bool { value: bool },
    Number { bits: String },
    Text { value: String },
    #[serde(rename = "literal-text")] LiteralText { #[serde(rename = "type")] ty: Type },
    #[serde(rename = "widen-text")] WidenText { value: Box<Value> },
    Tagged { #[serde(rename = "type")] ty: Type, tag: String, payload: Box<Value> },
    Tag { value: Box<Value> },
    Tokens { values: Vec<String> },
    Record { #[serde(rename = "type")] ty: Type, fields: Vec<RecordValue> },
    Member { value: Box<Value>, field: String },
    #[serde(rename = "has-value")]
    HasValue { value: Box<Value> },
    Prop { id: String },
    Context { id: String },
    State { id: String },
    Capture { id: String },
    Local { id: String },
    Not { value: Box<Value> },
    Binary { op: Op, left: Box<Value>, right: Box<Value> },
    Call { #[serde(rename = "fn")] function: String, args: Vec<Value> },
}

#[derive(Deserialize)]
#[serde(remote = "Self", tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Instruction {
    #[serde(rename = "part-effect")] PartEffect { edge: String, args: Vec<Value>, source: Source },
    Let { binding: Binding, value: Value, source: Source },
    Write { target: String, value: Value, source: Source },
    Emit { target: String, value: Value, source: Source },
    Invoke { #[serde(rename = "fn")] function: String, args: Vec<Value>, source: Source },
    Start { task: String, args: Vec<Value>, source: Source },
    Cancel { task: String, source: Source },
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Edge { pub block: String, pub args: Vec<Value> }

#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct MatchCase { pub tag: String, pub to: Edge }

// Missing optional properties are distinct from JSON null on this wire.
fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

#[derive(Deserialize)]
#[serde(remote = "Self", tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum End {
    Return { #[serde(default, deserialize_with = "present")] value: Option<Value>, source: Source },
    Jump { to: Edge, source: Source },
    Branch { condition: Value, yes: Edge, no: Edge, source: Source },
    Presence { value: Value, present: Edge, omitted: Edge, source: Source },
    Match { value: Value, cases: Vec<MatchCase>, source: Source },
    Await { #[serde(rename = "extern")] external: String, args: Vec<Value>, resume: Edge, source: Source },
    Fail { reason: String, source: Source },
}

impl End {
    pub fn source(&self) -> &Source {
        match self {
            Self::Return { source, .. } | Self::Jump { source, .. } | Self::Branch { source, .. }
            | Self::Presence { source, .. } | Self::Fail { source, .. } | Self::Match { source, .. } | Self::Await { source, .. } => source,
        }
    }
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Block {
    pub id: String,
    pub params: Vec<Binding>,
    pub instructions: Vec<Instruction>,
    pub end: End,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq)]
#[serde(remote = "Self", rename_all = "lowercase")]
pub enum Phase { Init, Pure, Action, Task }

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Behavior {
    pub binding: Binding,
    pub phase: Phase,
    pub params: Vec<Binding>,
    pub dependencies: Vec<String>,
    pub entry: String,
    pub blocks: Vec<Block>,
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Named {
    pub name: String,
    #[serde(rename = "fn")]
    pub function: String,
}

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields, rename_all = "camelCase")]
pub struct FocusTrait {
    pub source: Source, pub focused: String, pub focus_visible: String, pub publish: String,
    #[serde(default, deserialize_with = "present")] pub disabled: Option<String>,
    #[serde(default, deserialize_with = "present")] pub command: Option<String>,
}
#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct AccessibleTrait {
    pub source: Source,
    #[serde(default, deserialize_with = "present")] pub role: Option<String>,
    #[serde(default, deserialize_with = "present")] pub name: Option<String>,
    #[serde(default, deserialize_with = "present")] pub pressed: Option<String>,
    #[serde(default, deserialize_with = "present")] pub disabled: Option<String>,
    #[serde(default, deserialize_with = "present")] pub activate: Option<String>,
}
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct TriggerTrait { pub source: Source }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields, tag = "kind", rename_all = "lowercase")]
pub enum ControlLabelTrait { Label { source: Source, naming: bool, activation: bool }, Target { source: Source, activate: String } }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct PreferenceBinding { pub key: String, pub binding: String, pub source: Source }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct PreferenceTrait { pub source: Source, pub items: Vec<PreferenceBinding>, pub publish: String }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields, rename_all = "camelCase")]
pub struct PortableTraits {
    #[serde(default, deserialize_with = "present")] pub focus: Option<FocusTrait>,
    #[serde(default, deserialize_with = "present")] pub accessible: Option<AccessibleTrait>,
    #[serde(default, deserialize_with = "present")] pub trigger: Option<TriggerTrait>,
    #[serde(default, deserialize_with = "present")] pub control_label: Option<ControlLabelTrait>,
    #[serde(default, deserialize_with = "present")] pub preferences: Option<PreferenceTrait>,
}
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct StyleRule { pub source: Source, pub when: String, pub style: String }
#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields, tag = "kind")]
pub enum MaterialSource {
    #[serde(rename = "owned-scene")] OwnedScene { slot: String },
    #[serde(rename = "in-app-backdrop")] InAppBackdrop {},
    #[serde(rename = "behind-window")] BehindWindow {},
}
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct MaterialShape { pub kind: String, pub geometry: String }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct MaterialFallback { pub fill: String, pub foreground: String }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields, rename_all = "camelCase")]
pub struct MaterialSlot {
    pub version: u32,
    pub shape: MaterialShape,
    pub source: MaterialSource,
    pub fallback: MaterialFallback,
    #[serde(default, deserialize_with = "present")] pub paint_reservation: Option<String>,
}
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct MaterialDeformation {
    pub kind: String,
    pub phase: String,
    #[serde(default, deserialize_with = "present")] pub contact: Option<String>,
}
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields, tag = "intent")]
pub enum MaterialCandidate {
    #[serde(rename = "liquid-glass")]
    LiquidGlass {
        #[serde(default, deserialize_with = "present")] variant: Option<String>,
        #[serde(default, deserialize_with = "present")] tint: Option<String>,
        #[serde(default, deserialize_with = "present")] deformation: Option<MaterialDeformation>,
    },
    #[serde(rename = "adaptive-blur")]
    AdaptiveBlur {
        #[serde(default, deserialize_with = "present")] tone: Option<String>,
    },
}
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct MaterialRule { pub source: Source, pub when: String, pub candidate: MaterialCandidate }
#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct InputResponse { pub kind: String, pub when: String }
#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct EventConnection {
    pub event: String, pub source: Source,
    #[serde(rename = "fn")] pub function: String,
    #[serde(default, deserialize_with = "present")] pub scope: Option<String>,
    #[serde(default, deserialize_with = "present")] pub payload: Option<Type>,
    #[serde(default, deserialize_with = "present")] pub response: Option<InputResponse>,
}
object_only!(PortableTraits, FocusTrait, AccessibleTrait, TriggerTrait, ControlLabelTrait, PreferenceBinding, PreferenceTrait, StyleRule, MaterialSource, MaterialShape, MaterialFallback, MaterialSlot, MaterialDeformation, MaterialCandidate, MaterialRule, EventConnection, InputResponse);

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct ChangeObserver { pub watched: Vec<String>, #[serde(rename = "fn")] pub function: String, pub source: Source }

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Controlled {
    #[serde(default, deserialize_with = "present")] pub local: Option<String>,
    pub prop: String,
    pub signal: String,
    pub source: Source,
}

#[derive(Clone, Copy, Deserialize, Eq, PartialEq)]
#[serde(remote = "Self", rename_all = "lowercase")]
pub enum FieldKind { State, Capture }

#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields)]
pub struct Field { pub kind: FieldKind, pub binding: Binding, pub init: String }

#[derive(Clone, Copy, Deserialize, Eq, PartialEq)]
#[serde(remote = "Self", rename_all = "lowercase")]
pub enum Tag { Span, I, Section, Div, Button, #[serde(rename = "native-control")] NativeControl }

#[derive(Deserialize)]
#[serde(remote = "Self", tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum View {
    Slot { source: Source },
    Svg { tag: String, attributes: Vec<ChildProp>, children: Vec<View>, source: Source },
    #[serde(rename = "geometry-choice")]
    GeometryChoice { selector: String, cases: Vec<GeometryCase>, source: Source },
    Text { value: String, source: Source },
    Child { component: String, key: String, props: Vec<ChildProp>, source: Source },
    Element {
        tag: Tag,
        source: Source,
        children: Vec<View>,
        #[serde(default, deserialize_with = "present")]
        style: Option<String>,
        #[serde(default, deserialize_with = "present")]
        disabled: Option<String>,
        #[serde(default, deserialize_with = "present")]
        activate: Option<String>,
        #[serde(default, rename = "tabIndex", deserialize_with = "present")]
        tab_index: Option<String>,
    },
}

#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct GeometryCase { pub key: String, pub children: Vec<View> }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct ChildProp { pub name: String, #[serde(rename = "fn")] pub function: String, pub source: Source }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Key {
    pub binding: Binding, #[serde(rename = "debugName")] pub debug_name: String,
    #[serde(default, rename = "exportName", deserialize_with = "present")] pub export_name: Option<String>,
}
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Consume { pub key: String, pub binding: Binding }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Provide { pub key: String, #[serde(rename = "fn")] pub function: String, pub source: Source }

#[derive(Clone, Copy, Deserialize)] #[serde(remote = "Self", rename_all = "lowercase")]
pub enum Policy { Latest, Parallel, Serial }

#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct TaskDef {
    #[serde(rename = "fn")] pub function: String, pub policy: Policy, pub source: Source,
    #[serde(default, deserialize_with = "present")] pub lifetime: Option<String>,
}

#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Extern {
    #[serde(default, deserialize_with = "present")] pub intrinsic: Option<String>,
    pub binding: Binding, pub name: String, pub params: Vec<Binding>, pub effect: String,
    pub lifetime: String, #[serde(rename = "async")] pub asynchronous: bool, pub targets: Vec<String>,
}

#[derive(Deserialize)] #[serde(remote = "Self", rename_all = "camelCase", deny_unknown_fields)]
pub struct Family { pub id: String, pub debug_name: String, pub roles: Vec<Role>, pub source: Source }
#[derive(Deserialize)] #[serde(remote = "Self", rename_all = "camelCase", deny_unknown_fields)]
pub struct Role { pub name: String, pub states: Vec<DataField>, pub actions: Vec<PartAction>, pub focus_self: bool, pub source: Source }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct PartAction { pub name: String, pub params: Vec<Type>, pub source: Source }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Anatomy { pub claims: Vec<Claim>, pub subscriptions: Vec<Subscription>, pub edges: Vec<PartEdge> }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Claim { pub family: String, pub role: String, pub source: Source }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Subscription { pub family: String, pub role: String, #[serde(rename = "fn")] pub function: String, pub source: Source }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)] #[serde(remote = "Self", rename_all = "camelCase")]
pub enum PartOp { PartsOf, IndexOfSelf, At, Length, Where, IndexOfState, Get, Call, FocusSelf }
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct PartEdge {
    pub id: String, pub op: PartOp, pub family: String, pub role: String, pub params: Vec<Type>, pub result: Type, pub source: Source,
    #[serde(default, deserialize_with = "present")] pub member: Option<String>,
}
#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(remote = "Self", rename_all = "kebab-case")]
pub enum NativeKind { TextControl, ImageView, FilePicker }
#[derive(Deserialize)]
#[serde(remote = "Self", deny_unknown_fields, rename_all = "camelCase")]
pub struct NativeControl {
    pub kind: NativeKind,
    pub inputs: Vec<ChildProp>,
    pub source: Source,
    #[serde(default, deserialize_with = "present")] pub line_mode: Option<String>,
    #[serde(default, deserialize_with = "present")] pub callback: Option<String>,
    #[serde(default, deserialize_with = "present")] pub reset: Option<String>,
}
string_only!(NativeKind);
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Regions {
    pub family: String,
    #[serde(default, deserialize_with = "present")] pub trigger: Option<String>,
    #[serde(default, deserialize_with = "present")] pub anchor: Option<String>,
}
#[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
pub struct Presentation {
    #[serde(default, deserialize_with = "present")] pub policies: Option<std::collections::BTreeMap<String, String>>,
    #[serde(default, deserialize_with = "present")] pub regions: Option<Regions>,
    pub kind: String, pub inputs: Vec<ChildProp>, pub source: Source,
    #[serde(default, deserialize_with = "present")] pub mode: Option<String>,
    #[serde(default, deserialize_with = "present")] pub callback: Option<String>,
    #[serde(default, deserialize_with = "present")] pub material: Option<MaterialSlot>,
}
object_only!(NativeControl, Presentation, Regions);
object_only!(Family, Role, PartAction, Anatomy, Claim, Subscription, PartEdge);
string_only!(PartOp);

// Flattening through a generic JSON map would lose duplicate-field diagnostics.
// Both legal record shapes use the same strict, map-only wire decoder.
macro_rules! component_record {
    ($name:ident { $($extra:tt)* }) => {
        #[derive(Deserialize)] #[serde(remote = "Self", deny_unknown_fields)]
        pub struct $name {
            $($extra)*
            pub id: String, pub name: String,
            #[serde(default, rename = "prototypeName", deserialize_with = "present")]
            pub prototype_name: Option<String>,
            pub source: Source, pub props: Vec<Input>, pub fields: Vec<Field>, pub signals: Vec<Binding>,
            #[serde(default, deserialize_with = "present")]
            pub controlled: Option<Vec<Controlled>>,
            #[serde(default, deserialize_with = "present")] pub connections: Option<Vec<EventConnection>>,
            #[serde(default, deserialize_with = "present")] pub traits: Option<PortableTraits>,
            #[serde(default, deserialize_with = "present")] pub anatomy: Option<Anatomy>,
            #[serde(default, deserialize_with = "present")] pub presentation: Option<Vec<Presentation>>,
            #[serde(default, rename = "nativeControl", deserialize_with = "present")] pub native_control: Option<NativeControl>,
            #[serde(default, deserialize_with = "present")] pub rules: Option<Vec<StyleRule>>,
            #[serde(default, rename = "materialRules", deserialize_with = "present")] pub material_rules: Option<Vec<MaterialRule>>,
            pub behaviors: Vec<Behavior>, pub projections: Vec<Named>, pub actions: Vec<Named>,
            pub consumes: Vec<Consume>, pub provides: Vec<Provide>, pub view: View,
            pub tasks: Vec<TaskDef>, pub created: Vec<String>,
            #[serde(default, deserialize_with = "present")] pub unmounted: Option<Vec<String>>,
            #[serde(default, deserialize_with = "present")] pub observers: Option<Vec<ChangeObserver>>,
        }
    };
}
component_record!(Component {});
component_record!(RootFields { #[serde(default)] pub families: Vec<Family>, pub version: u32, pub types: Vec<Data>, pub keys: Vec<Key>, pub externs: Vec<Extern>, pub components: Vec<Component>, });

pub struct Unit { pub families: Vec<Family>, pub version: u32, pub types: Vec<Data>, pub keys: Vec<Key>, pub externs: Vec<Extern>, pub bodies: Vec<Component> }
impl<'de> Deserialize<'de> for Unit {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let RootFields { families, version, types, keys, externs, components, id, name, prototype_name, source, props, fields, signals, controlled, behaviors, projections, actions, consumes, provides, tasks, created, unmounted, observers, connections, traits, anatomy, native_control, presentation, rules, material_rules, view } = <RootFields as Deserialize>::deserialize(d)?;
        let mut bodies = Vec::with_capacity(components.len() + 1);
        bodies.push(Component { id, name, prototype_name, source, props, fields, signals, controlled, behaviors, projections, actions, consumes, provides, tasks, created, unmounted, observers, connections, traits, anatomy, native_control, presentation, rules, material_rules, view });
        bodies.extend(components);
        Ok(Self { families, version, types, keys, externs, bodies })
    }
}

#[cfg(test)]
mod tests {
    use super::{Instruction, Statement, PortableTraits, StyleRule};
    use serde_json::{from_value, json};

    #[test]
    fn portable_traits_and_rules_require_named_fields() {
        let site = json!({"file": "controls.proto.ts", "start": 1, "end": 9});
        let rule = json!({"when": "focused", "style": "ring", "source": site});
        assert!(from_value::<StyleRule>(rule).is_ok());
        assert!(from_value::<StyleRule>(json!([site, "focused", "ring"])).is_err());
        assert!(from_value::<PortableTraits>(json!({"trigger": {"source": site}})).is_ok());
        assert!(from_value::<PortableTraits>(json!({
            "preferences": {
                "source": site,
                "publish": "publishPrefs",
                "items": [{"key": "preference.reducedMotion", "binding": "motion", "source": site}]
            }
        })).is_ok());
        assert!(from_value::<super::MaterialSlot>(json!({
            "version": 2,
            "shape": {"kind": "rounded-rect", "geometry": "style"},
            "source": {"kind": "in-app-backdrop"},
            "fallback": {"fill": "style", "foreground": "style"}
        })).is_ok());
        assert!(from_value::<super::MaterialRule>(json!({
            "source": site,
            "when": "active",
            "candidate": {"intent": "liquid-glass", "variant": "regular"}
        })).is_ok());
        for invalid in [
            json!({"trigger": null}),
            json!({"unknown": {}}),
            json!({"accessible": {"source": site, "extra": true}}),
            json!({"controlLabel": {"source": site, "kind": "target"}}),
            json!({"preferences": {"source": site, "publish": "p", "items": [], "extra": true}}),
        ] {
            assert!(from_value::<PortableTraits>(invalid).is_err());
        }
        assert!(from_value::<super::MaterialSlot>(json!({
            "version": 2,
            "shape": {"kind": "rounded-rect", "geometry": "style"},
            "source": {"kind": "in-app-backdrop", "slot": "unexpected"},
            "fallback": {"fill": "style", "foreground": "style"}
        })).is_err());
        assert!(from_value::<super::MaterialCandidate>(json!({
            "intent": "liquid-glass",
            "tone": "dark"
        })).is_err());
    }

    #[test]
    fn segment_steps_and_shared_instructions_keep_strict_wire_shapes() {
        let source = json!({"file": "trace.proto.ts", "start": 3, "end": 9});
        let commit = json!({"kind": "commit", "fields": ["count"], "source": source});
        let emit = json!({"kind": "emit", "target": "changed", "value": {"kind": "bool", "value": true}, "source": source});
        assert!(matches!(from_value::<Statement>(commit.clone()), Ok(Statement::Commit { .. })));
        assert!(matches!(from_value::<Statement>(emit.clone()), Ok(Statement::Op(Instruction::Emit { .. }))));
        for mut step in [commit, emit] {
            step["extra"] = json!(1);
            assert!(from_value::<Statement>(step).is_err());
        }
        assert!(from_value::<Statement>(json!({"kind": 0, "fields": [], "source": source})).is_err());
        assert!(from_value::<Statement>(json!(["commit", [], source])).is_err());
    }
}
