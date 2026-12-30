// 사용법: node src/styles/page.ts <run의 폴더> <결과를 쓸 폴더>. play, scenes, overlap 결과를 읽어 HTML 한 장을 만든다
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { doraKindOf, faceOf, kindOf, sortTiles } from "../../../bakeoff/claude/tiles.ts";
import type { Action, Meld, PlayerIndex, PlayerView, RoundResult, TileFace, WinRecord, YakuId } from "../../../bakeoff/contract/types.ts";
import { filesIn, readJsonLines } from "../record.ts";
import type { Overlap } from "./run.ts";
import type { Scene } from "./scenes.ts";
import { YAKU_GROUPS, pointsOf, readMatches, report } from "./stats.ts";
import { styleOf as settingOf } from "./styles.ts";

const [dataDir, outDir] = process.argv.slice(2) as [string, string];
const TILES_DIR = fileURLToPath(new URL("../../../app/public/tiles", import.meta.url));

const LABELS: Record<string, { name: string; rule: string }> = {
  base: { name: "기준 엔진", rule: "언제나 엔진의 1순위를 고른다." },
  top: { name: "1위 확률 우선", rule: "애매하면 대국 1위 확률이 조금이라도 높은 쪽." },
  win: { name: "화료율 우선", rule: "애매하면 화료율이 높은 쪽. 싸도 된다." },
  safe: { name: "방총 회피 우선", rule: "애매하면 그 국의 방총률이 낮은 쪽." },
  big: { name: "타점 우선", rule: "애매하면 화료했을 때의 타점이 높은 쪽." },
  fade: { name: "초반 공격, 후반 수비", rule: "8순까지는 화료율 × 타점이 높은 쪽, 9순부터는 방총률이 낮은 쪽." },
  riichi: { name: "멘젠·리치 우선", rule: "애매하면 리치하고, 울지 않는다." },
  call: { name: "후로 우선", rule: "애매하면 운다. 화료율이 10%보다 낮은 손에서는 울지 않는다." },
  dama: { name: "다마텐 우선", rule: "애매하면 리치하지 않는다." },
  chase: { name: "1위면 속도, 아니면 타점", rule: "지금 1위면 화료율, 2위 아래면 타점이 높은 쪽." },
  kan: { name: "깡 우선", rule: "리치한 상대가 없고 샹텐이 늦어지지 않으면 깡한다. 멘젠을 깨는 깡은 하지 않는다." },
  noRiver: { name: "약점: 버림패를 안 본다", rule: "상대의 버림패(카와)와 리치를 모르고 판단한다. 애매하지 않아도 틀린다." },
  noRiichi: { name: "약점: 리치를 모른다", rule: "버림패는 보지만 상대가 리치한 것을 모른다. 애매하지 않아도 틀린다." },
};
function labelOf(style: string): { name: string; rule: string } {
  const [id, width] = style.split("@") as [string, string?];
  const { name, rule } = LABELS[id]!;
  return { name: width === undefined ? name : `${name} (폭 ${width})`, rule };
}
const WEAK = new Set(["noRiver", "noRiichi"]);
const YAKU: Partial<Record<YakuId, string>> = {
  riichi: "리치", doubleRiichi: "더블리치", ippatsu: "잇파츠", menzenTsumo: "멘젠쯔모", pinfu: "핑후", tanyao: "탕야오", iipeikou: "이페코",
  yakuhaiSeat: "야쿠하이(자풍)", yakuhaiRound: "야쿠하이(장풍)", yakuhaiHaku: "야쿠하이 백", yakuhaiHatsu: "야쿠하이 발", yakuhaiChun: "야쿠하이 중",
  rinshan: "린샨", chankan: "창깡", haitei: "하이테이", houtei: "호테이", chanta: "찬타", ittsuu: "잇츠", sanshokuDoujun: "산쇼쿠도준",
  sanshokuDoukou: "산쇼쿠도코", sankantsu: "산깡츠", toitoi: "또이또이", sanankou: "산안코", shousangen: "쇼산겐", honroutou: "혼로토",
  chiitoitsu: "치또이츠", junchan: "준찬", honitsu: "혼이츠", ryanpeikou: "량페코", chinitsu: "친이츠",
};
const GROUP_NAMES: Record<string, string> = {
  riichi: "리치", pinfu: "핑후", tanyao: "탕야오", yakuhai: "야쿠하이", menzenTsumo: "멘젠쯔모", ippatsu: "잇파츠", iipeikou: "이페코", flush: "혼이츠·친이츠",
  toitoi: "또이또이", chiitoitsu: "치또이츠", straight: "산쇼쿠도준·잇츠", outside: "찬타·준찬", sanankou: "산안코",
};
type Format = "percent" | "points" | "rank" | "count";
const MAIN: [metric: string, name: string, format: Format][] = [
  ["rank", "평균 순위", "rank"], ["place1", "1위", "percent"], ["place2", "2위", "percent"], ["place3", "3위", "percent"], ["place4", "4위", "percent"],
  ["winRate", "화료율", "percent"], ["winPoints", "평균 타점", "points"], ["dealInRate", "방총률", "percent"], ["lossPoints", "평균 방총점", "points"],
  ["riichiRate", "리치율", "percent"], ["callRate", "후로율", "percent"], ["damaRate", "다마텐률", "percent"], ["kans", "국당 깡", "count"],
  ["deviation", "다르게 고름", "percent"], ["drawTenpai", "류쿄쿠 때 텐파이", "percent"],
];
const WINS: [metric: string, name: string, format: Format][] = [
  ["winRiichi", "리치", "percent"], ["winDama", "다마텐", "percent"], ["winOpen", "후로", "percent"], ["tsumo", "쯔모", "percent"], ["dora", "도라 장수", "count"],
  ["han1", "1판", "percent"], ["han2", "2판", "percent"], ["han3", "3판", "percent"], ["han4", "4판", "percent"], ["han5", "5판~", "percent"],
];
const RARE = 10;

