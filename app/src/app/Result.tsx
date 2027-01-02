import { useState, type ReactNode } from "react";
import { CalculationBoundary } from "./CalculationBoundary";
import type { Meld, PlayerIndex, RoundResult, WinRecord, WinValue, YakuId } from "@contract";
import { isMenzen } from "../advisor/tiles";
import { tileText } from "../explain/inline";
import { useLang, useText, type Text } from "../i18n/LangProvider";
import type { ModeStep } from "../match/match";
import type { SeatScene, TableScene } from "../table/types";
import { tileImageUrl } from "../table3d/tileImages";
import { rich } from "../ui/ruby";
import { SIDES } from "./scene";
import {
  CLOSED_HAN, LIMITS, MANGAN_BASE, changeOf, doraTilesOf, fuStepsOf, incomeOf, notenSharesOf, payersOf, pointStepsOf,
  type FuLine, type PointSteps, type Seating,
} from "./settlement";
import { faceOf } from "./Tile";
import "../ui/theme.css";
import "./result.css";

// 固定の高さに収めるため、これより多い行は二列に折り返す
const MAX_YAKU_ROWS = 6;
const MAX_FU_ROWS = 3;
const MAX_LOOSE_TILES = 15;

function ResultTile({ face, isBack = false, children }: { face: string; isBack?: boolean; children?: ReactNode }) {
  const lang = useLang();
  const { result: say } = useText();
  return (
    <span
      className={`ui-tile ${isBack ? "is-back" : ""} ${children ? "is-win" : ""}`}
      role="img"
      aria-label={isBack ? say.hiddenTile : tileText(face, lang).text}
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
      {rich(name)}
      <div>{faces.map((face, i) => <ResultTile key={i} face={face} />)}</div>
    </div>
  );
}

function Payment({ points }: { points: WinValue["points"] }) {
  const { result: say } = useText();
  if ("ron" in points) return null;
  if (points.fromDealer === null) return <p>{rich(say.allPay(points.fromNonDealer))}</p>;
  return <p>{rich(say.split(points.fromNonDealer, points.fromDealer))}</p>;
}

function limitOf({ yakuman, limit }: WinValue, text: Text): string {
  if (yakuman > 1) return text.yakumanTimes(yakuman);
  if (yakuman === 0 && limit === "yakuman") return text.countedYakuman;
  return limit ? text.limits[limit] : "";
}

function Points({ win }: { win: WinRecord }) {
  const text = useText();
  const { result: say } = text;
  const { value } = win;
  const { hand, honba, deposits, total } = incomeOf(win);
  const rawFu = value.fuItems.reduce((sum, item) => sum + item.fu, 0);
  const isRoundedUp = rawFu !== value.fu;
  const fuRowCount = value.fuItems.length + (isRoundedUp ? 1 : 0);
  return (
    <div className="result-total">
      <p>
        {value.yakuman === 0 && rich(say.fuHan(value.fu, value.han))}
        {value.yakuman === 0 && value.limit && say.gap}
        <b>{rich(limitOf(value, text))}</b>
      </p>
      <div className="result-sum">
        <Payment points={value.points} />
        <p className="result-points">{text.amount(hand)}<small>{text.pointUnit}</small></p>
      </div>
      {total !== hand && (
        <p className="ui-sub">
          {honba > 0 && <>{rich(say.honba)} +{text.amount(honba)}{say.gap}</>}
          {deposits > 0 && <>{rich(say.deposits)} +{text.amount(deposits)}{say.gap}</>}
          <b>{say.income} {text.points(total)}</b>
        </p>
      )}
      {value.fuItems.length > 0 && (
        <details open>
          <summary className="ui-sub">{rich(say.fuDetails)}</summary>
          <dl className={`result-rows ui-sub ${fuRowCount > MAX_FU_ROWS ? "is-split" : ""}`}>
            {value.fuItems.map((item, i) => (
              <div key={i}>
                <dt>{rich(text.calc.fuNames[item.id])}{item.kind !== null && <ResultTile face={faceOf(item.kind)} />}</dt>
                <dd>{rich(say.fu(item.fu))}</dd>
              </div>
            ))}
            {isRoundedUp && (
              <div>
                <dt>{say.roundUp}</dt>
                <dd>{rich(say.fu(`${rawFu} → ${value.fu}`))}</dd>
              </div>
            )}
          </dl>
        </details>
      )}
    </div>
  );
}

