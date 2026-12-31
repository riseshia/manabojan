import { CALL_CASES } from "./calls.ts";
import { DRAW_CASES } from "./draws.ts";
import { FURITEN_CASES } from "./furiten.ts";
import { RESPONSE_CASES } from "./responses.ts";
import { RIICHI_CASES } from "./riichi.ts";
import type { RuleCase } from "./ruleCase.ts";
import { SCORING_CASES } from "./scoring.ts";

export const RULE_CASES: readonly RuleCase[] = [
  ...RESPONSE_CASES, ...FURITEN_CASES, ...RIICHI_CASES, ...CALL_CASES, ...DRAW_CASES, ...SCORING_CASES,
];
