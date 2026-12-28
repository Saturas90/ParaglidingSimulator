import "./touch.css";
import { clamp } from "../sim/math";
import type { Keys } from "../sim/input";
import type { Frame } from "../sim/session";
import type de from "./de.json";
import type { TouchLabels } from "./touch-texts";
import { touchLayout, type Rect } from "./touch-layout";

type Side = "left" | "right";
const sides = ["left", "right"] as const;

// A laptop with a touch screen keeps the keyboard display, because its
// primary pointer is fine. Some phones describe their screen as a touchpad.
export function touchDevice() {
  return (
    matchMedia("(pointer: coarse)").matches ||
    (matchMedia("(any-pointer: coarse)").matches &&
      /Android|iPhone|iPad/.test(navigator.userAgent))
  );
}

// Pulling down brakes and moving sideways shifts the weight. The pull is
// relative to where the thumb lands, so taking a handle never moves it.
export class Grip {
  private y: number;
  constructor(
    private readonly x: number,
    y: number,
    private pull: number,
    // Pixels for a full pull, and how many are left below the thumb.
    private readonly travel: number,
    room = Infinity,
  ) {
    this.y = y;
    this.down = Math.min(travel, Math.max(70, room) / Math.max(0.2, 1 - pull));
  }
  // Starting low on a small screen must still reach the full pull.
  private readonly down: number;
  move(x: number, y: number) {
    const dy = y - this.y;
    this.y = y;
    // Clamping every step makes the way back count at once at both ends.
    this.pull = clamp(this.pull + dy / (dy > 0 ? this.down : this.travel));
    // A thumb swings around its base. Only a clearly sideways move counts.
    const dx = x - this.x;
    const beyond = Math.abs(dx) - 18 - 0.3 * this.drop;
    this.drop = Math.max(0, this.drop + dy);
    return {
      pull: this.pull,
      weight: Math.sign(dx) * clamp(beyond / 60),
    };
  }
  private drop = 0;
}

type Actions = {
  grip: (ms: number, axes: Keys["grip"]) => void;
  press: (ms: number, code: string, down: boolean) => void;
  command: (name: string, ms: number) => void;
};

