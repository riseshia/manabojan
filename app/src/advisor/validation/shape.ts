import { improvingKinds, shantenOf } from "./fastHand";
import { randomFrom } from "./rollout";

/** width는 유효패 장수. upgrades는 샹텐은 그대로인데 손이 넓어지는 쯔모의 장수와 넓어진 뒤의 유효패 */
export type ShapeRecord = { shanten: number; width: number; hasArrived: boolean; upgradeCount: number; upgradedWidth: number; unseen: number; /** 직전 샹텐을 떠날 때의 유효패 */ previousWidth: number }[];

/** 유효패 최다로 혼자 두면서, 샹텐마다 손이 얼마나 넓고 얼마나 자주 더 넓어지는지 잰다 */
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
    // 남들이 버린 세 장도 보이게 된다.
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
