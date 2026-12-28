import { areas, type AreaInfo } from "../areas";
import { version } from "../../package.json";
import de from "./de.json";
import en from "./en.json";
import baldo from "./previews/monte-baldo.webp";
import fassatal from "./previews/fassatal.webp";
import bassano from "./previews/bassano.webp";
import nebelhorn from "./previews/nebelhorn.webp";

const previews: Record<string, string> = {
  "monte-baldo": baldo,
  fassatal,
  bassano,
  nebelhorn,
};

function german() {
  try {
    return localStorage.getItem("language") !== "en";
  } catch {
    return true;
  }
}

/** The start page: pick a flying area, which then begins to load. */
export function chooser(
  root: HTMLElement,
  open: (area: string) => Promise<unknown>,
) {
  let t = german() ? de : en;
  let failed = false;
  const card = ({ id, name, launch, altitude, megabytes }: AreaInfo) => {
    const texts: Record<string, { region: string; about: string }> = t.areas;
    const { region, about } = texts[id];
    return `<button class="area-card" data-area="${id}">
      <img src="${previews[id]}" alt="" width="640" height="360" decoding="async">
      <span class="kicker">${region}</span><strong>${name}</strong>
      <span class="about">${about}</span>
      <span class="facts"><span>${t.chooser.launch} ${launch} · ${altitude} m</span>
      <span>${t.chooser.size} ${megabytes} MB</span></span></button>`;
  };
  function render() {
    document.documentElement.lang = t === de ? "de" : "en";
    root.innerHTML = `<div class="layer chooser">
      <header><div class="name">ParaglidingSimulator</div>
      <button data-language>${t === de ? "EN" : "DE"}</button></header>
      <h1>${t.chooser.title}</h1><p>${t.chooser.intro}</p>
      <div class="area-cards" role="group" aria-label="${t.area}">${areas.map(card).join("")}</div>
      <div class="notice" role="status">${failed ? t.chooser.failed : ""}</div>
      <div class="foot"><span>v${version}</span> · ${t.caution} · ${t.chooser.credits}
      AGEA, Geobasisdaten PAT, Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, basemap.at, EOxCloudless 2017 – cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2017) · © OpenStreetMap contributors</div>
      </div>`;
  }
  root.onclick = ({ target }) => {
    const button = (target as Element).closest("button");
    if (!button) return;
    const { area, language } = button.dataset;
    if (language !== undefined) {
      t = t === de ? en : de;
      try {
        localStorage.setItem("language", t === de ? "de" : "en");
      } catch {
        /* storage disabled */
      }
      render();
      root.querySelector<HTMLElement>("[data-language]")!.focus();
    } else if (area) {
      for (const other of root.querySelectorAll("button"))
        other.disabled = true;
      button.classList.add("chosen");
      root.querySelector(".notice")!.textContent = t.chooser.loading;
      open(area).then(
        () => (root.onclick = null),
        (error) => {
          console.error(error);
          failed = true;
          render();
          root.querySelector<HTMLElement>(`[data-area="${area}"]`)!.focus();
        },
      );
    }
  };
  render();
}
