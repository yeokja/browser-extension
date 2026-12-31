import {
  activeTerms,
  GlossaryTranslationProvider,
  languages,
  loadSettings,
} from "./glossary";
import { configureStudy, type StudyMode } from "./study";
import { translatePage, type Sentence } from "./translate";
import { BrowserTranslationProvider } from "./browser-provider";
import { editPage, type Command } from "./content";

const source = document.querySelector<HTMLSelectElement>("#source")!;
const target = document.querySelector<HTMLSelectElement>("#target")!;
const translate = document.querySelector<HTMLButtonElement>("#translate")!;
const restore = document.querySelector<HTMLButtonElement>("#restore")!;
const status = document.querySelector("p")!;
for (const [code, label] of Object.entries(languages)) {
  source.add(new Option(label, code));
  target.add(new Option(label, code));
}
target.value = "ko";

const study = document.querySelector<HTMLButtonElement>("#study")!;
const mode = document.querySelector<HTMLSelectElement>("#mode")!;
let enabled = false;
function updateControls() {
  study.dataset.state = enabled ? "checked" : "unchecked";
  study.setAttribute("aria-checked", String(enabled));
  study.querySelector("span")!.dataset.state = study.dataset.state;
  mode.disabled = !enabled;
  document.querySelector<HTMLElement>("#hint")!.hidden = !enabled;
}
const ready = chrome.storage.local.get("study").then(({ study: pref }) => {
  if (pref && typeof pref === "object") {
    enabled = "enabled" in pref && pref.enabled === true;
    mode.value = "mode" in pref && pref.mode === "side" ? "side" : "inline";
  }
  updateControls();
  study.disabled = false;
});
async function configure(tabId: number) {
  const layout: StudyMode = enabled
    ? mode.value === "side"
      ? "side"
      : "inline"
    : "off";
  await chrome.scripting.executeScript({
    target: { tabId },
    func: configureStudy,
    args: [layout],
  });
}
async function changeStudy() {
  updateControls();
  study.disabled = mode.disabled = true;
  try {
    await chrome.storage.local.set({ study: { enabled, mode: mode.value } });
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab?.id !== undefined) await configure(tab.id);
  } catch {
    status.textContent = "이 탭에 학습 모드를 적용할 수 없습니다.";
  } finally {
    study.disabled = false;
    updateControls();
  }
}
study.onclick = () => {
  enabled = !enabled;
  return changeStudy();
};
mode.onchange = changeStudy;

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
  const id = crypto.randomUUID();
  const page = await send({ action: "scan", id });
  if (page.status !== "ready") return "다시 번역하려면 원문을 먼저 복원하세요.";
  if (!page.texts.length) return "번역할 텍스트가 없습니다.";
  const settings = await loadSettings();
  const terms = activeTerms(
    settings,
    new URL(tab?.url ?? "about:blank").hostname,
    options.sourceLanguage,
    options.targetLanguage,
  );
  const provider = await BrowserTranslationProvider.create(
    options,
    (downloading) => {
      status.textContent = downloading
        ? "언어 팩 다운로드 중입니다. 창을 열어 두세요."
        : "번역기 준비 중…";
    },
  );
  const sentences: Sentence[][] = [];
  const translations = await translatePage(
    terms.length ? new GlossaryTranslationProvider(provider, terms) : provider,
    page.texts,
    options.sourceLanguage,
    (current, total) => {
      status.textContent = `번역 중 ${current} / ${total} · 창을 열어 두세요.`;
    },
    options.targetLanguage,
    sentences,
  );
  const result = await send({
    action: "apply",
    id,
    translations,
    sentences,
    languages: [
      languages[options.sourceLanguage]!,
      languages[options.targetLanguage]!,
    ],
  });
  if (enabled && result.status === "done" && result.count)
    await configure(tabId);
  return result.status === "done"
    ? `${result.count}개 텍스트를 번역했습니다.`
    : "페이지가 변경되었습니다. 다시 시도하세요.";
}

async function execute(undo: boolean) {
  const controls = [translate, restore, source, target];
  controls.forEach((control) => (control.disabled = true));
  try {
    await ready;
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

document
  .querySelector("#options")!
  .addEventListener("click", () => chrome.runtime.openOptionsPage());
