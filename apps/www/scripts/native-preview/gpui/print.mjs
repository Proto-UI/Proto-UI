/** Prints planned demos as Rust. */
import { printGpuiStyles } from '@proto.ui/compiler/native-style';

const text = (value) =>
  JSON.stringify(value)
    .replaceAll(/\\u([\da-f]{4})/g, '\\u{$1}')
    .replaceAll('\\b', '\\u{8}')
    .replaceAll('\\f', '\\u{c}');

function literal(type, value) {
  if (type.kind === 'presence')
    return value === undefined ? 'None' : `Some(${literal(type.of, value)})`;
  if (type.kind === 'texts') return `texts(&[${value.map(text).join(', ')}])`;
  if (type.kind === 'text') return `${text(value)}.into()`;
  return type.kind === 'number' && Number.isInteger(value) ? `${value}.` : `${value}`;
}

const READ = { bool: 'read_bool', number: 'read_number', text: 'read_text', texts: 'read_texts' };

/** `values` is what the setup has set. A property that it has not set keeps the demo's value. */
function property({ name, type, value, optional, dynamic }) {
  const inner = type.kind === 'presence' ? type.of : type;
  const wrap = optional || type.kind === 'presence';
  const own =
    value === undefined
      ? 'None'
      : literal(optional ? { kind: 'presence', of: inner } : type, value);
  // A raw name is the same name, also when it is a word of Rust such as `loop`.
  if (!dynamic) return `r#${name}: ${optional ? `Some(${own})` : own}`;
  const read = `${READ[inner.kind]}(values, "${name}")`;
  const current = wrap ? `${read}.unwrap_or(${own})` : `${read}.flatten().unwrap_or(${own})`;
  return `r#${name}: ${optional ? `Some(${current})` : current}`;
}

function detail(type, value) {
  if (type.kind === 'record')
    return `object(&[${type.fields.map(({ name, of }) => `("${name}", ${detail(of, `${value}.${name}`)})`).join(', ')}])`;
  if (type.kind === 'unit') return 'String::new()';
  return `Json::json(&${value})`;
}

