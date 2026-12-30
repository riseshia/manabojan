import type { PlayerIndex, TileKind, YakuId } from "@contract";
import { faceOf } from "../advisor/tiles";
import type { Advice, Candidate, DangerShape, Reason, TileRef } from "../advisor/types";
import type { Lang } from "../i18n/lang";
import { candidateTitle, seatName, yakuName } from "./names";
import { type Phrase, type Rest, bookOf } from "./phrasebook";

export type PhraseContext = { advice: Advice; candidate: Candidate; lang: Lang; /** 방침이 드러나는 말을 붙이지 않는다 */ isHint?: boolean };

/** 이보다 종류가 많으면 유효패를 하나하나 적지 않는다 */
const MAX_LISTED_UKEIRE = 8;
const MAX_LISTED_LOST = 6;

const riverPlayer = (evidence: TileRef[]): PlayerIndex | null => {
  const [first] = evidence;
  return first?.at === "river" ? first.player : null;
};

const ryanmenOf = (remaining: DangerShape[]): TileKind[][] =>
  remaining.filter(({ shape }) => shape === "ryanmen").map(({ holds }) => holds);

function restOf({ remaining, combinations }: { remaining: DangerShape[]; combinations: number }): Rest {
  const isPairOnly = remaining.every(({ shape }) => shape === "shanpon" || shape === "tanki");
  return { level: remaining.length === 0 ? "none" : isPairOnly ? "pairOnly" : "some", shapes: remaining, combinations };
}

