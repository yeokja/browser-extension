import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { launchExtension } from "./launch";

test("real Chrome translates Nix documentation and restores code without a mock", async ({}, info) => {
  test.setTimeout(240_000);
  const { popup, tab, context } = await launchExtension(info, true);
  try {
    const source =
      "Nix helps you make sure that package dependency specifications are\ncomplete.";
    const html = process.env.NIX_HTML
      ? readFileSync(process.env.NIX_HTML, "utf8").match(
          /<main>[\s\S]*?<\/main>/,
        )?.[0]
      : `<main><p>Nix is a <em>purely functional package manager</em>.</p><p>${source}</p></main>`;
    if (!html) throw Error("Missing Nix introduction");
    await tab.route("http://localhost/", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body:
          html + '<p id="command">Install Nix using <code>nix-env</code>.</p>',
      }),
    );
    await tab.goto("http://localhost/");
    await tab.bringToFront();
    const body = tab.locator("body");
    const original = await body.innerHTML();
    const paragraph = tab
      .locator("main p")
      .filter({ hasText: "Nix helps you make sure" });
    await expect(paragraph).toHaveCount(1);
    const originalParagraph = await paragraph.elementHandle();
    const command = tab.locator("#command");
    const code = await command.locator("code").elementHandle();
    const status = popup.getByRole("status");
    await popup.evaluate(() => document.getElementById("translate")!.click());
    await expect(popup.locator("#translate")).toBeEnabled({ timeout: 180_000 });
    expect(await status.textContent()).toContain("번역했습니다");
    const direct = await popup.evaluate(async (input) => {
      const session = await Translator.create({
        sourceLanguage: "en",
        targetLanguage: "ko",
      });
      try {
        return await Promise.all(
          [input, input.replace("\n", " ")].map((text) =>
            session.translate(text),
          ),
        );
      } finally {
        session.destroy();
      }
    }, source);
    const rendered = await originalParagraph?.textContent();
    await info.attach("Nix casing", {
      body: JSON.stringify({ source, direct, rendered }, null, 2),
      contentType: "application/json",
    });
    expect(direct[0]).toMatch(/[가-힣]/);
    expect(rendered?.startsWith(direct[0]!)).toBe(true);
    await expect(tab.locator("main p em").first()).toHaveText(/[가-힣]/);
    await expect(command).toHaveText(/^nix-env.*[가-힣]/);
    expect(
      await code?.evaluate(
        (node) => node === document.querySelector("#command")?.firstChild,
      ),
    ).toBe(true);
    await expect(body).not.toContainText(/ZXQ\d+QXZ/i);
    await popup.evaluate(() => document.getElementById("restore")!.click());
    await expect(status).toContainText("복원했습니다");
    expect(await body.innerHTML()).toBe(original);
    // Use the real host with a local response to exercise built-in scope.
    const url = "https://nix.dev/manual/nix/2.24/introduction";
    await tab.route(url, (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: html + '<h2 id="term">Portability</h2>',
      }),
    );
    await tab.goto(url);
    const nixParagraph = await paragraph.elementHandle();
    await popup.evaluate(() => document.getElementById("translate")!.click());
    await expect(popup.locator("#translate")).toBeEnabled({ timeout: 120_000 });
    await expect(tab.locator("#term")).toHaveText("이식성");
    expect(await nixParagraph?.textContent()).toMatch(/^Nix.*[가-힣]/);
    if (process.env.NIX_HTML)
      await expect(tab.locator("#portability a")).toHaveText("이식성");
    await expect(body).not.toContainText(/YKG|GKY|ZXQ\d+QXZ/i);
    await popup.evaluate(() => document.getElementById("restore")!.click());
    await expect(status).toContainText("복원했습니다");
    await expect(tab.locator("#term")).toHaveText("Portability");
  } finally {
    await context.close();
  }
});

