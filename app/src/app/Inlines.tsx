import { glossaryOf, rubyOf, type Inline } from "../explain/index";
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
