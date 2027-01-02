/** 五つの整数の組に、出てきた順の番号を付けるハッシュ表。文字列のキーは作るだけで展開の時間の大半を使う */
const FIELDS = 5;

export class KeyTable {
  size = 0;
  /** 番号 × 5 + 項目 */
  fields = new Int32Array((1 << 12) * FIELDS);
  /** 直前のidOfが新しい番号を付けたか */
  isNew = false;
  #slots = new Int32Array(1 << 13);
  #mask = (1 << 13) - 1;

  idOf(a: number, b: number, c: number, d: number, e: number): number {
    const slot = this.#slotOf(a, b, c, d, e);
    const known = this.#slots[slot]!;
    this.isNew = known === 0;
    if (known > 0) return known - 1;
    const id = this.size++;
    this.#slots[slot] = id + 1;
    const { fields } = this;
    const at = id * FIELDS;
    fields[at] = a;
    fields[at + 1] = b;
    fields[at + 2] = c;
    fields[at + 3] = d;
    fields[at + 4] = e;
    if (this.size * FIELDS === fields.length) this.#grow();
    return id;
  }

  /** 番号を付けずに探す。なければ-1 */
  find(a: number, b: number, c: number, d: number, e: number): number {
    return this.#slots[this.#slotOf(a, b, c, d, e)]! - 1;
  }

  #slotOf(a: number, b: number, c: number, d: number, e: number): number {
    let hash = Math.imul(a, 0x9e3779b1) ^ b;
    hash = Math.imul(hash ^ (hash >>> 15), 0x85ebca6b) ^ c;
    hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35) ^ d;
    hash = Math.imul(hash ^ (hash >>> 16), 0x27d4eb2f) ^ e;
    hash = Math.imul(hash ^ (hash >>> 15), 0x165667b1);
    let slot = (hash ^ (hash >>> 16)) & this.#mask;
    const { fields } = this;
    for (;;) {
      const id = this.#slots[slot]! - 1;
      if (id < 0) return slot;
      const at = id * FIELDS;
      if (fields[at] === a && fields[at + 1] === b && fields[at + 2] === c && fields[at + 3] === d && fields[at + 4] === e) return slot;
      slot = (slot + 1) & this.#mask;
    }
  }

  #grow(): void {
    const old = this.fields;
    this.fields = new Int32Array(old.length * 2);
    this.fields.set(old);
    this.#slots = new Int32Array(this.#slots.length * 2);
    this.#mask = this.#slots.length - 1;
    for (let id = 0; id < this.size; id++) {
      const at = id * FIELDS;
      this.#slots[this.#slotOf(old[at]!, old[at + 1]!, old[at + 2]!, old[at + 3]!, old[at + 4]!)] = id + 1;
    }
  }
}

/** 終わりに足していく整数の列 */
export class IntList {
  size = 0;
  data: Int32Array;

  constructor(capacity = 1 << 12) {
    this.data = new Int32Array(capacity);
  }

  push(value: number): void {
    if (this.size === this.data.length) {
      const old = this.data;
      this.data = new Int32Array(old.length * 2);
      this.data.set(old);
    }
    this.data[this.size++] = value;
  }
}
