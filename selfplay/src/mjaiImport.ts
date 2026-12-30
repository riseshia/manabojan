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

/** 기보에 나온 패를 뽑힌 자리에 놓고, 나온 적 없는 자리는 남은 패로 채운다 */
function rebuildWall(kyoku: MjaiEvent[]): TileFace[] {
  const wall = new Array<TileFace | null>(136).fill(null);
  let [live, rinshan, dora] = [52, 122, 126];
  let isAfterKan = false;
  for (const event of kyoku) {
    if (event.type === "start_kyoku") {
      event.tehais.forEach((hand, player) => {
        expect(hand.length === 13, "배패가 13장이 아니다");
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
  expect(start?.type === "start_kyoku", "국이 start_kyoku로 시작하지 않는다");
  const roundWind = ["E", "S"].indexOf(start.bakaze);
  expect(roundWind >= 0, `지원하지 않는 장풍: ${start.bakaze}`);
  expect(start.oya === start.kyoku - 1, "0번 자리가 동1국의 친이 아니다");
  return {
    wall: rebuildWall(kyoku), roundWind: roundWind as RoundSetup["roundWind"], roundNumber: start.kyoku as RoundSetup["roundNumber"],
    honba: start.honba, deposits: start.kyotaku, scores: start.scores as RoundSetup["scores"],
  };
}

function isDrawOf(state: RoundState, { deltas }: Ryukyoku): boolean {
  const result = core.resultOf(state);
  if (!result || result.outcome.type === "win") return false;
  // mjai의 deltas는 앞서 낸 리치봉을 넣지 않는다.
  const paid = result.deltas.map((delta, player) => delta + (state.players[player]!.riichi.status === "accepted" ? RIICHI_STICK : 0));
  return !deltas || isDeepStrictEqual(paid, deltas);
}

/** 룰이 다른 곳의 기보를 조용히 받아들이지 않도록, 코어가 계산한 결과와 적힌 결과를 맞춰 본다 */
function checkEnding(kyoku: MjaiEvent[], state: RoundState): void {
  const result = core.resultOf(state);
  expect(result !== null, "국이 끝나지 않았다");
  const indicators = kyoku.flatMap((event) => ("dora_marker" in event ? [fromPai(event.dora_marker)] : []));
  expect(isDeepStrictEqual(core.viewFor(state, 0).doraIndicators, indicators), "도라 표시패가 다르다");
  const draw = kyoku.find((event) => event.type === "ryukyoku");
  if (draw) return expect(isDrawOf(state, draw), "유국 정산이 다르다");

  const horas = kyoku.filter((event) => event.type === "hora");
  const wins = result.outcome.type === "win" ? result.outcome.wins : [];
  expect(wins.length === horas.length && wins.length > 0, "화료 수가 다르다");
  for (const { actor, deltas, ura_markers } of horas) {
    const win = wins.find(({ winner }) => winner === actor);
    expect(win !== undefined, "화료자가 다르다");
    expect(!deltas || isDeepStrictEqual(win.payments, deltas), "화료 점수가 다르다");
    expect(!ura_markers || isDeepStrictEqual(win.uraIndicators, ura_markers.map(fromPai)), "뒷도라 표시패가 다르다");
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
      // mjai에는 삼가화라는 표시가 없다. 셋이 론할 수 있고, 모두 넘겼을 때의 유국과 맞지 않으면 삼가화다.
      if (canRon.length === 3 && !isDrawOf(passAll(), next)) {
        return new Map(canRon.map(({ player }) => [player, { type: "ron" }]));
      }
    }
    return new Map();
  }

  function respondAfter(index: number): void {
    const claims = claimsAfter(index);
    const claimed = Math.max(0, ...[...claims.values()].map(({ type }) => PRIORITY[type]!));
    // 응답할 사람이 없으면 코어는 이미 다음 사람의 쯔모까지 가 있다.
    const pending = core.pendingDecisions(state).filter(({ legal }) => legal.some(({ type }) => type === "pass"));
    expect([...claims.keys()].every((player) => pending.some((decision) => decision.player === player)), "할 수 없는 응답이 있다");
    for (const { player, legal } of pending) {
      const claim = claims.get(player);
      // 더 센 행동에 밀린 응답은 mjai에 적히지 않는다. 넘겼는지 밀렸는지 알 수 없다.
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
        expect(drawn?.tile === fromPai(event.pai), "쯔모한 사람이나 패가 진행과 다르다");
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

/** 받아들일 수 없는 기보면 이유를 담은 예외를 던진다 */
export function matchFromMjai(events: MjaiEvent[], id: string): MatchRecord {
  expect(events.at(-1)?.type === "end_game", "대국이 끝까지 적혀 있지 않다");
  const rounds = splitKyokus(events).map(replayKyoku);
  const results = rounds.map(resultOf);
  rounds.slice(1).forEach((round, i) => {
    const [first] = round.events;
    const { scores, deposits, nextHonba } = results[i]!;
    expect(first?.type === "roundStarted", "국이 시작되지 않았다");
    const { setup } = first;
    expect(
      isDeepStrictEqual([setup.scores, setup.deposits, setup.honba], [scores, deposits, nextHonba]), "앞 국의 결과와 다음 국의 시작이 이어지지 않는다",
    );
  });
  const last = results.at(-1);
  expect(last !== undefined, "국이 없다");
  const [first, ...others] = standingsOf(last.scores);
  const start = events.find((event) => event.type === "start_game");
  return {
    id, source: "mjai", players: start?.names ?? ["", "", "", ""], rounds,
    standings: [{ ...first!, score: first!.score + last.deposits * RIICHI_STICK }, ...others],
  };
}
