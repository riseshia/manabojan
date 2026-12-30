import type { TileFace, TileKind } from "@contract";
import { DANGER_GAP, FAR_SHANTEN } from "../advisor/constants";
import type { Point, PointsGap } from "../advisor/types";
import type { GuideBook, Subject, Told } from "./guide";
import { join, kindList, koLine as line, num, term, tile, tiles } from "./inline";
import { faceOf } from "../advisor/tiles";
import { shantenName } from "./names";
import type { Inline } from "./types";

type Safety = Extract<Point, { code: "SAFETY" }>;
/** 両面に当たらない理由。用語で済ませず、何が捨てられたか、何が見え切ったかを言う */
const blockReason = ({ block, basis }: Safety, who: Inline[]): Inline[] => {
  const by = kindList(block?.by ?? [], "ko");
  if (basis === "kabe") return line`${by}[이] 네 장 다 보여서 `;
  return block?.isOwn ? line`${who}[이] ${by}[을] 버려서 ` : line`${by}[이] ${who}의 리치 뒤에 통과돼서 `;
};
const isHalfSafe = ({ riskyLabel }: Safety) => riskyLabel === "suji" || riskyLabel === "kabe";
const mayHit = (point: Safety, who: Inline[]): Inline[] => !point.isRiichi ? line`${who}에게 쏘일 위험이 더 커요.`
  : isHalfSafe(point) ? line`${who}[이] 양면이 아닌 모양으로 기다리면 쏘일 수 있어요.` : line`${who}에게 쏘일 수 있어요.`;
/** 「45통」「34통이나 67통」 */
const holdList = ({ block }: Safety): Inline[] => join((block?.holds ?? []).map((holds) => [tiles(holds.map(faceOf))]), " 또는 ");
const told = (link: Inline[], end: Inline[]): Told => ({ link, end });
const about = (points: number) => num(Math.max(500, Math.round(points / 500) * 500), "点");
/** 差が小さいときは100点単位まで出す。500点に丸めると、差そのものが消える */
const average = (value: number, { points }: PointsGap) => { const step = points >= 1000 ? 500 : 100; return num(Math.round(value / step) * step, "点"); };
const percent = (chance: number) => `${Math.max(1, Math.round(chance * 100))}%`;
const shanten = (count: number) => shantenName(count, "ko");
const TENPAI = term("tenpai");
const UKEIRE = term("ukeire");
const DATEN = term("daten");
const YAKU = term("yaku");
const SAFE_TILE = term("anzenpai");
const widthOf = (count: number): Inline[] => (count === 1 ? line`${TENPAI}가 되는 패` : [UKEIRE]);
const CALLS = ["", "한 번", "두 번", "세 번", "네 번"];
const SHAPES = { pair: "toitsu", triplet: "kootsu", run: "shuntsu", ryanmen: "ryanmen", kanchan: "kanchan", penchan: "penchan" } as const;
const shapeOf = (shape: keyof typeof SHAPES, faces: TileFace[]): Inline[] =>
  line`${shape === "pair" || shape === "triplet" ? tile(faces[0]!) : tiles(faces)} ${term(SHAPES[shape])}`;
const dropOf = (ratio: number) => (ratio < 0.4 ? "크게 떨어져요" : ratio < 0.65 ? "절반쯤으로 떨어져요" : "떨어져요");
const NOUNS = { riichi: "리치", pon: "퐁", pass: "스루", ron: "론", tsumo: "쯔모" } as const;
const nounOf = (subject: Subject): Inline[] => subject.type === "discard" ? [tile(subject.tile)] : subject.type === "dama" ? [term("dama")]
  : subject.type === "chi" ? (subject.isOnly ? line`치` : line`${tiles(subject.use)} 치`) : line`${NOUNS[subject.type]}`;
const whenOf = (subject: Subject): Inline[] => {
  switch (subject.type) {
    case "discard": return line`${tile(subject.tile)}[을] 버리면 `;
    case "dama": return line`${term("dama")}[으로] 두면 `;
    case "pass": return line`넘기면 `;
    case "chi": return subject.isOnly ? line`치하면 ` : line`${tiles(subject.use)}[으로] 치하면 `;
    default: return line`${NOUNS[subject.type]}하면 `;
  }
};
const isCalling = ({ type }: Subject) => type === "pon" || type === "chi";
const even = (subject: Subject) => subject.type === "discard" ? line`${tile(subject.tile)}[을] 버려도` : line`${nounOf(subject)}도`;

