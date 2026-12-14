// Why a suggestion is where it is: look up the explanation of a point's origin ("rule:<id>") in rules/why.yaml.
// Tries the full id, then the part before the first dot. Returns { id, text, source, verify } or null.
export function explain(origin, table) {
  if (!table || !origin?.startsWith('rule:')) return null;
  const id = origin.slice(5);
  const e = table[id] ?? table[id.split('.')[0]];
  return e ? { id, ...e } : null;
}
