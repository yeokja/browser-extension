import { expect, test, type Page } from "@playwright/test";
import { launchExtension } from "./launch";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

let popup: Page;
let tab: Page;
test.beforeAll(async ({}, info) => {
  ({ popup, tab } = await launchExtension(info));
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
    "<b>Run npm ci before npm test to install dependencies.</b>",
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
          if (text.includes("before")) throw Error("failed");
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
            text
              .replace(/\s+/g, " ")
              .startsWith(
                "Nix stores packages in the Nix store, usually the directory ZXQ5QXZ",
              )
          )
            return "닉스는 보통 ZXQ5QXZ 경로의 닉스 저장소에 보관합니다.";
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
  expect(paragraph).toContain(
    "<code>/nix/store</code> 경로의 <em>닉스 저장소</em>에 보관합니다",
  );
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

test("moves existing code elements, including nested highlighting and handlers, then restores order", async () => {
  await tab.setContent(
    '<p>Run <code id="ci"><span>npm</span> ci</code> before <code id="test">npm test</code>.</p><pre><code>npm test</code></pre>',
  );
  const before = await tab.locator("body").innerHTML();
  const nodes = await tab.locator("p code").elementHandles();
  await tab.evaluate(() =>
    document
      .querySelector("#test")!
      .addEventListener("click", () => (document.body.dataset.clicked = "yes")),
  );
  await popup.evaluate(() => {
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (text: string) => {
          if (text !== "Run ZXQ1QXZ before ZXQ3QXZ.") throw Error(text);
          return "ZXQ3QXZ 전에 ZXQ1QXZ를 실행하세요.";
        },
        destroy() {},
      }),
    });
  });
  await expect(await click()).toContainText("번역했습니다");
  expect(await tab.locator("p").innerHTML()).toBe(
    '<code id="test">npm test</code> 전에 <code id="ci"><span>npm</span> ci</code>를 실행하세요.',
  );
  await tab.locator("#test").click();
  await expect(tab.locator("body")).toHaveAttribute("data-clicked", "yes");
  for (const [i, node] of nodes.entries())
    expect(
      await node.evaluate(
        (el, j) => document.querySelectorAll("p code")[1 - j] === el,
        i,
      ),
    ).toBe(true);
  await click("restore");
  expect(await tab.locator("body").innerHTML()).toBe(before);
  for (const [i, node] of nodes.entries())
    expect(
      await node.evaluate(
        (el, j) => document.querySelectorAll("p code")[j] === el,
        i,
      ),
    ).toBe(true);
});

test("rejects missing, duplicated and invented code markers per sentence", async () => {
  await tab.setContent(
    "<p>Use <code>x</code>.  Run <code>y</code>.  Read <code>z</code>.  Done.</p>",
  );
  await popup.evaluate(() => {
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (text: string) => {
          if (text.startsWith("Use")) return "누락";
          if (text.startsWith("Run")) return "ZXQ3QXZ ZXQ3QXZ";
          if (text.startsWith("Read")) return "ZXQ5QXZ ZXQ9QXZ";
          return "완료.";
        },
        destroy() {},
      }),
    });
  });
  await click();
  expect(await tab.locator("p").innerHTML()).toBe(
    "Use <code>x</code>.  Run <code>y</code>.  Read <code>z</code>.  완료.",
  );
});

test("places a single code node first and restores the exact original siblings", async () => {
  await tab.setContent("<p>Install Nix using <code>nix-env</code>.</p>");
  const original = await tab.evaluateHandle(() =>
    Array.from(document.querySelector("p")!.childNodes),
  );
  await popup.evaluate(() => {
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (text: string) => {
          if (text !== "Install Nix using ZXQ1QXZ.") throw Error(text);
          return "zxq 1 qxz를 사용하여 Nix를 설치하세요.";
        },
        destroy() {},
      }),
    });
  });
  await click();
  expect(await tab.locator("p").innerHTML()).toBe(
    "<code>nix-env</code>를 사용하여 Nix를 설치하세요.",
  );
  expect(
    await original.evaluate(
      (nodes) => nodes[1] === document.querySelector("p")!.firstChild,
    ),
  ).toBe(true);
  await click("restore");
  expect(
    await original.evaluate((nodes) =>
      nodes.every(
        (node, i) => node === document.querySelector("p")!.childNodes[i],
      ),
    ),
  ).toBe(true);
  expect(await tab.locator("p").innerHTML()).toBe(
    "Install Nix using <code>nix-env</code>.",
  );
});

