import { camel, decimal, type Declarations } from './declarations.ts';

type Type = 'float' | 'vec2' | 'vec3';
type Local = { kind: 'local'; name: string; type: Type };
type Intrinsic = 'vec2' | 'vec3' | 'cos' | 'sin' | 'radians' | 'abs' | 'dot' | 'min' | 'clamp';
const precedence = { '||': 1, '<': 2, '>=': 2, '+': 3, '-': 3, '*': 4 };
type Operator = keyof typeof precedence;
type Expr =
  | number
  | Local
  | Declarations['scalars'][number]
  | { kind: 'call'; fn: Intrinsic; args: Expr[] }
  | { kind: 'binary'; op: Operator; left: Expr; right: Expr }
  | { kind: 'choice'; test: Expr; yes: Expr; no: Expr }
  | { kind: 'sum'; terms: Expr[] };
type ShaderFunction = {
  key: string;
  doc?: string;
  params: Local[];
  type: Type;
  bindings?: { local: Local; value: Expr }[];
  result: Expr;
};

const local = (name: string, type: Type): Local => ({ kind: 'local', name, type });
const call = (fn: Intrinsic, ...args: Expr[]): Expr => ({ kind: 'call', fn, args });
const binary = (op: Operator, left: Expr, right: Expr): Expr => ({
  kind: 'binary',
  op,
  left,
  right,
});
const add = (a: Expr, b: Expr) => binary('+', a, b);
const sub = (a: Expr, b: Expr) => binary('-', a, b);
const mul = (a: Expr, b: Expr) => binary('*', a, b);

/** Flutter shaders cannot index an array with a variable on every engine. */
function ramp({ key, doc, values }: Declarations['tables'][number]): ShaderFunction {
  const x = local('x', 'float');
  const scaled = mul(x, values.length - 1);
  const terms: Expr[] = [values[0]!];
  for (let i = 1; i < values.length; i++) {
    const delta = Number((values[i]! - values[i - 1]!).toFixed(4));
    terms.push(mul(delta, call('clamp', sub(scaled, i - 1), 0, 1)));
  }
  return { key, doc, params: [x], type: 'float', result: { kind: 'sum', terms } };
}

function shaderFunctions({ scalars, tables }: Declarations): ShaderFunction[] {
  const constants = new Map(scalars.map((item) => [item.key, item]));
  const rim = (key: string) => {
    const item = constants.get(`rim-${key}`);
    if (!item) throw new Error(`Missing rim constant ${key}`);
    return item;
  };
  const depth = local('depth', 'float');
  const normal = local('normal', 'vec2');
  const angle = local('angle', 'float');
  const axis = local('axis', 'vec2');
  const strength = local('strength', 'float');
  const radians = call('radians', angle);
  const facing = call('abs', call('dot', normal, axis));
  const glass = local('glass', 'vec3');
  const outside = local('outside', 'vec3');
  const near = local('near', 'float');
  const luma = (from: Local) => call('dot', from, call('vec3', 0.2126, 0.7152, 0.0722));
  const light = (value: Expr) => call('min', value, call('vec3', 1));
  const tint = (key: string, from: Local, doc: string): ShaderFunction => ({
    key: `rim-${key}`,
    doc,
    params: [from],
    type: 'vec3',
    result: light(
      add(
        call('vec3', add(rim(`${key}-lift`), mul(rim(`${key}-luma`), luma(from)))),
        mul(rim(`${key}-gain`), from)
      )
    ),
  });
  const regular = (look: string, tone: Expr, average: Expr) =>
    light(
      add(
        add(tone, mul(rim(`${look}-chroma`), sub(glass, average))),
        mul(rim(`${look}-outside`), sub(outside, luma(outside)))
      )
    );
  return [
    ...tables.map(ramp),
    {
      key: 'rim',
      doc: 'Strength of the rim. normal is the unit direction out of the shape, angle the light axis in degrees.',
      params: [depth, normal, angle],
      type: 'float',
      bindings: [
        { local: axis, value: call('vec2', call('cos', radians), call('sin', radians)) },
        {
          local: strength,
          value: mul(
            add(rim('across'), mul(rim('along'), facing)),
            sub(1, mul(rim('slope'), depth))
          ),
        },
      ],
      result: {
        kind: 'choice',
        test: binary('||', binary('<', depth, 0), binary('>=', depth, rim('width'))),
        yes: 0,
        no: strength,
      },
    },
    tint(
      'clear',
      local('source', 'vec3'),
      'Light over clear glass, from the backdrop that it reads there, and over an opaque fill in the light look.'
    ),
    tint('tint-dark', local('fill', 'vec3'), 'Light over an opaque fill in the dark look.'),
    {
      key: 'rim-light',
      doc: 'Light over regular glass. outside is the blurred backdrop GLASS_RIM_OUTSIDE_SMALL or _LARGE outside the pixel.',
      params: [glass, outside],
      type: 'vec3',
      result: regular('light', rim('light-lift'), luma(glass)),
    },
    {
      key: 'rim-dark',
      params: [glass, outside],
      type: 'vec3',
      bindings: [{ local: near, value: luma(glass) }],
      result: regular('dark', add(rim('dark-lift'), mul(rim('dark-luma'), near)), near),
    },
  ];
}