test("Chrome keeps the Foal footnote and translates the training clause", async ({}, info) => {
  test.setTimeout(240_000);
  const { popup, tab, context } = await launchExtension(info, true);
  try {
    const url = "https://foal.neocities.org/post/llm_programming";
    const html = process.env.FOAL_HTML
      ? readFileSync(process.env.FOAL_HTML, "utf8").match(
          /<p>One way companies[\s\S]*?<\/p>/,
        )?.[0]
      : '<p>One way companies undermine this kind of organization is by opting to hire interns and junior developers<a id="fn1-back" class="footnote" href="#fn1">[1]</a> whom they can pay less, with the understanding that those employees will potentially need months or years of training in order to work more independently.</p>';
    if (!html) throw Error("Missing Foal paragraph");
    await tab.route(url, (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: html + '<div id="fn1"></div>',
      }),
    );
    await tab.goto(url);
    await tab.bringToFront();
    const paragraph = tab.locator("p");
    const original = await paragraph.innerHTML();
    const note = paragraph.locator("#fn1-back");
    const anchor = await note.elementHandle();
    await popup.evaluate(() => document.getElementById("translate")!.click());
    await expect(popup.locator("#translate")).toBeEnabled({ timeout: 180_000 });
    await expect(popup.getByRole("status")).toContainText("번역했습니다");
    const rendered = await paragraph.innerHTML();
    await info.attach("Foal translation", {
      body: rendered,
      contentType: "text/plain",
    });
    expect(
      await anchor?.evaluate(
        (node) => node === document.getElementById("fn1-back"),
      ),
    ).toBe(true);
    await expect(note).toHaveText("[1]");
    await expect(note).toHaveAttribute("href", "#fn1");
    await expect(paragraph).not.toContainText(
      /ZXQ|QXZ|One way companies|months|independently/i,
    );
    const text = await paragraph.innerText();
    expect(text).toMatch(/개발자\s*\[1\]/);
    expect(text).toMatch(/개월.*년.*(훈련|교육)/);
    expect(text).toMatch(/독립적|독자적/);
    // Turn study on after translation. Clicking the Korean tail must still
    // resolve to the whole English sentence, including the original note.
    await popup.evaluate(() => document.getElementById("study")!.click());
    await expect(popup.locator("#mode")).toBeEnabled();
    const point = await note.evaluate((anchor) => {
      const text = anchor.nextSibling!;
      const offset = text.textContent!.indexOf("개월");
      const range = document.createRange();
      range.setStart(text, offset);
      range.setEnd(text, offset + 1);
      const box = range.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await tab.mouse.click(point.x, point.y);
    const card = tab.locator('[data-yeokja-study="inline"]');
    await expect(card.locator("p").first()).toHaveText(
      /^One way companies.*developers\[1\].*independently\.$/,
    );
    await note.click();
    await expect(tab).toHaveURL(url + "#fn1");
    await expect(card.locator("section")).toBeVisible();
    await popup.evaluate(() => document.getElementById("restore")!.click());
    await expect(popup.getByRole("status")).toContainText("복원했습니다");
    expect(await paragraph.innerHTML()).toBe(original);
  } finally {
    await context.close();
  }
});

test("real Chrome compares original sentences in both study layouts", async ({}, info) => {
  test.setTimeout(240000);
  const { popup, tab, context } = await launchExtension(info, true);
  try {
    const url = "http://localhost/";
    const html =
      "<p>Install Nix using <code>nix-env</code>.</p><p>Control hinges on action. You cannot passively maintain control in an inherently hostile relationship like employment.</p>";
    await tab.route(url, (r) =>
      r.fulfill({ contentType: "text/html", body: html }),
    );
    await tab.goto(url);
    await tab.bringToFront();
    const before = await tab.locator("body").innerHTML();
    const code = await tab.locator("code").elementHandle();
    const clickPopup = async (id: string) =>
      popup.evaluate((id) => document.getElementById(id)!.click(), id);
    await expect(popup.locator("#study")).toBeEnabled();
    await clickPopup("study");
    await expect(popup.locator("#mode")).toBeEnabled();
    await expect(popup.locator("#mode")).toHaveValue("inline");
    await clickPopup("translate");
    await expect(popup.locator("#translate")).toBeEnabled({ timeout: 180000 });
    await expect(popup.getByRole("status")).toContainText("번역했습니다");
    const line = tab.locator("body > p").first();
    await expect(line).toHaveText(/^nix-env.*[가-힣]/);
    await line.click({ position: { x: 90, y: 9 } });
    const panel = tab.locator("[data-yeokja-study]");
    await expect(panel).toHaveAttribute("data-yeokja-study", "inline");
    await expect(panel.locator("p").first()).toHaveText(
      "Install Nix using nix-env.",
    );
    await popup.locator("#mode").selectOption("side");
    await expect(panel).toHaveAttribute("data-yeokja-study", "side");
    await expect(panel.locator("p").last()).toHaveText(await line.innerText());
    await panel.getByText("번역 가리기").click();
    await expect(panel.locator("p").last()).toBeHidden();
    await panel.getByText("다음 문장").click();
    await expect(panel.locator("p").first()).toHaveText(
      "Control hinges on action.",
    );
    await tab.keyboard.press("ArrowRight");
    await expect(panel.locator("p").first()).toHaveText(
      /^You cannot passively/,
    );
    await panel.getByText("번역 보기").click();
    await expect(panel.locator("p").last()).toHaveText(/[가-힣]/);
    await tab.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await line.click({ position: { x: 90, y: 9 } });
    await expect(panel.locator("section")).toBeVisible();
    await clickPopup("restore");
    await expect(popup.getByRole("status")).toContainText("복원했습니다");
    expect(await tab.locator("body").innerHTML()).toBe(before);
    expect(
      await code?.evaluate((el) => el === document.querySelector("code")),
    ).toBe(true);
  } finally {
    await context.close();
  }
});
