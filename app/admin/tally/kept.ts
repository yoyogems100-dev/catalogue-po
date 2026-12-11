'use client';

import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';

// A tab's search box, filters and "show more" count, kept for this browser
// tab. Opening a customer or an item swaps the list out, so plain useState
// came back empty on Back; this brings the list back as it was left.
const kept = new Map<string, unknown>();
const PREFIX = 'tally-kept:';

function read<T>(key: string, initial: T): T {
  if (kept.has(key)) return kept.get(key) as T;
  try {
    const raw = typeof window === 'undefined' ? null : window.sessionStorage.getItem(PREFIX + key);
    if (raw !== null) return JSON.parse(raw) as T;
  } catch { /* storage blocked or bad JSON: start fresh */ }
  return initial;
}

export function useKept<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => read(key, initial));
  const set = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    setValue((prev) => {
      const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      kept.set(key, v);
      try { window.sessionStorage.setItem(PREFIX + key, JSON.stringify(v)); } catch { /* ignore */ }
      return v;
    });
  }, [key]);
  return [value, set];
}
