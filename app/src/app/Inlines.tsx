import { createContext, useContext } from "react";
import type { TileRef } from "../advisor/index";
import { glossaryOf, rubyOf, type Inline, type Sentence } from "../explain/index";
import { useLang } from "../i18n/LangProvider";
import { term } from "../ui/ruby";
import { TileFaceImage } from "./Tile";

function InlinePart({ inline }: { inline: Inline }) {
  const lang = useLang();
  if (inline.t === "tiles") return inline.faces.map((face, i) => <TileFaceImage key={i} face={face} />);
  const { text, reading } = rubyOf(inline, lang);
  if (inline.t === "term") return <span title={glossaryOf(lang)[inline.id].meaning}>{term(text, reading)}</span>;
  return term(text, reading);
}

export function Inlines({ inlines }: { inlines: Inline[] }) {
  return inlines.map((inline, i) => <InlinePart key={i} inline={inline} />);
}

export type PointAt = (evidence: TileRef[] | null, at?: DOMRect) => void;
/** いま根拠の牌を光らせている文。指では、同じ文をもう一度押すと消える */
export const PointedContext = createContext<TileRef[] | null>(null);

type Props = { sentence: Sentence; onPoint?: PointAt; hasLabel?: boolean };
export function SentenceText({ sentence: { inlines, label, evidence }, onPoint, hasLabel }: Props) {
  const pointed = useContext(PointedContext);
  const isPointable = onPoint !== undefined && evidence.length > 0;
  return (
    <>
      <span
        className={isPointable ? "evidence" : undefined}
        onPointerEnter={isPointable ? (e) => e.pointerType === "mouse" && onPoint(evidence, e.currentTarget.getBoundingClientRect()) : undefined}
        onPointerLeave={isPointable ? (e) => e.pointerType === "mouse" && onPoint(null) : undefined}
        onPointerUp={isPointable ? (e) => {
          if (e.pointerType === "mouse") return;
          if (pointed === evidence) onPoint(null);
          else onPoint(evidence, e.currentTarget.getBoundingClientRect());
        } : undefined}
      >
        <Inlines inlines={inlines} />
      </span>
      {hasLabel && label && <small className="basis">{label}</small>}
    </>
  );
}
