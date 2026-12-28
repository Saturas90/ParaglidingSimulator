import type { WindSettings } from "../sim/air";
import { centering } from "../sim/centering";
import { firstHour } from "../sim/thermal-day";
import { clock } from "./planner";
import type de from "./de.json";

type Language = typeof de;
const presets = {
  calm: { speed: 0, from: 0, gust: 0 },
  headwind: { speed: 3, from: 0, gust: 0 },
  crosswind: { speed: 3.5, from: -30, gust: 0 },
  gusty: { speed: 3, from: 0, gust: 2 },
};
type Practice = WindSettings & {
  start: "reverse" | "forward" | "air";
  terrain: boolean;
  thermals: number;
  valley: number;
  hour: number;
  thermalMap: boolean;
};
const ranges = ["speed", "from", "gust", "thermals", "valley", "hour"] as const;
type Range = (typeof ranges)[number];
const demos = {
  ridge: { speed: 5, from: 0, gust: 0, terrain: true, thermals: 0, valley: 0 },
  lee: { speed: 5, from: 180, gust: 0, terrain: true, thermals: 0, valley: 0 },
  thermal: centering.wind,
  valley: { speed: 0, from: 0, gust: 0, terrain: true, thermals: 0, valley: 4 },
};
export const defaultPractice = (hour = 13): Practice => ({
  ...presets.headwind,
  start: "reverse",
  terrain: false,
  thermals: 0,
  valley: 0,
  hour,
  thermalMap: true,
});

export function direction(angle: number, t: Language) {
  const deg = Math.round(Math.abs(angle));
  if (!deg) return t.frontWind;
  if (deg === 180) return t.tailWind;
  return deg + "° " + (angle < 0 ? t.fromLeft : t.fromRight);
}

