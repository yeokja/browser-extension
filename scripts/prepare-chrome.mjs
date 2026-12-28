// Stable Chrome can fetch TranslateKit even when Chrome for Testing cannot.
import { chromium } from "playwright";
import { appendFileSync, cpSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";

const profile = mkdtempSync(join(tmpdir(), "yeokja-stable-"));
async function install() {
  const browser = await chromium.launchPersistentContext(profile, {
    channel: "chrome",
    executablePath: process.env.STABLE_CHROME_PATH,
    ignoreDefaultArgs: [
      "--disable-component-update",
      "--disable-background-networking",
    ],
  });
  try {
    const page = await browser.newPage();
    page.on("console", (message) => console.log(message.text()));
    await page.route("http://localhost/", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<p>Translation setup</p>",
      }),
    );
    await page.goto("http://localhost/");
    return await page.evaluate(async () => {
      const pair = { sourceLanguage: "en", targetLanguage: "ko" };
      console.log(navigator.userAgent, await Translator.availability(pair));
      try {
        const session = await Translator.create({
          ...pair,
          signal: AbortSignal.timeout(90000),
        });
        session.destroy();
        return true;
      } catch (error) {
        if (
          !(error instanceof DOMException) ||
          !["NotSupportedError", "TimeoutError"].includes(error.name)
        )
          throw error;
        console.warn(error.name, error.message);
        return false;
      }
    });
  } finally {
    await browser.close();
  }
}

let ready = await install();
if (!ready) {
  await wait(5000);
  ready = await install();
}
if (ready) {
  cpSync(
    join(profile, "TranslateKit"),
    join(process.env.YEOKJA_CHROME_PROFILE, "TranslateKit"),
    { recursive: true },
  );
} else {
  const warning =
    "Chrome could not provision the en-ko translation components after two attempts. Native E2E was not run.";
  if (!process.env.GITHUB_STEP_SUMMARY) throw new Error(warning);
  console.warn("::warning::" + warning);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, warning + "\n");
}
if (process.env.GITHUB_OUTPUT)
  appendFileSync(process.env.GITHUB_OUTPUT, `ready=${ready}\n`);