const matches = readMatches(join(dataDir, "play"));
const { styles, pairs } = report(matches);
const files = (kind: string) => (existsSync(join(dataDir, kind)) ? filesIn(join(dataDir, kind)) : []);
const scenes = files("scenes").flatMap((file) => readJsonLines<Scene>(file));
const overlaps = new Map<string, Overlap>();
for (const row of files("overlap").flatMap((file) => readJsonLines<Overlap>(file))) {
  const known = overlaps.get(`${row.a}/${row.b}`);
  if (known) { known.either += row.either; known.same += row.same; } else overlaps.set(`${row.a}/${row.b}`, { ...row });
}

const show = (value: number, format: Format) => {
  if (!Number.isFinite(value)) return "-";
  if (format === "percent") return `${(value * 100).toFixed(1)}%`;
  return format === "points" ? String(Math.round(value)) : value.toFixed(2);
};

const HONORS = ["Ton", "Nan", "Shaa", "Pei", "Haku", "Hatsu", "Chun"];
const SUITS: Record<string, string> = { m: "Man", p: "Pin", s: "Sou" };
function imageOf(tile: TileFace): string {
  const kind = kindOf(tile);
  if (kind >= 27) return HONORS[kind - 27]!;
  return `${SUITS[tile[1]!]}${(kind % 9) + 1}${tile[0] === "0" ? "-Dora" : ""}`;
}
function nameOf(tile: TileFace): string {
  const kind = kindOf(tile);
  if (kind >= 27) return ["동", "남", "서", "북", "백", "발", "중"][kind - 27]!;
  return `${tile[0] === "0" ? "적" : ""}${(kind % 9) + 1}${{ m: "만", p: "통", s: "삭" }[tile[1]!]}`;
}
const img = (tile: TileFace, className = "") => `<img class="t ${className}" src="tiles/${imageOf(tile)}.svg" alt="${nameOf(tile)}" title="${nameOf(tile)}">`;
const back = `<img class="t" src="tiles/Back.svg" alt="뒷면">`;

function meldHtml({ type, tiles, calledTile }: Meld): string {
  if (type === "ankan") return `<span class="meld">${back}${tiles.slice(1, 3).map((tile) => img(tile)).join("")}${back}</span>`;
  const index = calledTile === null ? -1 : tiles.indexOf(calledTile);
  return `<span class="meld">${tiles.map((tile, i) => img(tile, i === index ? "called" : "")).join("")}</span>`;
}

