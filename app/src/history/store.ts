import { readSaved, writeSaved } from "../ui/storage";
import type { SavedMatch } from "./record";

const STORAGE_KEY = "majang.history";
const MAX_MATCHES = 10;

/** 新しい順。中身が読めるかは、開くときにrestoreMatchが一件ずつ確かめる */
export function loadMatches(): SavedMatch[] {
  try {
    const saved: unknown = JSON.parse(readSaved(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((match) => typeof match?.startedAt === "number") : [];
  } catch {
    return [];
  }
}

/** 同じ対局の記録は置き換える。局が終わるたびに呼べば、途中でやめても終わった局までが残る */
export function saveMatch(match: SavedMatch): void {
  const others = loadMatches().filter(({ startedAt }) => startedAt !== match.startedAt);
  const matches = [match, ...others].sort((a, b) => b.startedAt - a.startedAt).slice(0, MAX_MATCHES);
  writeSaved(STORAGE_KEY, JSON.stringify(matches));
}
