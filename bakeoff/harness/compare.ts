import type { Action, PendingDecision } from "../contract/types.ts";

/** 객체 키 순서에 좌우되지 않는 JSON */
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

/** 처음으로 달라지는 위치. 사람이 원인을 찾을 때와 같은 원인의 실패를 묶을 때 쓴다. */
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

/** 배열의 길이가 다르면 그 배열에서 멈춘다. 원소를 짝지어 봐야 원인과 무관한 차이만 늘어난다. */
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
  if (!difference) return "차이 없음";
  const show = (value: unknown) => (canonical(value)).slice(0, 300);
  return `${difference.path}: ${show(difference.left)} ≠ ${show(difference.right)}`;
}

export function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  // 원소가 있는 TypedArray는 freeze가 예외를 던진다. 변경 여부는 호출 전후 비교로 잡는다.
  if (ArrayBuffer.isView(value)) return value;
  Object.freeze(value);
  for (const nested of Object.values(value)) deepFreeze(nested);
  if (value instanceof Map) for (const [key, nested] of value) { deepFreeze(key); deepFreeze(nested); }
  if (value instanceof Set) for (const nested of value) deepFreeze(nested);
  return value;
}
