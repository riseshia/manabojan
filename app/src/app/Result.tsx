import { Fragment, useState, type ReactNode } from "react";
import { CalculationBoundary } from "./CalculationBoundary";
import type { Limit, Meld, PlayerIndex, RoundResult, WinRecord, WinValue, YakuId } from "@contract";
import { isMenzen } from "../advisor/tiles";
import type { TableScene } from "../table/types";
import { tileImageUrl } from "../table3d/tileImages";
import { SIDES } from "./scene";
import {
  CLOSED_HAN, LIMITS, MANGAN_BASE, changeOf, fuStepsOf, incomeOf, notenSharesOf, payersOf, pointStepsOf,
  type FuLine, type PointSteps, type Seating, type Share, type Wait,
} from "./settlement";
import { faceOf, term, tileName } from "./Tile";
import "../ui/theme.css";
import "./result.css";

const YAKU: Record<YakuId, string> = {
  riichi: "リーチ",
  doubleRiichi: "ダブルリーチ",
  ippatsu: "一発 イッパツ",
  menzenTsumo: "門前清自摸和 メンゼンチンツモホー",
  pinfu: "ピンフ",
  tanyao: "タンヤオ",
  iipeikou: "一盃口 イーペーコー",
  yakuhaiSeat: "自風牌 ジカゼハイ",
  yakuhaiRound: "場風牌 バカゼハイ",
  yakuhaiHaku: "白 ハク",
  yakuhaiHatsu: "發 ハツ",
  yakuhaiChun: "中 チュン",
  rinshan: "嶺上開花 リンシャンカイホウ",
  chankan: "槍槓 チャンカン",
  haitei: "海底摸月 ハイテイモーユエ",
  houtei: "河底撈魚 ホウテイラオユイ",
  chanta: "チャンタ",
  ittsuu: "一気通貫 イッキツウカン",
  sanshokuDoujun: "三色同順 サンショクドウジュン",
  sanshokuDoukou: "三色同刻 サンショクドウコウ",
  sankantsu: "三槓子 サンカンツ",
  toitoi: "対々和 トイトイホー",
  sanankou: "三暗刻 サンアンコウ",
  shousangen: "小三元 ショウサンゲン",
  honroutou: "混老頭 ホンロウトウ",
  chiitoitsu: "七対子 チートイツ",
  junchan: "純チャン ジュンチャン",
  honitsu: "混一色 ホンイツ",
  ryanpeikou: "二盃口 リャンペーコー",
  chinitsu: "清一色 チンイツ",
  tenhou: "天和 テンホウ",
  chiihou: "地和 チーホウ",
  daisangen: "大三元 ダイサンゲン",
  suuankou: "四暗刻 スーアンコウ",
  suuankouTanki: "四暗刻単騎 スーアンコウタンキ",
  tsuuiisou: "字一色 ツーイーソー",
  ryuuiisou: "緑一色 リューイーソー",
  chinroutou: "清老頭 チンロウトウ",
  kokushi: "国士無双 コクシムソウ",
  kokushi13: "国士無双十三面待ち コクシムソウジュウサンメンマチ",
  daisuushi: "大四喜 ダイスーシー",
  shousuushi: "小四喜 ショウスーシー",
  suukantsu: "四槓子 スーカンツ",
  chuuren: "九蓮宝燈 チューレンポウトウ",
  chuuren9: "純正九蓮宝燈 ジュンセイチューレンポウトウ",
};
const FU = {
  base: "副底 フーテイ",
  menzenRon: "門前ロン メンゼンロン",
  tsumo: "ツモ",
  openPinfuRon: "鳴いたピンフ形",
  chiitoi: YAKU.chiitoitsu,
  pair: "雀頭 ジャントウ",
  wait: "待ち",
  minko: "明刻 ミンコ",
  anko: "暗刻 アンコ",
  minkan: "明槓 ミンカン",
  ankan: "暗槓 アンカン",
};
const LIMIT = {
  mangan: "満貫 マンガン",
  haneman: "跳満 ハネマン",
  baiman: "倍満 バイマン",
  sanbaiman: "三倍満 サンバイマン",
  yakuman: "役満 ヤクマン",
};
const ABORT = {
  kyuushu: "九種九牌 キュウシュキュウハイ",
  suuchaRiichi: "四家リーチ スーチャリーチ",
  sanchahou: "三家和 サンチャホー",
  suukansanra: "四槓散了 スーカンサンラ",
  suufonrenda: "四風連打 スーフォンレンダ",
};

