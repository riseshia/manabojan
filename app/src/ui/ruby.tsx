import { Fragment, type ReactNode } from "react";

export function term(text: string, reading?: string | null): ReactNode {
  return reading ? <ruby>{text}<rt>{reading}</rt></ruby> : text;
}

/** 「[刻子 コーツ]の基本」のように、読みを付ける語だけを囲んだ文を組む */
export function rich(text: string): ReactNode {
  return text.split(/(\[[^\]]+\])/).map((part, i) => {
    // 韓国語の語には空白が入ることがあるので、最後の空白から後ろを読みとする
    const gap = part.startsWith("[") ? part.lastIndexOf(" ") : -1;
    return <Fragment key={i}>{gap < 0 ? part : term(part.slice(1, gap), part.slice(gap + 1, -1))}</Fragment>;
  });
}