function stepText(steps: Action[], respondingTo: PlayerView["respondingTo"]): string {
  return steps.map((step) => {
    switch (step.type) {
      case "discard": return `${step.riichi ? "리치, " : ""}${nameOf(step.tile)} 버리기`;
      case "pon": return `${nameOf(respondingTo!.tile)} 퐁`;
      case "chi": return `${nameOf(respondingTo!.tile)} 치(${step.use.map(nameOf).join(", ")})`;
      case "ankan": return `${nameOf(faceOf(step.kind))} 안깡`;
      case "kakan": return `${nameOf(step.tile)} 가깡`;
      case "minkan": return `${nameOf(respondingTo!.tile)} 대명깡`;
      case "pass": return "스루";
      case "tsumo": return "쯔모";
      case "ron": return "론";
      case "kyuushu": return "구종구패";
    }
  }).join(", ");
}

const subject = (player: PlayerIndex, me: PlayerIndex) => (player === me ? "내가" : `${seatName(player, me)}${player === (me + 2) % 4 ? "이" : "가"}`);
const seatName = (player: PlayerIndex, me: PlayerIndex) => ["나", "하가", "대면", "상가"][(player - me + 4) % 4]!;

function winText(win: WinRecord): string {
  const { value } = win;
  const dora = value.dora.dora + value.dora.red + value.dora.ura;
  const yaku = value.yakuman > 0 ? ["역만"] : [...value.yaku.map(({ id }) => YAKU[id] ?? id), ...(dora > 0 ? [`도라 ${dora}`] : [])];
  return `${pointsOf(win)}점(${yaku.join(", ")})`;
}

function endText({ outcome, deltas }: RoundResult, me: PlayerIndex): string {
  const delta = `<b class="${deltas[me] > 0 ? "plus" : deltas[me] < 0 ? "minus" : ""}">${deltas[me] > 0 ? "+" : ""}${deltas[me]}</b>`;
  if (outcome.type === "exhaustive") return `${delta} 류쿄쿠, ${outcome.tenpai[me] ? "텐파이" : "노텐"}`;
  if (outcome.type === "abort") return `${delta} 도중류쿄쿠`;
  const wins = outcome.wins.map((win) => {
    const how = win.from === null ? "쯔모" : `${seatName(win.from, me)}에게서 론`;
    if (win.from === me) return `${seatName(win.winner, me)}에게 쏘였다. ${winText(win)}`;
    return `${subject(win.winner, me)} ${how}. ${winText(win)}`;
  });
  return `${delta} ${wins.join(" / ")}`;
}

function finalHand({ outcome }: RoundResult, me: PlayerIndex): string {
  if (outcome.type !== "win") return "";
  return outcome.wins.map((win) => `<div class="hand small"><span class="who">${seatName(win.winner, me)}의 화료</span>${sortTiles(win.hand.concealed).map((tile) => img(tile)).join("")}<span class="gap"></span>${img(win.tile, "won")}${win.hand.melds.map(meldHtml).join("")}</div>`).join("");
}

