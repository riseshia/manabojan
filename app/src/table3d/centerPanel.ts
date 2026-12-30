import type { Lang } from "../i18n/lang.ts";
import type { Text } from "../i18n/LangProvider.tsx";
import type { Side, TableScene } from "../table/types.ts";
import { SIDES } from "./layout.ts";

export const PANEL_SIZE = 1024;
/** 風の字は牌と同じ漢字なので、どの言語でも変えない */
const WIND_GLYPHS = "東南西北";
const SERIF = '"BIZ UDPMincho", "Yu Mincho", "IPAPMincho", serif';
const SANS = '"BIZ UDPGothic", "Yu Gothic UI", "IPAPGothic", sans-serif';
const ROUND_FONT: Record<Lang, string> = { ja: SERIF, ko: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif' };
const REMAINING_FONT: Record<Lang, string> = { ...ROUND_FONT, ja: SANS };
const IVORY = "#f3ecd9";
const INK = "#1c2b27";
const TURN_LIGHT = "#8fd694";
// canvasの回転は時計回りが正
const PANEL_TURN: Record<Side, number> = { me: 0, right: -Math.PI / 2, across: Math.PI, left: Math.PI / 2 };

const SEGMENTS: Record<string, string> = {
  "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc",
  "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg",
};

/** 全自動卓の表示器に似せた7セグメントの数字 */
function drawDigits(c: CanvasRenderingContext2D, text: string, left: number, top: number, height: number) {
  const width = height * 0.54;
  const bar = height * 0.135;
  const upright = height / 2 - bar * 0.9;
  const shapes: Record<string, [number, number, number, number]> = {
    a: [bar * 0.6, 0, width - bar * 1.2, bar],
    g: [bar * 0.6, height / 2 - bar / 2, width - bar * 1.2, bar],
    d: [bar * 0.6, height - bar, width - bar * 1.2, bar],
    f: [0, bar * 0.6, bar, upright],
    b: [width - bar, bar * 0.6, bar, upright],
    e: [0, height / 2 + bar * 0.3, bar, upright],
    c: [width - bar, height / 2 + bar * 0.3, bar, upright],
  };
  c.save();
  c.translate(left, top);
  c.transform(1, 0, -0.08, 1, height * 0.08, 0);
  for (const character of text) {
    for (const [segment, shape] of Object.entries(shapes)) {
      c.fillStyle = SEGMENTS[character]!.includes(segment) ? IVORY : "#ffffff09";
      c.beginPath();
      c.roundRect(...shape, bar * 0.4);
      c.fill();
    }
    c.translate(height * 0.68, 0);
  }
  c.restore();
}

/** 点数は正立した名札で読ませ、ここでは風と手番だけを各自の向きで示す */
function drawSeat(c: CanvasRenderingContext2D, scene: TableScene, side: Side) {
  const { wind, isDealer, isTurn } = scene.seats[side];
  c.save();
  c.translate(PANEL_SIZE / 2, PANEL_SIZE / 2);
  c.rotate(PANEL_TURN[side]);
  c.fillStyle = isDealer ? IVORY : "#1d4a45";
  c.beginPath();
  c.roundRect(-84, 286, 168, 140, 20);
  c.fill();
  c.fillStyle = isDealer ? INK : IVORY;
  c.font = `700 122px ${SERIF}`;
  c.fillText(WIND_GLYPHS[wind]!, 0, 360);
  c.fillStyle = isTurn ? TURN_LIGHT : "#ffffff12";
  c.beginPath();
  c.roundRect(-330, 446, 660, 32, 16);
  c.fill();
  c.restore();
}

type PanelText = Pick<Text, "round" | "table">;

export function drawCenterPanel(c: CanvasRenderingContext2D, scene: TableScene, lang: Lang, text: PanelText) {
  const center = PANEL_SIZE / 2;
  const background = c.createRadialGradient(center, center, 80, center, center, 720);
  background.addColorStop(0, "#12302e");
  background.addColorStop(1, "#050d0d");
  c.fillStyle = background;
  c.fillRect(0, 0, PANEL_SIZE, PANEL_SIZE);
  c.strokeStyle = "#8a6a30";
  c.lineWidth = 5;
  c.beginPath();
  c.roundRect(22, 22, PANEL_SIZE - 44, PANEL_SIZE - 44, 40);
  c.stroke();
  c.fillStyle = "#071817";
  c.beginPath();
  c.roundRect(252, 252, 520, 520, 30);
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = IVORY;
  const stakes = [
    ...(scene.honba > 0 ? [text.table.honbaCount(scene.honba)] : []),
    ...(scene.deposits > 0 ? [text.table.depositPoints(scene.deposits * 1000)] : []),
  ];
  // 本場と供託があるときだけ、その行のぶん局の名前と残り枚数を上下に寄せる
  const [titleY, titleSize, restY] = ([[430, 164, 634], [356, 150, 668], [326, 124, 700]] as const)[stakes.length]!;
  c.font = `700 ${titleSize}px ${ROUND_FONT[lang]}`;
  c.fillText(text.round(scene.roundWind, scene.roundNumber), center, titleY, 490);
  c.font = `700 92px ${REMAINING_FONT[lang]}`;
  stakes.forEach((stake, i) => c.fillText(stake, center, titleY + 144 + i * 106 - stakes.length * 12, 490));
  c.font = `700 84px ${REMAINING_FONT[lang]}`;
  c.fillText(text.table.remaining, 392, restY);
  const digits = stakes.length === 2 ? 112 : 142;
  drawDigits(c, String(scene.wallCount), 500, restY + 1 - digits / 2, digits);
  SIDES.forEach((side) => drawSeat(c, scene, side));
}

/** 表示が変わらない更新ではテクスチャを送り直さないための値 */
export const panelSignature = (scene: TableScene) =>
  JSON.stringify([
    scene.roundWind,
    scene.roundNumber,
    scene.wallCount,
    scene.honba,
    scene.deposits,
    SIDES.map((side) => scene.seats[side]).map(({ wind, isDealer, isTurn }) => [wind, isDealer, isTurn]),
  ]);