// 固定の高さに収めるため、これより多い行は二列に折り返す
const MAX_YAKU_ROWS = 6;
const MAX_FU_ROWS = 3;
const MAX_LOOSE_TILES = 15;

const HAN = term("翻", "ハン");
const FU_UNIT = term("符", "フ");

function label(entry: string) {
  const [name, reading] = entry.split(" ");
  return term(name!, reading);
}

function ResultTile({ face, isBack = false, children }: { face: string; isBack?: boolean; children?: ReactNode }) {
  return (
    <span
      className={`ui-tile ${isBack ? "is-back" : ""} ${children ? "is-win" : ""}`}
      role="img"
      aria-label={isBack ? "伏せた牌" : tileName(face)[0]}
      style={isBack ? undefined : { backgroundImage: `url("${tileImageUrl(face)}")` }}
    >
      {children}
    </span>
  );
}

function MeldTiles({ meld }: { meld: Meld }) {
  return (
    <span className="result-meld">
      {meld.tiles.map((face, i) => (
        <ResultTile key={i} face={face} isBack={meld.type === "ankan" && (i === 0 || i === 3)} />
      ))}
    </span>
  );
}

function Indicators({ name, faces }: { name: string; faces: string[] }) {
  if (faces.length === 0) return null;
  return (
    <div>
      {label(name)}
      <div>{faces.map((face, i) => <ResultTile key={i} face={face} />)}</div>
    </div>
  );
}

function Payment({ points }: { points: WinValue["points"] }) {
  if ("ron" in points) return null;
  if (points.fromDealer === null) return <p>{points.fromNonDealer}点オール</p>;
  return <p>子 {points.fromNonDealer}点・親 {points.fromDealer}点</p>;
}

function limitOf({ yakuman, limit }: WinValue) {
  if (yakuman > 1) return <>{yakuman}倍{label(LIMIT.yakuman)}</>;
  if (yakuman === 0 && limit === "yakuman") return term("数え役満", "カゾエヤクマン");
  return limit && label(LIMIT[limit]);
}

function Points({ win }: { win: WinRecord }) {
  const { value } = win;
  const { hand, honba, deposits, total } = incomeOf(win);
  const rawFu = value.fuItems.reduce((sum, item) => sum + item.fu, 0);
  const isRoundedUp = rawFu !== value.fu;
  const fuRowCount = value.fuItems.length + (isRoundedUp ? 1 : 0);
  return (
    <div className="result-total">
      <p>
        {value.yakuman === 0 && <>{value.fu}{FU_UNIT}　{value.han}{HAN}</>}
        {value.yakuman === 0 && value.limit && "　"}
        <b>{limitOf(value)}</b>
      </p>
      <div className="result-sum">
        <Payment points={value.points} />
        <p className="result-points">{hand}<small>点</small></p>
      </div>
      {total !== hand && (
        <p className="ui-sub">
          {honba > 0 && <>{term("本場", "ホンバ")} +{honba}　</>}
          {deposits > 0 && <>{term("供託", "キョウタク")} +{deposits}　</>}
          <b>受け取り {total}点</b>
        </p>
      )}
      {value.fuItems.length > 0 && (
        <details open>
          <summary className="ui-sub">{FU_UNIT}の内訳</summary>
          <dl className={`result-rows ui-sub ${fuRowCount > MAX_FU_ROWS ? "is-split" : ""}`}>
            {value.fuItems.map((item, i) => (
              <div key={i}>
                <dt>{label(FU[item.id])}{item.kind !== null && <ResultTile face={faceOf(item.kind)} />}</dt>
                <dd>{item.fu}{FU_UNIT}</dd>
              </div>
            ))}
            {isRoundedUp && (
              <div>
                <dt>切り上げ</dt>
                <dd>{rawFu} → {value.fu}{FU_UNIT}</dd>
              </div>
            )}
          </dl>
        </details>
      )}
    </div>
  );
}

