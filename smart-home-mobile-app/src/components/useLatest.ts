import { useEffect, useState } from 'react';

/**
 * A getter for the newest value, for gesture callbacks that are created once (PanResponder).
 * The value is kept in a closure and refreshed after every render.
 */
export function useLatest<T>(value: T): () => T {
  const [store] = useState(() => {
    let current = value;
    return {
      get: () => current,
      set: (next: T) => {
        current = next;
      },
    };
  });
  useEffect(() => {
    store.set(value);
  });
  return store.get;
}

/** A value that gesture callbacks can read and write without re-rendering. */
export function useMutableBox<T>(initial: T): { get: () => T; set: (next: T) => void } {
  const [box] = useState(() => {
    let current = initial;
    return {
      get: () => current,
      set: (next: T) => {
        current = next;
      },
    };
  });
  return box;
}
