import type de from "./de.json";
import german from "./touch-de.json";
import english from "./touch-en.json";

type Texts = typeof de;
export type TouchLabels = typeof german.controls;
export const touchLabels = (isGerman: boolean): TouchLabels =>
  isGerman ? german.controls : english.controls;

// The same game without a keyboard. Every text that names a key is replaced,
// all others stay shared with the desktop display.
export function withoutKeys(t: Texts, isGerman: boolean): Texts {
  const { areas, route, xc, training, wings, pad, ...texts } = (
    isGerman ? german : english
  ).texts;
  return {
    ...t,
    ...texts,
    areas: {
      ...t.areas,
      fassatal: { ...t.areas.fassatal, ...areas.fassatal },
      bassano: { ...t.areas.bassano, ...areas.bassano },
      nebelhorn: { ...t.areas.nebelhorn, ...areas.nebelhorn },
    },
    route: { ...t.route, ...route },
    xc: { ...t.xc, ...xc },
    training: { ...t.training, ...training },
    wings: { ...t.wings, ...wings },
    pad: { ...t.pad, ...pad },
  };
}
