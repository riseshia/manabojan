import type { Candidate } from "../advisor/index";
import { plainText, type ForecastLine } from "../explain/index";
import { Inlines } from "./Inlines";
import { term } from "./Tile";

const MAIN_IDS: readonly ForecastLine["id"][] = ["win", "points"];
/** 放銃率は平均では合うが、候補どうしの細かい高低までは見分けられない */
const UNCOMPARED_IDS: readonly ForecastLine["id"][] = ["yaku", "dealIn", "dealInNow"];

const RATE_STEP = 5;
export const UNDER_STEP = `${RATE_STEP}%未満`;

/** 解説文の確率と同じ丸め方。現物の0もリーチした人だけを見た値なので「0%」とは書かない */
export function rateText(chance: number): string {
  const percent = Math.round((chance * 100) / RATE_STEP) * RATE_STEP;
  return percent === 0 ? UNDER_STEP : `約${percent}%`;
}

/**
 * 丸めて表示する値どうしで比べる。丸める前の小さな差は、推定の誤差に埋もれて意味を持たない。
 * 比べる相手がないときはnull
 */
export function changeOf(line: ForecastLine, base: ForecastLine[] | null): "same" | { from: string; to: string } | null {
  const before = base?.find(({ id }) => id === line.id);
  if (!before || UNCOMPARED_IDS.includes(line.id)) return null;
  const [from, to] = [before, line].map(({ value }) => plainText(value).replace("約", ""));
  return from === to ? "same" : { from: from!.replace(/[点翻]$/, ""), to: to! };
}

type Props = {
  lines: ForecastLine[];
  /** 推奨1位の値。渡すと、そこからの変化を示す */
  base: ForecastLine[] | null;
};

function Value({ line, base }: { line: ForecastLine; base: Props["base"] }) {
  const change = changeOf(line, base);
  if (change === null) return <b><Inlines inlines={line.value} /></b>;
  if (change === "same") return <><b><Inlines inlines={line.value} /></b> <small>同じ</small></>;
  return <><small>{change.from} →</small> <b>{change.to}</b></>;
}

/** 表の列。アガる見込みがほとんどなければ平均打点の欄は空く */
export function MainForecast({ lines, base }: Props) {
  if (lines.length === 0) return null;
  return MAIN_IDS.map((id) => {
    const line = lines.find((each) => each.id === id);
    return <span key={id} className="forecast">{line ? <Value line={line} base={base} /> : "—"}</span>;
  });
}

function rangeText(chances: number[]): string {
  const [low, high] = [rateText(Math.min(...chances)), rateText(Math.max(...chances))];
  if (low === high) return low;
  return low === UNDER_STEP ? `${high}以下` : `${low.replace("%", "")}〜${high.replace("約", "")}`;
}

/**
 * 切る1枚の放銃率。この局の放銃率より順位とよく合い、現物やスジという根拠にそのまま結びつく。
 * 差は小さいので、1位からの変化は示さない
 */
export function Risk({ candidates }: { candidates: Candidate[] }) {
  const isDiscard = candidates.every(({ danger }) => danger.length > 0);
  const chances = candidates.map(({ forecast }) => forecast.dealInNow);
  return <span className="forecast"><b>{isDiscard ? rangeText(chances) : "—"}</b></span>;
}

/** 守る局面で、いまの局面の見込みを1行で示す */
export function RiskOverview({ lines }: Pick<Props, "lines">) {
  return (
    <p className="riskOverview">
      {lines.filter(({ id }) => id === "win" || id === "dealIn").map((line) => (
        <span key={line.id}><Inlines inlines={line.label} /> <b><Inlines inlines={line.value} /></b></span>
      ))}
    </p>
  );
}

export function ForecastHeads({ isRisk }: { isRisk: boolean }) {
  if (isRisk) return <span>この牌で{term("放銃", "ホウジュウ")}</span>;
  return <><span>アガリ率</span><span>平均{term("打点", "ダテン")}</span></>;
}

export function FullForecast({ lines, base }: Props) {
  if (lines.length === 0) return null;
  return (
    <section>
      <h4 className="ui-sub">見込み<small className="basis">推定</small></h4>
      <dl className="forecastList">
        {lines.map((line) => (
          <div key={line.id}>
            <dt><Inlines inlines={line.label} /></dt>
            <dd><Value line={line} base={base} /></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
