import { centering, type CenteringScore } from "../sim/centering";
import type de from "./de.json";

export type Trial = "guided" | "plain";
type Labels = typeof de.training;
type Entry = { number: number; score: CenteringScore };
type Metric = Exclude<keyof CenteringScore, "heights">;

function chart(t: Labels, guided?: Entry, plain?: Entry) {
  const values = [
    ...(guided?.score.heights ?? []),
    ...(plain?.score.heights ?? []),
  ];
  // Leave enough space either side of zero even in a long descent.
  const margin = Math.max(
    10,
    Math.ceil(Math.max(...values.map(Math.abs)) / 50) * 10,
  );
  const high = Math.max(margin, Math.ceil(Math.max(...values) / 10) * 10);
  const low = Math.min(-margin, Math.floor(Math.min(...values) / 10) * 10);
  const y = (height: number) =>
    (14 + (115 * (high - height)) / (high - low)).toFixed(1);
  function trace(run: Entry | undefined, mode: Trial) {
    if (!run) return "";
    const points = run.score.heights.map(
      (height, i) =>
        `${(62 + (540 * i) / (run.score.heights.length - 1)).toFixed(1)},${y(height)}`,
    );
    return `<polyline class="${mode}" points="${points.join(" ")}"/>`;
  }
  return `<svg class="profile" role="img" aria-label="${t.header}" viewBox="0 0 628 158">
    ${[high, 0, low]
      .map(
        (h) => `<path d="M62 ${y(h)}h540" stroke-opacity="${h ? 0.18 : 0.5}"/>
       <text text-anchor="end" x="53" y="${Number(y(h)) + 5}">${h} m</text>`,
      )
      .join("")}
    ${[0, 30, 60, centering.seconds].map((s, i) => `<text text-anchor="middle" x="${62 + i * 180}" y="152">${s} s</text>`).join("")}
    ${trace(guided, "guided")}${trace(plain, "plain")}
  </svg>`;
}

// This book lives only for the open area and application session. Keep
// relative heights and summary numbers, never pilot positions or inputs.
export class TrainingLog {
  private entries: Record<Trial, Entry[]> = { guided: [], plain: [] };
  private selected = { guided: 0, plain: 0 };
  private count = 0;
  get available() {
    return this.count > 0;
  }
  add(mode: Trial, score: CenteringScore) {
    const history = this.entries[mode];
    history.unshift({ number: ++this.count, score });
    if (history.length > 5) history.pop();
    this.selected = { guided: 0, plain: 0 };
  }

  compare(container: HTMLElement, t: Labels, language: string) {
    const { guided, plain } = this.entries;
    const a = guided[this.selected.guided],
      b = plain[this.selected.plain];
    const heading = (mode: Trial) => {
      const runs = this.entries[mode];
      return `<th scope="col" class="${mode}">${t[mode]}
      ${
        runs.length
          ? `<select aria-label="${t[mode]}" data-trial="${mode}">${runs
              .map(
                (e, i) =>
                  `<option value="${i}" ${this.selected[mode] === i ? "selected" : ""}>${t.attempt} ${e.number}</option>`,
              )
              .join("")}</select>`
          : ""
      }</th>`;
    };
    const row = (metric: Metric, unit: string, digits = 1) => {
      const format = (value: number | undefined, signed = false) =>
        value === undefined
          ? "—"
          : value.toLocaleString(language, {
              minimumFractionDigits: digits,
              maximumFractionDigits: digits,
              signDisplay: signed ? "exceptZero" : "auto",
            }) +
            " " +
            unit;
      return `<tr><th scope="row">${t[metric]}</th>
        <td>${format(a?.score[metric])}</td><td>${format(b?.score[metric])}</td>
        <td>${format(a && b ? a.score[metric] - b.score[metric] : undefined, true)}</td></tr>`;
    };
    container.innerHTML = `${chart(t, a, b)}
      <table><thead><tr><th scope="col">${t.header}</th>${heading("guided")}${heading("plain")}<th scope="col">${t.delta}</th></tr></thead>
      <tbody>${row("gain", "m")}${row("mean", "m/s", 2)}${row("best", "m/s", 2)}${row("climbing", "s")}${row("core", "s")}</tbody></table>
      ${a && b ? "" : `<p class="try-other">${t.tryOther}</p>`}<p>${t.note}</p>`;
    for (const input of container.querySelectorAll<HTMLSelectElement>(
      "select",
    )) {
      input.onchange = () => {
        const mode = input.dataset.trial as Trial;
        this.selected[mode] = input.selectedIndex;
        this.compare(container, t, language);
        container
          .querySelector<HTMLSelectElement>(`[data-trial="${mode}"]`)
          ?.focus();
      };
    }
  }
}
