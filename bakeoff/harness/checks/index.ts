import type { Check, CheckId } from "../check.ts";
import { calculation } from "./calculation.ts";
import { completion } from "./completion.ts";
import { hiddenInfo } from "./hiddenInfo.ts";
import { pairwise } from "./pairwise.ts";
import { purity } from "./purity.ts";
import { replay } from "./replay.ts";
import { responseOrder } from "./responseOrder.ts";
import { ruleCases } from "./ruleCases.ts";

export const CHECKS: Record<CheckId, Check> = {
  completion, replay, purity, responseOrder, hiddenInfo, calculation, ruleCases, pairwise,
};