export function printGpuiDemos({ demos, styles, used }, modules) {
  let count = 0;

  /** The statements that build one node, and the expression that is the node. */
  function node(plan, scope) {
    if (plan.kind === 'text') return ['', `text(${text(plan.text)})`];
    const own = `n${count++}`;
    if (plan.kind === 'box') {
      const kids = plan.children.map((child) => node(child, scope));
      const content = plan.ref
        ? `vec![host.text(${text(plan.ref)})]`
        : `vec![${kids.map(([, value]) => value).join(', ')}]`;
      const tokens = `&[${plan.tokens.map(text).join(', ')}]`;
      return [
        kids.map(([code]) => code).join(''),
        `boxed(host, ${tokens}, ${content}, ${plan.live}, ${plan.hidden}, ${Boolean(plan.inline)})`,
      ];
    }
    const module = `crate::parts::${modules.get(plan.id)}`;
    const { entry, takes, accepts } = plan.construction;
    const mounted = entry === 'mount';
    const kids = plan.children.map((child) => node(child, mounted ? `&${own}_shared` : scope));
    const props = plan.props.map(property).join(', ');
    const arms = plan.signals.map(
      ({ name, type }) =>
        `${module}::${plan.type}Signal::${name}(value) => report_signal(${text(plan.id)}, ${text(plan.ref ?? '')}, "${name}", &${type ? detail(type, 'value') : 'String::new()'})`
    );
    const classes = `&[${plan.tokens.map(text).join(', ')}]`;
    const children = `vec![${kids.map(([, value]) => value).join(', ')}]`;
    const styled = accepts.includes('style_projection');
    // A part that is only a slot draws no element, so a box inside it takes the classes.
    const inner =
      styled || !plan.tokens.length
        ? children
        : `vec![boxed(host, ${classes}, ${children}, false, false, false)]`;
    const fill =
      plan.slot && plan.children.length + plan.tokens.length > 0 && accepts.includes('content');
    const closures = [
      ...(styled ? ['.style_projection(move |_, style| layout.restyle(style))'] : []),
      ...(fill ? ['.content(move |window, cx| inner.content(window, cx))'] : []),
    ].map((call) => (mounted ? `view${call.replace('.', '.set_').slice(0, -1)}, cx);` : call));
    const layout = `let layout = Layout::new(host, &${own}_stated, ${styled ? classes : '&[]'}, ${fill ? inner : 'vec![]'});
        let inner = layout.clone();`;
    const values = `${own}_props(&JsValue::NULL)`;
    const extra = takes.map((name) =>
      name === 'resolve_token' ? `, host.tokens(&${own}_stated)` : ', cx'
    );
    const code = `
    let ${own}_stated = Rc::<Cell<Stated>>::default();    let ${own}_props = |values: &JsValue| ${module}::${plan.type}Props { ${props}${props ? ', ' : ''}..${module}::${plan.type}Props::new() };
    ${
      mounted
        ? `let ${own} = {
        let scope = ${module}::ContextScope::new(host.tokens(&${own}_stated)).with_shared(${scope});
        ${module}::${plan.type}::mount(${values}, &scope, cx).map_err(|missing| format!("{missing:?}"))?
    };
    ${plan.children.length ? `let ${own}_shared = ${own}.read(cx).child_scope().shared().clone();` : ''}
    ${kids.map(([inner]) => inner).join('')}
    {
        ${layout}
        ${own}.update(cx, |view, cx| {
            ${closures.join('\n            ')}
        });
    }`
        : `${kids.map(([inner]) => inner).join('')}
    let ${own} = {
        ${layout}
        cx.new(|cx| ${module}::${plan.type}::new(${values}${extra.join('')})${closures.map((call) => call.replace('.', '.with_')).join('')})
    };`
    }
    ${arms.length ? `cx.subscribe(&${own}, |_, event, _| match event { ${arms.join(', ')} }).detach();` : ''}
    ${plan.ref ? `{ let view = ${own}.clone(); host.on_props(${text(plan.ref)}, move |values, cx| { view.update(cx, |view, cx| { let _ = view.set_props(${own}_props(values), cx); }) }, cx); }` : ''}
    ${plan.material ? `{ let view = ${own}.clone(); host.on_paint(move |cx| view.read(cx).glass_report()); }` : ''}`;
    return [code, plan.inline ? `inline(host, view(&${own}))` : `view(&${own})`];
  }

  const functions = demos.map(({ id, texts, root }, index) => {
    count = 0;
    const [code, value] = node(root, '&Shared::default()');
    const known = Object.entries(texts).map(
      ([ref, value]) => `    host.set_text(${text(ref)}, ${text(value)});\n`
    );
    return {
      id,
      index,
      source: `fn demo_${index}(host: &Rc<Host>, cx: &mut App) -> Result<Node, String> {\n${known.join('')}${code}\n    Ok(${value})\n}\n`,
    };
  });
  const themes = Object.keys(styles);
  const constant = (theme, scheme) => `${theme}_${scheme}`.toUpperCase().replaceAll('-', '_');
  return `//! Written by the preview build. Do not edit.
#![allow(unused_imports, unused_variables)]
use crate::host::*;
use gpui::*;
use proto_ui_gpui_support::context::Shared;
use proto_ui_gpui_support::style::{Record, Shadow, Stated, Value};
use std::{cell::Cell, rc::Rc};
use wasm_bindgen::JsValue;

pub fn find(id: &str) -> Option<(Styles, &'static str, Build)> {
    Some(match id {
${demos.map(({ id, theme }, index) => `        ${text(id)} => ((${constant(theme, 'light')}, ${constant(theme, 'dark')}), ${text(styles[theme].fonts.sans)}, demo_${index}),`).join('\n')}
        _ => return None,
    })
}

${functions.map(({ source }) => source).join('\n')}
${themes.flatMap((theme) => ['light', 'dark'].map((scheme) => printGpuiStyles(constant(theme, scheme), styles[theme][scheme], styles[theme].fonts))).join('\n')}`;
}
