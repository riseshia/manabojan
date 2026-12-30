import { Component, type ReactNode } from "react";

/** 計算の解説を組み立てられなくても、対局は続けられるようにする */
export class CalculationBoundary extends Component<{ children: ReactNode; message: string }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override render() {
    return this.state.hasFailed ? <p>{this.props.message}</p> : this.props.children;
  }
}
