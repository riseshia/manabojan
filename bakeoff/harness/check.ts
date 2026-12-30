import type { AnyCore } from "./round.ts";

export type Failure = { kind: string; message: string; reproduction: unknown };
export type Report = {
  checked: number;
  failures: Failure[];
  /** 検査対象が十分に出たかを見るための数。シャードごとに足す。 */
  coverage: Record<string, number>;
};
export type Shard = { seed: number; count: number };
export type CheckId = "completion" | "replay" | "purity" | "responseOrder" | "hiddenInfo" | "calculation" | "ruleCases" | "pairwise";

export type Check = {
  id: CheckId;
  /** 契約7章の番号 */
  contractItems: string;
  title: string;
  total: { full: number; quick: number };
  shardSize: { full: number; quick: number };
  /** これより少なければ検査が空なので不合格。 */
  minimumCoverage: Record<string, { full: number; quick: number }>;
  run(cores: readonly AnyCore[], shard: Shard): Report;
};

const FAILURES_PER_SHARD = 60;

export class Recorder {
  readonly report: Report = { checked: 0, failures: [], coverage: {} };
  #failureCount = 0;
  fail(kind: string, message: string, reproduction: unknown): void {
    this.#failureCount++;
    this.cover("失敗", 1);
    const isRepeated = this.report.failures.filter((failure) => failure.kind === kind).length >= 1;
    if (!isRepeated && this.report.failures.length < FAILURES_PER_SHARD) {
      this.report.failures.push({ kind, message: message.slice(0, 1500), reproduction });
    }
  }
  cover(name: string, amount = 1): void {
    this.report.coverage[name] = (this.report.coverage[name] ?? 0) + amount;
  }
  get failureCount(): number {
    return this.#failureCount;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.message}\n${error.stack?.split("\n").slice(1, 5).join("\n")}` : String(error);
}

/** 同じ原因の失敗を一行にまとめるための名前。数字と牌の名前は毎回違うので消す。 */
export function errorKind(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `例外: ${message.split("\n")[0]!.replace(/\d+[mpsz]?/g, "#").slice(0, 100)}`;
}
