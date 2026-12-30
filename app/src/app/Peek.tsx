import { useLayoutEffect, useRef, useState } from "react";
import type { Candidate } from "../advisor/index";
import { plainText, type HintCard, type Sentence } from "../explain/index";
import { shantenName } from "../explain/names";
import { Inlines, SentenceText } from "./Inlines";
import type { Study } from "./study";
import type { StudyState } from "./useStudy";
import { TileFaceImage, term } from "./Tile";

/** usesは切る牌まで一度に並べてよい鳴き方の数。isShortなら、最もテンパイに近い切り方だけを並べる */
type Limit = { lines: number; safety: number; uses: number; isShort: boolean };
const WIDE_LIMIT: Limit = { lines: 3, safety: Infinity, uses: Infinity, isShort: false };
/** 指で押している間は巻き戻せないので、スマホでは画面に収まるまで順に減らす */
const COMPACT_LIMITS: Limit[] = [
  { lines: 2, safety: 1, uses: 1, isShort: false },
  { lines: 1, safety: 1, uses: 1, isShort: true },
  { lines: 1, safety: 0, uses: 1, isShort: true },
];

/** どの候補にも同じ文で現れるものだけ残す */
function shared(lists: Sentence[][]): Sentence[] {
  const [first = [], ...rest] = lists;
  const texts = rest.map((list) => new Set(list.map(({ inlines }) => plainText(inlines))));
  return first.filter(({ inlines }) => texts.every((known) => known.has(plainText(inlines))));
}

function Rest({ count }: { count: number }) {
  return count > 0 && <p className="peekRest ui-sub">ほか{count}件は解説で見られます</p>;
}

function Lines({ title, sentences, empty, max }: { title: string; sentences: Sentence[]; empty: string; max: number }) {
  return (
    <section>
      <h4 className="ui-sub">{title}</h4>
      {sentences.length ? (
        <ul>
          {sentences.slice(0, max).map((sentence, i) => (
            <li key={i}><SentenceText sentence={sentence} /></li>
          ))}
        </ul>
      ) : (
        <p className="ui-sub">{empty}</p>
      )}
      <Rest count={sentences.length - max} />
    </section>
  );
}

function discardOf({ steps }: Candidate) {
  const last = steps.at(-1)!;
  return last.type === "discard" ? last.tile : null;
}

const hasNoYaku = ({ hints }: Study, candidates: Candidate[]) => candidates.every(({ id }) => hints[id]!.noYaku !== null);

type DiscardsProps = {
  study: Study;
  candidates: Candidate[];
  /** 最もテンパイに近い切り方だけにする */
  isShort: boolean;
  /** 役がないことを、カード全体の警告ですでに伝えた */
  isWarned: boolean;
};

/** 鳴いたあと、またはリーチで切れる牌。推奨順にせず、手牌の並びのまま向聴数ごとに並べる */
function Discards({ study, candidates, isShort, isWarned }: DiscardsProps) {
  const shantens = [...new Set(candidates.map(({ shanten }) => shanten))].sort((a, b) => a - b);
  return (isShort ? shantens.slice(0, 1) : shantens).map((shanten) => {
    const group = candidates.filter((candidate) => candidate.shanten === shanten);
    return (
      <div key={shanten} className="discards ui-sub">
        <Inlines inlines={shantenName(shanten)} />
        {group.map((candidate) => (
          <span key={candidate.id}>
            <TileFaceImage face={discardOf(candidate)!} />{candidate.ukeire.total}枚
            {!isWarned && hasNoYaku(study, [candidate]) && <strong className="ui-badge is-alert">{term("役", "ヤク")}なし</strong>}
          </span>
        ))}
      </div>
    );
  });
}

