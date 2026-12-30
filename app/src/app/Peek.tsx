import { useLayoutEffect, useRef, useState } from "react";
import type { Candidate } from "../advisor/index";
import { plainText, type HintCard, type Sentence } from "../explain/index";
import { shantenName } from "../explain/names";
import { useLang, useText } from "../i18n/LangProvider";
import type { ActionKind } from "../table/types";
import { rich } from "../ui/ruby";
import { Inlines, SentenceText } from "./Inlines";
import type { Study } from "./study";
import type { StudyState } from "./useStudy";
import { TileFaceImage } from "./Tile";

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
  const { peek } = useText();
  return count > 0 && <p className="peekRest ui-sub">{peek.more(count)}</p>;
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
  const lang = useLang();
  const text = useText();
  const shantens = [...new Set(candidates.map(({ shanten }) => shanten))].sort((a, b) => a - b);
  return (isShort ? shantens.slice(0, 1) : shantens).map((shanten) => {
    const group = candidates.filter((candidate) => candidate.shanten === shanten);
    return (
      <div key={shanten} className="discards ui-sub">
        <Inlines inlines={shantenName(shanten, lang)} />
        {group.map((candidate) => (
          <span key={candidate.id}>
            <TileFaceImage face={discardOf(candidate)!} />{text.tileCount(candidate.ukeire.total)}
            {!isWarned && hasNoYaku(study, [candidate]) && <strong className="ui-badge is-alert">{rich(text.peek.noYaku)}</strong>}
          </span>
        ))}
      </div>
    );
  });
}

function Several({ study, candidates, kind, limit }: { study: Study; candidates: Candidate[]; kind: ActionKind; limit: Limit }) {
  const text = useText();
  const { peek: say } = text;
  const label = text.actions[kind];
  const hints = candidates.map(({ id }) => study.hints[id]!);
  const pick = (key: "merits" | "demerits") => shared(hints.map((hint) => hint[key]));
  const uses = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const [first] = candidate.steps;
    const key = first.type === "pon" || first.type === "chi" ? first.use.join() : "";
    uses.set(key, [...(uses.get(key) ?? []), candidate]);
  }
  const isEveryNoYaku = hasNoYaku(study, candidates);
  const empty = uses.size > 1 ? say.byUse : say.byDiscard;
  return (
    <>
      <h3>{rich(label)}</h3>
      {isEveryNoYaku && <NoYaku sentence={hints[0]!.noYaku!} />}
      <Lines title={text.merits} sentences={pick("merits")} empty={empty} max={limit.lines} />
      <Lines title={text.demerits} sentences={pick("demerits")} empty={empty} max={limit.lines} />
      {uses.size > limit.uses ? (
        <p className="ui-sub">{say.chooseUse(label)}</p>
      ) : (
        <>
          <h4 className="ui-sub">{rich(say.counts(candidates.every(({ shanten }) => shanten === 0)))}</h4>
          {[...uses].map(([use, group]) => (
            <section key={use}>
              {uses.size > 1 && (
                <p>{use.split(",").map((face, i) => <TileFaceImage key={i} face={face} />)}{say.withUse(label)}</p>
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
  const text = useText();
  return (
    <>
      <h3><Inlines inlines={hint.title} /></h3>
      {hint.noYaku && <NoYaku sentence={hint.noYaku} />}
      <Lines title={text.merits} sentences={hint.merits} empty={text.peek.noMerits} max={limit.lines} />
      <Lines title={text.demerits} sentences={hint.demerits} empty={text.peek.noDemerits} max={limit.lines} />
      {hint.safety.length > 0 && (
        <section>
          <h4 className="ui-sub">{text.safety}</h4>
          {hint.safety.slice(0, limit.safety).map((sentence, i) => <p key={i}><SentenceText sentence={sentence} /></p>)}
          <Rest count={hint.safety.length - limit.safety} />
        </section>
      )}
    </>
  );
}

/** kindがnullなのは、手牌の1枚を見ているとき。別の行動を見るときはkeyを変える。収まるように減らした行数は、その行動だけのもの */
type Props = { state: StudyState; candidates: Candidate[]; kind: ActionKind | null; isRight: boolean; isAnswerOpen: boolean; isCompact: boolean };
export function Peek({ state, candidates, kind, isRight, isAnswerOpen, isCompact }: Props) {
  const text = useText();
  const [only] = candidates;
  const card = useRef<HTMLElement>(null);
  const [cut, setCut] = useState(0);
  const limit = isCompact ? COMPACT_LIMITS[cut]! : WIDE_LIMIT;
  useLayoutEffect(() => {
    const { scrollHeight, clientHeight } = card.current!;
    if (isCompact && scrollHeight > clientHeight && cut < COMPACT_LIMITS.length - 1) setCut(cut + 1);
  }, [isCompact, cut, state, text]);
  return (
    <aside ref={card} className={`peek ui-panel ${isRight ? "is-right" : ""} ${isAnswerOpen ? "is-raised" : ""}`} aria-label={text.peek.title}>
      {state.kind === "computing" ? <p>{text.computing}</p>
        : state.kind === "failed" ? <p>{text.explainFailed}</p>
        : !only ? <>{kind && <h3>{rich(text.actions[kind])}</h3>}<p>{text.peek.unsupported}</p></>
        : candidates.length === 1 || !kind ? <Single hint={state.study.hints[only.id]!} limit={limit} />
        : <Several study={state.study} candidates={candidates} kind={kind} limit={limit} />}
    </aside>
  );
}
