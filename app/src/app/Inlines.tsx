import type { TileRef } from "../advisor/index";
import { GLOSSARY, rubyOf, type Inline, type Sentence } from "../explain/index";
import { TileFaceImage, term } from "./Tile";

function InlinePart({ inline }: { inline: Inline }) {
  if (inline.t === "tiles") return inline.faces.map((face, i) => <TileFaceImage key={i} face={face} />);
  const { text, reading } = rubyOf(inline);
  if (inline.t === "term") return <span title={GLOSSARY[inline.id].meaning}>{term(text, reading ?? undefined)}</span>;
  return term(text, reading ?? undefined);
}

export function Inlines({ inlines }: { inlines: Inline[] }) {
  return inlines.map((inline, i) => <InlinePart key={i} inline={inline} />);
}

export type PointAt = (evidence: TileRef[] | null, at?: DOMRect) => void;

type Props = { sentence: Sentence; onPoint?: PointAt; hasLabel?: boolean };
export function SentenceText({ sentence: { inlines, label, evidence }, onPoint, hasLabel }: Props) {
  const isPointable = onPoint !== undefined && evidence.length > 0;
  return (
    <>
      <span
        className={isPointable ? "evidence" : undefined}
        onPointerEnter={isPointable ? (e) => onPoint(evidence, e.currentTarget.getBoundingClientRect()) : undefined}
        onPointerLeave={isPointable ? () => onPoint(null) : undefined}
      >
        <Inlines inlines={inlines} />
      </span>
      {hasLabel && label && <small className="basis">{label}</small>}
    </>
  );
}