function sceneHtml({ view, deviation: { top, pick }, actual, instead, seats }: Scene, title: string): string {
  const { me, players, hand, drawn, respondingTo, dealer, scores } = view;
  const order = [0, 1, 2, 3].map((step) => ((me + step) % 4) as PlayerIndex);
  const tileOf = (steps: Action[]) => steps.flatMap((step) => (step.type === "discard" ? [step.tile] : []))[0] ?? null;
  const [picked, preferred] = [tileOf(pick.steps), tileOf(top.steps)];
  const marks = { picked: false, preferred: false };
  const mark = (tile: TileFace) => {
    const classes: string[] = [];
    if (tile === picked && !marks.picked) { marks.picked = true; classes.push("picked"); }
    if (tile === preferred && !marks.preferred) { marks.preferred = true; classes.push("preferred"); }
    return img(tile, classes.join(" "));
  };
  const drawnHtml = drawn ? `<span class="gap"></span>${mark(drawn.tile)}` : "";
  const handHtml = sortTiles(hand.concealed).map(mark).join("");
  const seatHtml = order.map((player) => {
    const { river, melds, riichi } = players[player];
    const wind = ["친", "난차", "샤차", "페차"][(player - dealer + 4) % 4];
    const tiles = river.map((tile) => img(tile.tile, [tile.riichi ? "riichi" : "", tile.calledBy === null ? "" : "taken", respondingTo?.seq === tile.seq ? "asked" : ""].join(" "))).join("");
    return `<div class="seat${player === me ? " me" : ""}"><div class="who">${seatName(player, me)} <span>${wind} ${scores[player]}${riichi.status === "none" ? "" : ' <b class="call">리치</b>'}<br>${labelOf(seats[player]!).name}</span></div><div class="river">${tiles || "<i>없음</i>"}</div>${player === me ? "" : melds.map(meldHtml).join("")}</div>`;
  }).join("");
  const rows: [string, (f: NonNullable<typeof top.forecast>) => number | null, Format][] = [
    ["화료율", (f) => f.win, "percent"], ["방총률", (f) => f.dealIn, "percent"], ["지금 이 패의 방총률", (f) => f.dealInNow, "percent"], ["화료했을 때 타점", (f) => f.points, "points"], ["대국 1위 확률", (f) => f.top, "percent"],
  ];
  const cell = (choice: typeof top, of: (typeof rows)[number]) => (choice.forecast ? show(of[1](choice.forecast) ?? NaN, of[2]) : "엔진이 못 잼");
  const difference = (of: (typeof rows)[number]) => {
    if (!pick.forecast || !top.forecast) return "-";
    const [mine, theirs] = [of[1](pick.forecast), of[1](top.forecast)];
    if (mine === null || theirs === null) return "-";
    const gap = mine - theirs;
    const text = of[2] === "percent" ? `${(gap * 100).toFixed(1)}%p` : String(Math.round(gap));
    return gap > 0 ? `+${text}` : text;
  };
  const turn = players[me].river.length + 1;
  return `<article class="scene"><h4>${title}</h4>
<p class="where">${view.roundWind === 0 ? "동" : "남"}${view.roundNumber}국 ${view.honba}본장, ${turn}순째, 남은 패산 ${view.wallCount}장. 도라 ${view.doraIndicators.map((tile) => img(faceOf(doraKindOf(tile)))).join("")}</p>
<div class="seats">${seatHtml}</div>
${respondingTo ? `<p class="where">${subject(respondingTo.from, me)} ${nameOf(respondingTo.tile)}${nameOf(respondingTo.tile) === "서" ? "를" : "을"} 버렸다</p>` : ""}
<div class="hand">${handHtml}${drawnHtml}${hand.melds.map(meldHtml).join("")}</div>
<div class="scroll"><table class="compare"><tr><th></th><th class="pickhead">고른 수</th><th class="tophead">엔진 1순위</th><th>차이</th></tr>
<tr><th>행동</th><td>${stepText(pick.steps, respondingTo)}</td><td>${stepText(top.steps, respondingTo)}</td><td>${pick.gap === null ? "-" : `평가 -${pick.gap.toFixed(2)}`}</td></tr>
${rows.map((row) => `<tr><th>${row[0]}</th><td>${cell(pick, row)}</td><td>${cell(top, row)}</td><td>${difference(row)}</td></tr>`).join("")}</table></div>
<p><b>실제 결말</b> ${endText(actual, me)}</p>${finalHand(actual, me)}
<p><b>이 한 수만 엔진대로 두었다면</b> ${endText(instead, me)}</p></article>`;
}

const change = ({ actual, instead, view: { me } }: Scene) => actual.deltas[me] - instead.deltas[me];