function printShader(
  { heading, units, scalars }: Declarations,
  functions: ShaderFunction[],
  language: 'glsl' | 'wgsl'
) {
  const wgsl = language === 'wgsl';
  const types = wgsl
    ? { float: 'f32', vec2: 'vec2f', vec3: 'vec3f' }
    : { float: 'float', vec2: 'vec2', vec3: 'vec3' };
  const parameter = ({ name, type }: Local) =>
    wgsl ? `${name}: ${types[type]}` : `${types[type]} ${name}`;
  function expression(node: Expr, parent = 0): string {
    if (typeof node === 'number') return decimal(node);
    switch (node.kind) {
      case 'local':
        return node.name;
      case 'scalar':
        return node.symbol;
      case 'call': {
        const fn = node.fn === 'vec2' || node.fn === 'vec3' ? types[node.fn] : node.fn;
        return `${fn}(${node.args.map((arg) => expression(arg)).join(', ')})`;
      }
      case 'binary': {
        const level = precedence[node.op];
        const text = `${expression(node.left, level)} ${node.op} ${expression(node.right, level + 1)}`;
        return level < parent ? `(${text})` : text;
      }
      case 'choice': {
        const test = expression(node.test);
        const yes = expression(node.yes);
        const no = expression(node.no);
        return wgsl ? `select(${no}, ${yes}, ${test})` : `${test} ? ${yes} : ${no}`;
      }
      case 'sum':
        return node.terms.map((term) => expression(term)).join('\n    + ');
    }
  }
  const constants = scalars.map(({ symbol, doc, value }) => {
    const field = wgsl ? `${symbol}: f32` : `float ${symbol}`;
    return `const ${field} = ${decimal(value)}; // ${doc}`;
  });
  const bodies = functions.map(({ key, doc, params, type, bindings, result }) => {
    const args = params.map(parameter).join(', ');
    const signature = wgsl
      ? `fn glass_${key.replaceAll('-', '_')}(${args}) -> ${types[type]}`
      : `${types[type]} ${camel(`glass-${key}`)}(${args})`;
    const lines = doc ? [`// ${doc}`] : [];
    lines.push(`${signature} {`);
    if (bindings) {
      for (const { local, value } of bindings) {
        const field = wgsl ? `let ${local.name}` : parameter(local);
        lines.push(`  ${field} = ${expression(value)};`);
      }
    }
    lines.push(`  return ${expression(result)};`, '}');
    return lines.join('\n');
  });
  return [`// ${heading}\n// ${units}`, constants.join('\n'), ...bodies].join('\n\n') + '\n';
}

export function printShaders(model: Declarations) {
  const program = shaderFunctions(model);
  return {
    glsl: printShader(model, program, 'glsl'),
    wgsl: printShader(model, program, 'wgsl'),
  };
}
