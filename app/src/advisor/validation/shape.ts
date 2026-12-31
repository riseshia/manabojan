import { improvingKinds, shantenOf } from "./fastHand";
import { randomFrom } from "./rollout";

/** widthは受け入れの枚数。upgradeCountとupgradedWidthは、シャンテンはそのままで手が広がるツモの枚数と、広がったあとの受け入れ */
export type ShapeRecord = { shanten: number; width: number; hasArrived: boolean; upgradeCount: number; upgradedWidth: number; unseen: number; /** 一つ手前のシャンテンを抜けるときの受け入れ */ previousWidth: number }[];

/** 受け入れが最も多い牌を切って一人で打ち、シャンテンごとに、手がどれだけ広く、どれだけの頻度でさらに広がるかを測る */
export function measureShape(seed: number): ShapeRecord {
  const random = randomFrom(seed);
  const unseen = new Uint8Array(34).fill(4);
  const counts = new Uint8Array(34);
  let left = 136;
  const draw = () => {
    let pick = Math.floor(random() * left--);
    let kind = 0;
    while (pick >= unseen[kind]!) pick -= unseen[kind++]!;
    unseen[kind]!--;
    return kind;
  };
  const widthOf = (shanten: number) => improvingKinds(counts, shanten).reduce((sum, kind) => sum + unseen[kind]!, 0);

  function bestDiscard(): { kind: number; shanten: number; width: number } {
    let best = { kind: -1, shanten: 99, width: -1 };
    for (let kind = 0; kind < 34; kind++) {
      if (counts[kind] === 0) continue;
      counts[kind]!--;
      const shanten = shantenOf(counts);
      if (shanten <= best.shanten) {
        const width = widthOf(shanten);
        if (shanten < best.shanten || width > best.width) best = { kind, shanten, width };
      }
      counts[kind]!++;
    }
    return best;
  }

  for (let i = 0; i < 13; i++) counts[draw()]!++;
  const records: ShapeRecord = [];
  let previous = { shanten: 99, width: 0 };
  for (let turn = 1; turn <= 17; turn++) {
    counts[draw()]!++;
    // ほかの人が捨てた3枚も見えるようになる。
    for (let other = 0; other < 3; other++) draw();
    const { kind, shanten, width } = bestDiscard();
    counts[kind]!--;
    const hasArrived = shanten < previous.shanten;
    if (shanten <= 0) {
      records.push({ shanten, width, hasArrived, upgradeCount: 0, upgradedWidth: 0, unseen: left, previousWidth: previous.width });
      break;
    }
    let upgradeCount = 0;
    let widths = 0;
    for (let drawn = 0; drawn < 34; drawn++) {
      const count = unseen[drawn]!;
      if (count === 0 || counts[drawn]! >= 4) continue;
      counts[drawn]!++;
      unseen[drawn]!--;
      const next = bestDiscard();
      unseen[drawn]!++;
      counts[drawn]!--;
      if (next.shanten !== shanten || next.width <= width + 1) continue;
      upgradeCount += count;
      widths += count * next.width;
    }
    records.push({ shanten, width, hasArrived, upgradeCount, upgradedWidth: upgradeCount ? widths / upgradeCount : 0, unseen: left, previousWidth: previous.width });
    previous = { shanten, width };
  }
  return records;
}