function scenesHtml(style: string): string {
  const own = scenes.filter((scene) => scene.style === style);
  if (own.length === 0) return "<p>장면이 없다.</p>";
  const sorted = [...own].sort((a, b) => change(b) - change(a));
  const best = change(sorted[0]!) > 0 ? sorted[0]! : null;
  const worst = change(sorted.at(-1)!) < 0 ? sorted.at(-1)! : null;
  // 결과로 고르지 않은 장면도 하나 보여 준다. scenes는 이미 무작위 순서다.
  const plain = own.find((scene) => scene !== best && scene !== worst && change(scene) === 0) ?? own.find((scene) => scene !== best && scene !== worst);
  const [better, worse] = [own.filter((scene) => change(scene) > 0).length, own.filter((scene) => change(scene) < 0).length];
  return `<p>다르게 고른 장면 ${own.length}개를 무작위로 뽑아, 그 한 수만 엔진대로 바꿔 같은 패산으로 다시 두었다. 이득 ${better}개, 손해 ${worse}개, 같음 ${own.length - better - worse}개. 아래는 그중 셋이다.</p>
${plain ? sceneHtml(plain, change(plain) === 0 ? "결과가 달라지지 않은 국" : "무작위로 고른 국") : ""}${best ? sceneHtml(best, `이득을 본 국 (엔진대로보다 +${change(best)}점)`) : ""}${worst ? sceneHtml(worst, `손해를 본 국 (엔진대로보다 ${change(worst)}점)`) : ""}`;
}

const styleOf = (style: string) => styles.find((row) => row.style === style)!;
function table(columns: [string, string, Format][], extra: (style: string) => string, extraHead: string): string {
  return `<div class="scroll"><table class="stats"><tr><th>성향</th>${extraHead}${columns.map(([, name]) => `<th>${name}</th>`).join("")}</tr>
${styles.map(({ style, metrics }) => `<tr><th><a href="#${style}">${labelOf(style).name}</a></th>${extra(style)}${columns.map(([metric, , format]) => {
    const { value, low, high, differs, count } = metrics[metric]!;
    if (metric.startsWith("yaku:") && isRare(metric)) return `<td>${count}회</td>`;
    return `<td class="${differs ?? ""}">${show(value, format)}<small>${show(low, format)}~${show(high, format)}</small></td>`;
  }).join("")}</tr>`).join("")}</table></div>`;
}
const isRare = (metric: string) => styles.every(({ style, metrics }) => style === "base" || metrics[metric]!.count < RARE);

export function verdictOf(style: string): string {
  if (style === "base") return "기준";
  const { rank, place4 } = styleOf(style).metrics as Record<string, { value: number; low: number; high: number }>;
  if (WEAK.has(style)) return "약점(판정 안 함)";
  return rank!.low > 2.7 || place4!.low > 0.32 ? "탈락" : "아직 모름";
}

function featuresHtml(style: string): string {
  const { metrics, wins } = styleOf(style);
  const base = styleOf("base").metrics;
  const named = [...MAIN, ...WINS.map(([metric, name, format]): (typeof MAIN)[number] => [metric, `화료 가운데 ${name}`, format]), ...Object.entries(GROUP_NAMES).map(([id, name]): (typeof MAIN)[number] => [`yaku:${id}`, `난 역 ${name}`, "percent"])];
  const found = named.filter(([metric]) => metric !== "deviation" && metrics[metric]!.differs);
  const list = found.map(([metric, name, format]) => `<li>${name} <b>${show(metrics[metric]!.value, format)}</b> (기준 ${show(base[metric]!.value, format)})</li>`).join("");
  const top = Object.entries(GROUP_NAMES).map(([id, name]) => ({ name, metric: metrics[`yaku:${id}`]! })).sort((a, b) => b.metric.count - a.metric.count).slice(0, 5);
  return `<div class="two"><div><h4>기준과 뚜렷이 다른 숫자</h4>${style === "base" ? "<p>비교의 기준이다.</p>" : list ? `<ul>${list}</ul>` : "<p>오차를 넘는 차이가 없다.</p>"}</div>
<div><h4>자주 난 역 (화료 ${wins}회)</h4><ol>${top.map(({ name, metric }) => `<li>${name} ${show(metric.value, "percent")} (${metric.count}회)</li>`).join("")}</ol></div></div>`;
}

const widthOf = (style: string) => {
  const found = settingOf(style);
  return found.kind === "leaning" ? `폭 ${found.width}` : found.kind === "kan" ? "폭 없음(규칙)" : found.kind === "blindness" ? "폭 없음(정보를 가림)" : "폭 0";
};
const yakuColumns = Object.entries(GROUP_NAMES).filter(([id]) => id in YAKU_GROUPS).map(([id, name]): [string, string, Format] => [`yaku:${id}`, name, "percent"]);
const summaryFile = join(dataDir, "summary.html");
const summary = existsSync(summaryFile) ? readFileSync(summaryFile, "utf8") : "";
const overlapRows = [...overlaps.values()].map((row) => ({ ...row, share: row.same / row.either })).sort((a, b) => b.share - a.share).slice(0, 8);

