import type { PlayerView, YakuId } from "@contract";
import { type Explanation, explain, plainText } from "../../explain/index";
import { type Advice, type Candidate, type ReasonCode, advise } from "../index";
import { roundViews } from "../testing/rounds";

/** 서로 어긋나거나 규칙에 어긋나는 말. 국면마다 어긋난 후보의 수를 센다 */
export type ConsistencyRecord = { at: string; seen: number; found: Record<string, number> };

const YAKUMAN: readonly YakuId[] = [
  "tenhou", "chiihou", "daisangen", "suuankou", "suuankouTanki", "tsuuiisou", "ryuuiisou", "chinroutou", "kokushi", "kokushi13",
  "daisuushi", "shousuushi", "suukantsu", "chuuren", "chuuren9",
];
const YAKUHAI: Partial<Record<YakuId, string>> = { yakuhaiHaku: "5z", yakuhaiHatsu: "6z", yakuhaiChun: "7z" };
const SHOWN_WIN = 0.025;
const DECLARABLE_WALL = 4;

/** 앞으로 내가 뽑을 때마다의 남은 패산 */
function wallsAtDraws({ wallCount, respondingTo, me }: PlayerView, isPass: boolean): number[] {
  const first = isPass && respondingTo ? (me - respondingTo.from + 4) % 4 : 4;
  const walls: number[] = [];
  for (let wall = wallCount - first; wall >= 0; wall -= 4) walls.push(wall);
  return walls;
}

function flawsOf(view: PlayerView, advice: Advice, { goal, cards }: Explanation, candidate: Candidate): string[] {
  const { steps, reasons, hintReasons, forecast, shanten, outcomes, plan } = candidate;
  if (plan === "win") return [];
  const flaws: string[] = [];
  const all = [...reasons, ...hintReasons];
  const has = (...codes: ReasonCode[]) => all.some(({ code }) => codes.includes(code));
  const card = cards[candidate.id]!;
  const text = [...card.merits, ...card.demerits, ...card.safety].map(({ inlines }) => plainText(inlines)).join("/");
  const isPass = steps[0].type === "pass";
  const walls = wallsAtDraws(view, isPass);

  const isLocked = view.players[view.me].riichi.status !== "none";
  const canRon = view.legalActions.some(({ type }) => type === "ron");
  if (isPass && isLocked && canRon && !candidate.isFuriten) flaws.push("리치 중 론을 넘겼는데 후리텐이 아니다");
  if (candidate.isFuriten && (outcomes.some(({ event }) => event === "ron") || has("WAIT_VALUES", "DAMA_RON", "RIICHI_RAISES_VALUE"))) {
    flaws.push("후리텐인데 론 이야기");
  }
  if (/、アガれない/.test(text) && forecast.win >= SHOWN_WIN) flaws.push("화료할 수 없다면서 화료율이 있다");
  if (advice.goal.kind === "final" && /届きにくい/.test(plainText(goal.inlines))) {
    const { target } = advice.goal;
    if (outcomes.some(({ event, endsGame, place }) => event !== "dealIn" && endsGame && place <= target)) flaws.push("닿는 목표를 닿기 어렵다고 한다");
  }
  if (forecast.yaku.some(({ id, chance }) => YAKUMAN.includes(id) && chance > 0.5)) {
    if (card.forecast.some(({ id }) => id === "han")) flaws.push("역만인데 판수");
    if (has("DORA_LOST")) flaws.push("역만인데 도라로 판이 준다");
  }
  // 텐파이까지 필요한 쯔모를 뽑은 순간에 패산이 넉넉해야 리치할 수 있다.
  const wallAtTenpai = walls[Math.max(1, shanten) - 1];
  const isDeclaring = steps.some((action) => action.type === "discard" && action.riichi);
  if (!isDeclaring && !isLocked && (wallAtTenpai === undefined || wallAtTenpai < DECLARABLE_WALL)) {
    if (/リーチでき|リーチしてロン/.test(text.replaceAll("リーチできない", "")) || all.some((reason) => reason.code === "VALUE_RANGE" && reason.riichi)) {
      flaws.push("리치할 패산이 없는데 리치 이야기");
    }
  }
  if (has("DRAW_TENPAI") && shanten > walls.length) flaws.push("텐파이할 수 없는데 텐파이료");
  const fixed = view.hand.melds.flatMap(({ tiles }) => tiles[0]!);
  if (all.some((reason) => reason.code === "YAKU_CONFIRMED" && reason.yaku.some((id) => fixed.includes(YAKUHAI[id] ?? "")))) {
    flaws.push("이미 있는 역이 확정된다고 한다");
  }
  return flaws;
}

/** 한 국에서 다섯 번에 한 번과, 론할 수 있는 때와 종반을 전부 본다 */
export function measureConsistency(seed: number): ConsistencyRecord[] {
  return roundViews(seed).flatMap((view, index): ConsistencyRecord[] => {
    const canWin = view.legalActions.some(({ type }) => type === "ron" || type === "tsumo");
    if (index % 5 !== seed % 5 && !canWin && view.wallCount > 8) return [];
    const advice = advise(view);
    if (!advice) return [];
    const explanation = explain(advice);
    const found: Record<string, number> = {};
    for (const flaw of advice.candidates.flatMap((candidate) => flawsOf(view, advice, explanation, candidate))) {
      found[flaw] = (found[flaw] ?? 0) + 1;
    }
    return [{ at: `${seed}/${index}`, seen: advice.candidates.length, found }];
  });
}