function yakuRowsOf(win: WinRecord, indicators: string[], { yaku, dora }: Text) {
  const { value, hand } = win;
  const tiles = doraTilesOf(win, indicators);
  return [
    ...value.yaku.map(({ id, han }) => ({ name: yaku[id], tiles: [], han, closedHan: isMenzen(hand) ? undefined : CLOSED_HAN[id] })),
    // 役満にはドラが加算されないので、点数の理由として並べない
    ...[
      { name: dora.dora, tiles: tiles.dora, han: value.dora.dora },
      { name: dora.red, tiles: tiles.red, han: value.dora.red },
      { name: dora.ura, tiles: tiles.ura, han: value.dora.ura },
    ].filter(({ han }) => han > 0 && value.yakuman === 0).map((row) => ({ ...row, closedHan: undefined })),
  ];
}

function YakuName({ name, tiles }: { name: string; tiles: string[] }) {
  return <>{rich(name)}{tiles.length > 0 && <span className="result-meld">{tiles.map((face, i) => <ResultTile key={i} face={face} />)}</span>}</>;
}

type Seat = SeatScene & { name: string };
type WinProps = { win: WinRecord; seats: Seat[]; indicators: string[]; children: ReactNode };

function WinHand({ win, seats, indicators, children }: WinProps) {
  const text = useText();
  const { result: say } = text;
  const { hand } = win;
  const { name, wind, isDealer } = seats[win.winner]!;
  const tileCount = hand.concealed.length + hand.melds.reduce((sum, meld) => sum + meld.tiles.length, 1);
  return (
    <>
      <div className="result-head">
        <span className={`ui-wind ${isDealer ? "is-dealer" : ""}`}>{text.winds[wind]}</span>
        <h2 className="ui-title">{name}</h2>
        <strong className="ui-hero">{win.from === null ? text.actions.tsumo : text.actions.ron}</strong>
        <div>
          {win.from !== null && <p>{rich(say.discarder(seats[win.from]!.name))}</p>}
          {win.pao !== null && <p>{rich(say.pao(seats[win.pao]!.name))}</p>}
        </div>
        <div className="result-dora ui-sub">
          <Indicators name={text.table.dora} faces={indicators} />
          <Indicators name={say.uraIndicators} faces={win.uraIndicators} />
        </div>
      </div>
      <div className={`result-hand ui-inset ${tileCount > MAX_LOOSE_TILES ? "is-tight" : ""}`}>
        <span className="result-meld">{hand.concealed.map((face, i) => <ResultTile key={i} face={face} />)}</span>
        <ResultTile face={win.tile}><span>{say.winningTile}</span></ResultTile>
        {hand.melds.map((meld, i) => <MeldTiles key={i} meld={meld} />)}
      </div>
      {children}
    </>
  );
}

