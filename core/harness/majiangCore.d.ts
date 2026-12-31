declare module "@kobalab/majiang-core" {
  export type Shoupai = { readonly brand: unique symbol };
  export type HuleResult = {
    hupai?: { name: string; fanshu: number | string }[];
    fu?: number;
    fanshu?: number;
    damanguan?: number;
    defen: number;
  };
  const Majiang: {
    rule(overrides?: Record<string, unknown>): Record<string, unknown>;
    Shoupai: { fromString(notation: string): Shoupai };
    Util: {
      hule(shoupai: Shoupai, ronTile: string | null, param: unknown): HuleResult | undefined;
      hule_param(param: Record<string, unknown>): unknown;
      xiangting_yiban(shoupai: Shoupai): number;
      xiangting_qidui(shoupai: Shoupai): number;
      xiangting_guoshi(shoupai: Shoupai): number;
    };
  };
  export default Majiang;
}