function yakuRowsOf({ value, hand }: WinRecord) {
  return [
    ...value.yaku.map(({ id, han }) => ({ name: YAKU[id], han, closedHan: isMenzen(hand) ? undefined : CLOSED_HAN[id] })),
    // 役満にはドラが加算されないので、点数の理由として並べない
    ...[
      { name: "ドラ", han: value.dora.dora },
      { name: "赤ドラ アカドラ", han: value.dora.red },
      { name: "裏ドラ ウラドラ", han: value.dora.ura },
    ].filter(({ han }) => han > 0 && value.yakuman === 0).map((dora) => ({ ...dora, closedHan: undefined })),
  ];
}

type Seat = TableScene["seats"][keyof TableScene["seats"]];
type WinProps = { win: WinRecord; seats: Seat[]; indicators: string[]; children: ReactNode };

function WinHand({ win, seats, indicators, children }: WinProps) {
  const { hand } = win;
  const { name, wind, isDealer } = seats[win.winner]!;
  const tileCount = hand.concealed.length + hand.melds.reduce((sum, meld) => sum + meld.tiles.length, 1);
  return (
    <>
      <div className="result-head">
        <span className={`ui-wind ${isDealer ? "is-dealer" : ""}`}>{wind}</span>
        <h2 className="ui-title">{name}</h2>
        <strong className="ui-hero">{win.from === null ? "ツモ" : "ロン"}</strong>
        <div>
          {win.from !== null && <p>{seats[win.from]!.name}が{term("放銃", "ホウジュウ")}</p>}
          {win.pao !== null && <p>パオ：{seats[win.pao]!.name}</p>}
        </div>
        <div className="result-dora ui-sub">
          <Indicators name="ドラ表示牌 ドラヒョウジハイ" faces={indicators} />
          <Indicators name="裏ドラ表示牌 ウラドラヒョウジハイ" faces={win.uraIndicators} />
        </div>
      </div>
      <div className={`result-hand ui-inset ${tileCount > MAX_LOOSE_TILES ? "is-tight" : ""}`}>
        <span className="result-meld">{hand.concealed.map((face, i) => <ResultTile key={i} face={face} />)}</span>
        <ResultTile face={win.tile}><span>アガリ牌</span></ResultTile>
        {hand.melds.map((meld, i) => <MeldTiles key={i} meld={meld} />)}
      </div>
      {children}
    </>
  );
}