function Several({ study, candidates, label, limit }: { study: Study; candidates: Candidate[]; label: string; limit: Limit }) {
  const hints = candidates.map(({ id }) => study.hints[id]!);
  const pick = (key: "merits" | "demerits") => shared(hints.map((hint) => hint[key]));
  const uses = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const [first] = candidate.steps;
    const key = first.type === "pon" || first.type === "chi" ? first.use.join() : "";
    uses.set(key, [...(uses.get(key) ?? []), candidate]);
  }
  const isEveryNoYaku = hasNoYaku(study, candidates);
  const empty = uses.size > 1 ? "鳴き方によって異なります" : "切る牌によって異なります";
  return (
    <>
      <h3>{label}</h3>
      {isEveryNoYaku && <NoYaku sentence={hints[0]!.noYaku!} />}
      <Lines title="メリット" sentences={pick("merits")} empty={empty} max={limit.lines} />
      <Lines title="デメリット" sentences={pick("demerits")} empty={empty} max={limit.lines} />
      {uses.size > limit.uses ? (
        <p className="ui-sub">{label}を押すと、鳴き方を選べます。鳴き方ごとの違いは、そのボタンの長押しで見られます。</p>
      ) : (
        <>
          <h4 className="ui-sub">切る{term("牌", "ハイ")}と、{candidates.every(({ shanten }) => shanten === 0) ? "待ち" : "受け入れ"}の枚数</h4>
          {[...uses].map(([use, group]) => (
            <section key={use}>
              {uses.size > 1 && (
                <p>{use.split(",").map((face, i) => <TileFaceImage key={i} face={face} />)}で{label}</p>
              )}
              <Discards study={study} candidates={group} isShort={uses.size > 1 || limit.isShort} isWarned={isEveryNoYaku} />
            </section>
          ))}
        </>
      )}
    </>
  );
}

function NoYaku({ sentence }: { sentence: Sentence }) {
  return <p className="noYaku"><SentenceText sentence={sentence} /></p>;
}

function Single({ hint, limit }: { hint: HintCard; limit: Limit }) {
  return (
    <>
      <h3><Inlines inlines={hint.title} /></h3>
      {hint.noYaku && <NoYaku sentence={hint.noYaku} />}
      <Lines title="メリット" sentences={hint.merits} empty="目立ったメリットはありません" max={limit.lines} />
      <Lines title="デメリット" sentences={hint.demerits} empty="目立ったデメリットはありません" max={limit.lines} />
      {hint.safety.length > 0 && (
        <section>
          <h4 className="ui-sub">安全度</h4>
          {hint.safety.slice(0, limit.safety).map((sentence, i) => <p key={i}><SentenceText sentence={sentence} /></p>)}
          <Rest count={hint.safety.length - limit.safety} />
        </section>
      )}
    </>
  );
}

/** 別の行動を見るときはkeyを変える。収まるように減らした行数は、その行動だけのもの */
type Props = { state: StudyState; candidates: Candidate[]; label: string; isRight: boolean; isAnswerOpen: boolean; isCompact: boolean };
export function Peek({ state, candidates, label, isRight, isAnswerOpen, isCompact }: Props) {
  const [only] = candidates;
  const card = useRef<HTMLElement>(null);
  const [cut, setCut] = useState(0);
  const limit = isCompact ? COMPACT_LIMITS[cut]! : WIDE_LIMIT;
  useLayoutEffect(() => {
    const { scrollHeight, clientHeight } = card.current!;
    if (isCompact && scrollHeight > clientHeight && cut < COMPACT_LIMITS.length - 1) setCut(cut + 1);
  }, [isCompact, cut, state]);
  return (
    <aside ref={card} className={`peek ui-panel ${isRight ? "is-right" : ""} ${isAnswerOpen ? "is-raised" : ""}`} aria-label="メリットとデメリット">
      {state.kind === "computing" ? <p>計算中</p>
        : state.kind === "failed" ? <p>解説を計算できませんでした。</p>
        : !only ? <><h3>{label}</h3><p>この行動の解説には、まだ対応していません。</p></>
        : candidates.length === 1 ? <Single hint={state.study.hints[only.id]!} limit={limit} />
        : <Several study={state.study} candidates={candidates} label={label} limit={limit} />}
    </aside>
  );
}
