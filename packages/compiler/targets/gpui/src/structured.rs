use super::*;
use crate::component::differs;
use std::collections::BTreeMap;

fn visit(list: &[Statement], f: &mut impl FnMut(&Statement)) {
    for item in list {
        f(item);
        match item {
            Statement::If { then, otherwise, .. } => { visit(then, f); visit(otherwise, f); }
            Statement::Presence { present, omitted, .. } => { visit(present, f); visit(omitted, f); }
            Statement::Match { cases, .. } => for arm in cases { visit(&arm.body, f); },
            _ => {}
        }
    }
}

pub struct PrintedAction { pub code: TokenStream, pub fails: bool }

struct Publication<'c> {
    // A field published twice can return to its original value before GPUI notifies.
    observed: BTreeMap<usize, usize>,
    read: &'c dyn Fn(Place) -> TokenStream,
    may_reenter: bool,
}

struct Printer<'c, 'ir> {
    lower: Lower<'c, 'ir>,
    publication: Option<Publication<'c>>,
    fails: bool,
}

impl<'ir> Printer<'_, 'ir> {
    fn bind(&mut self, b: &'ir Binding) -> Ident {
        let name = names::local(self.lower.locals.len());
        self.lower.locals.insert(&b.id, (quote!(#name), b.ty, true));
        name
    }

    fn joins(&mut self, joins: &'ir [Binding]) -> TokenStream {
        joins.iter().map(|b| {
            let name = self.bind(b);
            let ty = self.lower.names.ty(b.ty);
            quote!(let #name: #ty;)
        }).collect()
    }

    fn publish(&self, i: usize, next: TokenStream) -> TokenStream {
        let field = names::field(i);
        if self.publication.as_ref().unwrap().observed.get(&i) == Some(&1) {
            let delta = differs(self.lower.checked.ir.fields[i].binding.ty, quote!(self.#field), quote!(next));
            quote!({ let next = #next; changed |= #delta; self.#field = next; })
        } else { quote!(self.#field = #next;) }
    }

    fn committed(&self, signal: Option<TokenStream>) -> TokenStream {
        let c = self.lower.checked;
        let publication = self.publication.as_ref().unwrap();
        let mut changes = Vec::new();
        if publication.observed.values().any(|&n| n == 1) { changes.push(quote!(changed)); }
        for (&i, _) in publication.observed.iter().filter(|(_, &n)| n > 1) {
            let old = format_ident!("previous_{i}");
            let field = names::field(i);
            changes.push(differs(c.ir.fields[i].binding.ty, quote!(#old), quote!(self.#field)));
        }
        let batch = |effects| if publication.may_reenter { crate::component::publish_action(effects) } else { effects };
        let refresh = c.links.scoped.then(|| quote!(self.__pui_refresh(false, cx);));
        let notify = quote!(#refresh cx.notify(););
        let committed = quote!(::proto_ui_gpui_support::ActionOutcome::Committed);
        if let Some(payload) = signal {
            let update = (!changes.is_empty()).then(|| quote!(if #(#changes)||* { #notify }));
            let publish = batch(quote!(#update cx.emit(signal);));
            quote!({ let signal = #payload; #publish #committed })
        } else if changes.is_empty() { committed } else {
            let publish = batch(notify);
            quote!({ if #(#changes)||* { #publish } #committed })
        }
    }

    fn success(&mut self, value: Option<&Value>) -> TokenStream {
        if self.publication.is_some() { return self.committed(None); }
        let result = value.map(|v| self.lower.value(v).owned()).unwrap_or_else(|| quote!(()));
        if self.lower.checked.ir.behaviors[self.lower.f].phase == Phase::Action {
            quote!(::core::result::Result::Ok(#result))
        } else { result }
    }

    fn statements(&mut self, items: &'ir [Statement], tail: bool) -> TokenStream {
        let mut out = TokenStream::new();
        for (index, item) in items.iter().enumerate() {
            let last = tail && index + 1 == items.len();
            let exit = |value: TokenStream| if last { value } else { quote!(return #value;) };
            let code = match item {
                Statement::If { condition, then, otherwise, .. } => {
                    let cond = self.lower.value(condition).code;
                    let yes = self.statements(then, last);
                    let no = self.statements(otherwise, last);
                    let other = (!no.is_empty()).then(|| quote!(else { #no }));
                    quote!(if #cond { #yes } #other)
                }
                Statement::Presence { value, payload, present, omitted, .. } => {
                    // An arm can replace the field it matched. Own the incoming payload.
                    let input = self.lower.value(value).owned();
                    let name = self.bind(payload);
                    let yes = self.statements(present, last);
                    let no = self.statements(omitted, last);
                    let other = (!no.is_empty()).then(|| quote!(else { #no }));
                    quote!(if let ::core::option::Option::Some(#name) = #input { #yes } #other)
                }
                Statement::Match { value, cases, .. } => {
                    let input = self.lower.value(value);
                    let Type::Data(i) = input.ty else { unreachable!("validated tagged value") };
                    let input = input.owned();
                    let name = &self.lower.names.data[i];
                    let arms = cases.iter().map(|arm| {
                        let variant = self.lower.case(i, &arm.tag);
                        let payload = self.bind(&arm.payload);
                        let body = self.statements(&arm.body, last);
                        quote!(#name::#variant(#payload) => { #body })
                    });
                    quote!(match #input { #(#arms),* })
                }
                Statement::Return { value, .. } => exit(self.success(value.as_ref())),
                Statement::Fail { reason, source: Source { file, start, end }, .. } => {
                    self.fails = true;
                    let failure = quote!(::proto_ui_gpui_support::SegmentFailure { reason: #reason, file: #file, start: #start, end: #end });
                    exit(if self.publication.is_some() { quote!(::proto_ui_gpui_support::ActionOutcome::Failed(#failure)) }
                         else { quote!(::core::result::Result::Err(#failure)) })
                }
                Statement::Op(Instruction::Emit { target, value, .. }) if self.publication.is_some() => {
                    // The preceding commit moved the working copies into their fields.
                    let read = self.lower.read_override.replace(self.publication.as_ref().unwrap().read);
                    let payload = self.lower.value(value).owned();
                    self.lower.read_override = read;
                    let signal = &self.lower.names.signal;
                    let variant = &self.lower.names.signals[self.lower.checked.signals[target.as_str()]];
                    exit(self.committed(Some(quote!(#signal::#variant(#payload)))))
                }
                _ => {
                    let step = match item {
                        Statement::Op(op) => self.lower.instruction(self.lower.locals.len(), op),
                        Statement::Assign { target, value, .. } => {
                            let value = self.lower.value(value).owned();
                            let name = &self.lower.locals[target.id.as_str()].0;
                            quote!(#name = #value;)
                        }
                        Statement::Stage { target, value, .. } => {
                            let name = names::pending(self.lower.checked.field(target));
                            let value = self.lower.value(value).owned();
                            quote!(#name = #value;)
                        }
                        Statement::Publish { target, value, .. } => {
                            let value = self.lower.value(value).owned();
                            self.publish(self.lower.checked.field(target), value)
                        }
                        Statement::Commit { fields, .. } => fields.iter().map(|id| {
                            let i = self.lower.checked.field(id);
                            let name = names::pending(i);
                            self.publish(i, quote!(#name))
                        }).collect(),
                        _ => unreachable!("ordered effects use the general transaction"),
                    };
                    if last { let result = self.success(None); quote!(#step #result) } else { step }
                }
            };
            out.extend(code);
            self.lower.finish_statement();
        }
        if items.is_empty() && tail { out.extend(self.success(None)); }
        out
    }
}

pub fn resolved_action(c: &Checked<'_>, names: &Names, f: usize, segment: &ResolvedSegment, observed: &BTreeSet<Place>, read: &dyn Fn(Place) -> TokenStream) -> PrintedAction {
    let mut published = BTreeMap::new();
    let mut note = |id: &str| {
        let i = c.field(id);
        if observed.contains(&Place::Field(i)) { *published.entry(i).or_insert(0) += 1; }
    };
    visit(&segment.statements, &mut |item| match item {
        Statement::Publish { target, .. } => note(target),
        Statement::Commit { fields, .. } => fields.iter().for_each(|id| note(id)),
        _ => {}
    });
    let mut setup = TokenStream::new();
    if published.values().any(|&n| n == 1) { setup.extend(quote!(let mut changed = false;)); }
    for (&i, _) in published.iter().filter(|(_, &n)| n > 1) {
        let old = format_ident!("previous_{i}");
        let field = names::field(i);
        setup.extend(quote!(let #old = self.#field.clone();));
    }
    let staged: BTreeSet<_> = segment.staged.iter().map(|id| c.field(id)).collect();
    for &i in &staged {
        let slot = names::pending(i);
        let field = names::field(i);
        setup.extend(quote!(let mut #slot = self.#field.clone();));
    }
    let working = |p| {
        if let Place::Field(i) = p { if staged.contains(&i) { let slot = names::pending(i); return quote!(&#slot); } }
        read(p)
    };
    let locals = segment.params.iter().enumerate().map(|(i, p)| {
        let arg = names::argument(i);
        (p.id.as_str(), (quote!(#arg), p.ty, true))
    }).collect();
    let lower = Lower { checked: c, names, f, layout: &[], locals, read_override: Some(&working), uses: HashMap::new(), consumed: Vec::new() };
    let may_reenter = c.lowering.reentry.may_reenter.contains(&c.ir.behaviors[f].binding.id);
    let mut printer = Printer { lower, fails: false, publication: Some(Publication { observed: published, read, may_reenter }) };
    let joins = printer.joins(&segment.joins);
    let body = printer.statements(&segment.statements, true);
    PrintedAction { code: quote!(#setup #joins #body), fails: printer.fails }
}

pub(super) fn method(c: &Checked<'_>, names: &Names, f: usize, form: &StructuredBody) -> TokenStream {
    let fun = &c.ir.behaviors[f];
    let mut params = Vec::new();
    let mut locals = HashMap::new();
    for (i, p) in fun.params.iter().enumerate() {
        let name = names::argument(i);
        let ty = names.input_ty(p.ty);
        params.push(quote!(#name: #ty));
        locals.insert(p.id.as_str(), (quote!(#name), p.ty, false));
    }
    params.extend(signature(c, names, &c.bodies[f].facts));
    let lower = Lower { checked: c, names, f, layout: &[], locals, read_override: None, uses: HashMap::new(), consumed: Vec::new() };
    let mut printer = Printer { lower, fails: false, publication: None };
    let joins = printer.joins(&form.joins);
    let body = printer.statements(&form.statements, true);
    let name = names::block(f, c.bodies[f].entry);
    let ty = names.ty(fun.binding.ty);
    let result = if fun.phase == Phase::Action { quote!(::core::result::Result<#ty, ::proto_ui_gpui_support::SegmentFailure>) } else { ty };
    let doc = names::source_doc(&fun.binding.name, &fun.binding.source);
    quote!(#[doc = #doc] #[allow(unused_variables)] fn #name(#(#params),*) -> #result { #joins #body })
}
