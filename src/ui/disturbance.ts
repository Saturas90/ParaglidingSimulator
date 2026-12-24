import type { Frame } from "../sim/session";
import type de from "./de.json";

// The same signed axis is available without a pointer via J / L.
// Keep its element across camera switches so a drag can continue.
export function disturbance(
  root: HTMLElement,
  send: (ms: number, value: number | null) => void,
) {
  const panel = document.createElement("div");
  panel.className = "disturbance";
  panel.innerHTML =
    "<div><b>J</b><span></span><b>L</b></div>" +
    '<input type="range" min="-1" max="1" step="any" value="0" aria-keyshortcuts="J L">' +
    "<div><output></output><small></small><output></output></div>";
  root.appendChild(panel);
  const control = panel.querySelector("input")!,
    title = panel.querySelector("span")!,
    label = panel.querySelector("small")!,
    [left, right] = panel.querySelectorAll("output");
  let active = false;
  let pointer: number | null = null;
  function release(ms: number) {
    pointer = null;
    if (!active) return;
    active = false;
    send(ms, null);
  }
  control.addEventListener("input", (e) => {
    if (panel.hidden) return;
    active = true;
    send(e.timeStamp, control.valueAsNumber);
  });
  control.addEventListener("pointerdown", (e) => {
    if (pointer === null && e.button === 0) pointer = e.pointerId;
  });
  // Follow the slider pointer off the track, independently of camera drags.
  function finishDrag(e: PointerEvent) {
    if (pointer === e.pointerId) release(e.timeStamp);
  }
  window.addEventListener("pointerup", finishDrag);
  window.addEventListener("pointercancel", finishDrag);
  control.addEventListener("lostpointercapture", finishDrag);
  control.addEventListener("blur", (e) => {
    if (pointer === null) release(e.timeStamp);
  });
  control.addEventListener("keyup", (e) => {
    if (pointer === null && /^(Arrow|Page|Home|End)/.test(e.key))
      release(e.timeStamp);
  });
  const percent = (x: number) => Math.round(x * 100) + "%";
  return {
    show(visible: boolean, t: typeof de) {
      panel.hidden = !visible;
      if (!visible) {
        active = false;
        pointer = null;
      }
      control.setAttribute("aria-label", t.collapse);
      label.textContent = t.inflation;
    },
    release,
    draw(s: Frame, t: typeof de) {
      const pull = s.controls.collapse ?? 0;
      if (!active) control.valueAsNumber = pull;
      const position = (1 + pull) * 50;
      control.style.setProperty("--from", Math.min(50, position) + "%");
      control.style.setProperty("--to", Math.max(50, position) + "%");
      const caption = t.disturbance + " " + percent(Math.abs(pull));
      if (title.textContent !== caption) title.textContent = caption;
      for (const [out, fill] of [
        [left, s.inflation.left],
        [right, s.inflation.right],
      ] as const) {
        const value = s.fill * fill;
        if (out.value !== percent(value)) out.value = percent(value);
        out.classList.toggle("folded", value < 0.95);
      }
    },
  };
}
