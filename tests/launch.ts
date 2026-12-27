import { chromium, type TestInfo } from "@playwright/test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";

export async function launchExtension(info: TestInfo, native = false) {
  const dir = info.outputPath("extension");
  cpSync("dist", dir, { recursive: true });
  const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
  // Opening the popup as a test tab does not grant activeTab.
  writeFileSync(
    dir + "/manifest.json",
    JSON.stringify({
      ...manifest,
      host_permissions: ["http://localhost/*"],
      background: { service_worker: "test-worker.js" },
    }),
  );
  writeFileSync(
    dir + "/test-worker.js",
    "chrome.runtime.onInstalled.addListener(() => {});",
  );
  const context = await chromium.launchPersistentContext(
    native ? (process.env.YEOKJA_CHROME_PROFILE ?? "") : "",
    {
      ignoreDefaultArgs: native
        ? ["--disable-component-update", "--disable-background-networking"]
        : [],
      channel: "chromium",
      executablePath: process.env.CHROMIUM_PATH,
      args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
    },
  );
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const popup = await context.newPage();
  await popup.goto(new URL("/popup.html", worker.url()).href);
  const tab = await context.newPage();
  return { tab, popup, context };
}
