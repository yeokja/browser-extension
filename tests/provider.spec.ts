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

test("retries missing markers across clauses and keeps original slot indices", async () => {
  const run = [
    "Read",
    null,
    "first, then consult",
    { footnote: true } as const,
    "again.",
  ];
  const provider = new MockTranslationProvider((text) => {
    if (text === "Read ZXQ1QXZ first") return "먼저 ZXQ1QXZ 읽기";
    if (text === "then consult [ZXQ3QXZ] again.") return "다시 참조[ZXQ3QXZ].";
    return "누락됨";
  });
  expect(await translatePage(provider, [run], "en")).toEqual([
    ["먼저 ", { index: 1 }, " 읽기, 다시 참조", { index: 3 }, "."],
  ]);
  expect(provider.requests[0]).toBe(
    "Read ZXQ1QXZ first, then consult [ZXQ3QXZ] again.",
  );
  const broken = new MockTranslationProvider((text) =>
    text.startsWith("Read") && !text.includes(",")
      ? "먼저 ZXQ1QXZ 읽기"
      : "누락됨",
  );
  expect(await translatePage(broken, [run], "en")).toEqual([
    ["Read", { index: 1 }, "first, then consult", { index: 3 }, "again."],
  ]);
});

test("retries a truncated English to Korean sentence even with its marker intact", async () => {
  const left =
    "Employees who are new to the company often require additional support from experienced developers";
  const right =
    "with the understanding that those employees will potentially need months or years of training in order to work more independently.";
  const provider = new MockTranslationProvider((text) => {
    if (text.includes(",")) return "직원[ZXQ1QXZ].";
    if (text === right)
      return "독립적으로 일하기까지 수년간의 훈련이 필요합니다.";
    return "경험 많은 개발자[ZXQ1QXZ]의 지원이 필요합니다.";
  });
  expect(
    await translatePage(
      provider,
      [[left, { footnote: true }, ", " + right]],
      "en",
      undefined,
      "ko",
    ),
  ).toEqual([
    [
      "경험 많은 개발자",
      { index: 1 },
      "의 지원이 필요합니다. 독립적으로 일하기까지 수년간의 훈련이 필요합니다.",
    ],
  ]);
  expect(provider.requests).toHaveLength(3);
});