test("preserves reference links and superscripts while translating ordinary links", async () => {
  await tab.setContent(
    '<p>Read<a role="doc-noteref" href="#note">Note</a> and see<sup><a href="#a">1</a></sup> or visit<a href="#b">[2]</a> for <a href="#more">details</a>.</p>',
  );
  const paragraph = tab.locator("p");
  const original = await paragraph.innerHTML();
  await popup.evaluate(() => {
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (text: string) => {
          if (text === "details") return "세부 정보";
          if (
            text !==
            "Read [ZXQ1QXZ] and see [ZXQ3QXZ] or visit [ZXQ5QXZ] for details."
          )
            throw Error(text);
          return "읽기[ZXQ1QXZ] 참조[ZXQ3QXZ] 방문[ZXQ5QXZ] 세부 정보.";
        },
        destroy() {},
      }),
    });
  });
  await click();
  await expect(paragraph).toHaveText("읽기Note 참조1 방문[2] 세부 정보.");
  await click("restore");
  expect(await paragraph.innerHTML()).toBe(original);
});

test("study settings survive popup reload and inline cards restore a shared text node", async () => {
  await tab.setContent(
    '<p>Good morning. See you later.</p><a href="#target">Link</a><div id="target"></div>',
  );
  const initial = await tab.locator("body").innerHTML();
  const text = await tab.evaluateHandle(
    () => document.querySelector("p")!.firstChild,
  );
  await popup.evaluate(() => {
    Object.defineProperty(Translator, "create", {
      value: async () => ({
        translate: async (s: string) =>
          s === "Good morning."
            ? "좋은 아침입니다. 잘 잤나요?"
            : s === "See you later."
              ? "나중에 만나요."
              : "링크",
        destroy() {},
      }),
    });
  });
  await expect(popup.locator("#study")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(await click()).toContainText("번역했습니다");
  const panel = tab.locator("[data-yeokja-study]");
  const paragraph = tab.locator("body > p");
  await paragraph.click({ position: { x: 130, y: 10 } });
  await expect(panel).toHaveCount(0);
  const switchStudy = () =>
    popup.evaluate(() => document.getElementById("study")!.click());
  await switchStudy();
  await expect(popup.locator("#mode")).toBeEnabled();
  await paragraph.click({ position: { x: 130, y: 10 } });
  await expect(panel.locator("p").first()).toHaveText("Good morning.");
  expect(await paragraph.evaluate((p) => p.lastChild?.textContent)).toBe(
    "나중에 만나요.",
  );
  await tab.locator("a").click();
  await expect(tab).toHaveURL(/#target$/);
  await expect(panel.locator("p").first()).toHaveText("Good morning.");
  const pos = await paragraph.evaluate((p) => {
    const r = document.createRange();
    r.selectNodeContents(p.lastChild!);
    const b = r.getBoundingClientRect();
    return { x: b.left + 10, y: b.top + b.height / 2 };
  });
  await tab.mouse.click(pos.x, pos.y);
  await expect(panel.locator("p").first()).toHaveText("See you later.");
  await tab.keyboard.press("ArrowLeft");
  await expect(panel.locator("p").first()).toHaveText("Good morning.");
  await popup.locator("#mode").selectOption("side");
  await expect(panel).toHaveAttribute("data-yeokja-study", "side");
  await expect(panel.locator("p").last()).toHaveText(
    "좋은 아침입니다. 잘 잤나요?",
  );
  await popup.reload();
  await expect(popup.locator("#mode")).toBeEnabled();
  await expect(popup.locator("#mode")).toHaveValue("side");
  await switchStudy();
  await expect(panel).toHaveCount(0);
  await expect(popup.locator("#study")).toBeEnabled();
  await switchStudy();
  await expect(popup.locator("#mode")).toBeEnabled();
  await popup.locator("#mode").selectOption("inline");
  await expect(popup.locator("#mode")).toBeEnabled();
  await paragraph.click({ position: { x: 12, y: 10 } });
  await expect(panel).toHaveAttribute("data-yeokja-study", "inline");
  await expect(await click("restore")).toContainText("복원했습니다");
  expect(await tab.locator("body").innerHTML()).toBe(initial);
  expect(
    await text.evaluate((n) => n === document.querySelector("p")?.firstChild),
  ).toBe(true);
  await switchStudy();
});
