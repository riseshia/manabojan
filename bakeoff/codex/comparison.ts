import { createRequire } from "node:module";
import { test } from "vitest";
import { strictEqual } from "node:assert/strict";
import type { Hand, Meld, WinContext } from "../contract/types";
import { core } from "./index";
import { total } from "./score";
import { kind, sort } from "./hand";
import { random, shuffled, ctx } from "./fixtures";
const ref = createRequire(import.meta.url)("@kobalab/majiang-core");
function notation(h: Hand, drawn?: string) {
  const encode = (t: string) => t[1]! + t[0];
  return (
    h.concealed.map(encode).join("") +
    (drawn ? encode(drawn) : "") +
    h.melds
      .map((m) => {
        const digits = m.tiles.map((t) => t[0]).join("");
        return (
          "," +
          m.tiles[0]![1] +
          (m.type === "chi"
            ? digits[0] + "-" + digits.slice(1)
            : digits + (m.type === "ankan" ? "" : "+"))
        );
      })
      .join("")
  );
}
export function compare(seed: number, n: number) {
  test(
    "reference " + seed,
    () => {
      const next = random(seed);
      const param = ref.Util.hule_param();
      param.rule["ダブル役満あり"] = false;
      let yakuman = 0,
        kans = 0,
        open = 0,
        wins = 0,
        noYaku = 0;
      for (let i = 0; i < n; i++) {
        const wall = shuffled(next);
        const h: Hand = { concealed: sort(wall.slice(0, 13 + (i % 2))), melds: [] };
        const model = ref.Shoupai.fromString(notation(h));
        const actual = core.shanten(h);
        strictEqual(actual.min, ref.Util.xiangting(model), notation(h));
        strictEqual(actual.standard, ref.Util.xiangting_yiban(model), notation(h));
        strictEqual(actual.kokushi, ref.Util.xiangting_guoshi(model));
        strictEqual(actual.chiitoi, ref.Util.xiangting_qidui(model));
      }
      for (let i = 0; wins < n; i++) {
        const melds: Meld[] = [],
          concealed: string[] = [];
        const pool = shuffled(next);
        function take(k: number) {
          const j = pool.findIndex((t) => kind(t) === k);
          if (j < 0) throw Error("missing tile");
          return pool.splice(j, 1)[0]!;
        }
        const pair = next(34);
        concealed.push(take(pair), take(pair));
        const exposed = next(5);
        for (let j = 0; j < 4; j++) {
          const run = next(2) === 0,
            kan = j < exposed && !run && next(3) === 0;
          let keys: number[];
          do {
            const k = run ? next(3) * 9 + next(7) : next(34);
            keys = run ? [k, k + 1, k + 2] : Array<number>(kan ? 4 : 3).fill(k);
          } while (
            !keys.every((k) => pool.filter((t) => kind(t) === k).length >= (run ? 1 : keys.length))
          );
          const tiles = sort(keys.map(take));
          if (j >= exposed) {
            concealed.push(...tiles);
            continue;
          }
          const type = run ? "chi" : kan ? (next(2) ? "ankan" : "minkan") : "pon";
          melds.push({
            type,
            tiles,
            from: type === "ankan" ? null : 0,
            calledTile: type === "ankan" ? null : tiles[0]!,
            seq: null,
          });
        }
        const tile = concealed.splice(next(concealed.length), 1)[0]!;
        const h = { concealed: sort(concealed), melds };
        const tsumo = i % 2 === 0;
        const text = notation(h, tsumo ? tile : undefined);
        const x: WinContext = {
          ...ctx,
          method: tsumo ? "tsumo" : "ron",
          seatWind: ([0, 1, 2, 3] as const)[(i >> 1) % 4]!,
          roundWind: i % 16 < 8 ? 0 : 1,
          riichi: !melds.length && i % 3 ? "riichi" : "none",
          doraIndicators: [pool[0]!],
          uraIndicators: [pool[1]!],
        };
        param.menfeng = x.seatWind;
        param.zhuangfeng = x.roundWind;
        param.hupai.lizhi = x.riichi === "riichi" ? 1 : 0;
        param.baopai = [pool[0]![1]! + pool[0]![0]];
        param.fubaopai = param.hupai.lizhi ? [pool[1]![1]! + pool[1]![0]] : null;
        const expected = ref.Util.hule(
          ref.Shoupai.fromString(text),
          tsumo ? null : tile[1]! + tile[0] + "+",
          param,
        );
        const v = core.evaluateWin(h, tile, x);
        const info = () => JSON.stringify({ seed, i, text, tile, expected, v });
        if (!v.ok) {
          if (v.reason !== "noYaku" || expected?.defen) throw Error(info());
          noYaku++;
          continue;
        }
        wins++;
        if (v.yakuman) yakuman++;
        if (melds.length) open++;
        if (melds.some((m) => m.tiles.length === 4)) kans++;
        if (
          total(v) !== expected?.defen ||
          v.han !== (expected.fanshu ?? 0) ||
          v.yakuman !== (expected.damanguan ?? 0) ||
          (!v.yakuman && v.fu !== expected.fu)
        )
          throw Error(info());
        const sum = v.fuItems.reduce((n, f) => n + f.fu, 0);
        strictEqual(
          v.fu,
          sum === 25 && v.fuItems[0]?.id === "chiitoi" ? 25 : 10 * Math.ceil(sum / 10),
        );
        if (!v.yakuman)
          strictEqual(
            v.han,
            v.yaku.reduce((n, y) => n + y.han, v.dora.red + v.dora.dora + v.dora.ura),
          );
      }
      console.log({ seed, n, yakuman, kans, open, noYaku });
    },
    55000,
  );
}
