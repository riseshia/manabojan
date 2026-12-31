import { rubyOf, type Inline } from "../explain/index";
import { useLang } from "../i18n/LangProvider";
import { term } from "../ui/ruby";
import { TERM_NOTE_ID } from "./TermNote";
import { TileFaceImage } from "./Tile";

function InlinePart({ inline }: { inline: Inline }) {
  const lang = useLang();
  if (inline.t === "tiles") return inline.faces.map((face, i) => <TileFaceImage key={i} face={face} />);
  const { text, reading } = rubyOf(inline, lang);
  if (inline.t !== "term") return term(text, reading);
  return (
    <span className="term" data-term={inline.id} tabIndex={0} aria-describedby={TERM_NOTE_ID}>
      {inline.as ? <InlinePart inline={inline.as} /> : term(text, reading)}
    </span>
  );
}

export function Inlines({ inlines }: { inlines: Inline[] }) {
  return inlines.map((inline, i) => <InlinePart key={i} inline={inline} />);
}
