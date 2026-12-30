import type { CoreApi } from "../contract/types.ts";
import { simpleCpu } from "./cpu.ts";
import { type CoreEvent, replay } from "./events.ts";
import { applyAction, createRound, pendingDecisions, resultOf } from "./round.ts";
import { shanten, ukeire } from "./shanten.ts";
import { waits } from "./shape.ts";
import { type RoundState, auditTiles } from "./state.ts";
import { viewFor } from "./view.ts";
import { evaluateWin, waitValues } from "./win.ts";

export type { CoreEvent, RoundState };

export const core: CoreApi<RoundState, CoreEvent> = {
  createRound,
  pendingDecisions,
  applyAction,
  replay,
  resultOf,
  viewFor,
  auditTiles,
  shanten,
  ukeire,
  waits,
  evaluateWin,
  waitValues,
  simpleCpu,
};
