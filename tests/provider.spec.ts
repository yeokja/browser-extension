import { expect, test } from "@playwright/test";
import { translatePage } from "../src/translate";
import { MockTranslationProvider } from "./mock-provider";

test("preserves provider casing and caches requests only within a session", async () => {
  const text =
    "Nix helps you make sure that package dependency specifications are complete.";
  const result =
    "NIX는 패키지 종속성 사양이 완전한지 확인하는 데 도움이 됩니다.";
  const provider = new MockTranslationProvider(() => result);
  expect(await translatePage(provider, [[text], [text]], "en")).toEqual([
    [result],
    [result],
  ]);
  expect(provider.requests).toEqual([text]);
  expect(provider.destroyed).toBe(true);
  const next = new MockTranslationProvider(() => "Nix입니다.");
  expect(await translatePage(next, [[text]], "en")).toEqual([["Nix입니다."]]);
});

test("releases a provider even on translation failure", async () => {
  const provider = new MockTranslationProvider(() => {
    throw new Error("translation failed");
  });
  await expect(translatePage(provider, [["Hello"]], "en")).rejects.toThrow(
    "translation failed",
  );
  expect(provider.destroyed).toBe(true);
});
