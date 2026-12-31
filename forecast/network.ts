export type Layer = { weights: Float32Array; biases: Float32Array };
/** 入力を標準化した後、隠れ層ごとにSiLUを通す全結合ニューラルネット */
export type Network = { mean: Float32Array; scale: Float32Array; layers: Layer[] };
/** 層のサイズと、平均・尺度・層ごとの重み・バイアスを連結したfloat32のbase64 */
export type PackedNetwork = { sizes: number[]; data: string };

export function unpack({ sizes, data }: PackedNetwork): Network {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const values = new Float32Array(bytes.buffer);
  let position = 0;
  const read = (length: number) => values.subarray(position, (position += length));
  const mean = read(sizes[0]!);
  const scale = read(sizes[0]!);
  const layers = sizes.slice(1).map((size, index) => ({ weights: read(size * sizes[index]!), biases: read(size) }));
  return { mean, scale, layers };
}

const INPUT_LIMIT = 6;

export function run({ mean, scale, layers }: Network, input: readonly number[]): Float64Array {
  if (input.length !== mean.length) throw new Error(`特徴量は${mean.length}個のはずが${input.length}個。重みの再学習が必要`);
  let values = Float64Array.from(input, (value, index) =>
    Math.max(-INPUT_LIMIT, Math.min(INPUT_LIMIT, (value - mean[index]!) / scale[index]!)));
  layers.forEach(({ weights, biases }, depth) => {
    const next = new Float64Array(biases.length);
    for (let row = 0; row < next.length; row++) {
      let sum = biases[row]!;
      const offset = row * values.length;
      for (let column = 0; column < values.length; column++) sum += weights[offset + column]! * values[column]!;
      next[row] = depth === layers.length - 1 ? sum : sum / (1 + Math.exp(-sum));
    }
    values = next;
  });
  return values;
}

export function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value));
}
