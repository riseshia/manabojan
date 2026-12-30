import type { CoreEvent, RoundState } from "../../bakeoff/claude/index.ts";
import { kindOf, removeTiles } from "../../bakeoff/claude/tiles.ts";
import type { RoundSetup } from "../../bakeoff/contract/types.ts";
import { stateAfter } from "./decisions.ts";
import { type MjaiEvent, toPai } from "./mjaiFormat.ts";
import type { MatchRecord, RoundRecord } from "./record.ts";

function startKyoku({ roundWind, roundNumber, honba, deposits, scores }: RoundSetup, { dealer, players, setup }: RoundState): MjaiEvent {
  return {
    type: "start_kyoku", bakaze: toPai(`${roundWind + 1}z`), dora_marker: toPai(setup.wall[126]!), kyoku: roundNumber,
    honba, kyotaku: deposits, oya: dealer, scores, tehais: players.map(({ concealed }) => concealed.map(toPai)),
  };
}

function endKyoku({ result }: Extract<CoreEvent, { type: "roundEnded" }>, before: RoundState): MjaiEvent[] {
  const { outcome, scores } = result;
  if (outcome.type !== "win") {
    return [{ type: "ryukyoku", deltas: scores.map((score, player) => score - before.scores[player]!) }, { type: "end_kyoku" }];
  }
  const horas = outcome.wins.map(({ winner, from, payments, uraIndicators }): MjaiEvent => ({
    type: "hora", actor: winner, target: from ?? winner, deltas: payments, ura_markers: uraIndicators.map(toPai),
  }));
  return [...horas, { type: "end_kyoku" }];
}

function convert(event: CoreEvent, before: RoundState | null, after: RoundState): MjaiEvent[] {
  switch (event.type) {
    case "roundStarted":
      return [startKyoku(event.setup, after)];
    case "drawn":
      return [{ type: "tsumo", actor: event.player, pai: toPai(event.tile) }];
    case "doraRevealed":
      return [{ type: "dora", dora_marker: toPai(event.indicator) }];
    case "discarded": {
      const { player, tile, tsumogiri, riichi } = event;
      const dahai: MjaiEvent = { type: "dahai", actor: player, pai: toPai(tile), tsumogiri };
      return riichi ? [{ type: "reach", actor: player }, dahai] : [dahai];
    }
    case "riichiAccepted":
      return [{ type: "reach_accepted", actor: event.player }];
    case "called": {
      const { type, tiles, calledTile, from } = event.meld;
      return [{
        type: type === "minkan" ? "daiminkan" : (type as "pon" | "chi"),
        actor: event.player, target: from!, pai: toPai(calledTile!), consumed: removeTiles(tiles, [calledTile!]).map(toPai),
      }];
    }
    case "ankanDeclared":
      return [{ type: "ankan", actor: event.player, consumed: after.players[event.player].melds.at(-1)!.tiles.map(toPai) }];
    case "kakanDeclared": {
      const { player, tile } = event;
      const pon = before!.players[player].melds.find(({ type, tiles }) => type === "pon" && kindOf(tiles[0]!) === kindOf(tile))!;
      return [{ type: "kakan", actor: player, pai: toPai(tile), consumed: pon.tiles.map(toPai) }];
    }
    case "roundEnded":
      return endKyoku(event, before!);
    case "responded":
    case "tilePassed":
    case "winDeclared":
    case "kyuushuDeclared":
      return [];
  }
}

function roundToMjai({ events }: RoundRecord): MjaiEvent[] {
  let state: RoundState | null = null;
  return events.flatMap((event) => {
    const before = state;
    state = stateAfter(before, event);
    return convert(event, before, state);
  });
}

export function matchToMjai({ players, rounds }: MatchRecord): MjaiEvent[] {
  return [{ type: "start_game", names: players }, ...rounds.flatMap(roundToMjai), { type: "end_game" }];
}
