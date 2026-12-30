import { useEffect, useState } from "react";

export function useShift() {
  const [isShift, setShift] = useState(false);
  useEffect(() => {
    // Pointer events resync the state when the key was released inside a dialog or another window.
    const sync = (event: KeyboardEvent | PointerEvent) => setShift(event.shiftKey);
    const release = () => setShift(false);
    const events = ["keydown", "keyup", "pointermove"] as const;
    for (const type of events) window.addEventListener(type, sync);
    window.addEventListener("blur", release);
    return () => {
      for (const type of events) window.removeEventListener(type, sync);
      window.removeEventListener("blur", release);
    };
  }, []);
  return isShift;
}