function Win({ win, tabs }: { win: WinRecord; tabs: ReactNode }) {
  const yaku = yakuRowsOf(win);
  return (
    <div className="result-body">
      <div>
        {tabs}
        <dl className={`result-rows ${yaku.length > MAX_YAKU_ROWS ? "is-split" : ""}`}>
          {yaku.map((item, i) => (
            <div key={i}>
              <dt>{label(item.name)}</dt>
              <dd>{item.han > 0 && <>{item.han}{HAN}</>}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Points win={win} />
    </div>
  );
}

/** 「[刻子 コーツ]の基本」のように、読みを付ける語だけを囲んで書く */
function rich(text: string): ReactNode {
  return text.split(/(\[[^\]]+\])/).map((part, i) => <Fragment key={i}>{part.startsWith("[") ? label(part.slice(1, -1)) : part}</Fragment>);
}

const WAIT: Record<Wait, string> = {
  ryanmen: "[両面 リャンメン]待ち",
  shanpon: "シャンポン待ち",
  kanchan: "カンチャン待ち",
  penchan: "ペンチャン待ち",
  tanki: "[単騎 タンキ]待ち",
};
const ROLE = { dragon: "[三元牌 サンゲンパイ]", round: "[場風 バカゼ]", seat: "[自風 ジカゼ]" };
const METHOD_REASON = {
  base: "アガった手に必ず付く",
  menzenRon: "鳴かずにロンすると付く",
  tsumo: "ツモでアガると付く",
  openPinfuRon: "ほかに[符 フ]が付かないので、30[符 フ]にそろえる",
  pinfuTsumo: "ピンフのツモには、ツモの2[符 フ]を付けない決まり",
  chiitoi: "手の形によらず25[符 フ]で決まり。10[符 フ]単位の切り上げもしない",
};

function nameOf(line: FuLine): string {
  switch (line.type) {
    case "set": return FU[line.isQuad ? (line.isClosed ? "ankan" : "minkan") : line.isClosed ? "anko" : "minko"];
    case "runs": return "順子 シュンツ";
    case "pinfuTsumo": return FU.tsumo;
    default: return FU[line.type];
  }
}

function reasonOf(line: FuLine): string {
  switch (line.type) {
    case "set": {
      const steps = [
        "[刻子 コーツ]の基本2[符 フ]",
        ...(line.isQuad ? ["[槓子 カンツ]で4倍"] : []),
        ...(line.isYaochu ? ["[么九牌 ヤオチューハイ]（1・9・字牌）で2倍"] : []),
        ...(line.isClosed ? [`[${line.isQuad ? FU.ankan : FU.anko}]で2倍`] : []),
      ].join(" → ");
      return line.isRonFinish ? `${steps}。ロンでそろえたので[${FU.minko}]` : steps;
    }
    case "pair":
      if (line.roles.length === 0) return "[役牌 ヤクハイ]ではないので付かない";
      return line.roles.length === 1 ? `${ROLE[line.roles[0]!]}の[雀頭 ジャントウ]に付く` : `${line.roles.map((role) => ROLE[role]).join("と")}を兼ねるので、2[符 フ]＋2[符 フ]`;
    case "wait": return `${WAIT[line.wait]}に${line.fu > 0 ? "付く" : "は付かない"}`;
    case "runs": return "[順子 シュンツ]には付かない";
    default: return METHOD_REASON[line.type];
  }
}

function groupsOf(line: FuLine, win: WinRecord): string[][] {
  if (line.type === "runs") return line.runs;
  if (line.type === "wait") return [line.tiles, [win.tile]];
  return "tiles" in line ? [line.tiles] : [];
}

type StepRow = { name: ReactNode; tiles?: string[][]; detail: ReactNode; value: ReactNode };

function StepRows({ rows }: { rows: StepRow[] }) {
  return (
    <dl className="result-rows result-steps">
      {rows.map(({ name, tiles = [], detail, value }, i) => (
        <div key={i}>
          <dt>{name}</dt>
          <dd className="result-detail">
            {tiles.map((faces, j) => <span key={j} className="result-meld">{faces.map((face, k) => <ResultTile key={k} face={face} />)}</span>)}
            <span>{detail}</span>
          </dd>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function HanStep({ win }: { win: WinRecord }) {
  const { han, yakuman } = win.value;
  const rows = yakuRowsOf(win);
  return (
    <>
      <p>{yakuman > 0 ? rich("[役満 ヤクマン]は点数が決まっているので、[翻 ハン]やドラを数えません。") : rich("役とドラの[翻 ハン]を足します。")}</p>
      <dl className={`result-rows ${rows.length > MAX_YAKU_ROWS ? "is-split" : ""}`}>
        {rows.map((row, i) => (
          <div key={i}>
            <dt>{label(row.name)}{row.closedHan && <span className="ui-sub">　鳴くと1{HAN}下がる（{term("門前", "メンゼン")}なら{row.closedHan}{HAN}）</span>}</dt>
            <dd>{row.han > 0 && <>{row.han}{HAN}</>}</dd>
          </div>
        ))}
      </dl>
      {yakuman === 0 && <p className="result-answer">{rows.map((row) => row.han).join(" ＋ ")}{rows.length > 1 && <> ＝ {han}</>}{HAN}</p>}
    </>
  );
}

function FuStep({ win, seating }: { win: WinRecord; seating: Seating }) {
  const steps = fuStepsOf(win, seating);
  if (!steps) return <p>{rich("[役満 ヤクマン]は点数が決まっているので、[符 フ]を数えません。")}</p>;
  const { lines, sum, fu } = steps;
  const counted = lines.filter((line) => line.fu > 0);
  return (
    <>
      <StepRows
        rows={lines.map((line) => ({
          name: label(nameOf(line)),
          tiles: groupsOf(line, win),
          detail: rich(reasonOf(line)),
          value: <>{line.fu}{FU_UNIT}</>,
        }))}
      />
      <p className="result-answer">
        {counted.map((line) => line.fu).join(" ＋ ")}{counted.length > 1 && <> ＝ {sum}</>}
        {sum !== fu && <> → 10{FU_UNIT}単位に切り上げて {fu}</>}{FU_UNIT}
      </p>
    </>
  );
}

// 30符4翻と60符3翻。満貫に切り上げるルールもあるので、違いを断っておく
const NEAR_MANGAN_BASE = 1920;

const PAYER: Record<Share["payer"], string> = { discarder: "放銃者 ホウジュウシャ", nonDealer: "子", dealer: "親" };

const limitName = (limit: Limit) => label(LIMIT[limit]);

function baseDetail({ fu, han, yakuman }: WinValue, { product, limit }: PointSteps): ReactNode {
  if (yakuman > 1) return <>{limitName("yakuman")}の8000 × {yakuman}</>;
  if (product === null) return <>{yakuman === 0 && <>{han}{HAN}なので</>}{limitName(limit!)}</>;
  return (
    <>
      {fu}{FU_UNIT} × 2<sup>{han}＋2</sup> ＝ {fu} × {2 ** (han + 2)} ＝ {product}
      {product > MANGAN_BASE && <> → {limitName("mangan")}の{MANGAN_BASE}で止まる</>}
    </>
  );
}

function baseReason({ product, limit }: PointSteps): string {
  if (product === null) return "5[翻 ハン]以上は[翻 ハン]だけで基本点が決まり、[符 フ]は点数に影響しません。";
  if (limit) return "基本点が2000以上なら[満貫 マンガン]です。6[翻 ハン]になるまで、基本点は2000のままです。";
  if (product === NEAR_MANGAN_BASE) return "2000に届かないので[満貫 マンガン]ではありません。[満貫 マンガン]への切り上げはしないルールです。";
  return "[翻 ハン]が1つ増えるごとに、基本点は2倍になります。";
}

function shareReason(isDealer: boolean, isRon: boolean): string {
  const tsumo = isDealer ? "親のツモは、子の3人が2倍ずつ払います。" : "子のツモは、子の2人が1倍ずつ、親が2倍を払います。";
  return isRon ? `${tsumo}ロンは、その合計の${isDealer ? 6 : 4}倍を1人で払います。` : tsumo;
}

function PointStep({ win, seating }: { win: WinRecord; seating: Seating }) {
  const { value } = win;
  const steps = pointStepsOf(win, seating);
  const { base, limit, shares, total } = steps;
  return (
    <>
      <StepRows
        rows={[
          { name: "基本点", detail: baseDetail(value, steps), value: base },
          ...shares.map(({ payer, times, raw, points }) => ({
            name: <>{label(PAYER[payer])}の支払い</>,
            detail: <>{base} × {times} ＝ {raw}{points !== raw && " → 100点単位に切り上げ"}</>,
            value: <>{points}点</>,
          })),
          ...(win.from === null ? [{
            name: "合計",
            detail: shares.map(({ points, count }) => `${points}点${count > 1 ? ` × ${count}人` : ""}`).join(" ＋ "),
            value: <>{total}点</>,
          }] : []),
        ]}
      />
      {limit && (
        <ol className="result-limits ui-inset">
          {LIMITS.map(({ id, minHan, maxHan, base }) => (
            <li key={id} aria-current={id === limit}>
              <b>{limitName(id)}</b>
              <span className="ui-sub">{minHan}{maxHan === null ? "翻以上" : maxHan > minHan ? `〜${maxHan}翻` : "翻"}</span>
              <span className="ui-digits">{base}</span>
            </li>
          ))}
        </ol>
      )}
      {steps.product !== null && <p className="ui-sub">{rich("基本点は、[符 フ]に2を（[翻 ハン]＋2）回掛けた数です。")}</p>}
      {value.yakuman === 0 && <p className="ui-sub">{rich(baseReason(steps))}</p>}
      <p className="ui-sub">{shareReason(win.winner === seating.dealer, win.from !== null)}</p>
    </>
  );
}

type StepProps = { win: WinRecord; wins: WinRecord[]; seats: Seat[]; seating: Seating };

function IncomeStep({ win, wins, seats, seating }: StepProps) {
  const { hand, honba, deposits, total } = incomeOf(win);
  const { others, stick, delta } = changeOf(win, wins, seats[win.winner]!.riichi === "accepted");
  const payers = payersOf(win, seating);
  const honbaCount = honba / 300;
  const isHonbaSplit = win.from === null && win.pao === null;
  const signed = (points: number) => `${points > 0 ? "+" : ""}${points}点`;
  return (
    <>
      <StepRows
        rows={[
          { name: "手の点数", detail: "", value: <>{hand}点</> },
          ...(honba > 0 ? [{ name: term("本場", "ホンバ"), detail: <>{isHonbaSplit ? "100点 × 3人" : "300点"} × {honbaCount}{term("本場", "ホンバ")}</>, value: signed(honba) }] : []),
          ...(deposits > 0 ? [{ name: term("供託", "キョウタク"), detail: `リーチ棒 1000点 × ${deposits / 1000}本${stick > 0 ? "（自分の1本を含む）" : ""}`, value: signed(deposits) }] : []),
          { name: "受け取り", detail: "", value: <>{total}点</> },
          ...(stick > 0 ? [{ name: "リーチ棒", detail: "リーチしたときに出した分", value: signed(0 - stick) }] : []),
          ...(others < 0 ? [{ name: "パオ", detail: "もう1人のアガリへの支払い", value: signed(others) }] : []),
          ...(delta !== total ? [{ name: "この局の増減", detail: "", value: signed(delta) }] : []),
        ]}
      />
      <p className="ui-sub">
        支払い：{payers.map(({ player, hand, honba }) => `${seats[player]!.name} ${hand + honba}点${hand > 0 && honba > 0 ? `（${hand}＋${honba}）` : ""}`).join("、")}
      </p>
      {win.pao !== null && <p className="ui-sub">{rich(`パオの${seats[win.pao]!.name}が、[${YAKU[win.value.yaku.some(({ id }) => id === "daisangen") ? "daisangen" : "daisuushi"]}]の分を${win.from === null ? "全額" : "[放銃者 ホウジュウシャ]と半分ずつ"}払います。`)}</p>}
      {wins.length > 1 && <p className="ui-sub">{rich("ダブロンの[本場 ホンバ]と[供託 キョウタク]は、[放銃者 ホウジュウシャ]の次の番から数えて近い人が受け取ります。")}</p>}
    </>
  );
}

const STEPS = [HanStep, FuStep, PointStep, IncomeStep];

function Calculation({ step, onStep, ...props }: StepProps & { step: number; onStep: (step: number) => void }) {
  const { value } = props.win;
  const { hand, total } = incomeOf(props.win);
  const Step = STEPS[step]!;
  const tabs = [
    { name: HAN, answer: value.yakuman > 0 ? limitOf(value) : `${value.han}翻` },
    { name: FU_UNIT, answer: value.yakuman > 0 ? "なし" : `${value.fu}符` },
    { name: "点数", answer: `${hand}点` },
    { name: "受け取り", answer: `${total}点` },
  ];
  return (
    <>
      <div className="result-nav" role="group" aria-label="計算の順番">
        {tabs.map(({ name, answer }, i) => (
          <button key={i} className="ui-button" aria-pressed={i === step} onClick={() => onStep(i)}>
            <span>{i + 1} {name}</span>
            <span className="ui-sub">{answer}</span>
          </button>
        ))}
      </div>
      <div className="result-step">
        <Step {...props} />
      </div>
    </>
  );
}

function drawSummary(outcome: Exclude<RoundResult["outcome"], { type: "win" }>, names: string[]) {
  if (outcome.type === "abort") return label(ABORT[outcome.reason]);
  if (outcome.nagashi.length > 0) return <>{outcome.nagashi.map((player) => names[player]).join("、")}の{term("流し満貫", "ナガシマンガン")}</>;
  const count = outcome.tenpai.filter(Boolean).length;
  if (count === 0) return "全員ノーテン";
  return count === 4 ? "全員テンパイ" : `テンパイは${count}人です`;
}

function DrawReason({ outcome }: { outcome: Extract<RoundResult["outcome"], { type: "exhaustive" }> }) {
  if (outcome.nagashi.length > 0) return rich("[満貫 マンガン]のツモと同じ点数が動きます。子どうしは2000点、どちらかが親なら4000点です。");
  const shares = notenSharesOf(outcome.tenpai);
  if (!shares) return "全員が同じなので、点数は動きません。";
  const { tenpaiCount, income, notenCount, payment } = shares;
  const each = (count: number) => (count > 1 ? "ずつ" : "");
  return rich(`[ノーテン罰符 ノーテンバップ]は合計3000点です。ノーテンの${notenCount}人が${payment}点${each(notenCount)}払い、テンパイの${tenpaiCount}人が${income}点${each(tenpaiCount)}受け取ります。`);
}

type Props = {
  me: number;
  result: RoundResult;
  scene: TableScene;
  indicators: string[];
  /** この局で対局が終わる */
  isLast: boolean;
  onTable: () => void;
  /** 振り返る決定がない局ではnull */
  onReplay: (() => void) | null;
  onNext: () => void;
};

export function Result({ me, result, scene, indicators, isLast, onTable, onReplay, onNext }: Props) {
  const { outcome, deltas, scores } = result;
  const [winIndex, setWinIndex] = useState(0);
  const [step, setStep] = useState<number | null>(null);
  const seats = SIDES.map((_, player) => scene.seats[SIDES[(player - me + 4) % 4]!]);
  const names = seats.map(({ name }) => name);
  const seating: Seating = {
    dealer: seats.findIndex(({ isDealer }) => isDealer) as PlayerIndex,
    roundWind: scene.roundLabel.startsWith("南") ? 1 : 0,
  };
  const wins = outcome.type === "win" ? outcome.wins : [];
  const win = wins[winIndex];
  const tabs = wins.length > 1 && (
    <div className="result-tabs" role="group" aria-label="アガった人">
      {wins.map(({ winner }, i) => (
        <button key={winner} className="ui-button" aria-pressed={i === winIndex} onClick={() => setWinIndex(i)}>{names[winner]}</button>
      ))}
    </div>
  );
  if (win && step !== null) {
    return (
      <div className="result-scrim ui-scrim ui">
        <section className="result is-calculation ui-panel" aria-label="点数の計算">
          <WinHand win={win} seats={seats} indicators={indicators}>
            <CalculationBoundary key={winIndex}>
              <Calculation win={win} wins={wins} seats={seats} seating={seating} step={step} onStep={setStep} />
            </CalculationBoundary>
          </WinHand>
          <div className="result-foot">
            {tabs}
            <button className="ui-button" onClick={() => setStep(null)}>結果に戻る</button>
            <button className="ui-button is-main" disabled={step === STEPS.length - 1} onClick={() => setStep(step + 1)}>次へ</button>
          </div>
        </section>
      </div>
    );
  }
  return (
    <div className="result-scrim ui-scrim ui">
      <section className="result ui-panel" aria-label="局の結果">
        {win && <WinHand win={win} seats={seats} indicators={indicators}><Win win={win} tabs={tabs} /></WinHand>}
        {outcome.type !== "win" && (
          <div className="result-head">
            <h2 className="ui-hero">{term("流局", "リュウキョク")}</h2>
            <p>{drawSummary(outcome, names)}</p>
          </div>
        )}
        {outcome.type === "exhaustive" && <p><DrawReason outcome={outcome} /></p>}
        <div className="result-scores ui-inset">
          {SIDES.map((side, offset) => {
            const player = (me + offset) % 4;
            const { name, wind, isDealer, riichi } = scene.seats[side];
            const delta = deltas[player]!;
            return (
              <div key={side} className={wins.some(({ winner }) => winner === player) ? "is-winner" : ""}>
                <span className={`ui-wind ${isDealer ? "is-dealer" : ""}`}>{wind}</span>
                <span className="ui-sub">
                  {name}
                  {outcome.type === "exhaustive" && <b>{outcome.tenpai[player] ? "テンパイ" : "ノーテン"}</b>}
                </span>
                <span className="result-score ui-digits">
                  {scores[player]}
                  <b className={delta < 0 ? "is-minus" : ""}>{delta > 0 && "+"}{delta}</b>
                </span>
                {riichi === "accepted" && <span className="result-stick ui-sub">リーチ棒 -1000を含む</span>}
              </div>
            );
          })}
        </div>
        <div className="result-foot">
          {win && <button className="ui-button result-open" onClick={() => setStep(0)}>点数の計算</button>}
          <button className="ui-button" onClick={onTable}>卓を見る</button>
          {onReplay && <button className="ui-button" onClick={onReplay}>この局を振り返る</button>}
          <button className="ui-button is-main" onClick={onNext}>{isLast ? "最終順位へ" : "次局へ"}</button>
        </div>
      </section>
    </div>
  );
}
