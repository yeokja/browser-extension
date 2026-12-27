import type { TranslationProvider } from "./provider";

export class BrowserTranslationProvider implements TranslationProvider {
  private constructor(private readonly translator: Translator) {}

  static async create(
    options: { sourceLanguage: string; targetLanguage: string },
    onPreparing?: (downloading: boolean) => void,
  ): Promise<BrowserTranslationProvider> {
    if (typeof Translator === "undefined")
      throw new Error(
        "Chrome 내장 번역기를 사용할 수 없습니다. 데스크톱 Chrome 138 이상에서 확인하세요.",
      );
    const availability = await Translator.availability(options);
    if (availability === "unavailable")
      throw new Error("이 언어 조합을 사용할 수 없습니다.");
    onPreparing?.(availability !== "available");
    return new BrowserTranslationProvider(await Translator.create(options));
  }

  translate(text: string) {
    return this.translator.translate(text);
  }

  destroy() {
    this.translator.destroy();
  }
}
