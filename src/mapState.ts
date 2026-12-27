/** Immutable helpers for React state maps keyed by arbitrary strings without dynamic object property writes. */
export function setMapEntry<K, V>(map: ReadonlyMap<K, V>, key: K, value: V): Map<K, V> {
  const next = new Map(map);
  next.set(key, value);
  return next;
}

export function deleteMapEntry<K, V>(map: ReadonlyMap<K, V>, key: K): ReadonlyMap<K, V> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

export function deleteMapEntries<K, V>(map: ReadonlyMap<K, V>, keys: Iterable<K>): ReadonlyMap<K, V> {
  let next: Map<K, V> | null = null;
  for (const key of keys) {
    if ((next ?? map).has(key)) {
      next ??= new Map(map);
      next.delete(key);
    }
  }
  return next ?? map;
}

export function moveMapEntry<K, V>(map: ReadonlyMap<K, V>, from: K, to: K): Map<K, V> {
  if (!map.has(from)) return map as Map<K, V>;
  const next = new Map(map);
  const value = next.get(from)!;
  next.delete(from);
  next.set(to, value);
  return next;
}
