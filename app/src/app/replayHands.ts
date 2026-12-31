const STORAGE_KEY = "majang.replayHands";

/** 振り返りで相手の手を見るか。初めは見ない */
export const areHandsSavedOpen = () => localStorage.getItem(STORAGE_KEY) === "on";

export const saveHandsOpen = (next: boolean) => localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
