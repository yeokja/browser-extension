/** One translation session, bound to one language pair. */
export interface TranslationProvider {
  translate(text: string): Promise<string>;
  destroy(): void;
}
