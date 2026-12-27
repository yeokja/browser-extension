import { chromium, expect, test, type Page } from "@playwright/test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

let popup: Page;
let tab: Page;
test.beforeAll(async ({}, info) => {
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
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    executablePath: process.env.CHROMIUM_PATH,
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  popup = await context.newPage();
  await popup.goto(new URL("/popup.html", worker.url()).href);
  tab = await context.newPage();
  await tab.route("http://localhost/**", (route) =>
    route.fulfill({ path: resolve("fixtures/index.html") }),
  );
});
test.afterAll(async () => {
  await popup?.context().close();
});
test.beforeEach(async () => {
  await tab.goto("http://localhost/");
  await tab.bringToFront();
  await popup.evaluate(() => {
    Object.defineProperty(window, "Translator", {
      configurable: true,
      value: {
        availability: async () => "available",
        create: async () => ({
          translate: async (text: string) => {
            if (/npm|message|Enter|Keep this|Editable/.test(text))
              throw Error("protected text");
            return "<b>" + text + "</b>";
          },
          destroy() {},
        }),
      },
    });
  });
});

async function click(id = "translate") {
  await popup.evaluate((id) => document.getElementById(id)?.click(), id);
  await expect(popup.locator("#translate")).toBeEnabled();
  return popup.getByRole("status");
}
test("preserves DOM, whitespace, handlers and restores original text", async () => {
  const before = await tab.locator("body").innerHTML();
  const nodes = await tab.locator("code").elementHandles();
  await tab.evaluate(() =>
    document
      .querySelector("code")
      ?.addEventListener(
        "click",
        () => (document.body.dataset.clicked = "yes"),
      ),
  );
  await expect(await click()).toContainText("번역했습니다");
  expect(await tab.locator("p").first().textContent()).toBe(
    "<b>Run</b> npm ci <b>before</b> npm test <b>to install dependencies.</b>",
  );
  await expect(tab.locator("b")).toHaveCount(0);
  for (const [i, node] of nodes.entries())
    expect(
      await node.evaluate(
        (el, index) => document.querySelectorAll("code")[index] === el,
        i,
      ),
    ).toBe(true);
  await tab.locator("code").first().click();
  await expect(tab.locator("body")).toHaveAttribute("data-clicked", "yes");
  await expect(await click()).toContainText("먼저 복원");
  await expect(await click("restore")).toContainText("복원했습니다");
  expect(await tab.locator("body").innerHTML()).toBe(before);
});
test("does not overwrite subsequent edits", async () => {
  await click();
  await tab.evaluate(() => {
    document.querySelector("h1")!.firstChild!.nodeValue = "New title";
  });
  await click("restore");
  await expect(tab.locator("h1")).toHaveText("New title");
});
test("leaves no partial translations after failure", async () => {
  const before = await tab.locator("body").innerHTML();
  await popup.evaluate(() =>
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (text: string) => {
          if (text === "before") throw Error("failed");
          return "변경";
        },
        destroy() {},
      }),
    }),
  );
  await expect(await click()).toContainText("failed");
  expect(await tab.locator("body").innerHTML()).toBe(before);
});
test("reports missing browser API", async () => {
  await popup.evaluate(() =>
    Object.defineProperty(window, "Translator", { value: undefined }),
  );
  await expect(await click()).toContainText("내장 번역기를 사용할 수 없습니다");
});
test("skips text edited or moved into code during translation", async () => {
  await popup.evaluate(() => {
    let resume: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    Object.defineProperty(Translator, "create", {
      value: async () => {
        window.addEventListener("resume", () => resume(), { once: true });
        return {
          translate: async () => {
            await gate;
            return "번역";
          },
          destroy() {},
        };
      },
    });
    document.getElementById("translate")!.click();
  });
  await expect(popup.getByRole("status")).toContainText("번역 중");
  await tab.evaluate(() => {
    document.querySelector("h1")!.firstChild!.nodeValue = "New title";
    document
      .querySelector("code")!
      .append(document.querySelector("a")!.firstChild!);
  });
  await popup.evaluate(() => window.dispatchEvent(new Event("resume")));
  await expect(popup.getByRole("status")).toContainText("번역했습니다");
  await expect(tab.locator("h1")).toHaveText("New title");
  await expect(tab.locator("code").first()).toHaveText("npm ciRead more");
});
