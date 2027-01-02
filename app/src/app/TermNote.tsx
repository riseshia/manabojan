import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { TileFace } from "@contract";
import { glossaryOf, TERM_FACTS, type TermId } from "../explain/index";
import { useLang, useText } from "../i18n/LangProvider";
import { useIsTouch } from "../ui/device";
import type { Study } from "./study";
import { TileFaceImage } from "./Tile";

export const TERM_NOTE_ID = "termNote";
/** 窓と、カードや単語とのすき間 */
const GAP = 6;

type Props = { study: Study | null; candidateId: string | null };
type Opened = Props & { element: HTMLElement; isHover: boolean };

/** 解説を開閉するボタン。押しても、開いている窓や根拠は閉じず、開き直したときに戻す */
export const ANSWER_TOGGLES = ".answerToggle, .keys";
export const termsIn = (card: Element) => [...card.querySelectorAll<HTMLElement>("[data-term]")];
const termAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>("[data-term]") : null);

/**
 * 解説の用語を指すと出る、意味の窓。
 * カードの側に状態を持たせると、語に載せるたびに文がカードに収まるかを測り直すので、親の要素のイベントをここで直接受ける
 */
export function TermNote({ study, candidateId, keptTerm }: Props & { keptTerm: number }) {
  const box = useRef<HTMLDivElement>(null);
  const pointerType = useRef("mouse");
  const isTouch = useIsTouch();
  const [latest, setOpened] = useState<Opened | null>(null);
  // 同じ要素が別の語に使い回されるので、解説が変わったら、指したままでも前の語の窓は出さない
  const opened = latest?.study === study && latest.candidateId === candidateId ? latest : null;
  const element = opened?.element ?? null;
  const open = (element: HTMLElement, isHover: boolean) => setOpened({ element, isHover, study, candidateId });

  function place() {
    if (!element) return;
    const note = box.current!;
    // スマホの根拠はカードを離れて画面いっぱいに出るので、窓も画面を基準に置く
    const isFull = element.closest(".is-compact .basisStage") !== null;
    note.classList.toggle("is-full", isFull);
    const card = isFull ? { left: 0, top: 0 } : note.parentElement!.getBoundingClientRect();
    const word = element.getBoundingClientRect();
    const height = note.offsetHeight;
    // カードが画面の上端近くまで伸びていると、上には出せない。そのときは単語のすぐ上、なければすぐ下に出す
    const isNear = card.top < height + GAP;
    note.classList.toggle("is-near", isNear);
    note.style.setProperty("--x", `${word.left + word.width / 2 - card.left}px`);
    note.style.setProperty("--y", `${(word.top < height + GAP ? word.bottom + GAP : word.top - GAP - height) - card.top}px`);
  }

  const onPointerOver = useEffectEvent((event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const target = termAt(event.target);
    if (target) open(target, true);
    else if (opened?.isHover) setOpened(null);
  });
  const onPointerLeave = useEffectEvent(() => opened?.isHover && setOpened(null));
  const onPointerDown = useEffectEvent((event: PointerEvent) => {
    pointerType.current = event.pointerType;
    const isToggle = event.target instanceof Element && event.target.closest(ANSWER_TOGGLES);
    if (element && !isToggle && termAt(event.target) !== element) setOpened(null);
  });
  const onClick = useEffectEvent((event: MouseEvent) => {
    const target = pointerType.current === "mouse" ? null : termAt(event.target);
    if (!target) return;
    // 選択肢の行の中にある語でも、行は選ばずに意味だけを見せる
    event.stopPropagation();
    if (target === element) setOpened(null);
    else open(target, false);
  });
  const onFocusIn = useEffectEvent((event: FocusEvent) => {
    const target = termAt(event.target);
    // 指で押したときにも焦点が移ることがある。ここで開くと、続くクリックで閉じてしまう
    if (target?.matches(":focus-visible")) open(target, false);
  });
  const onFocusOut = useEffectEvent((event: FocusEvent) => event.target === element && !opened?.isHover && setOpened(null));
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || !element) return;
    // 画面の側に届くと、リーチの牌選びの取り消しや振り返りの終了も一緒に起こる
    event.stopPropagation();
    setOpened(null);
  });
  const onScroll = useEffectEvent(place);
  const onResize = useEffectEvent(() => setOpened(null));

  useEffect(() => {
    const card = box.current!.parentElement!;
    const events = new AbortController();
    const { signal } = events;
    card.addEventListener("pointerover", (event) => onPointerOver(event), { signal });
    card.addEventListener("pointerleave", () => onPointerLeave(), { signal });
    card.addEventListener("click", (event) => onClick(event), { signal, capture: true });
    card.addEventListener("focusin", (event) => onFocusIn(event), { signal });
    card.addEventListener("focusout", (event) => onFocusOut(event), { signal });
    card.addEventListener("keydown", (event) => onKeyDown(event), { signal });
    card.addEventListener("scroll", () => onScroll(), { signal, capture: true });
    window.addEventListener("pointerdown", (event) => onPointerDown(event), { signal, capture: true });
    window.addEventListener("resize", () => onResize(), { signal });
    return () => events.abort();
  }, []);

  useLayoutEffect(() => {
    const term = termsIn(box.current!.parentElement!)[keptTerm];
    if (term) open(term, !isTouch);
  }, []);
  useLayoutEffect(() => {
    if (!element) return;
    place();
    element.classList.add("is-open");
    return () => element.classList.remove("is-open");
  }, [element]);

  return (
    <div ref={box} id={TERM_NOTE_ID} className="termNote ui-panel" role="tooltip" hidden={!element}>
      {element && <Note id={element.dataset.term as TermId} />}
    </div>
  );
}

function Note({ id }: { id: TermId }) {
  const { yakuHan } = useText().answer;
  const { text, reading, meaning } = glossaryOf(useLang())[id];
  const { han, example } = TERM_FACTS[id] ?? {};
  return (
    <>
      <p className="termName">
        <strong>{text}</strong>
        {/* 調べに来た人に見せるものなので、ふりがなの設定によらず出す */}
        {reading && <span>{reading}</span>}
        {han && <span>{yakuHan(han.closed, han.called)}</span>}
      </p>
      <p>{meaning}</p>
      {example && (
        <p className="termExample">
          {example.groups.map((faces, i) => <Faces key={i} faces={faces} />)}
          {example.waits && <>→{example.waits.map((face) => <Faces key={face} faces={[face]} />)}</>}
        </p>
      )}
    </>
  );
}

const Faces = ({ faces }: { faces: TileFace[] }) => <span>{faces.map((face, i) => <TileFaceImage key={i} face={face} />)}</span>;
