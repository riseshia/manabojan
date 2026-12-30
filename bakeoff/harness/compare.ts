import type { Action, PendingDecision } from "../contract/types.ts";

/** オブジェクトのキー順に左右されないJSON */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) => {
    if (typeof nested !== "object" || nested === null || Array.isArray(nested)) return nested;
    return Object.fromEntries(Object.entries(nested).sort(([a], [b]) => (a < b ? -1 : 1)));
  }) ?? "undefined";
}

export function sortActions(actions: readonly Action[]): Action[] {
  return [...actions].sort((a, b) => (canonical(a) < canonical(b) ? -1 : 1));
}

export function sortPending(pending: readonly PendingDecision[]): PendingDecision[] {
  return [...pending]
    .sort((a, b) => a.player - b.player)
    .map(({ player, legal }) => ({ player, legal: sortActions(legal) }));
}

export function isSame(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

/** 最初に食い違う位置。人が原因を探すときと、同じ原因の失敗をまとめるときに使う。 */
export function firstDifference(a: unknown, b: unknown, path = "$"): { path: string; left: unknown; right: unknown } | null {
  if (isSame(a, b)) return null;
  const isContainer = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
  if (isContainer(a) && isContainer(b) && Array.isArray(a) === Array.isArray(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const nested = firstDifference(a[key], b[key], `${path}.${key}`);
      if (nested) return nested;
    }
  }
  return { path, left: a, right: b };
}

/** 配列の長さが違えばその配列で止める。要素を対にしても原因と無関係な差が増えるだけ。 */
export function allDifferences(a: unknown, b: unknown, path = "$"): { path: string; left: unknown; right: unknown }[] {
  if (isSame(a, b)) return [];
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return [{ path, left: a, right: b }];
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return [{ path, left: a, right: b }];
  const [left, right] = [a, b] as Record<string, unknown>[];
  return [...new Set([...Object.keys(left!), ...Object.keys(right!)])]
    .flatMap((key) => allDifferences(left![key], right![key], `${path}.${key}`));
}

export function describeDifference(a: unknown, b: unknown): string {
  const difference = firstDifference(a, b);
  if (!difference) return "差なし";
  const show = (value: unknown) => (canonical(value)).slice(0, 300);
  return `${difference.path}: ${show(difference.left)} ≠ ${show(difference.right)}`;
}

export function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  // 要素のあるTypedArrayはfreezeが例外を投げる。変更の有無は呼び出し前後の比較で捉える。
  if (ArrayBuffer.isView(value)) return value;
  Object.freeze(value);
  for (const nested of Object.values(value)) deepFreeze(nested);
  if (value instanceof Map) for (const [key, nested] of value) { deepFreeze(key); deepFreeze(nested); }
  if (value instanceof Set) for (const nested of value) deepFreeze(nested);
  return value;
}
