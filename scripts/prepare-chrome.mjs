// Chrome for Testing does not always download TranslateKit. Use the runner's
// stable Chrome to install the official en-ko components in a temporary profile.
import { chromium } from "playwright";
import { cpSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const profile = mkdtempSync(join(tmpdir(), "yeokja-stable-"));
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
  await page.route("http://localhost/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<button>Install</button>",
    }),
  );
  await page.goto("http://localhost/");
  await page.evaluate(async () => {
    const session = await Translator.create({
      sourceLanguage: "en",
      targetLanguage: "ko",
      signal: AbortSignal.timeout(120000),
    });
    session.destroy();
  });
} finally {
  await browser.close();
}
cpSync(
  join(profile, "TranslateKit"),
  join(process.env.YEOKJA_CHROME_PROFILE, "TranslateKit"),
  { recursive: true },
);
