// 開発用の場面を一つのブラウザーで順に開き、画像にする。使い方はREADMEにある
import { mkdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: "dist/shots" },
    base: { type: "string", default: "http://127.0.0.1:5173" },
    lang: { type: "string", default: "ja,ko" },
    size: { type: "string", default: "1280x720" },
    answer: { type: "boolean" },
    basis: { type: "boolean" },
  },
});
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright-core").then((loaded) => loaded.default ?? loaded);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
await mkdir(values.out, { recursive: true });

for (const size of values.size.split(",")) {
  const [width, height] = size.split("x").map(Number);
  // 幅の狭い窓と低い窓は、スマホとして開く
  const isPhone = Math.min(width, height) < 600;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: isPhone, isMobile: isPhone, deviceScaleFactor: isPhone ? 2 : 1 });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error("画面のエラー:", error.message));
  for (const lang of values.lang.split(",")) {
    for (const scene of positionals) {
      const isFile = scene.endsWith(".json");
      const query = new URLSearchParams({ lang });
      if (!isFile) query.set("scene", scene);
      if (values.answer) query.set("answer", "1");
      if (values.basis) query.set("basis", "1");
      const hash = isFile ? `#${encodeURIComponent(await readFile(scene, "utf8"))}` : "";
      // #だけが違う移動では読み直さないので、いったん空のページを挟む
      await page.goto("about:blank");
      await page.goto(`${values.base}/scene.html?${query}${hash}`);
      await waitForScene(page, scene);
      const file = join(values.out, `${basename(scene, ".json")}-${lang}-${size}.png`);
      await page.screenshot({ path: file });
      console.log(file);
    }
  }
  await context.close();
}
await browser.close();

/** 決まった秒数ではなく、見たいものが出るのを待つ */
async function waitForScene(page, scene) {
  if (scene === "history" || scene === "rounds") return page.waitForSelector(".historyList li");
  // 卓の画像と、開いた解説の計算が終わるまで
  await page.waitForFunction(() => document.querySelector(".table3d canvas") && !document.querySelector(".table3d-notice, .card .is-plain [role=status]"));
  if (scene === "result") await page.waitForSelector(".result");
  await page.waitForFunction(() => document.fonts.status === "loaded");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}