export function touchControls(root: HTMLElement, send: Actions) {
  root.classList.add("touch");
  const panel = document.createElement("div");
  panel.className = "touch-controls";
  panel.hidden = true;
  panel.innerHTML =
    sides
      .map(
        (side) =>
          `<div class="brake ${side}" data-side="${side}"><div class="track"><i></i><u></u><b></b></div></div>`,
      )
      .join("") +
    `<div class="walk">
      <div><button data-hold="ArrowLeft">←</button><button class="facing" data-hold="ArrowDown">↓</button><button class="facing" data-hold="ArrowUp">↑</button><button data-hold="ArrowRight">→</button></div>
      <div><button data-hold="KeyW"></button><button class="facing" data-tap="KeyX"></button><button class="run" data-hold="ArrowUp"></button></div>
    </div>
    <div class="quick">
      <button data-command="view"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/></svg></button>
      <button data-more aria-expanded="false">⋯</button>
      <button data-command="pause">Ⅱ</button>
    </div>
    <div class="more" hidden></div>`;
  root.append(panel);
  const find = <T extends Element = HTMLElement>(selector: string) =>
    panel.querySelector<T & HTMLElement>(selector)!;
  const zones = { left: find(".brake.left"), right: find(".brake.right") };
  const walk = find(".walk"),
    quick = find(".quick"),
    more = find(".more"),
    moreButton = find("[data-more]");
  const extras = [
    "instrument",
    "map",
    "zoom",
    "assistant",
    "center",
    "speed",
    "collapse",
    "hud",
  ] as const;
  for (const name of extras) {
    const button = document.createElement("button");
    button.dataset.command = name;
    more.append(button);
  }
  let collapse = false;
  let latest: Frame | undefined;

  type Held = { id: number; grip: Grip; pull: number; weight: number };
  const held: Partial<Record<Side, Held>> = {};
  function share(ms: number) {
    const { left, right } = held;
    const weight = clamp((left?.weight ?? 0) + (right?.weight ?? 0), -1, 1);
    send.grip(ms, {
      ...(left ? { left: left.pull } : {}),
      ...(right ? { right: right.pull } : {}),
      // Centred thumbs leave the weight to the keys and the easing.
      ...(weight ? { weight } : {}),
    });
  }
  // Safari would turn a pull that starts at the edge into a page change.
  for (const area of [zones.left, zones.right, walk])
    area.addEventListener("touchstart", (e) => e.preventDefault(), {
      passive: false,
    });
  for (const side of sides) {
    const zone = zones[side];
    zone.addEventListener("pointerdown", (e) => {
      if (held[side] || !latest) return;
      zone.setPointerCapture(e.pointerId);
      const pull = latest.controls[side];
      held[side] = {
        id: e.pointerId,
        grip: new Grip(
          e.clientX,
          e.clientY,
          pull,
          // On a low screen the thumb moves further than the drawn handle.
          Math.max(110, zone.querySelector(".track")!.clientHeight - 52),
          innerHeight - 14 - e.clientY,
        ),
        pull,
        weight: 0,
      };
      share(e.timeStamp);
    });
    zone.addEventListener("pointermove", (e) => {
      const hand = held[side];
      if (hand?.id !== e.pointerId) return;
      // A quick flick can put several positions into one event.
      const points = e.getCoalescedEvents?.() ?? [];
      for (const p of points.length ? points : [e])
        Object.assign(hand, hand.grip.move(p.clientX, p.clientY));
      share(e.timeStamp);
    });
    const release = (e: PointerEvent) => {
      if (held[side]?.id !== e.pointerId) return;
      delete held[side];
      share(e.timeStamp);
    };
    zone.addEventListener("pointerup", release);
    zone.addEventListener("pointercancel", release);
    zone.addEventListener("lostpointercapture", release);
  }

  // One thumb raises the wing and slides on to the run without lifting.
  const fingers = new Map<number, HTMLElement | null>();
  // The run button takes the place of the turn button after the turn.
  const spent = new Set<number>();
  function press(e: PointerEvent, target: HTMLElement | null) {
    const before = fingers.get(e.pointerId) ?? null;
    if (before === target) return;
    fingers.set(e.pointerId, target);
    const code = before?.dataset.hold;
    if (code && ![...fingers.values()].includes(before)) {
      before.classList.remove("down");
      send.press(e.timeStamp, code, false);
    }
    const { hold, tap } = target?.dataset ?? {};
    if (hold) {
      target!.classList.add("down");
      send.press(e.timeStamp, hold, true);
    }
    if (tap) {
      spent.add(e.pointerId);
      send.press(e.timeStamp, tap, true);
    }
  }
  function under(e: PointerEvent) {
    const button = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>("button");
    return button && walk.contains(button) ? button : null;
  }
  walk.addEventListener("pointerdown", (e) => {
    walk.setPointerCapture(e.pointerId);
    press(e, under(e));
  });
  walk.addEventListener("pointermove", (e) => {
    if (fingers.has(e.pointerId) && !spent.has(e.pointerId)) press(e, under(e));
  });
  const lift = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId)) return;
    press(e, null);
    fingers.delete(e.pointerId);
    spent.delete(e.pointerId);
  };
  walk.addEventListener("pointerup", lift);
  walk.addEventListener("pointercancel", lift);
  walk.addEventListener("lostpointercapture", lift);

  function expand(open: boolean) {
    more.hidden = !open;
    moreButton.setAttribute("aria-expanded", String(open));
  }
  function activate(button: HTMLElement, ms: number) {
    if (button === moreButton) return expand(more.hidden === true);
    const name = button.dataset.command;
    if (!name) return;
    if (name === "collapse") collapse = !collapse;
    // Time and scale have several steps, so their buttons stay at hand.
    if (name !== "speed" && name !== "zoom") expand(false);
    send.command(name, ms);
  }
  const buttonAt = (target: EventTarget | null) =>
    target instanceof Element
      ? target.closest<HTMLElement>(".quick button, .more button")
      : null;
  // No click follows a tap while the other thumb still holds its brake.
  panel.addEventListener(
    "touchend",
    (e) => {
      for (const touch of e.changedTouches) {
        const button = buttonAt(touch.target);
        if (!button) continue;
        // Without this the click could land in the menu that opens here.
        e.preventDefault();
        const end = document.elementFromPoint(touch.clientX, touch.clientY);
        if (buttonAt(end) === button) activate(button, e.timeStamp);
      }
    },
    { passive: false },
  );
  panel.addEventListener("click", (e) => {
    const button = buttonAt(e.target);
    if (button) activate(button, e.timeStamp);
  });
  // A long press on a phone would otherwise select text or open a menu.
  root.addEventListener("contextmenu", (e) => {
    if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
  });
  // Safari zooms the page with two fingers in spite of the viewport settings.
  document.addEventListener("gesturestart", (e) => e.preventDefault());

  function place(element: HTMLElement, { x, y, w, h }: Rect) {
    Object.assign(element.style, {
      left: x + "px",
      top: y + "px",
      width: w + "px",
      height: h + "px",
    });
  }
  let arranged = "",
    size = "";
  function arrange(launch: boolean) {
    const now = innerWidth + " " + innerHeight;
    if (now + launch === arranged) return;
    arranged = now + launch;
    if (now !== size) {
      size = now;
      // A thumb keeps its old coordinates while the screen turns under it.
      for (const side of sides) delete held[side];
      send.grip(performance.now(), {});
    }
    const plan = touchLayout(innerWidth, innerHeight, launch);
    for (const side of sides) {
      const track = plan[side];
      const width = innerWidth * (plan.wide ? 0.34 : 0.42);
      // The thumb may land well beside the drawn handle.
      const top = Math.max(track.y - 24, plan.wind.y + plan.wind.h);
      place(zones[side], {
        x: side === "left" ? 0 : innerWidth - width,
        y: top,
        w: width,
        h: (launch ? plan.actions.y - 6 : innerHeight) - top,
      });
      const drawn = zones[side].querySelector<HTMLElement>(".track")!;
      place(drawn, {
        ...track,
        x: side === "left" ? track.x : track.x - innerWidth + width,
        y: track.y - top,
      });
    }
    place(walk, plan.actions);
    place(quick, plan.tools);
    const { timer } = plan;
    root.style.setProperty("--timer-x", timer.x + "px");
    root.style.setProperty("--timer-y", timer.y + "px");
    root.style.setProperty("--timer-w", timer.w + "px");
    root.style.setProperty("--slider-x", plan.slider.x + "px");
    root.style.setProperty("--slider-y", plan.slider.y + "px");
    root.style.setProperty("--slider-w", plan.slider.w + "px");
  }

  let wake: WakeLockSentinel | undefined;
  // Hands off the screen for a long glide must not switch it off.
  async function stayAwake(on: boolean) {
    try {
      if (!on) {
        await wake?.release();
        wake = undefined;
      } else if (!wake || wake.released)
        wake = await navigator.wakeLock?.request("screen");
    } catch {
      /* The battery saver may refuse. */
    }
  }
  function fillScreen() {
    // On Apple devices a downward swipe, the pull on a brake, ends the full
    // screen. There the game fills it when opened from the home screen.
    if (/iPhone|iPad|Macintosh/.test(navigator.userAgent)) return;
    if (document.fullscreenElement || !document.fullscreenEnabled) return;
    document.documentElement
      .requestFullscreen({ navigationUI: "hide" })
      .catch(() => {});
  }

  function stage(s: Frame) {
    latest = s;
    const standing = !!s.launch;
    arrange(standing);
    walk.classList.toggle("reverse", !!s.launch && s.launch.turn > 0);
    if (walk.hidden !== standing) return;
    walk.hidden = !standing;
    if (standing) return;
    // The buttons vanish at takeoff. Let go of what they still hold.
    for (const [id, button] of fingers) {
      const code = button?.dataset.hold;
      if (code) send.press(performance.now(), code, false);
      button?.classList.remove("down");
      fingers.delete(id);
    }
  }

  return {
    get collapse() {
      return collapse;
    },
    show(visible: boolean, s: Frame, t: typeof de, labels: TouchLabels) {
      const opened = visible && panel.hidden;
      panel.hidden = !visible;
      void stayAwake(visible);
      if (!visible) {
        for (const side of sides) delete held[side];
        for (const button of fingers.values()) button?.classList.remove("down");
        fingers.clear();
        spent.clear();
        latest = undefined;
        expand(false);
        return;
      }
      // A flight can start before the first picture is ready.
      stage(s);
      if (opened) fillScreen();
      const label = (selector: string, text: string) => {
        find(selector).setAttribute("aria-label", text);
        return find(selector);
      };
      label('[data-command="view"]', t.view);
      label('[data-command="pause"]', t.pause);
      label("[data-more]", labels.more);
      label('[data-hold="ArrowLeft"]', labels.stepLeft);
      label('[data-hold="ArrowRight"]', labels.stepRight);
      label('[data-hold="ArrowDown"]', t.walkBack);
      label('.facing[data-hold="ArrowUp"]', labels.toward);
      find('[data-hold="KeyW"]').textContent = labels.raise;
      find('[data-tap="KeyX"]').textContent = labels.turn;
      find(".run").textContent = labels.run;
      for (const name of extras)
        find(`[data-command="${name}"]`).textContent = labels.extras[name];
      find('[data-command="speed"]').dataset.label = labels.extras.speed;
      label(".brake.left", t.pad.left);
      label(".brake.right", t.pad.right);
    },
    draw(s: Frame, rate: number, state: { zoom: boolean; assistant: boolean }) {
      stage(s);
      for (const side of sides) {
        const { style } = zones[side];
        const pull = s.controls[side];
        style.setProperty("--pull", pull.toFixed(3));
        style.setProperty("--wing", s.canopy[side].toFixed(3));
        style.setProperty("--weight", s.controls.weight.toFixed(3));
        const text = Math.round(pull * 100) + "%";
        const handle = zones[side].querySelector("b")!;
        if (handle.textContent !== text) handle.textContent = text;
        zones[side].classList.toggle("held", !!held[side]);
      }
      const quicker = rate > 1 ? rate + "×" : "⋯";
      if (moreButton.textContent !== quicker) moreButton.textContent = quicker;
      if (more.hidden) return;
      const speed = find('[data-command="speed"]');
      const text = speed.dataset.label + " " + rate + "×";
      if (speed.textContent !== text) speed.textContent = text;
      find('[data-command="zoom"]').hidden = !state.zoom;
      find('[data-command="assistant"]').hidden = !state.assistant;
    },
  };
}
