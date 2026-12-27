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

// Set NIX_HTML to a downloaded copy to exercise the entire introduction.
test("Nix 2.24 translates the complete sentence and keeps the copula outside em", async () => {
  const html = process.env.NIX_HTML
    ? readFileSync(process.env.NIX_HTML, "utf8").match(
        /<main>[\s\S]*?<\/main>/,
      )?.[0]
    : "<main><p>Nix is a <em>purely functional package manager</em>.  This means that it\ntreats packages like values.  Nix stores packages in the <em>Nix store</em>, usually the directory <code>/nix/store</code>.</p><pre><code>example</code></pre></main>";
  if (!html) throw Error("Nix main element missing");
  await tab.setContent(html);
  const main = tab.locator("main");
  const before = await main.innerHTML();
  const code = await main.locator("code").allTextContents();
  const em = await main.locator("p em").first().elementHandle();
  await popup.evaluate(() => {
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (text: string) => {
          if (text === "Nix is a" || text.includes("/nix/store"))
            throw Error("fragment or code");
          if (text === "Nix is a purely functional package manager.")
            return "닉스는 순전히 기능적인 패키지 관리자 입니다.";
          if (text === "purely functional package manager")
            return "순전히 기능적인 패키지 관리자";
          if (text === "Nix store") return "닉스 저장소";
          if (
            text.replace(/\s+/g, " ") ===
            "Nix stores packages in the Nix store, usually the directory"
          )
            return "닉스는 패키지를 닉스 저장소에 보관합니다";
          return text;
        },
        destroy() {},
      }),
    });
  });
  await expect(await click()).toContainText("번역했습니다");
  const paragraph = await main.locator("p").first().innerHTML();
  expect(paragraph).toMatch(
    /^닉스는 <em>순전히 기능적인 패키지 관리자<\/em> 입니다\.  This means/,
  );
  expect(paragraph).toContain("<em>닉스 저장소</em>에 보관합니다");
  expect(
    await em?.evaluate((node) => document.querySelector("main p em") === node),
  ).toBe(true);
  expect(await main.locator("code").allTextContents()).toEqual(code);
  await click("restore");
  expect(await main.innerHTML()).toEqual(before);
});

test("uses contextual quotes for inflection and restores a missing trailing node", async () => {
  await tab.setContent("<p>It is a <strong>tool</strong></p>");
  await popup.evaluate(() => {
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (text: string) =>
          text === "tool"
            ? "도구"
            : text.includes("“")
              ? "이것은 “공구”입니다"
              : "이것은 공구입니다",
        destroy() {},
      }),
    });
  });
  await click();
  expect(await tab.locator("p").innerHTML()).toBe(
    "이것은 <strong>공구</strong>입니다",
  );
  await click("restore");
  expect(await tab.locator("p").innerHTML()).toBe(
    "It is a <strong>tool</strong>",
  );
  expect(await tab.locator("p").evaluate((el) => el.childNodes.length)).toBe(2);
});

test("preserves ambiguous emphasis and translates the next sentence independently", async () => {
  await tab.setContent("<p>Use <em>tools</em> here.  Try again.</p>");
  await popup.evaluate(() => {
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (text: string) => {
          if (text === "tools") return "도구";
          if (text === "Try again.") return "다시 시도하세요.";
          return "도구 또는 도구";
        },
        destroy() {},
      }),
    });
  });
  await click();
  expect(await tab.locator("p").innerHTML()).toBe(
    "Use <em>tools</em> here.  다시 시도하세요.",
  );
});
