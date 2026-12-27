import { createContext, useContext } from "react";
import ne from "./i18n/ne.json";

export type Lang = "en" | "ne";
type Params = Record<string, string | number>;
const nepali = ne as Record<string, string>;
/** The English sentence is the key. ne.json holds the Nepali; a test fails if one is missing. */
export const translate = (lang: Lang, text: string, p: Params = {}) =>
  (lang === "ne" ? (nepali[text] ?? text) : text).replace(/\{(\w+)\}/g, (_, k: string) => String(p[k] ?? ""));
export const LangContext = createContext<Lang>("en");
export function useT() {
  const lang = useContext(LangContext);
  return Object.assign((text: string, p?: Params) => translate(lang, text, p), { lang });
}
/** Marks text that is translated later, so the translation test can find it. */
export const msg = (text: string) => text;
