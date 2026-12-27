import { translateRun, type Translation } from "./translate";
import { editPage, type Command } from "./content";

const source = document.querySelector<HTMLSelectElement>("#source")!;
const target = document.querySelector<HTMLSelectElement>("#target")!;
const translate = document.querySelector<HTMLButtonElement>("#translate")!;
const restore = document.querySelector<HTMLButtonElement>("#restore")!;
const status = document.querySelector("p")!;
for (const [code, label] of Object.entries({
  en: "영어",
  ko: "한국어",
  ja: "일본어",
  zh: "중국어",
  fr: "프랑스어",
  de: "독일어",
  es: "스페인어",
})) {
  source.add(new Option(label, code));
  target.add(new Option(label, code));
}
target.value = "ko";

async function run(undo: boolean) {
  const options = {
    sourceLanguage: source.value,
    targetLanguage: target.value,
  };
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const activeId = tab?.id;
  if (activeId === undefined) return "활성 탭을 찾지 못했습니다.";
  const tabId = activeId;
  async function send(command: Command) {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId },
      func: editPage,
      args: [command],
    });
    if (!frame?.result) throw new Error("페이지에 접근할 수 없습니다.");
    return frame.result;
  }
  if (undo) {
    const result = await send({ action: "restore" });
    return result.status === "done" && result.count
      ? "원문을 복원했습니다."
      : "복원할 내용이 없습니다.";
  }
  if (source.value === target.value) return "서로 다른 언어를 선택하세요.";
  if (typeof Translator === "undefined")
    return "Chrome 내장 번역기를 사용할 수 없습니다. 데스크톱 Chrome 138 이상에서 확인하세요.";
  const id = crypto.randomUUID();
  const page = await send({ action: "scan", id });
  if (page.status !== "ready") return "다시 번역하려면 원문을 먼저 복원하세요.";
  if (!page.texts.length) return "번역할 텍스트가 없습니다.";
  const availability = await Translator.availability(options);
  if (availability === "unavailable")
    return "이 언어 조합을 사용할 수 없습니다.";
  status.textContent =
    availability === "available"
      ? "번역기 준비 중…"
      : "언어 팩 다운로드 중입니다. 창을 열어 두세요.";
  const translator = await Translator.create(options);
  try {
    const cache = new Map<string, string>();
    const translations: Translation[] = [];
    async function translateText(text: string) {
      const result = cache.get(text) ?? (await translator.translate(text));
      cache.set(text, result);
      return result;
    }
    for (const text of page.texts) {
      status.textContent = `번역 중 ${translations.length + 1} / ${page.texts.length} · 창을 열어 두세요.`;
      translations.push(
        await translateRun(text, options.sourceLanguage, translateText),
      );
    }
    const result = await send({ action: "apply", id, translations });
    return result.status === "done"
      ? `${result.count}개 텍스트를 번역했습니다.`
      : "페이지가 변경되었습니다. 다시 시도하세요.";
  } finally {
    translator.destroy();
  }
}

async function execute(undo: boolean) {
  const controls = [translate, restore, source, target];
  controls.forEach((control) => (control.disabled = true));
  try {
    status.textContent = await run(undo);
  } catch (error) {
    status.textContent =
      "작업 실패 · " + (error instanceof Error ? error.message : String(error));
  } finally {
    controls.forEach((control) => (control.disabled = false));
  }
}
translate.onclick = () => execute(false);
restore.onclick = () => execute(true);
