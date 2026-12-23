export function allSequences(alphabet, maxLength) {
  const traces = [];
  const visit = (prefix) => {
    traces.push(prefix);
    if (prefix.length === maxLength) return;
    for (const op of alphabet) visit([...prefix, op]);
  };
  visit([]);
  return traces;
}
