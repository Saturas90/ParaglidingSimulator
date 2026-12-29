import { perWing, type Wing } from "../sim/canopy";
import {
  centering,
  levels,
  type Level,
  type CenteringScore,
} from "../sim/centering";
import type { State } from "../sim/flight";
import { TrainingLog, type Trial } from "./centering";
import { TrainerProgress, type Series } from "./trainer-progress";
import type de from "./de.json";

type Labels = typeof de.training;
type Page = "training" | "comparison" | "progress" | "failed";
const modes = ["guided", "plain"] as const;
const difficulties = Object.keys(levels) as Level[];

function conditions(level: Level, t: Labels, locale: string) {
  const { core, strength, swing, speed, from } = levels[level];
  const format = (value: number) =>
    value.toLocaleString(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  const lift = swing
    ? format(strength - swing) + "–" + format(strength + swing)
    : format(strength);
  return `<div class="conditions">
    <div>${t.radius}<b>≈ ${core} m</b></div>
    <div>${t.power}<b>${lift} m/s</b></div>
    <div>${t.wind}<b>${format(speed)} m/s</b>${from ? -from + "° " + t.left : t.head}</div>
    </div><p>${t[`${level}Tip`]} <small>${t.values}</small></p>`;
}

type Report = Awaited<ReturnType<TrainerProgress["read"]>>;

// Align each mode's latest result on the right, with a shared zero line.
function gains(t: Labels, report: Report, locale: string) {
  const values = modes.flatMap((mode) =>
    report[mode].recent.map((s) => s.gain),
  );
  const n = Math.max(...modes.map((mode) => report[mode].recent.length));
  if (n < 2) return "";
  const pad = Math.max(
    10,
    Math.ceil(Math.max(...values.map(Math.abs)) / 50) * 10,
  );
  const max = Math.max(pad, Math.ceil(Math.max(...values) / 10) * 10);
  const min = Math.min(-pad, Math.floor(Math.min(...values) / 10) * 10);
  const y = (v: number) => 12 + (100 * (max - v)) / (max - min);
  const step = 536 / n;
  const bars = modes
    .map((mode, index) => {
      const samples = report[mode].recent;
      const width = Math.min(28, step * 0.35);
      return samples
        .map(({ gain }, i) => {
          const x =
            66 +
            (n - samples.length + i + 0.5) * step +
            (index ? 1 : -width - 1);
          const label = gain.toLocaleString(locale, {
            maximumFractionDigits: 1,
          });
          return `<rect class="${mode}" x="${x}" y="${Math.min(y(0), y(gain))}" width="${width}" height="${Math.max(1, Math.abs(y(0) - y(gain)))}" rx="2"><title>${t[mode]} · ${label} m</title></rect>`;
        })
        .join("");
    })
    .join("");
  return `<p>${t.chart}</p><svg class="profile" role="img" aria-label="${t.chart}" viewBox="0 0 628 143">
    ${[max, 0, min]
      .map(
        (h) => `<path d="M66 ${y(h)}h536" stroke-opacity="${h ? 0.18 : 0.6}"/>
      <text x="58" y="${y(h) + 5}" text-anchor="end">${h} m</text>`,
      )
      .join("")}
    ${bars}
    ${Array.from({ length: n }, (_, i) => `<text x="${66 + (i + 0.5) * step}" y="134" text-anchor="middle">${i === n - 1 ? t.latest : i + 1 - n}</text>`).join("")}
  </svg>`;
}

function statistics(t: Labels, report: Report, locale: string) {
  if (!report.guided.count && !report.plain.count)
    return `<p class="empty">${t.empty}</p>`;
  const row = (
    name: string,
    measure: (s: Series) => number | undefined,
    unit = "",
    delta = false,
  ) => {
    const cells = modes.map((mode) => {
      const s = report[mode];
      const value = measure(s);
      const formatted =
        value === undefined
          ? "—"
          : value.toLocaleString(locale, {
              minimumFractionDigits: unit ? 1 : 0,
              maximumFractionDigits: unit ? 1 : 0,
              signDisplay: delta ? "exceptZero" : "auto",
            }) + unit;
      return `<td>${formatted}</td>`;
    });
    return `<tr><th scope="row">${name}</th>${cells.join("")}</tr>`;
  };
  return `${gains(t, report, locale)}<table>
    <thead><tr><th scope="col"></th>${modes.map((m) => `<th class="${m}" scope="col">${t[m]}</th>`).join("")}</tr></thead>
    <tbody>
    ${row(t.flights, (s) => s.count)}
    ${row(t.lastGain, (s) => s.recent.at(-1)?.gain, " m")}
    ${row(t.trend, (s) => (s.count > 1 ? s.recent.at(-1)!.gain - s.recent.at(-2)!.gain : undefined), " m", true)}
    ${row(t.avgGain, (s) => (s.count ? s.gainSum / s.count : undefined), " m")}
    ${row(t.bestGain, (s) => (s.count ? s.bestGain : undefined), " m")}
    ${row(t.avgCore, (s) => (s.count ? s.coreSum / s.count : undefined), " s")}
    ${row(t.bestCore, (s) => (s.count ? s.bestCore : undefined), " s")}
    </tbody></table>`;
}

export class Trainer {
  level: Level = "standard";
  // Results of different wing classes are not comparable.
  private readonly records;
  private readonly progress: TrainerProgress[] = [];

  constructor({
    area,
    model,
    profile,
  }: Pick<State, "area" | "model" | "profile">) {
    this.records = perWing((wing) => {
      const progress = new TrainerProgress([
        area,
        model,
        profile,
        centering.id,
        "wing-" + wing,
      ]);
      this.progress.push(progress);
      return {
        easy: new TrainingLog(),
        standard: new TrainingLog(),
        expert: new TrainingLog(),
        progress,
      };
    });
  }
  async flush() {
    await Promise.all(this.progress.map((progress) => progress.flush()));
  }
  add(mode: Trial, result: CenteringScore, wing: Wing) {
    const record = this.records(wing);
    record[this.level].add(mode, result);
    const { gain, core } = result;
    void record.progress.record(this.level, mode, { gain, core });
  }

  show(
    panel: HTMLElement,
    page: Page,
    language: typeof de,
    btn: (id: string, label: string, primary?: boolean) => string,
    refresh: () => void,
    hasCourse: boolean,
    wing: Wing,
  ) {
    const t = language.training,
      locale = document.documentElement.lang;
    const level = this.level,
      record = this.records(wing),
      log = record[level];
    const titles = {
      training: t.title,
      comparison: t.results,
      progress: t.progress,
      failed: t.invalid,
    };
    const pick = page === "training" || page === "progress";
    const tabs = `<div class="difficulty" role="group" aria-label="${t.level}">${difficulties.map((d) => `<button data-level="${d}" aria-pressed="${d === level}">${t[d]}</button>`).join("")}</div>`;
    const heading = page === "training" ? language.airStart : t.title;
    panel.innerHTML = `<div class="kicker">${heading} · ${language.wings.names[wing]} · ${t[level]} · ${centering.seconds} s</div>
      <div class="xc-heading"><h2>${titles[page]}</h2>${page === "training" && hasCourse ? btn("course", language.xc.open + " ↗") : ""}</div>${pick ? tabs : ""}
      ${
        page === "training"
          ? `${conditions(level, t, locale)}<p>${t.goal} ${t.technique}</p><p>${t.aid}</p>`
          : page === "failed"
            ? `<p>${t.invalidHint}</p>`
            : '<div class="comparison"></div>'
      }
      <div class="choices">${btn("guided", t.guided, true)}${btn("plain", t.plain)}</div>
      <div class="training-links">
      ${page !== "progress" ? btn("progress", t.progress) : ""}
      ${page !== "comparison" && log.available ? btn("comparison", t.compare) : ""}
      ${page !== "training" ? btn("training", t.intro) : ""}${btn("menu", language.menu)}</div>
      <p class="history">${page === "comparison" ? t.history + " " : ""}<span role="status">${t.loading}</span></p>`;
    for (const button of panel.querySelectorAll<HTMLButtonElement>(
      "[data-level]",
    )) {
      button.onclick = () => {
        this.level = button.dataset.level as Level;
        refresh();
        document
          .querySelector<HTMLButtonElement>('.difficulty [aria-pressed="true"]')
          ?.focus();
      };
    }
    const compare = panel.querySelector<HTMLElement>(".comparison");
    if (compare && page === "comparison") log.compare(compare, t, locale);
    const status = panel.querySelector<HTMLElement>(".history span")!;
    void record.progress.read(level).then((data) => {
      if (!status.isConnected) return;
      if (compare && page === "progress")
        compare.innerHTML = statistics(t, data, locale);
      status.textContent = data.temporary ? t.temporary : t.local;
      status.classList.toggle("temporary", data.temporary);
    });
  }
}
