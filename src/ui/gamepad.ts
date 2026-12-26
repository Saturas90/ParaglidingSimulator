import "./gamepad.css";
import type de from "./de.json";
import {
  binding,
  calibrated,
  channels,
  defaults,
  deviceKey,
  hasDuplicate,
  initialBinding,
  minTravel,
  oneDevice,
  raw,
  rigControls,
  type Channel,
  type Pad,
  type Profile,
  type Rig,
} from "./pad-input";
import { loadProfile, loadRig, saveProfile, saveRig } from "./pad-profile";

type Labels = typeof de.pad;
const option = (pad: Pad) =>
  new Option(pad.index + 1 + " · " + pad.id, deviceKey(pad));

function connected() {
  try {
    return Array.from(navigator.getGamepads()).filter(
      (pad): pad is Gamepad => !!pad?.connected,
    );
  } catch {
    // Unavailable API or blocked by the host. Keyboard stays available.
    return null;
  }
}

// Show which physical grip moved even before it has been assigned. Keep a
// numeric baseline so slow travel registers and mutable gamepads work too.
function motionHint(output: HTMLElement, t: Labels) {
  const baseline = new Map<string, number>();
  return (pads: Pad[]) => {
    let delta = 0;
    for (const pad of pads) {
      const detect = (kind: string, index: number, value: number) => {
        const label = `${t.device} ${pad.index + 1} · ${kind} ${index}`;
        const start = baseline.get(label);
        if (start === undefined) baseline.set(label, value);
        else if (Math.abs(value - start) >= minTravel) {
          baseline.set(label, value);
          if (Math.abs(value - start) > delta) {
            delta = Math.abs(value - start);
            output.textContent = t.moved + " · " + label;
          }
        }
      };
      pad.axes.forEach((value, i) => detect(t.axis, i, value));
      pad.buttons.forEach((button, i) => detect(t.button, i, button.value));
    }
  };
}

export class Gamepads {
  private selected?: { rig: Rig; slots: number[]; temporary: boolean };
  private session = new Map<string, Profile>();
  private sessionRig?: Rig;
  private separate = false;
  lost = false;

  get indicator() {
    return this.selected ? (this.separate ? "USB" : "Gamepad") : "";
  }

  uses(index: number) {
    return this.selected?.slots.includes(index);
  }

  label(t: Labels) {
    if (this.lost) return this.separate ? t.usbLost : t.lost;
    if (!this.selected) return "Gamepad / USB";
    return this.selected.temporary
      ? this.separate
        ? t.usbTemporary
        : t.temporary
      : this.indicator + " ✓";
  }

  disconnect() {
    this.selected = undefined;
    this.lost = true;
  }

  // Never pick a replacement automatically, even if it occupies the same slot.
  read() {
    if (!this.selected) return undefined;
    return rigControls(connected() ?? [], this.selected.rig);
  }

