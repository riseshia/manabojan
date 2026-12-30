import { tileText } from "../explain/inline";
import { useLang } from "../i18n/LangProvider";
import { tileImageUrl } from "../table3d/tileImages";
import { term } from "../ui/ruby";

export function faceOf(kind: number) {
  return String((kind % 9) + 1) + "mpsz"[Math.floor(kind / 9)];
}

export function TileName({ face }: { face: string }) {
  const { text, reading } = tileText(face, useLang());
  return term(text, reading);
}

export function TileFaceImage({ face }: { face: string }) {
  return <i className="ui-tile" role="img" aria-label={tileText(face, useLang()).text} style={{ backgroundImage: `url("${tileImageUrl(face)}")` }} />;
}
