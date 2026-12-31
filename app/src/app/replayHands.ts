import { readSaved, writeSaved } from "../ui/storage";

const STORAGE_KEY = "majang.replayHands";

/** 振り返りで相手の手を見るか。初めは見ない */
export const areHandsSavedOpen = () => readSaved(STORAGE_KEY) === "on";

export const saveHandsOpen = (next: boolean) => writeSaved(STORAGE_KEY, next ? "on" : "off");
