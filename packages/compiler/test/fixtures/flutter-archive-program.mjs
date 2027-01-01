// These tests replay the committed golden archive, which now records each body's
// Root Surface metadata and empty native-control views directly. Native admission
// (Flutter/GPUI/Web Components) reads that migrated surface instead of re-deriving
// it from the old pre-Root-Surface shape, so replay is a pass-through parse.
export function flutterArchiveProgram(text) {
  return JSON.parse(text);
}
