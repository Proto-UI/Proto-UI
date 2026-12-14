/** React bindings for an already compiled local TypeScript module. */
import ts from 'typescript';
import type { LocalHostBinding } from '../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  property,
  propertyName,
} from '../emit/typescript-ast.ts';
import {
  tsVariable as variable,
  tsParam as param,
  tsBlock as block,
} from '../emit/typescript-flow.ts';

export const reactLocalBinding: LocalHostBinding = ({
  names,
  imports,
  localName,
  propsName,
  props,
  hasChildren,
}) => {
  const react = (name: string, typeOnly = false) => id(imports.add('react', name, name, typeOnly));
  const h = react('createElement');
  const inputProperties: ts.PropertySignature[] = [];
  return {
    inputAbsence: 'own-property',
    hasOwnInput(name) {
      return call(member(id('Object'), 'hasOwn'), [id(props), f.createStringLiteral(name)]);
    },
    input(spec) {
      inputProperties.push(
        f.createPropertySignature(
          [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
          propertyName(spec.name),
          spec.optional ? f.createToken(ts.SyntaxKind.QuestionToken) : undefined,
          spec.type
        )
      );
      return member(id(props), spec.name);
    },
    storage(name, type, writable, hint) {
      const setter = writable ? names.take(`set_${hint}`) : undefined;
      const ref = writable ? names.take(`${hint}Ref`) : undefined;
      const live = ref ? member(id(ref), 'current') : id(name);
      return {
        live,
        rendered: id(name),
        initialize(value) {
          const bindings = [name, ...(setter ? [setter] : [])].map((n) =>
            f.createBindingElement(undefined, undefined, n)
          );
          return [
            variable(
              f.createArrayBindingPattern(bindings),
              f.createCallExpression(
                react('useState'),
                [type],
                [f.createArrowFunction(undefined, undefined, [], undefined, undefined, value)]
              )
            ),
            ...(ref ? [variable(ref, call(react('useRef'), [id(name)]))] : []),
          ];
        },
        write(value) {
          if (!setter) throw new TypeError('Cannot write a readonly React storage place.');
          return [f.createExpressionStatement(call(id(setter), [f.createAssignment(live, value)]))];
        },
      };
    },
    slot: () => member(id(props), 'children'),
    element(tag, _svg, attributes, children) {
      return call(h, [
        f.createStringLiteral(tag),
        attributes.length
          ? f.createObjectLiteralExpression(
              attributes.map(([n, v]) => property(n, v)),
              true
            )
          : f.createNull(),
        ...children,
      ]);
    },
    declarations() {
      return [
        f.createInterfaceDeclaration(
          [f.createModifier(ts.SyntaxKind.ExportKeyword)],
          propsName,
          undefined,
          undefined,
          [
            ...inputProperties,
            ...(hasChildren
              ? [
                  f.createPropertySignature(
                    [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
                    'children',
                    f.createToken(ts.SyntaxKind.QuestionToken),
                    f.createTypeReferenceNode(react('ReactNode', true))
                  ),
                ]
              : []),
          ]
        ),
      ];
    },
    module(body, view) {
      return [
        f.createFunctionDeclaration(
          undefined,
          undefined,
          localName,
          undefined,
          [param(props, f.createTypeReferenceNode(propsName))],
          undefined,
          block([...body, f.createReturnStatement(view)])
        ),
      ];
    },
  };
};
