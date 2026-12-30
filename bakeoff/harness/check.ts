import type { AnyCore } from "./round.ts";

export type Failure = { kind: string; message: string; reproduction: unknown };
export type Report = {
  checked: number;
  failures: Failure[];
  /** 검사 대상이 충분히 나왔는지 보려고 세는 값. 조각별로 더한다. */
  coverage: Record<string, number>;
};
export type Shard = { seed: number; count: number };
export type CheckId = "completion" | "replay" | "purity" | "responseOrder" | "hiddenInfo" | "calculation" | "ruleCases" | "pairwise";

export type Check = {
  id: CheckId;
  /** 계약 7장의 번호 */
  contractItems: string;
  title: string;
  total: { full: number; quick: number };
  shardSize: { full: number; quick: number };
  /** 이보다 적게 나오면 검사가 비어 있는 것이므로 불합격이다. */
  minimumCoverage: Record<string, { full: number; quick: number }>;
  run(cores: readonly AnyCore[], shard: Shard): Report;
};

const FAILURES_PER_SHARD = 60;

export class Recorder {
  readonly report: Report = { checked: 0, failures: [], coverage: {} };
  #failureCount = 0;
  fail(kind: string, message: string, reproduction: unknown): void {
    this.#failureCount++;
    this.cover("실패", 1);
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

/** 같은 원인의 실패를 한 줄로 묶기 위한 이름. 숫자와 패 이름은 매번 달라서 지운다. */
export function errorKind(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `예외: ${message.split("\n")[0]!.replace(/\d+[mpsz]?/g, "#").slice(0, 100)}`;
}