/** 이유에서 무엇을 말할지 정한다. 말하는 법은 언어별 문장 틀에 있다 */
export function phraseOf(reason: Reason, { advice, candidate, lang, isHint = false }: PhraseContext): Phrase {
  const say = bookOf(lang).reasons;
  const seat = (player: PlayerIndex) => seatName(player, advice.dealer);
  const fromDealer = (player: PlayerIndex) => (player - advice.dealer + 4) % 4;
  const titleOf = (id: string) =>
    candidateTitle(advice.candidates.find((each) => each.id === id)!, advice.candidates, lang);
  const top = titleOf(advice.ranking[0]!.candidateId);
  const yakuNames = (ids: YakuId[]) => ids.map((id) => yakuName(id, fromDealer(advice.me), advice.roundWind, lang));

  switch (reason.code) {
    case "UKEIRE":
      return say.ukeire({
        kinds: reason.kinds.length <= MAX_LISTED_UKEIRE ? reason.kinds : null, kindCount: reason.kinds.length, count: reason.count,
      });
    case "UKEIRE_LESS":
      return say.ukeireLess({ kindCount: reason.kinds, count: reason.count, diff: reason.bestCount - reason.count, top });
    case "UKEIRE_MORE":
      return say.ukeireMore({ kindCount: reason.kinds, count: reason.count, diff: reason.count - reason.bestCount, top });
    case "UKEIRE_LOST": {
      const kinds = reason.kinds.length <= MAX_LISTED_LOST ? reason.kinds : null;
      const kindCount = reason.kinds.length;
      return reason.isWait ? say.waitLost({ kinds, kindCount }) : say.ukeireLost({ kinds, kindCount, count: reason.count });
    }
    case "WORTH_COST": {
      if (reason.by === "unavoidable") return say.worthUnavoidable({ shanten: candidate.shanten });
      const against = advice.candidates.find(({ id }) => id === reason.against)!;
      const other = titleOf(against.id);
      if (reason.by === "value") return say.worthValue({ other, max: reason.max, otherMax: reason.otherMax });
      const { count, otherCount } = reason;
      if (reason.by === "growth") return say.worthGrowth({ other, count, otherCount });
      return say.worthWidth({ other, count, otherCount, backTo: candidate.shanten > against.shanten ? candidate.shanten : null });
    }
    case "SHANTEN_KEPT": return say.shantenKept(reason);
    case "SHANTEN_BACK":
      if (reason.from < 0) return say.winPassed(reason);
      return reason.from === 0 ? say.tenpaiBroken(reason) : say.shantenBack(reason);
    case "SHANTEN_ADVANCED": return say.shantenAdvanced(reason);
    case "FAR_FROM_WIN": return say.farFromWin(reason);

    case "WAIT": {
      const { shape, kinds, count } = reason;
      const isSingle = shape !== "multi" && shape !== "ryanmen" && kinds.length === 1;
      return say.wait({ shape, kinds, kindCount: isSingle ? null : kinds.length, count });
    }
    case "WAIT_LESS":
      return say.waitLess({ kinds: reason.kinds, count: reason.count, diff: reason.bestCount - reason.count, top });
    case "WAIT_VALUES":
      return say.waitValues({
        isRiichi: reason.riichi,
        values: reason.values.map(({ tile, ron, han, fu }) => ({ tile, ron, detail: han > 0 && han < 5 ? { fu, han } : null })),
      });
    case "VALUE_RANGE": return say.valueRange({ min: reason.min, max: reason.max, isRiichi: reason.riichi });
    case "VALUE_LESS": return say.valueLess({ top, max: reason.max, topMax: reason.bestMax });
    case "VALUE_MORE": return say.valueMore({ top, max: reason.max, topMax: reason.otherMax });
    case "RIICHI_RAISES_VALUE": return reason.from === 0 ? say.riichiGivesYaku({}) : say.riichiRaisesValue(reason);
    case "DAMA_RON": return say.damaRon({ yaku: yakuNames(reason.yaku) });
    case "DAMA_NO_YAKU": return reason.isAll ? say.damaNoYaku({}) : say.damaNoYakuSome(reason);
    case "DAMA_CAN_FOLD": return say.damaCanFold({});
    case "RIICHI_LOCKS": return say.riichiLocks({});
    case "FURITEN":
      switch (reason.by) {
        case "missed": return say.furitenMissed({});
        case "untilDraw": return say.furitenUntilDraw({});
        case "river": return say.furiten(reason);
      }

    case "DORA_LOST": return say.doraLost(reason);
    case "SHAPE_BROKEN": return say.shapeBroken(reason);
    case "ISOLATED": return say.isolated(reason);
    case "TILE_USEFUL": return reason.use === "yakuhai" ? say.usefulYakuhai(reason) : say.usefulConnect(reason);
    case "SAFE_TILE_LATER": return say.safeTileLater(reason);
    case "ALMOST_EQUAL": return say.almostEqual({ top });

    case "GENBUTSU": {
      const owner = riverPlayer(reason.evidence);
      return say.genbutsu({
        tile: reason.tile, seat: seat(reason.player),
        isPassed: owner !== null && owner !== reason.player,
        keptShanten: isHint ? null : keptShanten(candidate, advice),
      });
    }
    case "SUJI":
      return say.suji({ tile: reason.tile, seat: seat(reason.player), by: reason.by, blocked: reason.blocked, rest: restOf(reason) });
    case "KABE": return say.kabe({ wall: reason.wall, blocked: reason.blocked, rest: restOf(reason) });
    case "KATASUJI":
      return say.katasuji({
        seat: seat(reason.player), by: reason.by, blocked: reason.blocked, open: ryanmenOf(reason.remaining), combinations: reason.combinations,
      });
    case "MUSUJI":
      return say.musuji({
        seat: seat(reason.player), missing: reason.missing, open: ryanmenOf(reason.remaining), combinations: reason.combinations,
      });
    case "HONOR_DANGER": return say.honorDanger({ tile: reason.tile, seat: seat(reason.player), rest: restOf(reason) });
    case "OPEN_HAND_DANGER":
      return say.openHandDanger({ tile: reason.tile, seat: seat(reason.player), melds: reason.melds, cause: reason.cause });
    case "SAFETY_BY_PLAYER": {
      const labels = [...reason.labels].sort((a, b) => fromDealer(a.player) - fromDealer(b.player));
      return say.safetyByPlayer({
        tile: reason.tile,
        safe: labels.filter(({ label }) => label === "genbutsu").map(({ player }) => [seat(player)]),
        risky: labels.flatMap(({ player, label, melds }) => (label === "genbutsu" ? [] : [{ seat: seat(player), label, melds }])),
      });
    }
    case "SAFE_TURNS":
      return reason.copies >= reason.turns
        ? say.safeTurnsOwn(reason)
        : say.safeTurnsMixed({ isAllGenbutsu: candidate.danger.every(({ label }) => label === "genbutsu"), turns: reason.turns });

    case "WIN_ENDS_FIRST": return say.winEndsFirst(reason);
    case "WIN_PLACE":
      return say.winPlace({
        ...reason,
        seats: [...reason.from].sort((a, b) => fromDealer(a) - fromDealer(b)).map((player) => [seat(player)]),
        gapToFirst: Math.max(0, reason.gapToFirst),
      });
    case "DEAL_IN_PLACE": return say.dealInPlace({ seat: seat(reason.player), score: reason.score, place: reason.place });
    case "REVERSAL_EASIER": return say.reversalEasier(reason);

    case "YAKU_CONFIRMED": return say.yakuConfirmed({ yaku: yakuNames(reason.yaku) });
    case "YAKU_KEPT": return say.yakuKept({ yaku: yakuNames(reason.yaku), tile: reason.tile, type: reason.type });
    // 손을 바꾸면 역이 붙을 수도 있으므로, 살펴본 범위를 넘어 화료할 수 없다고 단정하지 않는다.
    case "CALL_NO_YAKU": return candidate.shanten === 0 ? say.callNoYaku(candidate) : say.callNoYakuYet(candidate);
    case "DRAW_TENPAI": return say.drawTenpai({});
    case "CALL_YAKU_UNSURE": return reason.isTsumoOnly ? say.callYakuTsumoOnly({}) : say.callYakuUnsure({});
    case "CALL_COMPARED": return say.callCompared({ ...reason, yaku: yakuNames(reason.gained), state: reason.yaku });
    case "CALLED_TILE_LEFT": {
      const tile = faceOf(reason.kind);
      return reason.count === 0 ? say.calledTileGone({ tile }) : say.calledTileLeft({ tile, count: reason.count });
    }
    case "WIN_NOW": return say.winNow(reason);
  }
}

/** 현물을 버리고도 가장 앞선 샹텐을 지키는가. 접는 중이면 말하지 않는다 */
function keptShanten({ shanten, plan }: Candidate, { candidates }: Advice): number | null {
  if (plan === "fold") return null;
  const best = Math.min(...candidates.map((candidate) => candidate.shanten));
  return shanten === best && shanten <= 2 ? shanten : null;
}
