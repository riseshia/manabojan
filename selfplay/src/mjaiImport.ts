import { isDeepStrictEqual } from "node:util";
import { standingsOf } from "../../app/src/match/match.ts";
import { type CoreEvent, type RoundState, core } from "../../bakeoff/claude/index.ts";
import { FULL_SET, kindOf, removeTiles } from "../../bakeoff/claude/tiles.ts";
import type { Action, PlayerIndex, RoundSetup, TileFace } from "../../bakeoff/contract/types.ts";
import { resultOf } from "./decisions.ts";
import { type MjaiEvent, fromPai } from "./mjaiFormat.ts";
import type { MatchRecord, RoundRecord } from "./record.ts";

type Ryukyoku = Extract<MjaiEvent, { type: "ryukyoku" }>;
type Pair = [TileFace, TileFace];

const RIICHI_STICK = 1000;
const PRIORITY: Partial<Record<Action["type"], number>> = { ron: 3, pon: 2, minkan: 2, chi: 1, pass: 0 };

function expect(isValid: boolean, message: string): asserts isValid {
  if (!isValid) throw new Error(message);
}

/** 牌譜に出た牌を引かれた位置に置き、出なかった位置は残り牌で埋める */
function rebuildWall(kyoku: MjaiEvent[]): TileFace[] {
  const wall = new Array<TileFace | null>(136).fill(null);
  let [live, rinshan, dora] = [52, 122, 126];
  let isAfterKan = false;
  for (const event of kyoku) {
    if (event.type === "start_kyoku") {
      event.tehais.forEach((hand, player) => {
        expect(hand.length === 13, "配牌が13枚でない");
        hand.forEach((pai, i) => { wall[((player - event.oya + 4) % 4) * 13 + i] = fromPai(pai); });
      });
      wall[dora++] = fromPai(event.dora_marker);
    } else if (event.type === "dora") {
      wall[dora++] = fromPai(event.dora_marker);
    } else if (event.type === "tsumo") {
      wall[isAfterKan ? rinshan++ : live++] = fromPai(event.pai);
      isAfterKan = false;
    } else if (event.type === "ankan" || event.type === "kakan" || event.type === "daiminkan") {
      isAfterKan = true;
    } else if (event.type === "hora") {
      event.ura_markers?.forEach((pai, i) => { wall[131 + i] = fromPai(pai); });
    }
  }
  const rest = removeTiles(FULL_SET, wall.filter((tile) => tile !== null));
  return wall.map((tile) => tile ?? rest.pop()!);
}

function setupOf(kyoku: MjaiEvent[]): RoundSetup {
  const [start] = kyoku;
  expect(start?.type === "start_kyoku", "局がstart_kyokuで始まらない");
  const roundWind = ["E", "S"].indexOf(start.bakaze);
  expect(roundWind >= 0, `未対応の場風: ${start.bakaze}`);
  expect(start.oya === start.kyoku - 1, "0番の席が東1局の親でない");
  return {
    wall: rebuildWall(kyoku), roundWind: roundWind as RoundSetup["roundWind"], roundNumber: start.kyoku as RoundSetup["roundNumber"],
    honba: start.honba, deposits: start.kyotaku, scores: start.scores as RoundSetup["scores"],
  };
}

function isDrawOf(state: RoundState, { deltas }: Ryukyoku): boolean {
  const result = core.resultOf(state);
  if (!result || result.outcome.type === "win") return false;
  // mjaiのdeltasは先に出したリーチ棒を含まない。
  const paid = result.deltas.map((delta, player) => delta + (state.players[player]!.riichi.status === "accepted" ? RIICHI_STICK : 0));
  return !deltas || isDeepStrictEqual(paid, deltas);
}

/** ルールの違う所の牌譜を黙って受け入れないよう、コアが計算した結果と記録された結果を照合する */
function checkEnding(kyoku: MjaiEvent[], state: RoundState): void {
  const result = core.resultOf(state);
  expect(result !== null, "局が終わっていない");
  const indicators = kyoku.flatMap((event) => ("dora_marker" in event ? [fromPai(event.dora_marker)] : []));
  expect(isDeepStrictEqual(core.viewFor(state, 0).doraIndicators, indicators), "ドラ表示牌が違う");
  const draw = kyoku.find((event) => event.type === "ryukyoku");
  if (draw) return expect(isDrawOf(state, draw), "流局精算が違う");

  const horas = kyoku.filter((event) => event.type === "hora");
  const wins = result.outcome.type === "win" ? result.outcome.wins : [];
  expect(wins.length === horas.length && wins.length > 0, "和了数が違う");
  for (const { actor, deltas, ura_markers } of horas) {
    const win = wins.find(({ winner }) => winner === actor);
    expect(win !== undefined, "和了者が違う");
    expect(!deltas || isDeepStrictEqual(win.payments, deltas), "和了点が違う");
    expect(!ura_markers || isDeepStrictEqual(win.uraIndicators, ura_markers.map(fromPai)), "裏ドラ表示牌が違う");
  }
}

