import type de from "./de.json";

type Language = typeof de;
// Kilometres per hour. A wing at trim flies 35 km/h.
const strongest = 30;
type LandingWind = { random: boolean; speed: number };
export const defaultLanding = (): LandingWind => ({ random: true, speed: 10 });
// In metres per second. Every start draws a new wind unless the pilot sets one.
export const chooseWind = (
  { random, speed }: LandingWind,
  draw = Math.random,
) => (random ? Math.floor(draw() * (strongest + 1)) : speed) / 3.6;
export const windLabel = (speed: number) =>
  Math.round(speed * 3.6) +
  " km/h · " +
  speed.toLocaleString(document.documentElement.lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }) +
  " m/s";

export function setupLanding(
  panel: HTMLElement,
  { landingWind: t }: Language,
  settings: LandingWind,
) {
  panel.innerHTML = `
    <p>${t.about}</p>
    <div class="choices" role="group" aria-label="${t.strength}">
      <button data-random="true">${t.random}</button>
      <button data-random="false">${t.fixed}</button>
    </div>
    <div class="wind-controls landing-wind">
      <label class="row" for="landing-speed">${t.strength}<output id="landing-speed-value"></output></label>
      <input type="range" id="landing-speed" min="0" max="${strongest}" step="1" />
    </div>
    <p class="technique"></p>`;
  const slider = panel.querySelector<HTMLInputElement>("#landing-speed")!;
  slider.value = String(settings.speed);
  function update() {
    const { random, speed } = settings;
    for (const button of panel.querySelectorAll<HTMLButtonElement>(
      "[data-random]",
    ))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.random === String(random)),
      );
    slider.hidden = random;
    const label = random ? t.each : windLabel(speed / 3.6);
    slider.setAttribute("aria-valuetext", label);
    panel.querySelector("output")!.textContent = label;
    panel.querySelector(".technique")!.textContent = random
      ? t.surprise
      : speed < 10
        ? t.light
        : speed < 20
          ? t.medium
          : t.strong;
  }
  panel.onclick = (event) => {
    const { random } =
      (event.target as Element).closest("button")?.dataset ?? {};
    if (!random) return;
    settings.random = random === "true";
    update();
  };
  slider.oninput = () => {
    settings.speed = slider.valueAsNumber;
    update();
  };
  update();
}
