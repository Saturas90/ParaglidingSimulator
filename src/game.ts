import de from "./ui/de.json";
import en from "./ui/en.json";
import { center } from "./sim/area";
import { Flight, KeyboardFlight } from "./sim/session";
import type { Scenario } from "./sim/flight";
import { score } from "./sim/score";
import { centering, evaluateCentering, trainerWeather } from "./sim/centering";
import type { Trial } from "./ui/centering";
import { Trainer } from "./ui/trainer";
import { Attempt, crossCountry, daySky, task } from "./sim/cross-country";
import { coursePanel, courseStatus } from "./ui/cross-country";
import { isScored, RouteRun, waypoint, type Plan } from "./sim/route";
import { dayClouds, hourAt, thermalTop } from "./sim/thermal-day";
import { clock, Planner, duration, rated } from "./ui/planner";
import { calm } from "./sim/air";
import { isWing, wings, type Wing } from "./sim/canopy";
import { hz } from "./sim/input";
import { desktop, leaveArea } from "./ui/address";
import { runningTime, stores } from "./ui/local-store";
import { graphicsOptions } from "./ui/graphics";
import { Gamepads } from "./ui/gamepad";
import { loadScenery } from "./view/scenery";
import { cloudCount, type Daytime, type Quality } from "./view/atmosphere";
import { createScene, type Cloud } from "./view/scene";
import { Pace, touchDetail } from "./view/pace";
import { disturbance } from "./ui/disturbance";
import { touchControls, touchDevice } from "./ui/touch";
import { touchLabels, withoutKeys } from "./ui/touch-texts";
import { instruments } from "./ui/hud";
import { Vario } from "./ui/vario";
import { FlightSound } from "./ui/flight-sound";
import { defaultPractice, setupPractice } from "./ui/practice";
import {
  chooseWind,
  defaultLanding,
  setupLanding,
  windLabel,
} from "./ui/landing";
import { areaWeather, landingWeather } from "./sim/air";
import { length } from "./sim/math";
import notes from "../THIRD_PARTY_NOTICES.md?raw";
import threeLicense from "../node_modules/three/LICENSE?raw";
import zodLicense from "../node_modules/zod/LICENSE?raw";
import { version } from "../package.json";
import lidar from "../tools/fassa-lidar.json";
import { areaInfo } from "./areas";
import { regionOf } from "./view/regions";

// main.ts imports this module once an area has been chosen.
const root = document.querySelector("main")!;
root.innerHTML =
  '<canvas id="sky"></canvas><canvas id="hud"></canvas><div class="layer"></div><div class="loading" role="status"></div>';
const layer = document.querySelector<HTMLElement>(".layer")!,
  canvas = document.querySelector<HTMLCanvasElement>("#sky")!,
  hud = document.querySelector<HTMLCanvasElement>("#hud")!,
  loading = document.querySelector<HTMLElement>(".loading")!;
let t = de;
try {
  if (localStorage.getItem("language") === "en") t = en;
} catch {
  /* optional preferences */
}
let wing: Wing = "B";
try {
  const stored = localStorage.getItem("wing");
  if (isWing(stored)) wing = stored;
} catch {
  /* optional preferences */
}
loading.textContent = t.loading;
const mobile = touchDevice();
function fatal(label: string) {
  loading.remove();
  layer.className = "layer overlay";
  layer.innerHTML =
    '<div class="panel"><h2>ParaglidingSimulator</h2><p></p></div>';
  layer.querySelector("p")!.textContent = label;
  const choose = document.createElement("button");
  choose.textContent = t.chooser.choose;
  choose.addEventListener("click", () => void left().finally(leaveArea), {
    once: true,
  });
  layer.querySelector(".panel")!.append(choose);
}
async function load(name: string) {
  if (!/^[a-z0-9-]+$/.test(name)) throw Error("Area ID");
  const path = import.meta.env.BASE_URL + "areas/" + name + "/";
  let received = 0;
  async function get(file: string) {
    const response = await fetch(path + file);
    if (!response.ok) throw Error(file);
    if (!mobile || !response.body) return response;
    // A mobile network can take minutes. Show that something still arrives.
    const count = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, stream) {
        received += chunk.byteLength;
        const megabytes = Math.floor(received / 1e6);
        if (megabytes)
          loading.textContent = t.loading + " " + megabytes + " MB";
        stream.enqueue(chunk);
      },
    });
    return new Response(response.body.pipeThrough(count));
  }
  const w = await loadScenery(
    await (await get("area.json")).json(),
    async (file) => (await get(file)).arrayBuffer(),
    mobile ? "compact" : "decode",
  );
  if (w.terrain.area.id !== name) throw Error("Area mismatch");
  return w;
}
// Resolves once the results are stored, also those of an interrupted flight.
let leave = async () => {};
export const left = () => leave();

