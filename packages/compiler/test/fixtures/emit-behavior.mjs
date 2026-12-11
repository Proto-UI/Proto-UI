import { emitStmts, emitTsType } from '@proto.ui/compiler/emit/ts-common';

// Standalone function wrappers for the producer and middle-end test modules.
export function emitBehavior(ctx, fn, writer) {
  const scope = ctx.names.scope();
  const params = fn.params.map((param) => {
    const localName = scope.take(param.name);
    ctx.localNames.set(param.id, localName);
    return `${localName}: ${emitTsType(ctx, param.type)}`;
  });
  const retType = emitTsType(ctx, fn.binding.type),
    fnName = ctx.fnNames.get(fn.binding.id) ?? fn.binding.name;
  writer.block(
    `${fn.phase === 'task' ? 'async ' : ''}function ${fnName}(${params.join(', ')}): ${fn.phase === 'task' ? `Promise<${retType}>` : retType} {`,
    () => emitStmts(ctx, fn.body, writer, scope)
  );
}