  setup(panel: HTMLElement, t: Labels, close: () => void) {
    const find = <T extends HTMLElement>(selector: string) =>
      panel.querySelector<T>(selector)!;
    panel.classList.add("pad-panel");
    panel.innerHTML = `
      <div class="pad-title"><h2>${t.title}</h2><button data-action="back">${t.back}</button></div>
      <div class="choices pad-mode">
        <button class="pad-single">Gamepad</button>
        <button class="pad-multi">${t.separate}</button>
      </div>
      <p class="pad-help"></p>
      <output class="pad-motion"></output>
      <label class="pad-device">${t.device}<select></select></label>
      <div class="pad-channels"></div>
      <p role="status"></p>
      <div class="pad-actions">
       <button class="pad-keyboard">${t.keyboard}</button>
       <button class="pad-reset">${t.reset}</button>
       <button class="pad-apply primary">${t.apply}</button>
      </div>`;
    const devices = find<HTMLSelectElement>(".pad-device select"),
      cards = find(".pad-channels"),
      status = find('[role="status"]'),
      apply = find<HTMLButtonElement>(".pad-apply"),
      reset = find<HTMLButtonElement>(".pad-reset");
    let list: Gamepad[] = [];
    let separate = this.separate;
    let rig = this.selected && structuredClone(this.selected.rig);
    let readers: ((pads: Pad[]) => void)[] = [];
    const motion = find(".pad-motion");
    let detect = motionHint(motion, t);

    function card(draft: Rig, channel: Channel) {
      const { devices: ids, profile } = draft;
      const currentPad = (pads: Pad[]) =>
        pads.find((p) => deviceKey(p) === ids[channel]);
      const pad = currentPad(list);
      const weight = channel === "weight";
      const field = document.createElement("fieldset");
      field.dataset.channel = channel;
      const points = weight
        ? (["negative", "zero", "full"] as const)
        : (["zero", "full"] as const);
      const captions = weight
        ? [t.negative, t.center, t.positive]
        : [t.open, t.pulled];
      field.innerHTML = `<legend>${t[channel]}</legend>
        ${separate ? `<select class="pad-unit" aria-label="${t[channel]} · ${t.device}"></select>` : ""}
        <div class="pad-calibration">
        <select aria-label="${t[channel]} · ${t.source}"></select>
        <div class="pad-reading"><span>${t.raw} <b></b></span><strong></strong></div>
        <div class="pad-track ${weight ? "bilateral" : ""}"><i></i></div>
        <div class="pad-points"></div>
        <label for="dead-${channel}">${t.dead}</label>
        <output for="dead-${channel}"></output>
        <input id="dead-${channel}" aria-label="${t[channel]} · ${t.dead}" type="range" min="0" max="40" step="1"></div>`;
      cards.append(field);
      const unit = field.querySelector<HTMLSelectElement>(".pad-unit");
      if (unit) {
        unit.add(new Option(ids[channel] && !pad ? t.missing : t.choose, ""));
        for (const candidate of list) unit.add(option(candidate));
        unit.value = pad ? ids[channel] : "";
        unit.title = unit.selectedOptions[0].text;
        unit.onchange = () => {
          const next = list.find((p) => deviceKey(p) === unit.value);
          ids[channel] = unit.value;
          if (next) profile[channel] = initialBinding(next, channel);
          rebuild();
          cards
            .querySelector<HTMLSelectElement>(
              `[data-channel="${channel}"] .pad-unit`,
            )
            ?.focus();
        };
      }
      if (!pad) {
        field.querySelector<HTMLElement>(".pad-calibration")!.hidden = true;
        field.classList.toggle("invalid", !!ids[channel]);
        return () => {};
      }
      const source = field.querySelector<HTMLSelectElement>(
        ".pad-calibration select",
      )!;
      const dead = field.querySelector("input")!;
      const output = field.querySelector("output")!;
      const sensor = field.querySelector("b")!;
      const result = field.querySelector("strong")!;
      const bar = field.querySelector("i")!;
      const names = pad.mapping === "standard";
      pad.axes.forEach((_, i) =>
        source.add(
          new Option(
            t.axis + " " + i + (names && i === 0 ? " · " + t.stick : ""),
            "a" + i,
          ),
        ),
      );
      if (!weight)
        pad.buttons.forEach((_, i) =>
          source.add(
            new Option(
              t.button +
                " " +
                i +
                (names && i === 6
                  ? " · LT / L2"
                  : names && i === 7
                    ? " · RT / R2"
                    : ""),
              "b" + i,
            ),
          ),
        );
      source.value = profile[channel].source;
      const buttons = points.map((point, i) => {
        const button = document.createElement("button");
        button.dataset.point = point;
        button.textContent = captions[i];
        const stamp = document.createElement("b");
        button.append(stamp);
        button.onclick = () => {
          const live = currentPad(connected() ?? []);
          const value = live && raw(live, profile[channel].source);
          if (value !== undefined && Number.isFinite(value)) {
            profile[channel][point] = value;
            refresh();
          }
        };
        field.querySelector(".pad-points")!.append(button);
        return stamp;
      });
      function refresh() {
        const b = profile[channel];
        dead.value = String(Math.round(b.dead * 100));
        output.value = dead.value + "%";
        points.forEach(
          (point, i) => (buttons[i].textContent = b[point]!.toFixed(2)),
        );
      }
      source.onchange = () => {
        profile[channel] = separate
          ? initialBinding(pad, channel, source.value)
          : binding(channel, source.value);
        refresh();
      };
      dead.oninput = () => {
        profile[channel].dead = dead.valueAsNumber / 100;
        output.value = dead.value + "%";
      };
      refresh();
      return (pads: Pad[]) => {
        const current = currentPad(pads);
        if (!current) return;
        const b = profile[channel];
        const input = raw(current, b.source);
        const value = calibrated(current, channel, b);
        sensor.textContent = input?.toFixed(2) ?? "—";
        result.textContent =
          value === null
            ? "—"
            : (value > 0 && weight ? "+" : "") + Math.round(value * 100) + "%";
        field.classList.toggle("invalid", value === null);
        const amount = (value ?? 0) * (weight ? 50 : 100);
        bar.style.width = Math.abs(amount) + "%";
        bar.style.left = (weight ? 50 + Math.min(0, amount) : 0) + "%";
      };
    }
    function rebuild() {
      cards.replaceChildren();
      const draft = rig;
      readers = draft ? channels.map((channel) => card(draft, channel)) : [];
    }
    const chooseSingle = (pad?: Pad) => {
      const id = pad ? deviceKey(pad) : "";
      devices.value = id;
      rig = pad
        ? {
            devices: oneDevice(id),
            profile: structuredClone(this.session.get(id) ?? loadProfile(pad)),
          }
        : undefined;
      rebuild();
    };
    devices.onchange = () => chooseSingle(list[devices.selectedIndex]);

    const updateList = () => {
      motion.hidden = !separate || !list.length;
      motion.textContent = t.identify;
      detect = motionHint(motion, t);
      if (separate) {
        // Establish neutral readings immediately, before the next animation frame.
        detect(list);
        // Reconnecting may restore the last saved assignment for inspection,
        // never apply it in flight. Preserve any partly calibrated draft.
        if (!rig || !Object.values(rig.devices).some(Boolean)) {
          const saved = this.sessionRig ?? loadRig(list);
          rig = saved
            ? structuredClone(saved)
            : {
                devices: oneDevice(""),
                profile: {
                  left: binding("left", "a0"),
                  right: binding("right", "a0"),
                  weight: binding("weight", "a0"),
                },
              };
        }
        rebuild();
      } else {
        devices.replaceChildren(...list.map(option));
        const active = list.find((p) => deviceKey(p) === rig?.devices.left);
        if (!active) chooseSingle(list[0]);
        else {
          devices.value = deviceKey(active);
          rebuild();
        }
      }
    };
    const mode = (multi: boolean) => {
      if (multi !== separate) {
        separate = multi;
        rig =
          separate === this.separate && this.selected
            ? structuredClone(this.selected.rig)
            : undefined;
      }
      find(".pad-multi").setAttribute("aria-pressed", String(separate));
      find(".pad-single").setAttribute("aria-pressed", String(!separate));
      find(".pad-device").hidden = separate;
      find(".pad-help").textContent = separate ? t.usbHelp : t.help;
      apply.textContent = separate ? t.usbApply : t.apply;
      list = connected() ?? [];
      updateList();
    };
    find(".pad-single").onclick = () => mode(false);
    find(".pad-multi").onclick = () => mode(true);
    mode(separate);

    reset.onclick = () => {
      if (!rig) return;
      for (const c of channels) {
        const pad = list.find((p) => deviceKey(p) === rig?.devices[c]);
        if (pad)
          rig.profile[c] = separate ? initialBinding(pad, c) : defaults(pad)[c];
      }
      rebuild();
    };
    find(".pad-keyboard").onclick = () => {
      this.selected = undefined;
      this.lost = false;
      close();
    };
    apply.onclick = () => {
      const pads = connected() ?? [];
      if (!rig || !rigControls(pads, rig)) return;
      const keys = new Set(Object.values(rig.devices));
      const assigned = pads.filter((p) => keys.has(deviceKey(p)));
      let saved: boolean;
      if (separate) {
        if (keys.size < 2) return;
        saved = saveRig(pads, rig);
        this.sessionRig = saved ? undefined : rig;
      } else {
        saved = saveProfile(assigned[0], rig.profile);
        if (saved) this.session.delete(rig.devices.left);
        else this.session.set(rig.devices.left, rig.profile);
      }
      this.separate = separate;
      this.selected = {
        rig,
        slots: assigned.map((p) => p.index),
        temporary: !saved,
      };
      this.lost = false;
      close();
    };
    return () => {
      const pads = connected();
      const available = pads ?? [];
      if (
        list.length !== available.length ||
        list.some((p, i) => deviceKey(p) !== deviceKey(available[i]))
      ) {
        list = available;
        updateList();
      }
      devices.disabled = reset.disabled = !available.length;
      if (separate) detect(available);
      readers.forEach((read) => read(available));
      const ids = rig ? Object.values(rig.devices) : [];
      const issue = !pads
        ? t.unavailable
        : !available.length
          ? t.connect
          : !rig || ids.includes("")
            ? t.assign
            : ids.some((id) => !available.some((p) => deviceKey(p) === id))
              ? t.missing
              : hasDuplicate(rig)
                ? t.duplicate
                : separate && new Set(ids).size < 2
                  ? t.needTwo
                  : !rigControls(available, rig)
                    ? t.invalid
                    : "";
      apply.disabled = !!issue;
      const note = issue || (separate ? t.usbHint : t.hint);
      if (status.textContent !== note) status.textContent = note;
    };
  }
}