export function setupPractice(
  panel: HTMLElement,
  t: Language,
  settings: Practice,
  home = 13,
) {
  const range = (
    id: Range,
    label: string,
    min: number,
    max: number,
    step: number,
  ) =>
    `<label class="row" for="${id}">${label}<output id="${id}-value"></output></label>
     <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" />`;
  panel.innerHTML = `
    <div class="choices facing">
      <button data-facing="reverse">${t.reverse}</button>
      <button data-facing="forward">${t.forward}</button>
      <button data-facing="air">${t.airStart}</button>
    </div>
    <div class="weather-fields">
    <div class="weather-inputs">
    <div class="choices presets" role="group" aria-label="${t.windSpeed}">${Object.entries(
      presets,
    )
      .map(
        ([id]) =>
          `<button data-wind="${id}">${id === "calm" ? t.windOnly : t[id as keyof typeof presets]}</button>`,
      )
      .join("")}</div>
    <div class="wind-controls">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="44" stroke="#7996a7" fill="#061a2b"/>
        <path d="M50 0v12 M50 88v12 M0 50h12 M88 50h12" stroke="white" stroke-width="2"/>
        <path d="M42 6h16L50 0Z" fill="#ffb24c"/>
        <path class="wind-arrow" d="M50 22V78M36 64l14 14 14-14" fill="none" stroke="#72e7c7" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <div>${range("speed", t.windSpeed, 0, 5, 0.1)}
        ${range("from", t.windFrom, -180, 180, 5)}
        ${range("gust", t.gust, 0, 3, 0.1)}
      </div>
    </div>
    <div class="terrain-select">
      <label><input id="terrain" type="checkbox"/> ${t.terrainWind}</label>
      <label><input id="thermal-map" type="checkbox"/> ${t.thermalMap}</label>
    </div>
    <div class="wind-controls convection">
      <div>${range("thermals", t.thermals, 0, 6, 0.5)}
           ${range("hour", t.route.hour, firstHour + 1, 20, 0.5)}
           ${range("valley", t.valley, -5, 5, 0.5)}</div>
    </div>
    </div>
    <div class="weather-notes">
      <h3>${t.terrainDemos}</h3>
      <div class="choices demos" role="group" aria-label="${t.terrainDemos}">
        <button data-demo="thermal">${t.thermalDemo}</button>
        <button data-demo="valley">${t.valleyDemo}</button>
        <button data-demo="ridge">${t.ridgeDemo}</button>
        <button data-demo="lee">${t.leeDemo}</button>
      </div>
      <p class="wind-help"></p>
      <p class="technique"></p>
    </div>
    </div>`;
  const terrain = panel.querySelector<HTMLInputElement>("#terrain")!;
  const thermalMap = panel.querySelector<HTMLInputElement>("#thermal-map")!;
  const value = (id: Range) => panel.querySelector<HTMLInputElement>("#" + id)!;
  const format = (n: number) =>
    n.toLocaleString(document.documentElement.lang, {
      minimumFractionDigits: 1,
    }) + " m/s";
  function update() {
    const { start, speed, from, gust, thermals, valley } = settings;
    terrain.checked = settings.terrain;
    thermalMap.checked = settings.thermalMap;
    thermalMap.disabled = value("hour").disabled = !thermals;
    const matches = (preset: (typeof demos)[keyof typeof demos]) =>
      start === "air" &&
      settings.terrain === preset.terrain &&
      ranges.every((id) =>
        id === "hour"
          ? !preset.thermals || settings.hour === home
          : (id === "from" ? Math.abs(settings[id]) : settings[id]) ===
            preset[id],
      );
    for (const button of panel.querySelectorAll<HTMLButtonElement>(
      "[data-demo]",
    )) {
      button.setAttribute(
        "aria-pressed",
        String(matches(demos[button.dataset.demo as keyof typeof demos])),
      );
    }
    for (const button of panel.querySelectorAll<HTMLButtonElement>(
      "[data-facing]",
    ))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.facing === start),
      );
    for (const [id, p] of Object.entries(presets))
      panel
        .querySelector(`[data-wind="${id}"]`)!
        .setAttribute(
          "aria-pressed",
          String(p.speed === speed && p.from === from && p.gust === gust),
        );
    for (const id of ranges) {
      value(id).value = String(settings[id]);
      const label =
        id === "from"
          ? direction(from, t)
          : id === "valley"
            ? valley
              ? format(Math.abs(valley)) +
                " " +
                (valley > 0 ? t.towardsNorth : t.towardsSouth)
              : t.offSetting
            : id === "thermals" && !thermals
              ? t.offSetting
              : id === "hour"
                ? clock(settings.hour, t.clock)
                : (id === "gust" ? "+" : "") + format(settings[id]);
      value(id).setAttribute("aria-valuetext", label);
      panel.querySelector("#" + id + "-value")!.textContent = label;
    }
    const arrow = panel.querySelector(".wind-arrow")!;
    arrow.setAttribute("transform", `rotate(${from} 50 50)`);
    arrow.setAttribute("opacity", speed || gust ? "1" : "0");
    panel.querySelector(".wind-help")!.textContent = [
      thermals && (settings.thermalMap ? t.thermalHelp : t.thermalSearch),
      valley && t.valleyHelp,
      terrain.checked && t.terrainHelp,
      t.windReference,
    ]
      .filter(Boolean)
      .join(" ");
    panel.querySelector(".technique")!.textContent = matches(demos.thermal)
      ? t.thermalTip
      : start === "air"
        ? t.airHelp
        : start === "reverse"
          ? t.reverseHelp
          : t.launchHelp;
  }
  terrain.onchange = () => {
    settings.terrain = terrain.checked;
    update();
  };
  thermalMap.onchange = () => {
    settings.thermalMap = thermalMap.checked;
    update();
  };
  panel.onclick = (event) => {
    const { facing, wind, demo } =
      (event.target as Element).closest("button")?.dataset ?? {};
    if (facing === "air" || facing === "reverse" || facing === "forward")
      settings.start = facing;
    if (wind) Object.assign(settings, presets[wind as keyof typeof presets]);
    if (demo) {
      Object.assign(settings, demos[demo as keyof typeof demos]);
      settings.start = "air";
      settings.hour = home;
    }
    if (wind || facing || demo) update();
  };
  for (const id of ranges)
    value(id).oninput = () => {
      settings[id] = value(id).valueAsNumber;
      update();
    };
  update();
}
