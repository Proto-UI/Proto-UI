import ts from 'typescript';
import type { LocalHost, NativeSignal } from '../../emit/typescript-local.ts';
import { call, factory as f, identifier as id, member } from '../../emit/typescript-ast.ts';
import { tsParam as param, tsVariable as variable } from '../../emit/typescript-flow.ts';
import { eventPropName } from '../../targets/host-props.ts';
import { arrow, prop, reactInputState, type ReactHostEnv } from './context.ts';

export function createReactInputBindings(
  env: ReactHostEnv
): Pick<
  LocalHost,
  | 'inputAbsence'
  | 'hasOwnInput'
  | 'input'
  | 'signal'
  | 'styleProjection'
  | 'slot'
  | 'windowRenderItem'
> {
  const { props, inputProperties, callback, react } = env;
  return {
    inputAbsence: 'own-property',
    hasOwnInput(name) {
      return call(member(id('Object'), 'hasOwn'), [id(props), f.createStringLiteral(name)]);
    },
    input(spec) {
      inputProperties.push(prop(spec.name, spec.type, spec.optional));
      return member(id(props), spec.name);
    },
    signal(spec: NativeSignal, component) {
      const name = eventPropName(spec.name, 'onCamelCase');
      return callback(
        name,
        `${component}.${name}`,
        [param('value', spec.type)],
        f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
      );
    },
    styleProjection(type, origin) {
      return callback(
        'styleProjection',
        origin,
        [param('projection', type)],
        f.createTypeReferenceNode(react('CSSProperties', true))
      );
    },
    slot: () => member(id(props), 'children'),
    windowRenderItem() {
      inputProperties.push(
        prop(
          'renderItem',
          f.createFunctionTypeNode(
            undefined,
            [param('key', f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword))],
            f.createTypeReferenceNode(react('ReactNode', true))
          ),
          false
        )
      );
      return member(id(props), 'renderItem');
    },
  };
}

export function createReactStorageBindings(
  env: ReactHostEnv
): Pick<LocalHost, 'storage' | 'publicOwner' | 'stable'> {
  const { names, imports, react, owner, ownerExpr, props, retained, stable } = env;
  return {
    storage(name, type, writable, hint, select) {
      if (select) {
        const cell = names.take(`${hint}Cell`);
        const live = member(id(cell), 'current');
        const previous = select.previous ? names.take(`${hint}Before`) : undefined;
        return {
          live,
          rendered: id(name),
          ...(previous && { previous: id(previous) }),
          initialize: (value) => [
            reactInputState(
              id(imports.add('@proto.ui/compiler/support/react', 'useInputState')),
              cell,
              name,
              previous,
              select.inputs,
              value,
              select.value
            ),
          ],
          write: (value) => [f.createExpressionStatement(f.createAssignment(live, value))],
        };
      }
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
                writable && env.hasAuthoredRetirement
                  ? id(imports.add('@proto.ui/compiler/support/react', 'useCleanupState'))
                  : react('useState'),
                [type],
                [arrow(value)]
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
    publicOwner: {
      expression: ownerExpr,
      admit(read, check) {
        if (!check)
          return call(id(imports.add('@proto.ui/compiler/support/react', 'useFallbackInputs')), [
            read,
          ]);
        return call(id(imports.add('@proto.ui/compiler/support/react', 'useFixedInputs')), [
          id(props),
          read,
          check,
        ]);
      },
      initialize(inputs) {
        const useInputs = id(
          imports.add(
            retained,
            env.earlier && !env.needsRetentionMarker ? 'usePublishedInputs' : 'useRetainedInputs'
          )
        );
        return [variable(owner, call(useInputs, [inputs]))];
      },
      published(inputs, accept, dependencies) {
        return f.createExpressionStatement(
          call(id(imports.add('@proto.ui/compiler/support/react', 'useInputPublication')), [
            inputs,
            accept,
            f.createArrayLiteralExpression([...dependencies]),
          ])
        );
      },
    },
    stable,
  };
}
