import type { TranslationProvider } from "../src/provider";

export class MockTranslationProvider implements TranslationProvider {
  readonly requests: string[] = [];
  destroyed = false;

  constructor(
    private readonly respond: (text: string) => string | Promise<string>,
  ) {}

  async translate(text: string) {
    if (this.destroyed) throw new Error("Translation session closed");
    this.requests.push(text);
    return this.respond(text);
  }

  destroy() {
    this.destroyed = true;
  }
}
