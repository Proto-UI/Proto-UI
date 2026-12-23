export function readHandle(read) {
  try {
    return { value: read() };
  } catch (error) {
    return { name: error.name, code: error.code };
  }
}