const fall = (gap: PointsGap, isMain: boolean): Inline[] => isMain
  ? line`${DATEN}[이] 평균 약 ${average(gap.other, gap)}에서 약 ${average(gap.own, gap)}[으로] 떨어져요.` : line`${DATEN}[이] 평균 약 ${average(gap.points, gap)} 떨어져요.`;
const rise = (gap: PointsGap, isPlain: boolean, isMain: boolean): Inline[] => isPlain ? line`${DATEN}[은] 더 높지만`
  : isMain ? line`${DATEN}[은] 평균 약 ${average(gap.own, gap)}에서 약 ${average(gap.other, gap)}[으로] 올라가지만` : line`${DATEN}[은] 평균 약 ${average(gap.other, gap)}[으로] 더 높지만`;
const big = ({ kinds }: { kinds: TileKind[] }, isEnd = false): Inline[] => kinds.length > 0
  ? line`${kindList([...new Set(kinds)], "ko")} 쯔모로 하네만이 ${isEnd ? "돼요." : "되지만, "}` : line`하네만까지 노릴 수 ${isEnd ? "있어요." : "있지만, "}`;

export const GUIDE_KO: GuideBook = {
  loss(point, { nameOf, yakuOf, subject, isNamed, isPlain, isShort, isSlight, isMain, hasGain }) {
    switch (point.code) {
      case "SHANTEN": {
        if (subject.type === "pass") return isNamed ? line`그대로 ${shanten(point.to)}이에요.` : line`울면 ${shanten(point.from)}인데, 넘기면 그대로 ${shanten(point.to)}이에요.`;
        const back = line`${shanten(point.from)}에서 ${shanten(point.to)}[으로] 돌아가요.`;
        return point.broken && !isShort ? line`${shapeOf(point.broken.shape, point.broken.tiles)}[을] 깨서 ${back}` : back;
      }
      case "WIDTH": {
        const what = widthOf(point.shanten);
        // 遠い手では、差が小さくても枚数だけは大きく出て、言葉と食い違って見える。
        if (isSlight && point.shanten >= FAR_SHANTEN) return line`손이 조금 느려져요.`;
        if (isShort) return line`${what}[이] ${num(point.own, "枚")}[으로] 줄어요.`;
        return isPlain ? line`${what}[이] 줄어요.` : line`${what}[이] ${num(point.count, "枚")} 줄어요.`;
      }
      case "WAITS": return isPlain ? line`대기가 줄어요.` : line`대기가 ${num(point.count, "枚")} 줄어요.`;
      case "LATER_WAITS": return line`${TENPAI}가 돼도 대기가 더 나빠요.`;
      case "WIN": return isMain ? line`화료할 확률이 약 ${percent(point.other)}에서 약 ${percent(point.own)}로 떨어져요.` : isPlain || isSlight ? line`화료할 확률이 ${isSlight ? "조금 " : ""}떨어져요.` : line`화료할 확률이 약 ${percent(point.own)}로 떨어져요.`;
      case "NOT_CLOSER": return line`울어도 그대로 ${shanten(point.shanten)}이에요.`;
      case "ENDS_GAME": return line`${num(point.place, "着")}로 대국이 끝나요.`;
      case "MISS_WIN": return line`지금 얻을 수 있는 ${num(point.points, "点")}[을] 놓쳐요.`;
      case "FURITEN": return hasGain ? line`${term("furiten")}이라 쯔모로만 나요.` : line`${term("furiten")}이라 화료할 확률이 ${dropOf(point.ratio)}.`;
      case "NO_YAKU": if (point.ratio < 0.05) return line`${YAKU}[이] 없어서 이대로는 날 수 없어요.`;
        return line`${YAKU}[이] 없어서 론을 못 하고, 화료할 확률이 ${dropOf(point.ratio)}.`;
      case "YAKUHAI_PAIR": return isNamed ? line`${tile(point.tile)}[을] 퐁해서 날 길이 없어져요.` : line`퐁하면 ${YAKU}[이] 되는 ${term("toitsu")}라, 버리면 날 길이 하나 줄어요.`;
      case "DORA": return isShort ? line`나도 평균 약 ${average(point.own, point)}에 그쳐요.` : isPlain ? line`도라가 빠져서 ${DATEN}[이] 떨어져요.` : line`도라가 빠져서 ${fall(point, isMain)}`;
      case "YAKU": if (isShort && !point.isOnly) return line`나도 평균 약 ${average(point.own, point)}에 그쳐요.`;
        return point.isOnly ? line`하나뿐인 ${YAKU}인 ${yakuOf(point.id)}[이] 없어져서 날 수 없게 돼요.` : line`${yakuOf(point.id)}[이] 어려워져서 ${isPlain ? line`${DATEN}[이] 떨어져요.` : fall(point, isMain)}`;
      case "POINTS": if (isShort) return line`나도 평균 약 ${average(point.own, point)}에 그쳐요.`;
        if (isMain && point.dama) return line`${point.dama.yaku ? line`${yakuOf(point.dama.yaku)}[으로]` : "론으로"} 날 수 있지만 ${num(point.dama.own, "点")}이고, 리치하면 ${num(point.dama.riichi, "点")}부터예요.`;
        return isPlain ? line`${DATEN}[이] 떨어져요.` : fall(point, isMain);
      case "SAFETY": {
        const who = nameOf(point.player);
        // 前の「〜を切ると」は危ないほうの牌の話なので、安全なほうの理由を続けると主語がずれる。
        if (hasGain && isNamed && point.isSmall && point.safer) return line`대신 ${tile(point.safer)}[이] 조금 더 안전해요.`;
        if (point.isSmall && point.safer) {
          const safer = tile(point.safer);
          switch (point.basis) {
            case "river": return line`${safer}[은] ${who}[이] 이미 버려서 조금 더 안전해요.`;
            case "passed": return line`${safer}[은] ${who}의 리치 뒤에 통과돼서 조금 더 안전해요.`;
            case "suji": return line`${safer}[은] ${blockReason(point, who)}조금 더 안전해요.`;
            case "kabe": return line`${safer}[은] ${blockReason(point, who)}조금 더 안전해요.`;
            case "seen": return line`${safer}[은] 이미 여러 장 보여서 조금 더 안전해요.`;
            case "other": return line`${safer}[이] 쏘일 확률이 조금 더 낮아요.`;
          }
        }
        if (isShort) return line`이 패로 쏘일 확률이 약 ${percent(point.chance)}예요.`;
        if (isCalling(subject)) return point.chance >= DANGER_GAP ? line`위험한 ${tile(point.risky)}[을] 버려야 해요.` : line`쏘일 확률이 약 ${percent(point.chance)}인 ${tile(point.risky)}[을] 버려야 해요.`;
        // 一枚の評価では、比べた相手の安全さではなく、その牌自身の危なさを言う。
        if (point.safer && point.isRiichi && isNamed && !hasGain) {
          const safer = tile(point.safer);
          if (point.basis === "suji" || point.basis === "kabe") return line`${safer}[은] ${blockReason(point, who)}양면 대기에는 안 걸려요.`;
          if (point.basis === "seen") return line`${safer}[은] 이미 여러 장 보여서 덜 위험해요.`;
          if (point.basis === "other") return line`${who}에게 쏘일 위험이 더 커요.`;
        }
        if (!point.isRiichi) return point.melds > 0 ? line`${CALLS[point.melds]!} 운 ${who}에게 쏘일 위험이 더 커요.` : line`${who}에게 쏘일 위험이 더 커요.`;
        if (isHalfSafe(point)) return line`${who}[이] 양면이 아닌 모양으로 기다리면 쏘일 수 있어요.`;
        return line`${who}의 리치에 통과된 적이 없어서 쏘일 수 있어요.`;
      }
      case "SAFE_TURNS": return line`다음에 버릴 ${SAFE_TILE}[이] 줄어요.`;
      case "KEEP": if (isNamed) return point.use === "yakuhai" ? line`퐁으로 ${YAKU}[을] 노릴 기회가 없어져요.` : point.use === "safe" ? line`나중에 쓸 ${SAFE_TILE}[이] 하나 없어져요.` : line`도라를 살릴 길이 줄어요.`;
        return point.use === "yakuhai" ? line`한 장 더 오면 퐁으로 ${YAKU}[을] 노릴 수 있어요.` : point.use === "safe" ? line`나중에 ${SAFE_TILE}[으로] 쓸 수 있는 패예요.` : line`도라를 살릴 수 있는 패예요.`;
      case "LOCKED": return isShort || point.hasRiichi ? line`나중에 내릴 수 없어요.` : line`나중에 다른 사람이 리치해도 내릴 수 없어요.`;
      case "OVERALL": return line`작은 차이가 겹쳐서 조금씩 손해예요.`;
      case "STICK_PLACE": return isMain ? line`${num(point.place, "着")}와 ${num(point.lead, "点")} 차라 리치봉을 내면 바로 ${num(point.place, "着")}로 내려가요.` : line`리치봉 때문에 바로 ${num(point.place, "着")}로 내려가요.`;
    }
  },
  gain(point, { nameOf, yakuOf, subject, isPlain, isShort, isMain, points }) {
    switch (point.code) {
      case "SHANTEN": if (points !== null) return told([], line`${shanten(point.from)}[이고], 나면 평균 약 ${about(points)}이에요.`);
        return isCalling(subject)
        ? told(line`${shanten(point.from)}[은] 되지만, `, line`바로 ${shanten(point.from)}[이] 돼요.`)
        : told(line`${shanten(point.from)}[은] 유지되지만, `, line`${shanten(point.from)}[이] 유지돼요.`);
      case "WIDTH": {
        const what = widthOf(point.shanten);
        if (isShort) return told([], line`${what}[이] ${num(point.other, "枚")}[으로] 많아요.`);
        return isPlain ? told(line`${what}[은] 더 많지만, `, line`${what}[이] 더 많아요.`) : told(line`${what}[은] ${num(point.count, "枚")} 많지만, `, line`${what}[이] ${num(point.count, "枚")} 더 많아요.`);
      }
      case "WAITS": return isPlain ? told(line`대기는 더 많지만, `, line`대기가 더 많아요.`) : told(line`대기는 ${num(point.count, "枚")} 많지만, `, line`대기가 ${num(point.count, "枚")} 더 많아요.`);
      case "LATER_WAITS": return told(line`${TENPAI}했을 때 대기는 더 좋지만, `, line`${TENPAI}했을 때 대기가 더 좋아요.`);
      case "WIN": return told(line`화료할 확률은 더 높지만, `, line`화료할 확률이 더 높아요.`);
      case "NOT_CLOSER": return told(line`안 울어도 ${shanten(point.shanten)}[은] 그대로지만, `, line`안 울어도 ${shanten(point.shanten)}[은] 그대로예요.`);
      case "ENDS_GAME": return told(line`더 높은 순위를 노릴 수 있지만, `, line`더 높은 순위를 노릴 수 있어요.`);
      case "MISS_WIN": return told(line`바로 날 수 있지만, `, line`바로 날 수 있어요.`);
      case "FURITEN": case "NO_YAKU": return told(line`론도 할 수 있어 화료할 확률은 더 높지만, `, line`론도 할 수 있어 화료할 확률이 더 높아요.`);
      case "YAKUHAI_PAIR": return told(line`${tile(point.tile)} 퐁은 노릴 수 있지만, `, line`${tile(point.tile)}[을] 퐁해서 날 길이 남아요.`);
      case "DORA": if (point.haneman) return told(big(point.haneman), big(point.haneman, true));
        return told(line`도라가 남아 ${rise(point, isPlain, isMain)}, `, isShort ? line`도라가 남아 평균 약 ${average(point.other, point)}이에요.` : line`도라가 남아 ${DATEN}[이] 더 높아요.`);
      case "YAKU": if (point.haneman && !isShort) return told(big(point.haneman), big(point.haneman, true));
        return told(line`${yakuOf(point.id)}[을] 노려서 ${rise(point, isPlain, isMain)}, `, line`${yakuOf(point.id)}[을] 노려 평균 약 ${average(point.other, point)}이에요.`);
      case "POINTS": if (point.haneman && !isShort) return told(big(point.haneman), big(point.haneman, true));
        return told(line`${rise(point, isPlain, isMain)}, `, line`나면 평균 약 ${average(point.other, point)}이에요.`);
      case "SAFETY": {
        if (!point.safer) return told(line`위험한 패는 안 버려도 되지만, `, line`위험한 패를 안 버려도 돼요.`);
        const who = nameOf(point.player);
        const only = point.isForAll ? [] : line`${who}에게는 `;
        if (point.isRiichi && point.players.length > 1 && (point.basis === "river" || point.basis === "passed")) return told(line`${join(point.players.map(nameOf), ", ")} 모두 론할 수 없지만, `, line`${join(point.players.map(nameOf), ", ")} 모두 론할 수 없어요.`);
        if (point.isRiichi && point.basis === "river") {
          return told(line`${who}[이] 이미 버린 패라 ${only}론당하지 않지만, `, isShort ? line`${who}에게는 론당하지 않아요.` : line`${who}[이] 이미 버린 패라 ${only}론당하지 않아요.`);
        }
        if (point.isRiichi && point.basis === "passed") return told(line`${who}의 리치 뒤에 통과돼서 ${only}론당하지 않지만, `, isShort ? line`${who}에게는 론당하지 않아요.` : line`${who}의 리치 뒤에 통과돼서 ${only}론당하지 않아요.`);
        if (point.basis === "river") return told(line`${who}[이] 이미 버린 패라 더 안전하지만, `, line`${who}[이] 이미 버린 패라 더 안전해요.`);
        if (point.basis === "suji" || point.basis === "kabe") return told(line`${blockReason(point, who)}양면 대기에는 안 걸리지만, `, isShort ? line`양면 대기에는 안 걸려요.` : line`${blockReason(point, who)}양면 대기에는 안 걸려요.`);
        return told(line`쏘일 위험은 더 낮지만, `, line`쏘일 위험이 더 낮아요.`);
      }
      case "SAFE_TURNS": return told(line`다음에 버릴 ${SAFE_TILE}[은] 더 남지만, `, line`다음에 버릴 ${SAFE_TILE}[이] 더 남아요.`);
      case "KEEP": return told(line`${tile(point.tile)}[은] 남길 수 있지만, `, line`${tile(point.tile)}[을] 남길 수 있어요.`);
      case "LOCKED": return point.hasRiichi ? told(line`리치하지 않으면 나중에 내릴 수 있지만, `, line`리치하지 않으면 나중에 내릴 수 있어요.`) : told(line`다른 사람이 리치하면 내릴 수 있지만, `, line`다른 사람이 리치하면 내릴 수 있어요.`);
      case "OVERALL": return told(line`전체로는 조금 낫지만, `, line`전체로는 조금 나아요.`);
      case "STICK_PLACE": return told(line`리치봉을 안 내서 순위는 지키지만, `, line`리치봉을 안 내서 순위를 지켜요.`);
    }
  },
  verdict(subject, grade) {
    const noun = nounOf(subject);
    if (grade === "near") return line`${noun}도 거의 같아요.`;
    if (grade === "weaker") return line`${noun}[은] 조금 아쉬워요.`;
    if (grade === "same") return subject.type === "discard" ? line`${noun}[을] 버려도 똑같아요.` : line`${noun}도 똑같이 좋아요.`;
    return subject.type === "discard" ? line`${noun}[은] 버리면 안 돼요.` : subject.type === "pass" ? line`넘기면 안 돼요.` : line`${noun}[은] 안 하는 게 좋아요.`;
  },
  but: (reason) => line`다만 ${reason}`,
  action(candidate, plan) {
    const [first, second] = candidate.steps;
    switch (first.type) {
      case "ron": return line`론해요.`;
      case "tsumo": return line`쯔모로 화료해요.`;
      case "pass": return plan === "skipWin" ? line`론하지 말고 넘겨요.` : line`울지 말고 넘겨요.`;
      case "pon": return line`퐁하고 ${tile(second!.tile)}[을] 버려요.`;
      case "chi": return line`${tiles(first.use)}[으로] 치하고 ${tile(second!.tile)}[을] 버려요.`;
      case "discard": {
        const out = tile(first.tile);
        const risky = plan === "push" ? "위험해도 " : "";
        if (first.riichi) return line`${risky}${out}[을] 버리고 리치해요.`;
        if (plan === "foldTwice") return line`한 장 더 있어서 다음 차례도 안전한 ${out}[을] 버리고 내려요.`;
        return plan === "fold" ? line`${out}[을] 버리고 내려요.` : plan === "dama" ? line`${out}[을] 버리고 다마텐으로 기다려요.` : line`${risky}${out}[을] 버려요.`;
      }
      default: return line`깡해요.`;
    }
  },
  when: whenOf,
  whenSafer: (subject) => line`더 안전한 ${whenOf(subject)}`,
  risk(point, context) {
    const { who, risky } = { who: context.nameOf(point.player), risky: tile(point.risky) };
    if (point.isRiichi && point.safer && ["suji", "kabe", "seen"].includes(point.basis)) return line`${risky}[은] 쏘일 수 있지만, ${GUIDE_KO.loss(point, context)}`;
    if (point.isRiichi && point.basis !== "other") return line`${risky}[은] ${who}의 리치에 통과된 적이 없어서 쏘일 수 있어요.`;
    return line`${risky}[은] ${GUIDE_KO.loss(point, context)}`;
  },
  threat(point, { nameOf }, isDealer) {
    const name = nameOf(point.player);
    const who = isDealer ? line`${term("oya")}인 ${name}` : name;
    const safer = tile(point.safer);
    const only = point.isRiichi && point.isForAll ? [] : line`${name}에게는 `;
    const called = line`${CALLS[point.melds]!} `;
    if (point.basis === "other") return point.isRiichi ? line`${who}[이] 리치했어요.` : line`${who}[이] ${called}울어서 ${TENPAI}에 가까울 수 있어요.`;
    if (point.isRiichi && point.players.length > 1) return line`${join(point.players.map(nameOf), ", ")}[이] 리치했는데, ${safer}[은] 모두가 버렸거나 리치 뒤에 통과된 패라 론당하지 않아요.`;
    const declared = point.isRiichi ? line`${who}[이] 리치했는데, ` : line`${who}[이] ${called}울었는데, `;
    switch (point.basis) {
      case "river": return line`${declared}${safer}[은] 본인이 이미 버린 패라 ${only}론당하지 않아요.`;
      case "passed": return line`${declared}${safer}[은] 리치 뒤에 나왔을 때 론하지 않은 패라 ${only}론당하지 않아요.`;
      case "suji": return point.block!.isOwn
        ? line`${declared}${kindList(point.block!.by, "ko")}[을] 이미 버려서 ${safer}[을] ${holdList(point)}[으로] 기다리는 론은 없어요.`
        : line`${declared}${kindList(point.block!.by, "ko")}[이] 통과돼서 ${safer}[을] ${holdList(point)}[으로] 기다리는 론은 없어요.`;
      case "kabe": return line`${declared}${safer}[은] ${blockReason(point, name)}양면 대기에는 안 걸려요.`;
      case "seen": return line`${declared}${safer}[은] 이미 여러 장 보여서 쏘일 위험이 낮아요.`;
    }
  },
  handFirst: (rival, point, { nameOf }) => line`손만 보면 ${tile(rival)}[을] 버리는 게 맞지만, ${point.basis === "other" ? line`${tile(point.safer!)}[이] 쏘일 위험이 더 낮아요.` : mayHit(point, nameOf(point.player))}`,
  handFirstNote: (rival, point, { nameOf }) => [line`손만 보면 ${tile(rival)}[을] 버리는 게 맞아요.`, line`하지만 ${point.isRiichi && !isHalfSafe(point) ? line`${nameOf(point.player)}의 리치에 통과된 적이 없어서 쏘일 수 있어요.` : mayHit(point, nameOf(point.player))}`],
  both(speed, { isPlain }) {
    const counted = !isPlain && (speed.code === "WIDTH" || speed.code === "WAITS") ? line`${num(speed.count, "枚")} ` : [];
    const slower = speed.code === "WIDTH" ? line`${widthOf(speed.shanten)}[이] ${counted}줄고` : speed.code === "WAITS" ? line`대기가 ${counted}줄고`
      : speed.code === "LATER_WAITS" ? line`${TENPAI}가 돼도 대기가 더 나쁘고` : line`화료할 확률이 떨어지고`;
    return line`${slower}, ${DATEN}도 떨어져요.`;
  },
  notCloser: (count, reason) => line`그대로 ${shanten(count)}이고, ${reason}`,
  foldReason(point, { nameOf }) {
    const [who, safer, risky] = [nameOf(point.player), tile(point.safer), tile(point.risky)];
    const only = point.isForAll ? [] : line`${who}에게는 `;
    if (point.players.length > 1) return line`${safer}[은] ${join(point.players.map(nameOf), ", ")} 모두 론할 수 없는데, ${risky}[은] 쏘일 수 있어요.`;
    return line`${safer}[은] ${point.basis === "river" ? line`${who}[이] 이미 버린 패라` : line`${who}의 리치 뒤에 통과돼서`} ${only}론당하지 않는데, ${risky}[은] 쏘일 수 있어요.`;
  },
  slight: (subject, reason) => line`${even(subject)} 거의 같지만, ${reason}`,
  equalHand: (subject, reason) => line`${even(subject)} 속도와 ${DATEN}[은] 같지만, ${reason}`,
  push(why, count, nameOf) {
    const hand = shanten(count);
    switch (why.code) {
      case "RON": return line`${hand}인 데다 론하면 ${num(why.min, "点")}${why.max > why.min ? "부터" : ""}[이라] 승부할 만해요.`;
      case "AVERAGE": return line`${hand}인 데다 나면 평균 약 ${about(why.points)}[이라] 승부할 만해요.`;
      case "LAST_CHANCE": return line`마지막 국이라, 내리면 지금의 ${num(why.place, "着")}로 끝나요.`;
      case "NO_RYANMEN": return line`${why.basis === "kabe" ? line`${kindList(why.block?.by ?? [], "ko")}[이] 네 장 다 보여서` : why.block?.isOwn ? line`${nameOf(why.player)}[이] ${kindList(why.block.by, "ko")}[을] 이미 버려서` : line`${kindList(why.block?.by ?? [], "ko")}[이] ${nameOf(why.player)}의 리치 뒤에 통과돼서`} 양면 대기에는 안 걸리고, 손은 ${hand}[이에요].`;
      case "NO_SAFE_TILE": return line`확실히 안전한 패가 없어서, 내리기보다 ${hand}[을] 살리는 편이 나아요.`;
      case "WIDE_WAIT": return line`대기가 ${num(why.count, "枚")}[이나] 남아서 먼저 날 가능성이 커요.`;
      case "FEW_DRAWS": return line`이번 국이 곧 끝나서, ${hand}[을] 지키면 노텐 벌점을 안 내요.`;
      case "LIKELY_WIN": return line`${hand}[이고], 이번 국에 날 확률이 약 ${percent(why.chance)}예요.`;
      case "LOW_RISK": return line`이 패로 쏘일 확률은 약 ${percent(why.chance)}로 낮고, 손은 ${hand}[이에요].`;
    }
  },
  next(next, yakuOf) {
    switch (next.code) {
      case "WIN_NOW": {
        const points = num(next.points, "点");
        if (next.endsGame) return line`${points}[을] 얻고 ${num(next.to, "着")}로 대국이 끝나요.`;
        return next.to < next.from ? line`${points}[을] 얻고 ${num(next.from, "着")}에서 ${num(next.to, "着")}로 올라가요.` : line`${points}이에요.`;
      }
      case "ADVANCE": return line`${kindList(next.kinds, "ko")} ${num(next.count, "枚")} 중 하나가 들어오면 ${TENPAI}[이에요].`;
      case "STEP_UP": return line`${shanten(next.shanten)}[이] 되는 패가 ${num(next.count, "枚")} 있어요.`;
      case "PON": return line`${tile(next.tile)}[이] 나오면 퐁해도 ${TENPAI}[이에요].`;
      case "CALL_KEEPS": return next.yaku ? line`${yakuOf(next.yaku)}[이] 있어서 울어도 ${DATEN}[은] 거의 그대로예요.` : line`울어도 ${DATEN}[은] 거의 그대로예요.`;
      case "WAIT": if (next.endsFirst && !next.isFuriten) return line`${kindList(next.kinds, "ko")}[으로] 나면 점수와 상관없이 ${term("top")}로 끝나요.`;
        return next.isFuriten ? line`${kindList(next.kinds, "ko")}[을] 쯔모하면 화료예요.` : line`${kindList(next.kinds, "ko")} 대기로, ${num(next.count, "枚")} 남았어요.`;
      case "SAFE_NEXT": return next.isSame ? line`${tile(next.tile)}[이] 한 장 더 있어서 다음 차례도 안전해요.` : line`다음에는 ${tile(next.tile)}[이] ${next.everyone ? "리치한 사람 모두에게 " : ""}안전해요.`;
    }
  },
  splitHead: (axis) => axis === "place" ? line`순위를 지킬지, ${term("top")}만 노릴지에 따라 갈려요.`
    : axis === "risk" ? line`안전하게 갈지, 위험해도 승부할지에 따라 갈려요.` : line`차이는 크지 않아요. 무엇을 가져갈지에 따라 갈려요.`,
  trait: { fast: "싸도 빨리", big: "느려도 비싸게", safe: "안전하게 갈 거면", push: "위험해도 승부할 거면", steady: "안정적으로 순위를 지킬 거면", first: "1등 아니면 의미 없다면" },
  instead: (cost) => line`대신 ${cost}`,
  same: (subjects, isExact) => subjects.every(({ type }) => type === "discard")
    ? line`${subjects.length === 2 ? line`${nounOf(subjects[0]!)}[과] ${nounOf(subjects[1]!)}, 어느 쪽을` : line`${join(subjects.map(nounOf), ", ")}, 어느 것을`} 버려도 ${isExact ? "같아요" : "거의 같아요"}.`
    : line`${join(subjects.map(nounOf), ", ")}, 어느 쪽이든 ${isExact ? "같아요" : "거의 같아요"}.`,
  callFirst: ({ steps: [first] }) => first.type === "chi" ? line`${tiles(first.use)}[으로] 치해요.` : line`퐁해요.`,
  sameAfterCall: (subjects, isExact) => line`버리는 패는 ${subjects.length === 2 ? line`${nounOf(subjects[0]!)}[과] ${nounOf(subjects[1]!)}, 어느 쪽이든` : line`${join(subjects.map(nounOf), ", ")}, 어느 것이든`} ${isExact ? "" : "거의 "}같아요.`,
  longShot: (points, chance) => line`${DATEN}[은] 평균 약 ${about(points)} 낮지만, 둘 다 날 확률이 ${Math.max(1, Math.ceil(chance * 100))}% 이하라 차이가 작아요.`,
  common(trait, count, nameOf) {
    const all = ["", "", "둘 다", "셋 다", "넷 다"][count] ?? "모두";
    switch (trait.code) {
      case "IDLE_HONORS": return line`${all} 내게는 ${YAKU}[이] 안 되는 외톨이 ${term("jihai")}[이에요].`;
      case "ISOLATED": return line`${all} 옆에 붙는 패가 없는 외톨이 패예요.`;
      case "SAFE": return trait.isRiver ? line`${all} ${join(trait.players.map(nameOf), ", ")}[이] 이미 버린 패라 론당하지 않아요.`
        : line`${all} ${join(trait.players.map(nameOf), ", ")}${trait.players.length > 1 ? " 모두에게" : "에게"} 론당하지 않는 패예요.`;
      case "WAITS": return line`${all} 대기가 똑같이 ${num(trait.count, "枚")} 남아요.`;
      case "WIDTH": return line`${all} ${widthOf(trait.shanten)}[이] 똑같이 ${num(trait.count, "枚")} 남아요.`;
    }
  },
};
