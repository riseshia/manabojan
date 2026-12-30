import { Fragment, type ReactNode } from "react";

export function term(text: string, reading?: string | null): ReactNode {
  return reading ? <ruby>{text}<rt>{reading}</rt></ruby> : text;
}

/** 「[刻子 コーツ]の基本」のように、読みを付ける語だけを囲んだ文を組む */
export function rich(text: string): ReactNode {
  return text.split(/(\[[^\]]+\])/).map((part, i) => {
    const [name, reading] = part.startsWith("[") ? part.slice(1, -1).split(" ") : [part];
    return <Fragment key={i}>{term(name!, reading)}</Fragment>;
  });
}
