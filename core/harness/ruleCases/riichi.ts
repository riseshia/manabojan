import { expectEqual, Scene } from "../scene.ts";
import type { WallPlan } from "../tiles.ts";
import type { RuleCase } from "./ruleCase.ts";
import { TANPIN_36P, TANPIN_36P_OTHER } from "./ruleCase.ts";

const JUNK_A = "369m39p258s11667z";
const JUNK_B = "147m258p147s1234z";
const JUNK_C = "258m147p147s2345z";

const lateRiichi: WallPlan = { hands: [JUNK_A, TANPIN_36P, TANPIN_36P_OTHER, JUNK_B], draws: "9m9p9s9m", dora: "6z" };
export const RIICHI_CASES: RuleCase[] = [
  {
    title: "リーチ: 宣言牌にロンならリーチ棒は出さない",
    run(core) {
      const scene = new Scene(core, {
        hands: ["111999m789p112z3p", "147m369p147s1234z", "258m147p258s2345z", TANPIN_36P], draws: "1z", dora: "6z",
      }).discard(0, "3p", { riichi: true }).act(3, { type: "ron" });
      const { deltas, deposits } = scene.result();
      expectEqual({ deltas, deposits }, { deltas: [-2000, 0, 0, 2000], deposits: 0 }, "結果");
    },
  },
  {
    title: "リーチ: 1000点未満なら宣言できない",
    run(core) {
      const plan: WallPlan = { hands: [TANPIN_36P, JUNK_A, JUNK_B, JUNK_C], draws: "9p", dora: "6z" };
      expectEqual(new Scene(core, plan, { scores: [900, 25000, 25000, 49100] }).canRiichi(0), false, "900点");
      const scene = new Scene(core, plan, { scores: [1000, 25000, 25000, 49000] });
      scene.discard(0, "9p", { riichi: true, tsumogiri: true }).passAll();
      const { scores, deposits } = scene.view(0);
      expectEqual({ scores, deposits }, { scores: [0, 25000, 25000, 49000], deposits: 1 }, "リーチ後");
    },
  },
  {
    title: "リーチ: 残りツモが4枚なら可、3枚なら不可",
    unverifiedRule: "リーチに必要な残りツモ数",
    run(core) {
      const scene = new Scene(core, lateRiichi).idle(65).passAll();
      expectEqual({ player: scene.deciders(), wallCount: scene.view(1).wallCount, riichi: scene.canRiichi(1) }, { player: [1], wallCount: 4, riichi: true }, "4枚");
      scene.idle().passAll();
      expectEqual({ player: scene.deciders(), wallCount: scene.view(2).wallCount, riichi: scene.canRiichi(2) }, { player: [2], wallCount: 3, riichi: false }, "3枚");
    },
  },
  {
    title: "ダブルリーチ: 最初の打牌で、それまでに鳴きがないときのみ",
    run(core) {
      const first = new Scene(core, lateRiichi).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).passAll();
      expectEqual(first.view(0).players[1].riichi, { status: "accepted", double: true, ippatsu: true }, "第一巡");
      const called = new Scene(core, {
        hands: ["369m39p258s15667z", TANPIN_36P, "147m258p147s2345z", "258m147p147s1123z"], draws: "9m9p9s9m", dora: "6z",
      }).discard(0, "1z").act(3, { type: "pon", use: ["1z", "1z"] }).discard(3, "2z").idle();
      called.discard(1, "9s", { riichi: true, tsumogiri: true }).passAll();
      expectEqual(called.view(0).players[1].riichi, { status: "accepted", double: false, ippatsu: true }, "鳴いた後");
    },
  },
  {
    title: "一発: 誰かが鳴くか自分の次の打牌で消える",
    run(core) {
      const plan: WallPlan = {
        hands: [JUNK_A, TANPIN_36P, "147m258p147s3456z", "258m147p147s4455z"], draws: "9m9p9s9m9p9m", dora: "6z",
      };
      const called = new Scene(core, plan).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).discard(2, "4z");
      expectEqual(called.view(0).players[1].riichi.ippatsu, true, "鳴く前");
      called.act(3, { type: "pon", use: ["4z", "4z"] });
      expectEqual(called.view(0).players[1].riichi.ippatsu, false, "鳴いた後");
      const quiet = new Scene(core, plan).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).idle(3).passAll();
      expectEqual(quiet.view(0).players[1].riichi.ippatsu, true, "次のツモ時");
      expectEqual(quiet.idle().view(0).players[1].riichi.ippatsu, false, "次の打牌後");
    },
  },
  {
    title: "リーチ後の暗槓: 待ちが同じなら面子構成が変わってもよい",
    run(core) {
      const scene = new Scene(core, {
        hands: ["47m258p369s12344z", "111222333m45p88s", "47m147p258s12345z", "4m258p147s123566z"], draws: "9m9p9m9m7z1m", dora: "6z",
      }).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).idle(3).passAll();
      expectEqual(scene.legal(1).filter(({ type }) => type !== "discard"), [{ type: "ankan", kind: 0 }], "暗槓");
      expectEqual(scene.legal(1).filter(({ type }) => type === "discard"), [{ type: "discard", tile: "1m", tsumogiri: true, riichi: false }], "打牌はツモ切りのみ");
    },
  },
  {
    title: "リーチ後の暗槓: 待ちが変わるのは不可",
    run(core) {
      const scene = new Scene(core, {
        hands: ["47m258p369s12344z", "3334m567p567s234s", "17m147p258s12345z", "18m258p147s12566z"], draws: "9m9p9m9m7z3m", dora: "6z",
      }).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).idle(3).passAll();
      expectEqual(scene.view(1).drawn?.tile, "3m", "ツモ");
      expectEqual(scene.can(1, "ankan"), false, "暗槓");
    },
  },
  {
    title: "リーチ後の暗槓: 引いたばかりでない牌は不可",
    run(core) {
      const plan: WallPlan = {
        hands: ["47m258p369s12344z", "111123m45p567s88s", "47m147p258s12345z", "48m258p147s12566z"], draws: "9m9p9m9m7z4m", dora: "6z",
      };
      // 4萬を引いて1萬をカンすると234萬になり3-6筒待ちは変わらない。禁じる理由は引いた牌でないことだけ。
      expectEqual(new Scene(core, plan).idle().passAll().can(1, "ankan"), true, "リーチ前");
      const scene = new Scene(core, plan).idle().discard(1, "9p", { riichi: true, tsumogiri: true }).idle(3).passAll();
      expectEqual(scene.can(1, "ankan"), false, "リーチ後");
    },
  },
];