function replayKyoku(kyoku: MjaiEvent[]): RoundRecord {
  const { state: initial, events } = core.createRound(setupOf(kyoku));
  const unobserved: number[] = [];
  let state: RoundState = initial;

  function act(player: PlayerIndex, action: Action): void {
    const next = core.applyAction(state, player, action);
    state = next.state;
    events.push(...next.events);
  }

  function passAll(): RoundState {
    return core.pendingDecisions(state).reduce((each, { player }) => core.applyAction(each, player, { type: "pass" }).state, state);
  }

  function claimsAfter(index: number): Map<PlayerIndex, Action> {
    const rest = kyoku.slice(index + 1).filter(({ type }) => type !== "reach_accepted" && type !== "dora");
    const [next] = rest;
    if (next?.type === "hora") {
      const horas = rest.filter((event) => event.type === "hora");
      return new Map(horas.map(({ actor }) => [actor, { type: "ron" }]));
    }
    if (next?.type === "pon" || next?.type === "chi") {
      return new Map([[next.actor, { type: next.type, use: next.consumed.map(fromPai) as Pair }]]);
    }
    if (next?.type === "daiminkan") return new Map([[next.actor, { type: "minkan" }]]);
    if (next?.type === "ryukyoku") {
      const canRon = core.pendingDecisions(state).filter(({ legal }) => legal.some(({ type }) => type === "ron"));
      // mjaiには三家和の表示がない。三人がロンでき、全員見送った流局と合わなければ三家和。
      if (canRon.length === 3 && !isDrawOf(passAll(), next)) {
        return new Map(canRon.map(({ player }) => [player, { type: "ron" }]));
      }
    }
    return new Map();
  }

  function respondAfter(index: number): void {
    const claims = claimsAfter(index);
    const claimed = Math.max(0, ...[...claims.values()].map(({ type }) => PRIORITY[type]!));
    // 応答する人がいなければ、コアはすでに次の人のツモまで進んでいる。
    const pending = core.pendingDecisions(state).filter(({ legal }) => legal.some(({ type }) => type === "pass"));
    expect([...claims.keys()].every((player) => pending.some((decision) => decision.player === player)), "できない応答がある");
    for (const { player, legal } of pending) {
      const claim = claims.get(player);
      // より強い行動に負けた応答はmjaiに書かれない。見送ったのか負けたのかは分からない。
      const isKnownPass = legal.every(({ type }) => type === "pass" || PRIORITY[type]! > claimed);
      if (!claim && !isKnownPass) unobserved.push(events.length);
      act(player, claim ?? { type: "pass" });
    }
  }

  let isDeclaringRiichi = false;
  for (const [index, event] of kyoku.entries()) {
    switch (event.type) {
      case "tsumo": {
        const drawn = core.viewFor(state, event.actor).drawn;
        expect(drawn?.tile === fromPai(event.pai), "ツモした人か牌が進行と違う");
        break;
      }
      case "reach":
        isDeclaringRiichi = true;
        break;
      case "dahai":
        act(event.actor, { type: "discard", tile: fromPai(event.pai), tsumogiri: event.tsumogiri, riichi: isDeclaringRiichi });
        isDeclaringRiichi = false;
        respondAfter(index);
        break;
      case "kakan":
        act(event.actor, { type: "kakan", tile: fromPai(event.pai) });
        respondAfter(index);
        break;
      case "ankan":
        act(event.actor, { type: "ankan", kind: kindOf(fromPai(event.consumed[0]!)) });
        break;
      case "hora":
        if (event.actor === event.target) act(event.actor, { type: "tsumo" });
        break;
      case "ryukyoku":
        if (!core.resultOf(state)) act(core.pendingDecisions(state)[0]!.player, { type: "kyuushu" });
        break;
    }
  }

  checkEnding(kyoku, state);
  return { events, unobserved };
}

function splitKyokus(events: MjaiEvent[]): MjaiEvent[][] {
  const starts = events.flatMap(({ type }, index) => (type === "start_kyoku" ? [index] : []));
  return starts.map((start, i) => events.slice(start, starts[i + 1]));
}

/** 受け入れられない牌譜なら理由を持つ例外を投げる */
export function matchFromMjai(events: MjaiEvent[], id: string): MatchRecord {
  expect(events.at(-1)?.type === "end_game", "対局が最後まで記録されていない");
  const rounds = splitKyokus(events).map(replayKyoku);
  const results = rounds.map(resultOf);
  rounds.slice(1).forEach((round, i) => {
    const [first] = round.events;
    const { scores, deposits, nextHonba } = results[i]!;
    expect(first?.type === "roundStarted", "局が開始されていない");
    const { setup } = first;
    expect(
      isDeepStrictEqual([setup.scores, setup.deposits, setup.honba], [scores, deposits, nextHonba]), "前局の結果と次局の開始がつながらない",
    );
  });
  const last = results.at(-1);
  expect(last !== undefined, "局がない");
  const [first, ...others] = standingsOf(last.scores);
  const start = events.find((event) => event.type === "start_game");
  return {
    id, source: "mjai", players: start?.names ?? ["", "", "", ""], rounds,
    standings: [{ ...first!, score: first!.score + last.deposits * RIICHI_STICK }, ...others],
  };
}
