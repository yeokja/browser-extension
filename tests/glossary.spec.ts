import { expect, test } from "@playwright/test";
import { launchExtension } from "./launch";
import {
  activeTerms,
  GlossaryTranslationProvider,
  validate,
  type Settings,
} from "../src/glossary";
import { MockTranslationProvider } from "./mock-provider";

const defaults: Settings = {
  enabled: { nix: true, names: true, software: false },
  terms: [],
};
const custom = {
  source: "Portability",
  target: "이식",
  sensitive: false,
  preserve: false,
  from: "en",
  to: "ko",
  domain: "",
};
test("domain and language scope, longest phrase, personal precedence and Korean particles", async () => {
  const settings = {
    ...defaults,
    terms: [custom, { ...custom, domain: "manual.nix.dev", target: "호환성" }],
  };
  const engine = new MockTranslationProvider((text) =>
    text.replace("is useful", "는 유용합니다").replace("YKG0GKY ", "YKG0GKY"),
  );
  function forHost(host: string) {
    return new GlossaryTranslationProvider(
      engine,
      activeTerms(settings, host, "en", "ko"),
    );
  }
  expect(await forHost("nix.dev").translate("Portability is useful")).toBe(
    "이식은 유용합니다",
  );
  expect(await forHost("manual.nix.dev").translate("PORTABILITY")).toBe(
    "호환성",
  );
  expect(await forHost("nix.dev").translate("Nix store")).toBe("Nix 저장소");
  expect(await forHost("badnix.dev").translate("Nix store")).toBe("Nix store");
  expect(activeTerms(settings, "nix.dev", "en", "ja")).toEqual([]);
  expect(await forHost("nix.dev").translate("NixOS")).toBe("NixOS");
  expect(await forHost("nix.dev").translate("PortableNix")).toBe("PortableNix");
  expect(() => validate({ ...custom, domain: "https://nix.dev/" })).toThrow();
  expect(() => validate({ ...custom, target: "" })).toThrow();
});
test("falls back to unmarked translation when a term marker is lost or duplicated", async () => {
  const base = new MockTranslationProvider((text) =>
    text.includes("YKG") ? "YKG0GKY YKG0GKY" : "기본 번역",
  );
  const provider = new GlossaryTranslationProvider(base, [custom]);
  expect(await provider.translate("Test portability.")).toBe("기본 번역");
  expect(base.requests).toEqual(["Test YKG0GKY.", "Test portability."]);
  provider.destroy();
  expect(base.destroyed).toBe(true);
});

test("options persist toggles, overrides, editing, removal, and JSON recovery", async ({}, info) => {
  test.setTimeout(90000);
  const { context, popup, tab } = await launchExtension(info);
  try {
    const url = "https://nix.dev/guide";
    await tab.route(url, (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>Portability</h1>" }),
    );
    await tab.goto(url);
    await popup.evaluate(() =>
      Object.defineProperty(window, "Translator", {
        value: {
          availability: async () => "available",
          create: async () => ({
            translate: async () => "휴대성",
            destroy() {},
          }),
        },
      }),
    );
    async function check(expected: string) {
      await tab.bringToFront();
      await popup.evaluate(() => document.getElementById("translate")!.click());
      await expect(tab.locator("h1")).toHaveText(expected);
      await popup.evaluate(() => document.getElementById("restore")!.click());
      await expect(tab.locator("h1")).toHaveText("Portability");
    }
    await check("이식성");
    const opening = context.waitForEvent("page");
    await popup.locator("#options").click();
    const options = await opening;
    await options.waitForURL("**/options.html");
    options.on("dialog", (d) => d.accept());
    const preserve = options.getByRole("checkbox", { name: "원문 유지" });
    await preserve.press("Space");
    await expect(preserve).toBeChecked();
    await expect(options.locator("#target")).toBeDisabled();
    await expect(preserve.locator("svg")).toBeVisible();
    await options.locator('label[for="preserve"]').click();
    await expect(preserve).not.toBeChecked();
    await expect(options.locator("#target")).toBeEnabled();
    const toggle = options.getByRole("switch", { name: "Nix 문서" });
    await toggle.click();
    await expect(options.getByRole("status")).toContainText("저장했습니다");
    await options.reload();
    await expect(toggle).not.toBeChecked();
    await check("휴대성");
    await options.bringToFront();
    await toggle.click();
    await expect(options.getByRole("status")).toContainText("저장했습니다");
    await options.locator(".pack").first().getByText("용어 보기").click();
    await options
      .locator(".row")
      .filter({ hasText: "Portability" })
      .first()
      .getByRole("button")
      .click();
    await options.locator("#target").fill("개인 번역");
    await options.locator("#save").click();
    await expect(options.locator("#list")).toContainText("개인 번역");
    await options.reload();
    await check("개인 번역");
    await options.bringToFront();
    await options.getByText("수정", { exact: true }).click();
    await options.locator("#target").fill("이식 가능성");
    await options.locator("#save").click();
    await expect(options.locator("#list")).toContainText("이식 가능성");
    const download = options.waitForEvent("download");
    await options.locator("#export").click();
    const path = await (await download).path();
    await options.getByText("삭제", { exact: true }).click();
    await expect(options.locator("#count")).toHaveText("0개");
    await check("이식성");
    await options.bringToFront();
    await options.locator("#file").setInputFiles(path);
    await expect(options.locator("#list")).toContainText("이식 가능성");
    await check("이식 가능성");
  } finally {
    await context.close();
  }
});
