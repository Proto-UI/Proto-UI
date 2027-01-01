/**
 * GPUI side of a control-label association. The support crate owns the runtime pairing; this
 * prints the view's part: its field, its association inputs and its presented root.
 */
import type { ControlLabelFact } from '../middle.ts';
import type { Expr, Field, Item, Stmt, Type } from '../emit/rust-ast.ts';
import {
  rBool,
  rBorrow,
  rCall,
  rField,
  rIdent,
  rMethod,
  rPath,
  rStr,
  rType,
} from '../emit/rust-data.ts';
import type { RustBody } from '../emit/rust-local.ts';
import { gpuiAssign, gpuiCx, gpuiCxType, gpuiStmt } from './gpui-bindings.ts';

const FIELD = 'control_label';
const self = rPath('self');
const node = rPath('node');
const associations: Type = rType('p::control_label::InstanceAssociations');

export const controlLabelField: Field = {
  name: FIELD,
  type: rType('p::control_label::ControlLabel'),
};
export const controlLabelInit = {
  name: FIELD,
  value: rCall('p::control_label::ControlLabel::default'),
};

/** Association inputs stay apart from props: a constructor form and an update form. */
export function controlLabelMethods(constructed: boolean): Item[] {
  const associate = gpuiStmt(
    rMethod(rField(self, FIELD), 'associate', [rPath('associations'), gpuiCx])
  );
  const inputs = [
    { kind: 'param' as const, pat: rIdent('associations'), type: associations },
    { kind: 'param' as const, pat: rIdent('cx'), type: gpuiCxType },
  ];
  return [
    ...(constructed
      ? [
          {
            kind: 'fn' as const,
            vis: 'pub' as const,
            name: 'with_instance_associations',
            params: [{ kind: 'self' as const, mut: true }, ...inputs],
            ret: rType('Self'),
            body: { stmts: [associate], tail: self },
          },
        ]
      : []),
    {
      kind: 'fn',
      vis: 'pub',
      name: 'set_instance_associations',
      params: [{ kind: 'self', ref: true, mut: true }, ...inputs],
      body: { stmts: [associate] },
    },
  ];
}

/** Whether this root is drawn as one text node that stands for all of the label's text. */
export const presentsLabel = (fact: ControlLabelFact | undefined, button: boolean): boolean =>
  Boolean(fact && fact.role === 'label' && (fact.naming || fact.activation) && !button);

/**
 * Present the root. A label becomes one native node, which offers a click only while it activates. It is no button and no tab stop. A target contributes its own activation entry.
 */
export function presentControlLabel(
  b: RustBody,
  fact: ControlLabelFact,
  texts: readonly string[],
  presentedRole: string | undefined,
  activation: readonly Stmt[]
): { stmts: Stmt[]; wrap: (presented: Expr) => Expr } {
  const place = rField(self, FIELD);
  const authored = fact.authoredName
    ? rCall('Str::from', [b.value(fact.authoredName, 'self').e])
    : undefined;
  if (fact.role === 'target') {
    const listener: Expr = {
      kind: 'closure',
      params: [
        { pat: rIdent('view') },
        { pat: { kind: 'wild' }, type: { kind: 'ref', to: { kind: 'tuple', items: [] } } },
        { pat: rIdent('window') },
        { pat: rIdent('cx') },
      ],
      body: { kind: 'block', block: { stmts: [...activation] } },
    };
    return {
      stmts: [],
      wrap: (presented) =>
        rMethod(place, 'target', [
          presented,
          authored ? { kind: 'unary', op: '!', expr: rMethod(authored, 'is_empty') } : rBool(false),
          activation.length
            ? rCall('Some', [rCall('std::rc::Rc::new', [rMethod(gpuiCx, 'listener', [listener])])])
            : rPath('None'),
        ]),
    };
  }
  const option = (value: ControlLabelFact['naming']): Expr =>
    typeof value === 'object' ? b.value(value.fn, 'self').e : rBool(value);
  const stmts: Stmt[] = fact.opaqueText
    ? []
    : [
        {
          kind: 'let',
          pat: rIdent('label_text'),
          init: !texts.length
            ? rCall('Str::from', [rStr('')])
            : texts.length === 1
              ? rMethod(rPath(texts[0]!), 'clone')
              : rCall('Str::from', [
                  rMethod(
                    { kind: 'array', items: texts.map((text) => rMethod(rPath(text), 'as_str')) },
                    'concat'
                  ),
                ]),
        },
      ];
  if (authored) stmts.push({ kind: 'let', pat: rIdent('label_name'), init: authored });
  if (authored && !fact.opaqueText)
    stmts.push({
      kind: 'let',
      pat: rIdent('label_text'),
      init: {
        kind: 'if',
        cond: rMethod(rPath('label_name'), 'is_empty'),
        then: { stmts: [], tail: rPath('label_text') },
        else: { stmts: [], tail: rPath('label_name') },
      },
    });
  if (presentedRole) {
    if (!fact.opaqueText || authored) {
      // AccessKit reads a label's own text from its value, and any other role's from its name.
      const text = presentedRole === 'Label' ? 'aria_value' : 'aria_label';
      const shown = rPath(fact.opaqueText ? 'label_name' : 'label_text');
      stmts.push(gpuiAssign(node, rMethod(node, text, [rMethod(shown, 'clone')])));
    }
    const click = gpuiAssign(node, rMethod(place, 'on_press', [node]));
    if (typeof fact.activation === 'object')
      stmts.push(gpuiStmt({ kind: 'if', cond: option(fact.activation), then: { stmts: [click] } }));
    else if (fact.activation) stmts.push(click);
  }
  return {
    stmts,
    wrap: (presented) =>
      rMethod(place, fact.opaqueText ? 'label_of_slot' : 'label', [
        presented,
        option(fact.naming),
        option(fact.activation),
        ...(fact.opaqueText
          ? [
              authored ? rPath('label_name') : rCall('Str::from', [rStr('')]),
              rMethod(rPath('part_text'), 'clone'),
            ]
          : [rPath('label_text')]),
      ]),
  };
}

export const focusTarget = (): Stmt =>
  gpuiStmt(
    rMethod(rPath('window'), 'focus', [rBorrow(rField(rPath('view'), 'focus_handle')), gpuiCx])
  );
