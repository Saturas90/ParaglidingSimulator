import "./graphics.css";
import type de from "./de.json";
import {
  qualities,
  times,
  type Daytime,
  type Quality,
} from "../view/atmosphere";

// Session-local display choices survive restart, language and camera changes.
// Neither the scenario nor a saved flight carries a graphics preference.
// Touch devices differ too much in speed and start with the measured choice.
type Choice = Quality | "auto";
export function graphicsOptions(
  change: (q: Choice, period: Daytime) => void,
  touch = false,
) {
  let quality: Choice = touch ? "auto" : "high",
    period: Daytime = "noon";
  return (parent: HTMLElement, labels: typeof de.graphics) => {
    const button = document.createElement("button");
    button.className = "graphics-open";
    button.setAttribute("aria-label", labels.title);
    button.title = labels.title;
    button.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg>';
    const caption = document.createElement("span");
    caption.textContent = labels.title;
    button.append(caption);
    const panel = document.createElement("div");
    panel.id = "graphics";
    panel.hidden = true;
    button.setAttribute("aria-controls", panel.id);
    button.setAttribute("aria-expanded", "false");
    parent.classList.add("has-graphics");
    function toggle(open: boolean) {
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
      if (open) panel.querySelector("select")?.focus();
    }
    button.onclick = () => {
      toggle(panel.hidden === true);
      if (panel.hidden) button.focus();
    };
    parent.addEventListener("focusout", (event) => {
      if (!(
        event.relatedTarget instanceof Node &&
        parent.contains(event.relatedTarget)
      ))
        toggle(false);
    });
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", labels.title);
    const heading = document.createElement("strong");
    heading.textContent = labels.title;
    const dismiss = document.createElement("button");
    dismiss.setAttribute("aria-label", labels.close);
    dismiss.textContent = "×";
    dismiss.onclick = () => {
      toggle(false);
      button.focus();
    };
    panel.append(heading, dismiss);
    function choice<K extends Choice | Daytime>(
      name: string,
      keys: readonly K[],
      selected: K,
      onChoose: (key: K) => void,
    ) {
      const label = document.createElement("label");
      label.textContent = name;
      const select = document.createElement("select");
      for (const key of keys)
        select.add(new Option(labels[key], key, false, key === selected));
      select.onchange = () => {
        onChoose(keys[select.selectedIndex]);
        change(quality, period);
      };
      label.append(select);
      panel.append(label);
    }
    choice<Choice>(
      labels.quality,
      touch ? ["auto", ...qualities] : qualities,
      quality,
      (key) => {
        quality = key;
      },
    );
    choice(labels.daylight, times, period, (key) => {
      period = key;
    });
    const note = document.createElement("p");
    note.textContent = labels.hint;
    panel.append(note);
    parent.prepend(button, panel);
  };
}
