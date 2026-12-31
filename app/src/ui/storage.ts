/** ブラウザーに残した値。保存を禁じた環境では、読むだけでも例外になる */
export function readSaved(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 容量が足りないときや、保存を禁じた環境では残さない。いまの画面ではそのまま使える */
export function writeSaved(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
