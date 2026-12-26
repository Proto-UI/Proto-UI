// Concurrent shells and preview generations share the lazy loader table.
// Individual prototypes retain their own retry and registration ownership.
let table: Promise<typeof import('./prototype-modules')> | undefined;
function prototypeTable() {
  return (table ??= import('./prototype-modules').catch((error) => {
    table = undefined;
    throw error;
  }));
}

export async function loadPrototype(id: string) {
  return (await prototypeTable()).loadPrototype(id);
}

export async function loadPrototypes(ids: string[], signal?: AbortSignal) {
  if (!ids.length || signal?.aborted) return;
  const modules = await prototypeTable();
  if (!signal?.aborted) await modules.loadPrototypes(ids);
}
