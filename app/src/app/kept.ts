/** 解説を閉じたときに、その番で見ていたもの。turnは番ごとに別のもので、振り返りで前後の番へ動いて戻っても、同じにはならない */
export type Kept<Focus, Card> = { turn: object; isChoosingRiichi: boolean; selected: string | null; viewed: Focus | null; pinned: Focus | null; card: Card | null };
type Now = Pick<Kept<never, never>, "turn" | "isChoosingRiichi" | "selected">;

/** 同じ番でもう一度開いたときに戻すもの。閉じている間に牌を選び直していたら、その牌から見せるのでnull */
export function recall<Focus, Card>(kept: Kept<Focus, Card> | null, now: Now): Kept<Focus, Card> | null {
  return kept?.turn === now.turn && kept.isChoosingRiichi === now.isChoosingRiichi && kept.selected === now.selected ? kept : null;
}