export function start(area: string) {
  if (
    !canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    })
  )
    fatal(de.unsupported + " / " + en.unsupported);
  else
    load(area)
      .then(play)
      .catch((error) => {
        console.error(error);
        fatal(t.failed);
      });
}
function play({ terrain: w, ...layers }: Awaited<ReturnType<typeof load>>) {
  const place = areaInfo(w.area.id);
  // Every area describes its own first climb and valley wind.
  function localize(chosen: typeof de): typeof de {
    const language = mobile ? withoutKeys(chosen, chosen === de) : chosen;
    const local: Record<string, object> = language.areas;
    return { ...language, ...local[w.area.id] };
  }
  let language = t;
  t = localize(language);
  const pace = new Pace();
  const scene = createScene(
      canvas,
      w,
      layers,
      mobile ? pace.detail : undefined,
    ),
    drawHUD = instruments(hud, w, mobile);
  let flight = new Flight(w, "flight"),
    keyboard = new KeyboardFlight(flight, performance.now()),
    showHud = true,
    mapOpen = false,
    mapNear = false,
    assistant = false,
    drag = false;
  const axis = disturbance(root, (ms, value) => keyboard.disturb(ms, value));
  const touch = mobile
    ? touchControls(root, {
        grip: (ms, axes) => keyboard.grip(ms, axes),
        press: (ms, code, down) => keyboard.input(ms, code, down),
        command: (name, ms) => command(name, ms),
      })
    : undefined;
  const practice = defaultPractice(w.area.day?.hour);
  const landing = defaultLanding();
  const training = new Trainer(flight.state);
  const route = crossCountry(w);
  const planner = w.area.day ? new Planner(flight) : undefined;
  let run: RouteRun | undefined;
  let xc: Attempt | undefined;
  const endTick = centering.seconds * hz;
  let trial: Trial | undefined,
    incomplete = false;
  let priorView = { first: scene.first, assistant, mapOpen, mapNear };
  const remaining = () => Math.ceil((endTick - flight.state.tick) / hz) + " s";
  const pads = new Gamepads();
  let previewPad: (() => void) | undefined;
  const vario = new Vario();
  const flightSound = new FlightSound();
  const sounds = [
    { action: "sound", id: "vario-volume", key: "V", channel: vario },
    { action: "ambience", id: "flight-volume", key: "G", channel: flightSound },
  ];
  let mode:
    | "menu"
    | "active"
    | "pause"
    | "result"
    | "help"
    | "legal"
    | "wind"
    | "landing"
    | "training"
    | "course"
    | "planner"
    | "logbook"
    | "comparison"
    | "progress"
    | "gamepad" = "menu";
  let from: "pause" | "result" | "menu" = "menu",
    last = performance.now();
  let dirty = true;
  let look: { quality: Quality | "auto"; period: Daytime } = {
    quality: mobile ? "auto" : "high",
    period: "noon",
  };
  function configure() {
    const { quality, period } = look;
    const detail =
      quality === "auto"
        ? pace.detail
        : mobile
          ? touchDetail[quality]
          : undefined;
    scene.configure(
      quality === "auto" ? pace.detail.quality : quality,
      period,
      detail,
    );
    dirty = true;
  }
  const graphics = graphicsOptions((quality, period) => {
    if (quality === "auto" && look.quality !== "auto") pace.restart();
    look = { quality, period };
    configure();
  }, mobile);
  window.addEventListener("resize", () => {
    dirty = true;
  });
  // Footprints from OpenStreetMap must be handed on together with the game.
  const region = regionOf(w.area.id);
  const openData = region || w.area.id === lidar.area;
  const mark = center(w.area.task.polygon);
  mark.z = w.surface(mark.x, mark.y).height;
  const logo =
    '<svg viewBox="0 0 52 38" fill="none" aria-hidden="true"><path d="M2 25C8 -4 44 -4 50 25 Q26 6 2 25" fill="#ff993b"/><path d="M9 22L26 35L43 22M20 17L26 35L32 17" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>';
  const btn = (id: string, label: string, primary = false, icon = "") =>
    '<button data-action="' +
    id +
    '" class="' +
    (primary ? "primary" : "") +
    '">' +
    label +
    "<span>" +
    icon +
    "</span></button>";
  const row = (name: string, value: string) =>
    '<div class="row">' + name + "<b>" + value + "</b></div>";
  const landingLabel = () => windLabel(length(flight.state.weather.wind));
  const speaker = ({
    action,
    key,
  }: (typeof sounds)[number]) => `<button class="audio-toggle" data-action="${action}" aria-keyshortcuts="${key}">
    ${touch ? "" : key} <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    ${
      action === "sound"
        ? `<path d="M3 9h4l5-4v14l-5-4H3Z"/>
    <path class="waves" d="M16 8q4 4 0 8M19 5q7 7 0 14"/>
    <path class="cross" d="m16 10 5 5m0-5-5 5"/>`
        : `<path d="M3 8h8a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h9a3 3 0 1 1-3 3"/>
    <path class="cross" d="M3 3l18 18"/>`
    }
    </svg></button>`;
  const volumeRows = sounds
    .map(
      (sound) =>
        `<div class="volume">${speaker(sound)}
    <div><div class="row"><label for="${sound.id}"></label><output for="${sound.id}"></output></div>
    <input id="${sound.id}" type="range" min="0" max="100" step="5"></div></div>`,
    )
    .join("");
  function showSound() {
    for (const { action, id, key, channel } of sounds) {
      const button = layer.querySelector<HTMLButtonElement>(
        `[data-action="${action}"]`,
      );
      if (!button) continue;
      const label = channel === vario ? t.varioSound : t.flightSound;
      const failure =
        channel === vario ? t.varioUnavailable : t.flightUnavailable;
      const name = channel.unavailable ? failure : label;
      button.title = touch ? name : name + " (" + key + ")";
      button.setAttribute("aria-label", name);
      button.setAttribute(
        "aria-pressed",
        String(!!channel.volume && !channel.unavailable),
      );
      const volume = layer.querySelector<HTMLInputElement>("#" + id);
      if (volume) {
        volume.value = String(channel.volume);
        volume.setAttribute("aria-valuetext", channel.volume + "%");
        layer.querySelector(`output[for="${id}"]`)!.textContent =
          channel.volume + "%";
        layer.querySelector(`label[for="${id}"]`)!.textContent =
          channel.unavailable
            ? failure
            : channel === vario
              ? t.varioVolume
              : t.flightVolume;
      }
    }
  }
  function toggleSound(channel: Vario | FlightSound) {
    if (!channel.unavailable || !channel.volume) channel.toggle();
    showSound();
    if (channel.volume) void channel.enable().then(showSound);
  }
  function render() {
    if (leaving) return;
    dirty = true;
    previewPad = undefined;
    document.documentElement.lang = language === de ? "de" : "en";
    layer.className =
      "layer " +
      (mode === "menu" ? "home" : mode === "active" ? "" : "overlay");
    hud.hidden = mode !== "active" || !showHud;
    axis.show(!hud.hidden && (!touch || touch.collapse), t);
    touch?.show(
      mode === "active",
      flight.current,
      t,
      touchLabels(language === de),
    );
    const lang =
      '<div class="top">' +
      btn("language", language === de ? "EN" : "DE") +
      "</div>";
    const back = btn("back", t.back);
    const padButton = `<button data-action="gamepad" class="pad-open ${pads.lost ? "lost" : pads.indicator ? "enabled" : ""}">
      <svg viewBox="0 0 24 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
      <path d="M7 3h10q4 0 5 10c1 6-3 5-6 1H8c-3 4-7 5-6-1Q3 3 7 3Z"/>
      <path d="M6 9h4M8 7v4M15 10h.2M18 8h.2"/></svg>${pads.label(t.pad)}</button>`;
    if (mode === "gamepad") {
      layer.innerHTML = '<div class="panel"></div>';
      previewPad = pads.setup(
        layer.querySelector<HTMLElement>(".panel")!,
        t.pad,
        () => action("back"),
      );
      previewPad();
      return;
    }
    if (mode === "active") {
      layer.innerHTML = showHud
        ? (trial
            ? '<div class="timer">' +
              t.training[training.level] +
              " · " +
              t.training[trial] +
              " · <b></b></div>"
            : xc || run
              ? '<div class="timer"><span></span> · <b></b><small></small></div>'
              : "") +
          (touch
            ? ""
            : '<div class="tools">' +
              sounds.map(speaker).join("") +
              btn("view", "C · " + t.view) +
              btn("pause", "Ⅱ  " + t.more) +
              "</div>")
        : "";
      showSound();
      return;
    }
    if (mode === "menu") {
      layer.innerHTML =
        '<div class="brand">' +
        logo +
        "ParaglidingSimulator</div>" +
        lang +
        '<div class="selection"><div class="kicker">' +
        (desktop ? t.desktop : t.visit) +
        " &nbsp; / &nbsp; " +
        t.region +
        "</div><h1></h1>" +
        btn("areas", t.chooser.change, false, "⇄") +
        '<div class="facts"><span>' +
        (place ? place.launch + " · " : "") +
        Math.round(w.surface(...w.area.scenarios.flight.at).height) +
        " m MSL</span><span>" +
        Math.round(w.area.scenarios.flight.heading) +
        "°" +
        '</span></div><div class="choices wings" role="group" aria-label="' +
        t.wings.title +
        '">' +
        (Object.keys(wings) as Wing[])
          .map(
            (id) =>
              `<button data-wing="${id}" aria-pressed="${id === wing}">${t.wings.names[id]}</button>`,
          )
          .join("") +
        '</div><p class="wing-note">' +
        t.wings[wing] +
        '</p><div class="actions">' +
        (planner ? btn("soar", t.thermalFlight, true, "↗") : "") +
        btn("launch", t.launch, !planner, "↗") +
        btn("wind", t.windPractice, false, "↝") +
        btn("training", t.training.title, false, "◎") +
        (planner ? btn("planner", t.route.title, false, "↗") : "") +
        btn("flight", t.flight, false, "→") +
        btn("landing", t.exercise, false, "⚑") +
        '<div class="pad-links"><button class="link" data-action="help"><span>' +
        (touch ? "?" : "⌨") +
        "</span>" +
        t.controls +
        "</button>" +
        padButton +
        "</div></div></div>" +
        '<div class="foot"><span>v' +
        version +
        "</span> · " +
        t.caution +
        " · " +
        btn("legal", t.sources) +
        (layers.roads ? " · © OpenStreetMap contributors" : "") +
        "</div>";
      layer.querySelector("h1")!.textContent = w.area.name;
      graphics(layer.querySelector<HTMLElement>(".top")!, t.graphics);
      return;
    }
    let content = "";
    if (
      planner &&
      (mode === "planner" || mode === "logbook" || (mode === "result" && run))
    ) {
      layer.innerHTML =
        lang +
        '<div class="panel training ' +
        (mode === "planner"
          ? "planner"
          : mode === "logbook"
            ? "route-history"
            : "route-result") +
        '"></div>';
      const panel = layer.querySelector<HTMLElement>(".panel")!;
      if (mode === "planner") planner.edit(panel, flight, t, wing, practice);
      else if (mode === "logbook")
        void planner.log(panel, t, wing, () => action("planner"));
      else if (run) void planner.debrief(panel, run, flight, t, wing);
      return;
    }
    if (route && (mode === "course" || (mode === "result" && xc))) {
      layer.innerHTML = lang + coursePanel(route, flight, xc, t, btn);
      return;
    }
    if (
      mode === "training" ||
      mode === "progress" ||
      mode === "comparison" ||
      (mode === "result" && trial)
    ) {
      const page =
        mode === "result" ? (incomplete ? "failed" : "comparison") : mode;
      layer.innerHTML = lang + '<div class="panel training"></div>';
      training.show(
        layer.querySelector<HTMLElement>(".training")!,
        page,
        t,
        btn,
        render,
        !!route,
        wing,
      );
      return;
    }
    if (mode === "wind") {
      layer.innerHTML =
        lang +
        '<div class="panel wind-panel"><h2>' +
        t.windPractice +
        '</h2><div class="setup"></div>' +
        btn("practice", t.practiceStart, true, "↗") +
        back +
        "</div>";
      setupPractice(
        layer.querySelector<HTMLElement>(".setup")!,
        t,
        practice,
        w.area.day?.hour,
      );
      return;
    }
    if (mode === "landing") {
      layer.innerHTML =
        lang +
        '<div class="panel"><h2>' +
        t.landing +
        '</h2><div class="setup"></div>' +
        btn("land", t.practiceStart, true, "↗") +
        back +
        "</div>";
      setupLanding(layer.querySelector<HTMLElement>(".setup")!, t, landing);
      return;
    }
    if (mode === "pause")
      content =
        "<h2>" +
        t.pause +
        "</h2>" +
        (trial ? row(t.training[trial], remaining()) : "") +
        (run
          ? row(
              t.route[run.plan.kind],
              [routeInfo(run).label, routeInfo(run).time]
                .filter(Boolean)
                .join(" · "),
            ) +
            (isScored(run.plan)
              ? row(t.route.scoring, routeInfo(run).note)
              : "")
          : "") +
        (xc
          ? row(
              t.xc.title,
              Object.values(courseStatus(xc, flight.state.tick, t.xc)).join(
                " · ",
              ),
            )
          : "") +
        btn("resume", t.resume, true, "→") +
        volumeRows +
        (run
          ? btn("endFlight", isScored(run.plan) ? t.route.end : t.route.stop)
          : "") +
        btn("restart", t.restart) +
        (run
          ? btn("planner", t.route.planner)
          : xc
            ? btn("course", t.xc.briefing)
            : trial
              ? btn("training", t.training.title)
              : flight.state.scenario === "landing"
                ? row(t.landingWind.strength, landingLabel()) +
                  btn("landing", t.landingWind.change)
                : btn("wind", t.windPractice)) +
        '<div class="pad-links">' +
        btn("help", t.controls) +
        padButton +
        "</div>" +
        btn("menu", t.menu);
    if (mode === "help") {
      const rows = [
        ["W", t.raise],
        ["↓", t.walkBack],
        ["X", t.turn],
        ["← / →", t.step],
        ["↑", t.run],
        ["A / D", t.brake],
        ["1 / 3", t.ease],
        [t.space + " / S", t.both],
        ["⇧", t.fine],
        ["Q / E", t.lean],
        ["J / L", t.collapse],
        [t.mouse, t.look],
        ["F", t.reset],
        ["C", t.view],
        ["I", t.instrument],
        ["M", t.mapPage],
        ["N", t.mapScale],
        ...(trial === "plain" ? [] : [["B", t.thermalPage]]),
        ["H", t.hud],
        ["V", t.varioSound],
        ["G", t.flightSound],
        ["T", t.speed],
        ["P / Esc", t.pause],
        ["R", t.restart],
      ];
      const { rows: gestures, homeScreen } = touchLabels(language === de);
      const keyRow = ([key, desc]: string[]) =>
        '<div class="row">' + desc + "<kbd>" + key + "</kbd></div>";
      content =
        "<h2>" +
        t.controls +
        "</h2>" +
        (touch
          ? gestures.map(([desc, key]) => keyRow([key, desc])).join("")
          : "") +
        "<p>" +
        (run
          ? t.route[`${run.plan.kind}Tip`] +
            " " +
            (isScored(run.plan)
              ? t.route.searchTip + " " + t.route.scoreRules + " "
              : "") +
            (run.targets.length ? t.route.rules : "") +
            " " +
            t.route.abort
          : xc
            ? t.xc.rules + " " + t.xc.finish
            : trial
              ? t.training.goal + " " + t.training[`${training.level}Tip`]
              : flight.state.scenario === "landing"
                ? t.landingHelp
                : t.goal) +
        "</p><p>" +
        (run
          ? run.targets.length
            ? t.route.nav
            : t.route.freeNav
          : xc
            ? t.xc.instrument
            : t.instrumentHelp) +
        "</p><p>" +
        (run
          ? t.route[`${run.plan.weather}Tip`] +
            (run.targets.length || !isScored(run.plan)
              ? ""
              : " " + t.thermalTip)
          : xc
            ? t.xc.nav + " " + t.xc.hint
            : t.mapHelp) +
        "</p><p>" +
        (trial === "plain" ? t.training.aid : t.assistantHelp) +
        "</p><p>" +
        t.launchHelp +
        "</p><p>" +
        t.reverseHelp +
        "</p><p>" +
        t.terrainHelp +
        " " +
        t.airHelp +
        "</p><p>" +
        (trial || xc || run
          ? t.training.technique
          : t.thermalHelp + " " + t.valleyHelp) +
        " " +
        t.entryHelp +
        "</p><p>" +
        t.varioHelp +
        "</p><p>" +
        t.flightSoundHelp +
        "</p><p>" +
        t.pad.intro +
        "</p><p>" +
        t.pad.usbIntro +
        "</p><p>" +
        t.digital +
        "</p><p>" +
        t.parachutalHelp +
        "</p><p>" +
        t.swings +
        "</p><p>" +
        t.rotations +
        "</p>" +
        (touch ? "" : rows.map(keyRow).join("")) +
        "<p>" +
        t.slider +
        " " +
        t.speedHint +
        "</p>" +
        (touch ? "<p>" + homeScreen + "</p>" : "") +
        back;
    }
    if (mode === "legal")
      content =
        "<h2>" +
        t.sources +
        "</h2>" +
        back +
        (layers.roads
          ? '<details class="road-data"><summary>' +
            t.roadData +
            '</summary><textarea readonly wrap="off" rows="5" aria-label="' +
            t.roadData +
            '"></textarea></details>'
          : "") +
        (openData
          ? `<details class="road-data"><summary>${t.buildingData}</summary><textarea id="building-data" readonly wrap="off" rows="5" aria-label="${t.buildingData}"></textarea></details>
             <details class="road-data"><summary>${t.volumeData}</summary><textarea id="volume-data" readonly wrap="off" rows="5" aria-label="${t.volumeData}"></textarea></details>`
          : "") +
        "<pre></pre>";
    if (mode === "result") {
      const h = flight.state.pilotHit;
      if (h) {
        const r = score(h, w.area.task.polygon);
        content =
          '<div class="kicker">' +
          (r.onTarget ? t.inside : t.off) +
          "</div><h2>" +
          t[r.result] +
          "</h2>" +
          row(
            t.time,
            ((h.tick - (flight.state.takeoffTick ?? h.tick)) / hz).toFixed(2) +
              " s",
          ) +
          row(
            t.contact,
            h.position.x.toFixed(2) +
              " E / " +
              h.position.y.toFixed(2) +
              " N m",
          ) +
          row(t.from, r.offset.toFixed(2) + " m") +
          row(t.normal, h.normalSpeed.toFixed(2) + " m/s") +
          row(t.tangent, h.tangentSpeed.toFixed(2) + " m/s");
      } else content = "<h2>" + t.boundary + "</h2>";
      const exercise = flight.state.scenario === "landing";
      if (exercise) content += row(t.landingWind.strength, landingLabel());
      content +=
        btn("restart", t.restart, true) +
        (exercise ? btn("landing", t.landingWind.change) : "") +
        btn("menu", t.menu);
    }
    layer.innerHTML = lang + '<div class="panel">' + content + "</div>";
    if (mode === "pause") {
      graphics(layer.querySelector<HTMLElement>(".top")!, t.graphics);
      showSound();
      for (const { id, channel } of sounds) {
        const volume = layer.querySelector<HTMLInputElement>("#" + id)!;
        volume.oninput = () => {
          channel.volume = volume.valueAsNumber;
          showSound();
        };
      }
    }
    const routes = layer.querySelector<HTMLTextAreaElement>(
      ".road-data textarea",
    );
    if (routes && layers.roads) {
      routes.value = JSON.stringify(layers.roads);
      routes.onfocus = () => routes.select();
    }
    const buildings =
      layer.querySelector<HTMLTextAreaElement>("#building-data");
    if (buildings) {
      buildings.value = JSON.stringify(layers.buildings);
      buildings.onfocus = () => buildings.select();
    }
    const volumes = layer.querySelector<HTMLTextAreaElement>("#volume-data");
    if (volumes) {
      volumes.value = JSON.stringify({
        area: w.area.id,
        origin: w.area.origin,
        sources: region
          ? [region.sources.map, region.sources.profiles].filter(Boolean)
          : [layers.buildings?.source, lidar.source, lidar.southTyrol],
        units: "metres",
        profiles: Object.fromEntries(layers.profiles?.profiles ?? []),
        roofs: Object.fromEntries(layers.roofs ?? []),
        parts: Object.fromEntries(layers.parts ?? []),
        partRoofs: Object.fromEntries(layers.partRoofs ?? []),
      });
      volumes.onfocus = () => volumes.select();
    }
    const pre = layer.querySelector("pre");
    if (pre)
      pre.textContent =
        w.area.sources
          .map((s) => s.title + " · " + s.license + " · " + s.resolution)
          .join("\n") +
        "\n\n" +
        [notes, threeLicense, zodLicense].join("\n\n");
  }
  // Between the thumbs there is only room for the figures.
  function routeInfo(r: RouteRun, brief = false) {
    const total = r.targets.length;
    const i = Math.min(r.splits.length, total - 1);
    const { tick, weather } = flight.state;
    const label = total
      ? (i === total - 1 ? t.route.finish + " " : "") +
        waypoint(r.plan, i) +
        " · " +
        (i + 1) +
        "/" +
        total
      : brief && weather.day
        ? ""
        : t.route.free;
    // A task runs against its limit, a free flight shows the time flown.
    const time = total
      ? duration(Math.ceil((r.limit - tick) / hz))
      : `${duration(Math.floor(tick / hz))} / ${r.plan.minutes} min`;
    const now = weather.day && hourAt(weather.day, tick / hz);
    return {
      label: [
        label,
        now !== undefined && clock(Math.floor(now * 60) / 60, t.clock),
      ]
        .filter(Boolean)
        .join(" · "),
      time,
      note: !isScored(r.plan)
        ? t.route.calm
        : r.score
          ? rated(r.score, t.route, brief)
          : "0 " + t.route.score,
      target: r.target,
      chart: mapOpen,
      path: r.targets,
    };
  }
  // The sky shows a cloud over every thermal that is strong enough.
  function clouds(): Cloud[] {
    const { tick, weather } = flight.state;
    const { day } = weather;
    if (xc) return xc.route.clouds(tick / hz);
    if (!day) return [];
    const list = dayClouds(day, tick / hz, flight.current.p, cloudCount);
    if (list.length) return list;
    // Keep the sky empty before the first and after the last thermal.
    const z = thermalTop(day.tops, hourAt(day, tick / hz));
    return [{ x: 0, y: 0, z, activity: 0 }];
  }
  function ended() {
    if (run) {
      run.update(flight);
      return !!run.result;
    }
    if (xc) {
      xc.update(flight);
      return !!xc.outcome;
    }
    return flight.state.finished || (!!trial && flight.state.tick >= endTick);
  }
  const recorded = new WeakSet<RouteRun>();
  function record(ended: RouteRun) {
    const { plan, result } = ended;
    // Ended before anything was flown.
    if (!result || (isScored(plan) && !result.score)) return;
    if (recorded.has(ended)) return;
    recorded.add(ended);
    void planner!.history(flight.state.wingClass).record(result);
  }
  // Restarting or leaving ends the flight. From one rated kilometre on it
  // keeps its points, shorter attempts are dropped.
  function keep() {
    if (!run || run.result || (run.score?.metres ?? 0) < 1000) return;
    run.end(flight);
    record(run);
  }
  // Leaving stops the game for good. It waits a while for the results, but a
  // store that does not answer must not hold the player forever.
  let leaving: Promise<void> | undefined;
  leave = () => (leaving ??= goodbye());
  async function goodbye() {
    blur();
    keep();
    layer.inert = true;
    const note = setTimeout(() => {
      layer.className = "layer overlay";
      layer.innerHTML = '<div class="panel"><p role="status"></p></div>';
      layer.querySelector("p")!.textContent = t.chooser.saving;
      // Nothing is left to press, and a screen reader has to find the text.
      layer.inert = false;
    }, 400);
    const stored = Promise.all([planner?.flush(), training.flush()]);
    await Promise.race([stored, runningTime(15000)]);
    clearTimeout(note);
  }
  let lost = false;
  stores.addEventListener("saved", () => {
    if (!lost && (mode === "logbook" || mode === "progress")) render();
  });
  function finish() {
    if (mode === "result") return;
    mode = "result";
    if (run) record(run);
    if (trial) {
      const result = evaluateCentering(flight);
      incomplete = !result;
      if (result) training.add(trial, result, flight.state.wingClass);
    }
  }
  function action(name: string, ms = performance.now()) {
    if (leaving) return;
    const sound = sounds.find((s) => s.action === name);
    if (sound) return toggleSound(sound.channel);
    if (name === "language") {
      language = language === de ? en : de;
      t = localize(language);
      try {
        localStorage.setItem("language", language === de ? "de" : "en");
      } catch {
        /* storage disabled */
      }
    } else if (name === "view") {
      scene.toggle();
    } else if (name === "hud") {
      axis.release(ms);
      showHud = !showHud;
    } else {
      if (name === "restart") {
        axis.release(ms);
        // A restart may be the first event at or after the deadline.
        if ((trial || run) && mode === "active") {
          keyboard.advanceTo(ms);
          if (ended()) finish();
        }
      }
      for (const { channel } of sounds) channel.stop();
      if (name === "pause") keyboard.pause(ms);
      drag = false;
      switch (name) {
        case "training":
        case "planner":
        case "logbook":
        case "course":
        case "progress":
        case "comparison":
        case "menu":
          mode = name;
          scene.reset();
          keep();
          if (trial || xc || run) {
            trial = undefined;
            xc = undefined;
            run = undefined;
            ({ assistant, mapOpen, mapNear } = priorView);
            if (scene.first !== priorView.first) scene.toggle();
          }
          flight = new Flight(w, "flight");
          break;
        case "help":
        case "legal":
        case "gamepad":
        case "wind":
        case "landing":
          from = mode === "pause" || mode === "result" ? mode : "menu";
          mode = name;
          break;
        case "back":
          mode = from;
          break;
        case "pause":
          if (ended()) finish();
          else mode = "pause";
          break;
        case "endFlight":
          run?.end(flight);
          if (run) finish();
          break;
        case "resume":
          keyboard.resume(ms);
          mode = "active";
          break;
        case "guided":
        case "plain":
        case "depart":
        case "flyRoute":
        case "soar":
        case "restart":
        case "practice":
        case "launch":
        case "flight":
        case "land": {
          if (name === "guided" || name === "plain") {
            if (!trial)
              priorView = { first: scene.first, assistant, mapOpen, mapNear };
            trial = name;
          }
          keep();
          const cross = name === "depart" || (name === "restart" && !!xc);
          const planned: Plan | undefined =
            name === "flyRoute"
              ? planner!.plan
              : name === "soar"
                ? planner!.freeFlight
                : name === "restart"
                  ? run?.plan
                  : undefined;
          if (name === "depart" || name === "flyRoute" || name === "soar")
            priorView = { first: scene.first, assistant, mapOpen, mapNear };
          if (planned) run = new RouteRun(w, planned);
          const scenario: Scenario =
            name === "guided" ||
            name === "plain" ||
            name === "depart" ||
            name === "flyRoute" ||
            name === "soar"
              ? "flight"
              : name === "restart"
                ? flight.state.scenario
                : name === "practice"
                  ? practice.start === "air"
                    ? "flight"
                    : practice.start === "reverse"
                      ? "reverse"
                      : "launch"
                  : name === "land"
                    ? "landing"
                    : name;
          const weather = run
            ? run.plan.weather === "calm"
              ? calm()
              : daySky(w, run.plan.hour, run.plan.weather === "changing")
            : cross
              ? route!.weather
              : trial
                ? trainerWeather(w, training.level)
                : scenario === "landing"
                  ? landingWeather(w, chooseWind(landing))
                  : name === "restart"
                    ? flight.state.weather
                    : name === "practice"
                      ? areaWeather(w, practice)
                      : undefined;
          flight = new Flight(w, scenario, weather, undefined, wing);
          // Hours of flight would fill the memory of a phone.
          flight.recording = false;
          xc = cross ? new Attempt(route!, flight.current.p) : undefined;
          keyboard = new KeyboardFlight(
            flight,
            ms,
            run?.limit ??
              (xc ? task.seconds * hz : trial ? endTick : undefined),
          );
          scene.reset();
          // A free flight keeps the view of the pilot, a task opens the map.
          if (trial || xc || run?.target) {
            assistant = trial === "guided";
            mapOpen = !trial;
            if (mapOpen) mapNear = false;
            if (!scene.first) scene.toggle();
          }
          mode = "active";
          break;
        }
      }
      last = ms;
      if (mode === "active") {
        const axes = pads.read();
        if (axes === null) return disconnect(ms);
        if (axes) keyboard.sample(ms, axes);
      }
      if (mode === "active")
        for (const { channel } of sounds) void channel.enable().then(showSound);
    }
    render();
  }
  layer.addEventListener("click", (e) => {
    const button = (e.target as Element).closest("button");
    const choice = button?.dataset.wing;
    if (isWing(choice)) {
      wing = choice;
      try {
        localStorage.setItem("wing", wing);
      } catch {
        /* storage disabled */
      }
      render();
      layer.querySelector<HTMLElement>(`[data-wing="${wing}"]`)?.focus();
    }
    const id = button?.dataset.action;
    if (id === "areas") void left().finally(leaveArea);
    else if (id) action(id, e.timeStamp);
  });
  const commands: Record<string, string> = {
    KeyC: "view",
    KeyI: "instrument",
    KeyM: "map",
    KeyN: "zoom",
    KeyB: "assistant",
    KeyH: "hud",
    KeyP: "pause",
    Escape: "pause",

    KeyR: "restart",
    KeyF: "center",
  };
  function command(name: string, ms: number) {
    if (name === "center") scene.recenter();
    else if (name === "instrument") scene.instrument();
    else if (name === "assistant") {
      if (trial === "plain") return;
      assistant = !assistant;
      if (!scene.first) scene.instrument();
    } else if (name === "map") {
      mapOpen = assistant || !mapOpen;
      assistant = false;
      if (!scene.first) scene.instrument();
    } else if (name === "zoom") {
      if (mapOpen && !assistant && scene.first) mapNear = !mapNear;
    } else if (name === "speed") keyboard.input(ms, "KeyT", true);
    else if (name === "collapse") {
      axis.release(ms);
      render();
    } else action(name, ms);
  }
  const isShift = (code: string) =>
    code === "ShiftLeft" || code === "ShiftRight";
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (
      mode !== "active" &&
      document.getElementById("graphics")?.hidden === false
    ) {
      if (e.code === "Escape")
        layer.querySelector<HTMLButtonElement>(".graphics-open")?.click();
      return;
    }
    const sound = sounds.find((s) => e.code === "Key" + s.key);
    if (sound && (mode === "active" || mode === "pause")) {
      e.preventDefault();
      if (!e.repeat) toggleSound(sound.channel);
      return;
    }
    if (mode !== "active") {
      if (
        !e.repeat &&
        mode === "pause" &&
        (e.code === "KeyP" || e.code === "Escape")
      )
        action("resume", e.timeStamp);
      else if (!e.repeat && mode === "result" && e.code === "KeyR")
        action("restart", e.timeStamp);
      else if (
        e.code === "Escape" &&
        (mode === "training" ||
          mode === "planner" ||
          mode === "logbook" ||
          mode === "progress" ||
          mode === "comparison" ||
          mode === "course")
      )
        action(
          mode === "logbook"
            ? "planner"
            : mode === "course"
              ? "training"
              : "menu",
          e.timeStamp,
        );
      else if (
        e.code === "Escape" &&
        (mode === "help" ||
          mode === "legal" ||
          mode === "wind" ||
          mode === "landing" ||
          mode === "gamepad")
      )
        action("back");
      return;
    }
    if (
      isShift(e.code) ||
      (flight.state.launch &&
        [
          "KeyW",
          "KeyX",
          "ArrowDown",
          "ArrowUp",
          "ArrowLeft",
          "ArrowRight",
        ].includes(e.code)) ||
      [
        "KeyA",
        "KeyD",
        "Digit1",
        "Digit3",
        "KeyS",
        "KeyQ",
        "KeyE",
        "KeyJ",
        "KeyL",
        "Space",
        "KeyT",
      ].includes(e.code)
    ) {
      e.preventDefault();
      if (!e.repeat) {
        // Shift can already be down when a new flight starts or resumes.
        if (e.shiftKey !== keyboard.keys.held.has("Shift"))
          keyboard.input(e.timeStamp, "Shift", e.shiftKey);
        if (!isShift(e.code)) keyboard.input(e.timeStamp, e.code, true);
      }
      return;
    }
    const cmd = commands[e.code];
    if (cmd) {
      e.preventDefault();
      if (!e.repeat) command(cmd, e.timeStamp);
    }
  });
  window.addEventListener("keyup", (e) => {
    if (mode !== "active") return;
    if (isShift(e.code)) keyboard.input(e.timeStamp, "Shift", e.shiftKey);
    else if (keyboard.keys.held.has(e.code))
      keyboard.input(e.timeStamp, e.code, false);
  });
  const blur = (e?: Event) => {
    if (mode === "active") action("pause", e?.timeStamp);
  };
  window.addEventListener("blur", blur);
  function disconnect(ms: number) {
    pads.disconnect();
    if (mode === "active") action("pause", ms);
    else if (mode === "menu" || mode === "pause") render();
  }
  window.addEventListener("gamepaddisconnected", (event) => {
    if (pads.uses(event.gamepad.index)) disconnect(event.timeStamp);
  });
  document.addEventListener("visibilitychange", (e) => {
    if (document.hidden) blur(e);
  });
  // Touch events carry no usable movement in some mobile browsers.
  let finger: { id: number; x: number; y: number } | undefined;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" && drag) return;
    drag = true;
    finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("lostpointercapture", () => (drag = false));
  canvas.addEventListener("pointermove", (e) => {
    if (mode !== "active" || !drag) return;
    if (e.pointerType !== "touch") return scene.look(e.movementX, e.movementY);
    if (finger?.id !== e.pointerId) return;
    scene.look(e.clientX - finger.x, e.clientY - finger.y);
    finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener("webglcontextlost", () => {
    blur();
    keep();
    lost = true;
    // Its points are saved, no key may continue the flight.
    if (run?.result) mode = "result";
    // The desktop shell does not let the page reload itself.
    if (!mobile || desktop) return fatal(t.unsupported);
    const { lost: message, reload } = touchLabels(language === de);
    fatal(message);
    const again = document.createElement("button");
    again.className = "primary";
    again.textContent = reload;
    again.onclick = () => void left().finally(() => location.reload());
    layer.querySelector(".panel")!.append(again);
  });
  // The menu is usable while the driver still builds the shader programs.
  // A flight started that early waits for its first picture.
  let ready = false;
  let drawn = 0;
  function animate(now: number) {
    // Another picture would only delay the results that are being stored.
    if (leaving) return;
    if (!ready) {
      last = now;
      if (mode === "active") keyboard.wait(now);
      else previewPad?.();
      requestAnimationFrame(animate);
      return;
    }
    const elapsed = Math.max(0, Math.min(0.25, (now - last) / 1000));
    last = now;
    const active = mode === "active";
    if (active && look.quality === "auto" && keyboard.rate === 1) {
      // The interval between pictures without the limit for the physics.
      // Accelerated time costs steps of the simulation, not of the picture.
      if (drawn && pace.sample(now - drawn)) configure();
      drawn = now;
    } else if (drawn) {
      drawn = 0;
      pace.reset();
    }
    previewPad?.();
    if (!active && !dirty) {
      requestAnimationFrame(animate);
      return;
    }
    dirty = false;
    const axes = active ? pads.read() : undefined;
    if (axes === null) {
      disconnect(now);
      requestAnimationFrame(animate);
      return;
    }
    const s = !active
      ? flight.current
      : axes
        ? keyboard.sample(now, axes)
        : keyboard.advanceTo(now);
    if (active && !ended()) for (const { channel } of sounds) channel.update(s);
    const thermalMap = !trial && !xc && practice.thermalMap;
    const sky = clouds();
    const info = run ? routeInfo(run, mobile) : undefined;
    const course = info?.target
      ? info
      : xc
        ? {
            ...courseStatus(xc, s.tick, t.xc),
            target: xc.target,
            chart: mapOpen,
          }
        : undefined;
    scene.draw(
      s,
      elapsed,
      mode === "menu" ||
        mode === "training" ||
        mode === "planner" ||
        mode === "logbook" ||
        mode === "course" ||
        mode === "progress" ||
        mode === "comparison" ||
        mode === "legal" ||
        ((mode === "help" ||
          mode === "wind" ||
          mode === "landing" ||
          mode === "gamepad") &&
          from !== "pause"),
      mapOpen || assistant || course
        ? {
            course,
            track: flight.track,
            assistant: assistant ? t.thermalLabels : undefined,
            thermals: thermalMap,
            near: mapNear,
            mass: flight.state.load.pilot + flight.state.load.equipment,
          }
        : undefined,
      sky,
    );
    if (active)
      touch?.draw(s, keyboard.rate, {
        zoom: mapOpen && !assistant && scene.first,
        assistant: trial !== "plain",
      });
    if (active && showHud) {
      const status = info ?? course;
      if (status) {
        const label = layer.querySelector(".timer span")!;
        const phase = layer.querySelector(".timer small")!;
        const cloud = xc
          ? xc.route.clouds(s.tick / hz)[xc.passes.length]
          : undefined;
        const text = info
          ? info.note
          : !cloud
            ? ""
            : cloud.activity === 0
              ? t.xc.quiet
              : cloud.activity >= 0.95
                ? t.xc.active
                : cloud.growing
                  ? t.xc.growing
                  : t.xc.fading;
        if (phase.textContent !== text) phase.textContent = text;
        const timer = layer.querySelector(".timer b")!;
        if (label.textContent !== status.label)
          label.textContent = status.label;
        if (timer.textContent !== status.time) timer.textContent = status.time;
      }
      if (trial) {
        const timer = layer.querySelector(".timer b")!;
        if (timer.textContent !== remaining()) timer.textContent = remaining();
      }
      drawHUD(
        s,
        t,
        keyboard.rate,
        scene.mark(
          !course?.target
            ? mark
            : course.target === route?.goal
              ? route.goal
              : { ...course.target, z: s.p.z },
        ),
        flight.track,
        thermalMap,
        pads.indicator,
        course?.target,
      );
      axis.draw(s, t);
    }
    if (active && ended()) {
      for (const { channel } of sounds) channel.stop();
      finish();
      render();
    }
    requestAnimationFrame(animate);
  }
  render();
  requestAnimationFrame(animate);
  // Should this fail, the first frame builds the programs one by one.
  void scene
    .prepare(flight.current)
    .catch(console.error)
    .then(() => {
      ready = dirty = true;
      requestAnimationFrame(() => loading.remove());
    });
}
