/** Prints planned demos as Dart. */
const text = (value) =>
  `'${JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'").replaceAll('$', '\\$')}'`;
const literal = (value) =>
  value === undefined
    ? 'null'
    : Array.isArray(value)
      ? `<String>[${value.map(text).join(', ')}]`
      : typeof value === 'string'
        ? text(value)
        : typeof value === 'number'
          ? `${Number.isInteger(value) ? value.toFixed(1) : value}`
          : `${value}`;

const DART = { bool: 'bool', number: 'double', text: 'String', texts: 'List<String>' };
const typeOf = ({ kind, of }) => (kind === 'presence' ? `${typeOf(of)}?` : DART[kind]);

function property(ref, { name, type, value, optional, dynamic }) {
  if (!dynamic) return `${name}: ${literal(value)}`;
  const read = optional ? `${typeOf(type)}?` : typeOf(type);
  return `${name}: h.read<${read}>(${text(ref)}, '${name}', ${literal(value)})`;
}

function detail(type, value) {
  if (type.kind === 'record')
    return `{${type.fields.map(({ name, of }) => `'${name}': ${detail(of, `${value}.${name}`)}`).join(', ')}}`;
  return value;
}

function node(plan, alone = false) {
  if (plan.kind === 'text')
    return `const ProtoText(${text(plan.text)}${alone ? ', alone: true' : ''})`;
  const only = plan.children.length === 1;
  const children = `[${plan.children.map((child) => node(child, only)).join(', ')}]`;
  if (plan.kind === 'box') {
    const content = plan.ref ? `[ProtoText(h.text(${text(plan.ref)}), alone: true)]` : children;
    const box = `TokenStyle(tokens: const [${plan.tokens.map(text).join(', ')}], child: ProtoFlow(children: ${content}))`;
    const live = plan.live ? `Semantics(liveRegion: true, child: ${box})` : box;
    return plan.hidden ? `ExcludeSemantics(child: ${live})` : live;
  }
  const { id, ref = '', signals } = plan;
  const tokens = `tokens: const [${plan.tokens.map(text).join(', ')}]`;
  const inside = plan.slot && !plan.styled && plan.tokens.length > 0;
  // A part without a box of its own leaves the layout of a single child to the box around the part.
  const single = !plan.styled && !inside && plan.children.length === 1;
  const content = single ? node(plan.children[0], true) : `ProtoFlow(children: ${children})`;
  const items = [
    ...plan.props.map((prop) => property(ref, prop)),
    ...signals.map(({ name, type }) => {
      const takes = type?.kind === 'unit' ? '' : 'detail';
      const value = !type || type.kind === 'unit' ? 'null' : detail(type, 'detail');
      return `on${name[0].toUpperCase()}${name.slice(1)}: (${takes}) => h.signal(${text(id)}, ${text(ref)}, '${name}', ${value})`;
    }),
    ...(inside
      ? [`child: TokenStyle(${tokens}, child: ${content})`]
      : plan.slot && plan.children.length
        ? [`child: ${content}`]
        : []),
  ];
  const part = `${plan.module}.${plan.type}(${items.join(', ')})`;
  if (!plan.tokens.length || inside) return part;
  return `${plan.styled ? 'ProtoRootStyle' : 'TokenStyle'}(${tokens}, child: ${part})`;
}

export function printFlutterDemos({ demos, styles, used }, modules) {
  const lines = [
    "import 'package:flutter/widgets.dart';",
    "import 'host.dart';",
    "import 'proto_style.dart';",
    "import 'proto_support.dart';",
    ...[...used].map(({ id }) => `import '${modules.get(id)}.dart' as ${modules.get(id)};`),
    '',
    'final demos = <String, Demo>{',
    ...demos.map(
      ({ id, theme, root, texts }) =>
        `  ${text(id)}: Demo(${text(theme)}, {${Object.entries(texts)
          .map(([ref, value]) => `${text(ref)}: ${text(value)}`)
          .join(', ')}}, (h) => ${node(root)}),`
    ),
    '};',
    '',
    // The records are data. JSON keeps the program small, and the page reads one theme of them.
    'const styles = <String, (Map<String, String>, String)>{',
    ...Object.entries(styles).map(
      ([theme, { fonts, light, dark }]) =>
        `  ${text(theme)}: ({'sans': ${text(fonts.sans)}, 'mono': ${text(fonts.mono)}}, ${text(JSON.stringify({ light, dark }))}),`
    ),
    '};',
    '',
  ];
  return lines.join('\n');
}