const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>성향별 대전 결과</title>
<style>
:root{--bg:#f5f4ef;--card:#fff;--ink:#22282a;--dim:#667074;--line:#d9d8cf;--up:#b3401f;--down:#1c5f9e;--pick:#d4570f;--top:#1b7a55}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 system-ui,"Noto Sans KR",sans-serif}main{max-width:1180px;margin:0 auto;padding:24px 16px 80px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:22px;margin:40px 0 8px}h3{font-size:21px;margin:0}h4{font-size:17px;margin:14px 0 6px}a{color:inherit}p{margin:8px 0}
nav{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}nav a{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:4px 10px;text-decoration:none;font-size:15px}
.scroll{overflow-x:auto}table{border-collapse:collapse;background:var(--card);font-variant-numeric:tabular-nums}th,td{border:1px solid var(--line);padding:5px 9px;text-align:right;white-space:nowrap}th{font-weight:600;text-align:left}
.stats th:first-child{position:sticky;left:0;background:var(--card)}.stats small{display:block;color:var(--dim);font-size:12px}.up{color:var(--up);font-weight:700}.down{color:var(--down);font-weight:700}
.style{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:18px;margin:22px 0}.dim,.where{color:var(--dim)}.where .t{width:24px;vertical-align:middle}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:8px 28px}ul,ol{margin:4px 0;padding-left:22px}
.scene{border-top:1px solid var(--line);padding-top:10px;margin-top:20px}.t{width:32px;height:auto;display:inline-block;background:#fffdf6;border-radius:3px;box-shadow:0 0 0 1px #b9b6a8;margin:1px}
.seats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.seat{border:1px solid var(--line);border-radius:8px;padding:8px}.seat.me{border-color:var(--ink)}.seat .t{width:25px}.river{display:grid;grid-template-columns:repeat(6,29px);align-items:center;min-height:38px}
.who{font-weight:700;font-size:15px;margin-right:8px}.who span{font-weight:400;color:var(--dim);font-size:13px}.call{color:var(--up)}.riichi{transform:rotate(90deg) scale(.82)}.taken{opacity:.35}.asked{box-shadow:0 0 0 3px #c9a100}.called{transform:rotate(90deg) scale(.82)}
.hand{margin:12px 0;padding-top:20px;display:flex;flex-wrap:wrap;align-items:end}.hand .t{width:40px;position:relative}.hand.small{padding-top:0;align-items:center}.hand.small .t{width:27px}.gap{width:12px}.meld{margin-left:12px;display:inline-flex}
.picked{box-shadow:0 0 0 3px var(--pick);z-index:1}.preferred{box-shadow:0 0 0 3px var(--top);z-index:1}.picked.preferred{box-shadow:0 0 0 3px var(--pick),0 0 0 6px var(--top)}.won{box-shadow:0 0 0 2px var(--ink)}.compare{width:min(100%,640px)}.compare td,.compare th{white-space:normal}.pickhead{color:var(--pick)}.tophead{color:var(--top)}.plus{color:var(--top)}.minus{color:var(--up)}
@media(max-width:860px){.seats{grid-template-columns:repeat(2,1fr)}}@media(max-width:480px){body{font-size:16px}.river{grid-template-columns:repeat(6,1fr)}.seat .t{width:100%;max-width:25px}.hand .t{width:22px;margin:0 .5px}.style{padding:12px}}
</style><main><h1>성향별 대전 결과</h1>
<p class="dim">추천 엔진에 성향을 섞은 CPU 넷이 동풍전 ${matches.length}판, ${matches.reduce((sum, match) => sum + match.rounds.length, 0)}국을 두었다. ${styleOf("base").matches > matches.length ? "성향 하나와 성향 없는 기준 엔진 셋이 한 탁자에 앉았다." : "탁자마다 한 자리는 성향 없는 기준 엔진이다."} 가설을 확인하는 규모라 순위는 아직 믿기 어렵다.</p>
<nav>${styles.map(({ style }) => `<a href="#${style}">${labelOf(style).name}</a>`).join("")}</nav>
${summary}
<h2>비교표</h2>
<p>작은 글씨는 95% 오차 범위다. <span class="up">붉은색</span>은 기준보다 뚜렷이 높고 <span class="down">파란색</span>은 뚜렷이 낮은 값이다(99% 범위). 색이 없으면 차이가 있다고 말할 수 없다. 판정은 평균 순위 2.7과 4위 32%를 기준으로, 오차 범위 전체가 기준을 벗어났을 때만 탈락이다. 상대가 섞여 있고 판이 적어 통과인지는 아직 정할 수 없다.</p>
${table(MAIN, (style) => `<td>${styleOf(style).matches}</td><td>${verdictOf(style)}</td>`, "<th>판</th><th>판정</th>")}
<p class="dim">화료율, 방총률, 리치율, 후로율은 국마다 센 비율이다. 다마텐률은 울지 않고 텐파이인 채로 패를 버리고 끝까지 리치하지 않은 국의 비율이다. 다르게 고름은 선택지가 둘 이상인 결정 가운데 엔진 1순위와 다른 비율이다. 타점은 본장과 공탁을 뺀 값이다.</p>
<h2>어떻게 화료했나</h2><p>분모는 화료 수다. 도라 장수는 적도라와 뒷도라를 더한 평균이다.</p>
${table(WINS, (style) => `<td>${styleOf(style).wins}</td>`, "<th>화료</th>")}
<h2>난 역</h2><p>분모는 화료 수다. 한 번의 화료에 역이 여럿 붙으므로 더하면 100%가 넘는다. 드문 역은 횟수만 적었다.</p>
${table(yakuColumns, (style) => `<td>${styleOf(style).wins}</td>`, "<th>화료</th>")}
${overlapRows.length > 0 ? `<h2>서로 비슷한 성향</h2><p>같은 국면을 보여 주었을 때, 둘 중 하나라도 엔진과 다르게 고른 결정 가운데 둘이 똑같이 고른 비율이다. 높은 순서다.</p>
<div class="scroll"><table><tr><th>성향</th><th>성향</th><th>똑같이 고름</th><th>통계로 뚜렷이 다른 항목</th></tr>${overlapRows.map(({ a, b, share }) => `<tr><th>${labelOf(a).name}</th><th>${labelOf(b).name}</th><td>${show(share, "percent")}</td><td>${pairs.find((pair) => pair.a === a && pair.b === b)?.differing.length ?? 0}개</td></tr>`).join("")}</table></div>` : ""}
<h2>성향마다</h2><p>패보의 <span class="pickhead"><b>주황 테두리</b></span>는 실제로 고른 패, <span class="tophead"><b>초록 테두리</b></span>는 엔진 1순위다. 옆으로 누운 패는 리치 선언패, 흐린 패는 남이 울어 간 패다. 확률은 모두 엔진의 추정이다. 결말의 증감에는 본장과 리치봉도 들어 있다. 한 국의 결말은 운이 커서, 이득이나 손해 한 번으로 성향의 좋고 나쁨을 알 수는 없다.</p>
${styles.map(({ style }) => `<section class="style" id="${style}"><h3>${labelOf(style).name}</h3><p>${labelOf(style).rule} <span class="dim">${widthOf(style)}, 다르게 고름 ${show(styleOf(style).metrics.deviation!.value, "percent")}, 판정: ${verdictOf(style)}</span></p>${featuresHtml(style)}${style === "base" ? "" : scenesHtml(style)}</section>`).join("")}
<p class="dim">패 그림: FluffyStuff/riichi-mahjong-tiles</p></main></html>`;

mkdirSync(join(outDir, "tiles"), { recursive: true });
for (const name of readdirSync(TILES_DIR)) copyFileSync(join(TILES_DIR, name), join(outDir, "tiles", name));
writeFileSync(join(outDir, "index.html"), html);
writeFileSync(join(dataDir, "report.json"), JSON.stringify({ styles: styles.map((row) => ({ ...row, verdict: verdictOf(row.style) })), pairs, overlaps: [...overlaps.values()] }, null, 1));
