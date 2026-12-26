/**
 * Reads a discriminator-keyed table without walking the prototype chain.
 *
 * `ResourceNode.type` is a plain string at runtime: a stored graph is cast, never
 * validated. A node typed `constructor` reads a function out of any plain object indexed
 * with it, which `?? fallback` does not catch, and `__proto__` reads an object, so
 * rejecting functions is not enough. A bad label can break a whole Mermaid diagram or make
 * `renderMermaid` throw (#1125).
 *
 * `node.engine` and an API's `ProtocolType` are unvalidated too. Route every new
 * discriminator-keyed table through here.
 */
export function lookupByType<K extends string, T>(
  table: Partial<Record<K, T>>,
  key: K,
): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/**
 * The same guard for maps keyed by node id: the `positions`/`labels`/`stickies`/`strokes`
 * overrides. A CloudFormation logical id is used as-is, so a resource called `constructor`
 * would read the `Object` function back as its position.
 */
export function ownEntry<T>(
  map: Readonly<Record<string, T>> | undefined,
  id: string,
): T | undefined {
  return map && lookupByType<string, T>(map, id);
}