function Win({ win, indicators, tabs }: { win: WinRecord; indicators: string[]; tabs: ReactNode }) {
  const text = useText();
  const yaku = yakuRowsOf(win, indicators, text);
  return (
    <div className="result-body">
      <div>
        {tabs}
        <dl className={`result-rows ${yaku.length > MAX_YAKU_ROWS ? "is-split" : ""}`}>
          {yaku.map((item, i) => (
            <div key={i}>
              <dt><YakuName {...item} /></dt>
              <dd>{item.han > 0 && rich(text.result.han(item.han))}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Points win={win} />
    </div>
  );
}

function nameOf(line: FuLine, say: Text["calc"]["fuNames"]): string {
  switch (line.type) {
    case "set": return say[line.isQuad ? (line.isClosed ? "ankan" : "minkan") : line.isClosed ? "anko" : "minko"];
    case "pinfuTsumo": return say.tsumo;
    default: return say[line.type];
  }
}

function reasonOf(line: FuLine, say: Text["calc"]): string {
  switch (line.type) {
    case "set": return say.setReason(line);
    case "pair": return say.pairReason(line.roles);
    case "wait": return say.waitReason(line.wait, line.fu > 0);
    default: return say.fuReasons[line.type];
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

function HanStep({ win, indicators }: { win: WinRecord; indicators: string[] }) {
  const { han, yakuman } = win.value;
  const text = useText();
  const { calc: say, result: { han: hanText } } = text;
  const rows = yakuRowsOf(win, indicators, text);
  return (
    <>
      <p>{rich(yakuman > 0 ? say.yakumanHan : say.addHan)}</p>
      <dl className={`result-rows ${rows.length > MAX_YAKU_ROWS ? "is-split" : ""}`}>
        {rows.map((row, i) => (
          <div key={i}>
            <dt><YakuName {...row} />{row.closedHan && <span className="ui-sub">{rich(say.calledHan(row.closedHan))}</span>}</dt>
            <dd>{row.han > 0 && rich(hanText(row.han))}</dd>
          </div>
        ))}
      </dl>
      {yakuman === 0 && <p className="result-answer">{rich(hanText(rows.map((row) => row.han).join(say.plus) + (rows.length > 1 ? say.equals + han : "")))}</p>}
    </>
  );
}

function FuStep({ win, seating }: { win: WinRecord; seating: Seating }) {
  const { calc: say, result: { fu: fuText } } = useText();
  const steps = fuStepsOf(win, seating);
  if (!steps) return <p>{rich(say.yakumanFu)}</p>;
  const { lines, sum, fu } = steps;
  const counted = lines.filter((line) => line.fu > 0);
  return (
    <>
      <StepRows
        rows={lines.map((line) => ({
          name: rich(nameOf(line, say.fuNames)),
          tiles: groupsOf(line, win),
          detail: rich(reasonOf(line, say)),
          value: rich(fuText(line.fu)),
        }))}
      />
      <p className="result-answer">
        {rich(fuText(counted.map((line) => line.fu).join(say.plus) + (counted.length > 1 ? say.equals + sum : "") + (sum !== fu ? say.fuRoundUp(fu) : "")))}
      </p>
    </>
  );
}

// 30符4翻と60符3翻。満貫に切り上げるルールもあるので、違いを断っておく
const NEAR_MANGAN_BASE = 1920;

function baseDetail({ fu, han, yakuman }: WinValue, { product, limit }: PointSteps, { calc: say, limits, result, amount }: Text): ReactNode {
  if (yakuman > 1) return rich(say.yakumanBase(yakuman));
  if (product === null) return rich(yakuman === 0 ? say.hanLimit(han, limits[limit!]) : limits[limit!]);
  return (
    <>
      {rich(result.fu(fu))} × 2<sup>{han}{say.addTwo}</sup>{say.equals}{fu} × {2 ** (han + 2)}{say.equals}{amount(product)}
      {product > MANGAN_BASE && rich(say.capped(MANGAN_BASE))}
    </>
  );
}

function baseReason({ product, limit }: PointSteps, say: Text["calc"]["baseReasons"]): string {
  if (product === null) return say.byHan;
  if (limit) return say.mangan;
  return product === NEAR_MANGAN_BASE ? say.nearMangan : say.double;
}

function PointStep({ win, seating }: { win: WinRecord; seating: Seating }) {
  const text = useText();
  const { calc: say, points: pointsText } = text;
  const { value } = win;
  const steps = pointStepsOf(win, seating);
  const { base, limit, shares, total } = steps;
  return (
    <>
      <StepRows
        rows={[
          { name: say.basePoints, detail: baseDetail(value, steps, text), value: text.amount(base) },
          ...shares.map(({ payer, times, raw, points }) => ({
            name: rich(say.payment[payer]),
            detail: `${text.amount(base)} × ${times}${say.equals}${text.amount(raw)}${points !== raw ? say.roundUpPoints : ""}`,
            value: pointsText(points),
          })),
          ...(win.from === null ? [{
            name: say.sum,
            detail: shares.map(({ points, count }) => say.times(points, count)).join(say.plus),
            value: pointsText(total),
          }] : []),
        ]}
      />
      {limit && (
        <ol className="result-limits ui-inset">
          {LIMITS.map(({ id, minHan, maxHan, base }) => (
            <li key={id} aria-current={id === limit}>
              <b>{rich(text.limits[id])}</b>
              <span className="ui-sub">{say.hanRange(minHan, maxHan)}</span>
              <span className="ui-digits">{text.amount(base)}</span>
            </li>
          ))}
        </ol>
      )}
      {steps.product !== null && <p className="ui-sub">{rich(say.formula)}</p>}
      {value.yakuman === 0 && <p className="ui-sub">{rich(baseReason(steps, say.baseReasons))}</p>}
      <p className="ui-sub">{rich(say.shareReason(win.winner === seating.dealer, win.from !== null))}</p>
    </>
  );
}

type StepProps = { win: WinRecord; wins: WinRecord[]; seats: Seat[]; seating: Seating; indicators: string[] };

function IncomeStep({ win, wins, seats, seating }: StepProps) {
  const { calc: say, result, yaku, points: pointsText } = useText();
  const { hand, honba, deposits, total } = incomeOf(win);
  const { others, stick, delta } = changeOf(win, wins, seats[win.winner]!.riichi === "accepted");
  const payers = payersOf(win, seating);
  const honbaCount = honba / 300;
  const isHonbaSplit = win.from === null && win.pao === null;
  const signed = (points: number) => `${points > 0 ? "+" : ""}${pointsText(points)}`;
  return (
    <>
      <StepRows
        rows={[
          { name: say.handPoints, detail: "", value: pointsText(hand) },
          ...(honba > 0 ? [{ name: rich(result.honba), detail: rich(say.honbaDetail(honbaCount, isHonbaSplit)), value: signed(honba) }] : []),
          ...(deposits > 0 ? [{ name: rich(result.deposits), detail: say.depositsDetail(deposits / 1000, stick > 0), value: signed(deposits) }] : []),
          { name: result.income, detail: "", value: pointsText(total) },
          ...(stick > 0 ? [{ name: say.stick, detail: say.stickDetail, value: signed(0 - stick) }] : []),
          ...(others < 0 ? [{ name: rich(say.pao), detail: rich(say.paoDetail), value: signed(others) }] : []),
          ...(delta !== total ? [{ name: say.change, detail: "", value: signed(delta) }] : []),
        ]}
      />
      <p className="ui-sub">
        {say.payers(payers.map(({ player, hand, honba }) => ({ name: seats[player]!.name, hand, honba })))}
      </p>
      {win.pao !== null && <p className="ui-sub">{rich(say.paoReason(seats[win.pao]!.name, yaku[win.value.yaku.some(({ id }) => id === "daisangen") ? "daisangen" : "daisuushi"], win.from === null))}</p>}
      {wins.length > 1 && <p className="ui-sub">{rich(say.doubleRon)}</p>}
    </>
  );
}

const STEPS = [HanStep, FuStep, PointStep, IncomeStep];

function Calculation({ step, onStep, ...props }: StepProps & { step: number; onStep: (step: number) => void }) {
  const text = useText();
  const { calc: say } = text;
  const { value } = props.win;
  const { hand, total } = incomeOf(props.win);
  const Step = STEPS[step]!;
  const tabs = [
    { name: say.tabs.han, answer: value.yakuman > 0 ? limitOf(value, text) : say.hanAnswer(value.han) },
    { name: say.tabs.fu, answer: value.yakuman > 0 ? say.noFu : say.fuAnswer(value.fu) },
    { name: say.tabs.points, answer: text.points(hand) },
    { name: say.tabs.income, answer: text.points(total) },
  ];
  return (
    <>
      <div className="result-nav" role="group" aria-label={say.order}>
        {tabs.map(({ name, answer }, i) => (
          <button key={i} className="ui-button" aria-pressed={i === step} onClick={() => onStep(i)}>
            <span>{i + 1} {rich(name)}</span>
            <span className="ui-sub">{rich(answer)}</span>
          </button>
        ))}
      </div>
      <div className="result-step">
        <Step {...props} />
      </div>
    </>
  );
}

export function drawSummary(outcome: Exclude<RoundResult["outcome"], { type: "win" }>, names: string[], say: Text["result"]): string {
  if (outcome.type === "abort") return say.abort[outcome.reason];
  if (outcome.nagashi.length > 0) return say.nagashi(outcome.nagashi.map((player) => names[player]!));
  return say.tenpaiCount(outcome.tenpai.filter(Boolean).length);
}

function drawReason({ nagashi, tenpai }: Extract<RoundResult["outcome"], { type: "exhaustive" }>, say: Text["result"]): string {
  if (nagashi.length > 0) return say.nagashiReason;
  const shares = notenSharesOf(tenpai);
  return shares ? say.notenPayment(shares) : say.noPayment;
}

type Props = {
  me: number;
  /** 自分、下家、対面、上家の順 */
  names: string[];
  result: RoundResult;
  scene: TableScene;
  indicators: string[];
  step: ModeStep["kind"];
  /** 振り返る決定がない局ではnull */
  onReplay: (() => void) | null;
  onNext: () => void;
  onExit: () => void;
  /** 打ち直した局の結果で、振り返りに戻る。対局の結果ではnull */
  onLeaveRetry: (() => void) | null;
};

export function Result({ me, names: namesFromMe, result, scene, indicators, step: matchStep, onReplay, onNext, onExit, onLeaveRetry }: Props) {
  const text = useText();
  const { result: say, calc } = text;
  const { outcome, deltas, scores } = result;
  const [winIndex, setWinIndex] = useState(0);
  const [step, setStep] = useState<number | null>(null);
  const seats = SIDES.map((_, player): Seat => {
    const offset = (player - me + 4) % 4;
    return { ...scene.seats[SIDES[offset]!], name: namesFromMe[offset]! };
  });
  const isSingle = matchStep === "singleEnd";
  const nextNames = { next: say.nextRound, end: say.toStandings, singleEnd: say.again } satisfies Record<ModeStep["kind"], string>;
  const names = seats.map(({ name }) => name);
  const seating: Seating = {
    dealer: seats.findIndex(({ isDealer }) => isDealer) as PlayerIndex,
    roundWind: scene.roundWind === 1 ? 1 : 0,
  };
  const wins = outcome.type === "win" ? outcome.wins : [];
  const win = wins[winIndex];
  const tabs = wins.length > 1 && (
    <div className="result-tabs" role="group" aria-label={say.winners}>
      {wins.map(({ winner }, i) => (
        <button key={winner} className="ui-button" aria-pressed={i === winIndex} onClick={() => setWinIndex(i)}>{names[winner]}</button>
      ))}
    </div>
  );
  if (win && step !== null) {
    return (
      <div className="result-scrim ui-scrim ui">
        <section className="result is-calculation ui-panel" aria-label={say.calculation}>
          <WinHand win={win} seats={seats} indicators={indicators}>
            <CalculationBoundary key={winIndex} message={calc.failed}>
              <Calculation win={win} wins={wins} seats={seats} seating={seating} indicators={indicators} step={step} onStep={setStep} />
            </CalculationBoundary>
          </WinHand>
          <div className="result-foot">
            {tabs}
            <button className="ui-button" onClick={() => setStep(null)}>{text.controls.backToResult}</button>
            <button className="ui-button is-main" disabled={step === STEPS.length - 1} onClick={() => setStep(step + 1)}>{text.controls.next}</button>
          </div>
        </section>
      </div>
    );
  }
  return (
    <div className="result-scrim ui-scrim ui">
      <section className="result ui-panel" aria-label={say.title}>
        {win && <WinHand win={win} seats={seats} indicators={indicators}><Win win={win} indicators={indicators} tabs={tabs} /></WinHand>}
        {outcome.type !== "win" && (
          <div className="result-head">
            <h2 className="ui-hero">{rich(say.draw)}</h2>
            <p>{rich(drawSummary(outcome, names, say))}</p>
          </div>
        )}
        {outcome.type === "exhaustive" && <p>{rich(drawReason(outcome, say))}</p>}
        <div className="result-scores ui-inset">
          {SIDES.map((side, offset) => {
            const player = (me + offset) % 4;
            const { name, wind, isDealer, riichi } = seats[player]!;
            const delta = deltas[player]!;
            return (
              <div key={side} className={wins.some(({ winner }) => winner === player) ? "is-winner" : ""}>
                <span className={`ui-wind ${isDealer ? "is-dealer" : ""}`}>{text.winds[wind]}</span>
                <span className="ui-sub">
                  {name}
                  {outcome.type === "exhaustive" && <b>{rich(outcome.tenpai[player] ? say.tenpai : say.noten)}</b>}
                </span>
                <span className="result-score ui-digits">
                  {!isSingle && text.amount(scores[player]!)}
                  <b className={delta < 0 ? "is-minus" : ""}>{delta > 0 && "+"}{text.amount(delta)}</b>
                </span>
                {riichi === "accepted" && <span className="result-stick ui-sub">{say.stickIncluded}</span>}
              </div>
            );
          })}
        </div>
        <div className="result-foot">
          {win && <button className="ui-button result-open" onClick={() => setStep(0)}>{say.calculation}</button>}
          {onLeaveRetry ? <button className="ui-button is-main" onClick={onLeaveRetry}>{text.retry.back}</button> : (
            <>
              {onReplay && <button className="ui-button" onClick={onReplay}>{say.replay}</button>}
              {isSingle && <button className="ui-button" onClick={onExit}>{text.standings.toTitle}</button>}
              <button className="ui-button is-main" onClick={onNext}>{nextNames[matchStep]}</button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
