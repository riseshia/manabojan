import type { Candidate } from "../advisor/index";
import { plainText, type ForecastLine, type Inline } from "../explain/index";
import { useLang, useText, type Text } from "../i18n/LangProvider";
import type { Lang } from "../i18n/lang";
import { rich } from "../ui/ruby";
import { Inlines } from "./Inlines";

const MAIN_IDS: readonly ForecastLine["id"][] = ["win", "points"];
/** 放銃率は平均では合うが、候補どうしの細かい高低までは見分けられない */
const UNCOMPARED_IDS: readonly ForecastLine["id"][] = ["yaku", "dealIn", "dealInNow"];

const RATE_STEP = 5;
const percentOf = (chance: number) => Math.round((chance * 100) / RATE_STEP) * RATE_STEP;
export const isUnderStep = (chance: number) => percentOf(chance) === 0;

/** 解説文の確率と同じ丸め方。現物の0もリーチした人だけを見た値なので「0%」とは書かない */
export function rateText(chance: number, say: Text["forecast"]): string {
  return isUnderStep(chance) ? say.under(RATE_STEP) : say.about(percentOf(chance));
}

/** 「約」は変化を並べるところでは省く */
const shownValue = (value: Inline[], lang: Lang) => plainText(value, lang).replace(/^\D+(?=\d)/, "");
const withoutUnit = (value: Inline[]) =>
  value.map((inline, i): Inline => (inline.t === "num" && i === value.length - 1 ? { t: "text", s: String(inline.value) } : inline));

/**
 * 丸めて表示する値どうしで比べる。丸める前の小さな差は、推定の誤差に埋もれて意味を持たない。
 * 比べる相手がないときはnull
 */
export function changeOf(line: ForecastLine, base: ForecastLine[] | null, lang: Lang): "same" | { from: string; to: string } | null {
  const before = base?.find(({ id }) => id === line.id);
  if (!before || UNCOMPARED_IDS.includes(line.id)) return null;
  const to = shownValue(line.value, lang);
  return shownValue(before.value, lang) === to ? "same" : { from: shownValue(withoutUnit(before.value), lang), to };
}

type Props = {
  lines: ForecastLine[];
  /** 推奨1位の値。渡すと、そこからの変化を示す */
  base: ForecastLine[] | null;
};

function Value({ line, base }: { line: ForecastLine; base: Props["base"] }) {
  const lang = useLang();
  const { forecast: say } = useText();
  const change = changeOf(line, base, lang);
  if (change === null) return <b><Inlines inlines={line.value} /></b>;
  if (change === "same") return <><b><Inlines inlines={line.value} /></b> <small>{say.same}</small></>;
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

function rangeText(chances: number[], say: Text["forecast"]): string {
  const [min, max] = [Math.min(...chances), Math.max(...chances)];
  if (percentOf(min) === percentOf(max)) return rateText(min, say);
  return isUnderStep(min) ? say.upTo(percentOf(max)) : say.between(percentOf(min), percentOf(max));
}

/**
 * 切る1枚の放銃率。この局の放銃率より順位とよく合い、現物やスジという根拠にそのまま結びつく。
 * 差は小さいので、1位からの変化は示さない
 */
export function Risk({ candidates }: { candidates: Candidate[] }) {
  const { forecast: say } = useText();
  const isDiscard = candidates.every(({ danger }) => danger.length > 0);
  const chances = candidates.map(({ forecast }) => forecast.dealInNow);
  return <span className="forecast"><b>{isDiscard ? rangeText(chances, say) : "—"}</b></span>;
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
  const { forecast: say } = useText();
  if (isRisk) return <span>{rich(say.risk)}</span>;
  return <><span>{say.winRate}</span><span>{rich(say.averagePoints)}</span></>;
}

export function FullForecast({ lines, base }: Props) {
  const text = useText();
  if (lines.length === 0) return null;
  return (
    <section>
      <h4 className="ui-sub">{text.forecast.title}<small className="basis">{text.estimated}</small></h4>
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
