import ts from 'typescript';
import type { LocalHost } from '../../emit/typescript-local.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  readsName,
} from '../../emit/typescript-ast.ts';
import {
  tsBlock as block,
  tsParam as param,
  tsVariable as variable,
} from '../../emit/typescript-flow.ts';
import { arrow, prop, type ReactHostEnv } from './context.ts';

export function createReactDeclarationsBinding(env: ReactHostEnv): Pick<LocalHost, 'declarations'> {
  const { propsName, inputProperties, hasChildren, react } = env;
  return {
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
              ? [prop('children', f.createTypeReferenceNode(react('ReactNode', true)))]
              : []),
          ]
        ),
      ];
    },
  };
}

export function createReactModuleBinding(env: ReactHostEnv): Pick<LocalHost, 'module'> {
  const {
    names,
    imports,
    localName,
    propsName,
    props,
    hasOwner,
    inputProperties,
    ownerExpr,
    stable,
    react,
    h,
    retained,
    owner,
  } = env;
  /** The hook that accepts the inputs runs in every render, also when nothing reads its owner. */
  const functionBody = (statements: readonly ts.Statement[]) => {
    const at = statements.findIndex(
      (item) =>
        ts.isVariableStatement(item) &&
        (item.declarationList.declarations[0]!.name as ts.Identifier).text === owner
    );
    if (at < 0 || statements.some((item) => readsName(owner, item))) return block(statements);
    const accept = (statements[at] as ts.VariableStatement).declarationList.declarations[0]!;
    return block([
      ...statements.slice(0, at),
      f.createExpressionStatement(accept.initializer!),
      ...statements.slice(at + 1),
    ]);
  };
  return {
    module(body, view, rootSlot, handle, lifecycle) {
      const {
        bind,
        created,
        updated = [],
        beforeDispose = [],
        retire,
      } = lifecycle ?? {
        created: [],
        retire: [],
      };
      const end = retire.length ? names.take('$retireTasks') : undefined;
      const setup: ts.Statement[] = [];
      // Retire a still-bound root before releasing its accepted input lease: this
      // insertion effect precedes the owner's. React isolates each effect cleanup
      // (18.3 through 19.x call every destroy in its own try/catch), so a failing view
      // cleanup cannot skip the owner release or useTaskLifetime that follow.
      if (bind) {
        const cleanup = arrow(call(id(bind.name), [f.createNull()]));
        setup.push(
          stable(bind.name, bind.initializer),
          f.createExpressionStatement(
            bind.cleanup
              ? call(id(imports.add('@proto.ui/compiler/support/react', 'useViewCleanup')), [
                  id(bind.name),
                ])
              : call(react('useInsertionEffect'), [
                  arrow(cleanup),
                  f.createArrayLiteralExpression([id(bind.name)]),
                ])
          )
        );
      }
      if (beforeDispose.length)
        setup.push(
          f.createExpressionStatement(
            call(id(imports.add(retained, 'useBeforeDisposeActions')), [
              arrow(ownerExpr),
              arrow(block(beforeDispose)),
            ])
          )
        );
      setup.push(...body);
      if (rootSlot && bind) {
        const view = bind.cleanup ? member(id(bind.name), 'view') : id(bind.name);
        setup.push(
          f.createExpressionStatement(
            call(react('useLayoutEffect'), [
              arrow(
                block([
                  f.createExpressionStatement(call(view, [f.createTrue()])),
                  f.createReturnStatement(arrow(call(view, [f.createNull()]))),
                ])
              ),
              f.createArrayLiteralExpression([id(bind.name)]),
            ])
          )
        );
      }
      if (end) {
        setup.push(
          stable(end, arrow(block(retire))),
          f.createExpressionStatement(call(id(imports.add(retained, 'useTaskLifetime')), [id(end)]))
        );
      }
      if (created.length)
        setup.push(
          f.createExpressionStatement(
            call(
              id(imports.add('@proto.ui/compiler/support/react/retained', 'useCreatedActions')),
              [ownerExpr, arrow(block(created))]
            )
          )
        );
      if (updated.length)
        setup.push(
          f.createExpressionStatement(
            call(id(imports.add(retained, 'useUpdatedActions')), [ownerExpr, arrow(block(updated))])
          )
        );
      // A slot root is ReactNode, while retained views require a single ReactElement.
      const renderedView =
        rootSlot && (handle || retire.length)
          ? call(h, [react('Fragment'), f.createNull(), view])
          : view;

      if (handle) {
        inputProperties.push(
          prop(
            'ref',
            f.createTypeReferenceNode(react('Ref', true), [
              f.createTypeReferenceNode(handle.typeName),
            ])
          )
        );
        const useRetained = id(imports.add(retained, 'useRetainedHandle')),
          ref = names.take('ref'),
          cache = names.take('$handle'),
          handleType = f.createTypeReferenceNode(handle.typeName),
          cacheType = f.createUnionTypeNode([handleType, f.createLiteralTypeNode(f.createNull())]),
          handleRef = variable(
            cache,
            f.createCallExpression(react('useRef'), [cacheType], [f.createNull()])
          ),
          createHandle = arrow(
            f.createBinaryExpression(
              member(id(cache), 'current'),
              ts.SyntaxKind.QuestionQuestionEqualsToken,
              call(member(id('Object'), 'freeze'), [
                f.createObjectLiteralExpression(handle.properties, true),
              ])
            )
          ),
          rendered = call(useRetained, [
            handle.owner,
            id(ref),
            createHandle,
            f.createArrayLiteralExpression([handle.owner]),
            renderedView,
            ...(retire.length ? [f.createTrue()] : []),
          ]);
        return [
          variable(
            localName,
            f.createCallExpression(
              react('forwardRef'),
              [handleType, f.createTypeReferenceNode(propsName)],
              [
                f.createArrowFunction(
                  undefined,
                  undefined,
                  [param(props), param(ref)],
                  undefined,
                  undefined,
                  functionBody([...setup, handleRef, f.createReturnStatement(rendered)])
                ),
              ]
            )
          ),
        ];
      }
      return [
        f.createFunctionDeclaration(
          undefined,
          undefined,
          localName,
          undefined,
          [param(props, f.createTypeReferenceNode(propsName))],
          undefined,
          functionBody([
            ...setup,
            f.createReturnStatement(
              hasOwner && retire.length
                ? call(id(imports.add(retained, 'useRetainedView')), [ownerExpr, renderedView])
                : renderedView
            ),
          ])
        ),
      ];
    },
  };
}
