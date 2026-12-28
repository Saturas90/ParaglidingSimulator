import { center, type Terrain } from "../sim/area";
import { dot, forward, rad, sub } from "../sim/math";
import type { Frame } from "../sim/session";
import type de from "./de.json";
import { direction } from "./practice";
import { terrainMap } from "../view/terrain-map";
import type { Checkpoint } from "../sim/cross-country";
import { touchLayout } from "./touch-layout";
export function instruments(
  canvas: HTMLCanvasElement,
  w: Terrain,
  touch = false,
) {
  const ctx = canvas.getContext("2d")!,
    raster = terrainMap(w);
  const meadow = center(w.area.task.polygon);
  const round = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  };
  function panel(x: number, y: number, b: number, h: number, r = 10) {
    ctx.beginPath();
    ctx.roundRect(x, y, b, h, r);
    ctx.fillStyle = "rgba(6,27,42,.78)";
    ctx.fill();
  }
  function text(
    label: string,
    x: number,
    y: number,
    size = 14,
    color = "white",
    align: CanvasTextAlign = "center",
  ) {
    ctx.fillStyle = color;
    ctx.font = "600 " + size + "px Segoe UI, sans-serif";
    ctx.textAlign = align;
    ctx.fillText(label, x, y);
  }
  return (
    s: Frame,
    lang: typeof de,
    rate: number,
    marker: { x: number; y: number; visible: boolean },
    track: { position: { x: number; y: number } }[],
    thermalMap: boolean,
    gamepad: string,
    checkpoint?: Checkpoint,
  ) => {
    const target = checkpoint ?? meadow;
    const d = Math.min(devicePixelRatio, 2),
      W = innerWidth,
      H = innerHeight;
    if (
      canvas.width !== Math.round(W * d) ||
      canvas.height !== Math.round(H * d)
    ) {
      canvas.width = Math.round(W * d);
      canvas.height = Math.round(H * d);
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const a = s.heading / rad,
      dx = target.x - s.p.x,
      dy = target.y - s.p.y,
      dist = Math.hypot(dx, dy);
    const bearing = Math.atan2(dx, dy) / rad;
    const degrees = (val: number) =>
      String(((Math.round(val) % 360) + 360) % 360).padStart(3, "0") + "°";
    const narrow = W < 820,
      mid = W / 2;
    const plan = touch ? touchLayout(W, H, !!s.launch) : undefined;
    ctx.save();
    ctx.translate(0, plan ? plan.compass.y - 18 : 0);
    ctx.shadowBlur = 5;
    ctx.shadowColor = "#182537";
    const ticks = plan ? 4 : 7;
    for (
      let i = Math.floor(a / 5) - ticks;
      i <= Math.floor(a / 5) + ticks;
      i++
    ) {
      const x = mid + (i * 5 - a) * (narrow || plan ? 3.2 : 5.3);
      if (i % 9 === 0)
        text(
          ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][(((i / 9) % 8) + 8) % 8],
          x,
          32,
          17,
        );
      else {
        ctx.fillStyle = "white";
        ctx.fillRect(x, 21, 1.7, i % 3 ? 5 : 10);
      }
    }
    text("▲", mid, 47, 14, "#ffb03d");
    text(degrees(a), mid, 66, 14);
    ctx.restore();
    const wind = Math.hypot(s.wind.x, s.wind.y);
    const showVertical = s.terrainWind || s.convection || !!s.valley;
    const compact = narrow && W >= 550 && H < 560;
    if (s.launch || wind > 0 || s.gust || showVertical) {
      // Wind source relative to the wing, independent of the pilot's view.
      const bearing = Math.atan2(
        -dot(s.wind, forward(s.heading + Math.PI / 2)),
        -dot(s.wind, forward(s.heading)),
      );
      const half = plan
        ? (s.gust || showVertical ? plan.wind.w : 130) / 2
        : 129;
      const x = plan
        ? plan.wind.x + plan.wind.w - half
        : compact
          ? W - 141
          : narrow
            ? mid
            : 151;
      // The arrow alone shows the source where every line counts.
      const skipped = plan ? 19 : 0;
      const y = plan
        ? plan.wind.y - skipped
        : compact
          ? 125
          : narrow
            ? s.launch
              ? 224
              : 185
            : s.launch
              ? 120
              : 83;
      panel(
        x - half,
        y + skipped,
        2 * half,
        (showVertical ? 66 : 45) - skipped,
      );
      if (wind >= 0.05) {
        ctx.save();
        ctx.translate(x - half + (plan ? 14 : 25), y + (plan ? 32 : 23));
        ctx.rotate(bearing);
        text("↓", 0, 8, 25, "#72e7c7");
        ctx.restore();
      }
      if (!plan)
        text(
          wind < 0.05
            ? lang.calm
            : lang.windFrom + " " + direction(bearing / rad, lang),
          x,
          y + 18,
          14,
        );
      const eastWest = w.area.valleyAxis === "east";
      const flow = (eastWest ? s.valley?.x : s.valley?.y) ?? 0;
      const along = eastWest
        ? flow > 0
          ? " E"
          : " W"
        : flow > 0
          ? " N"
          : " S";
      text(
        (plan && wind < 0.05 ? lang.calm : wind.toFixed(1) + " m/s") +
          (s.gust ? "  ·  " + lang.gust + " +" + s.gust.toFixed(1) : "") +
          (Math.abs(flow) > 0.05 ? "  ·  " + lang.valley + along : ""),
        x,
        y + 36,
        s.valley && s.gust ? 11 : 13,
        "#bdebe5",
      );
      if (showVertical) {
        const up = s.wind.z;
        const label =
          s.lee > 0.18
            ? lang.lee
            : Math.abs(s.thermal) > 0.05 && Math.abs(up - s.thermal) > 0.1
              ? lang.verticalAir
              : s.thermal > 0.05 && up > 0.05
                ? lang.thermal
                : s.thermal < -0.05 && up < -0.05
                  ? lang.sinkRing
                  : up > 0.1
                    ? lang.ridge
                    : up < -0.1
                      ? lang.downdraft
                      : s.terrainWind
                        ? lang.terrainWind
                        : lang.verticalAir;
        const vertical =
          Math.abs(up) < 0.05 ? "0.0" : (up > 0 ? "+" : "") + up.toFixed(1);
        text(
          label + "  " + vertical + " m/s",
          x,
          y + 56,
          14,
          s.lee > 0.18 || up < -0.1 ? "#ffb561" : "#72e7c7",
        );
      }
    }
    if (s.launch) {
      const { balanced, drape, support, lean, aftRate, turn, turning } =
        s.launch;
      const x = plan
          ? plan.ground.x + plan.ground.w / 2
          : compact
            ? 141
            : narrow
              ? mid
              : 151,
        y = plan?.ground.y ?? (compact ? 80 : narrow ? 125 : 20);
      const running = turn === 0 && !!s.controls.run;
      // Standing, the wing itself decides, so shorter brake travel warns sooner.
      const { left, right } = running ? s.controls : s.canopy;
      const braking = Math.max(left, right) > (running ? 0 : 0.32);
      const tilted = Math.abs(lean) > 0.14;
      let state = lang.rising;
      if (drape > 0.97) state = lang.laid;
      else if (tilted) state = lang.tilted;
      else if (balanced) state = running ? lang.run : lang.balanced;
      else if (aftRate > 0.15) state = lang.falling;
      const hint = turning
        ? lang.turning
        : braking
          ? gamepad
            ? lang.pad.release
            : lang.releaseHint
          : tilted
            ? lang.stepHint
            : balanced
              ? turn
                ? lang.turnHint
                : lang.runHint
              : turn && -dot(s.wind, forward(s.heading)) < 2.2
                ? lang.backHint
                : lang.raiseHint;
      const wide = plan?.ground.w ?? 258;
      panel(x - wide / 2, y, wide, 91);
      text(
        turn && !turning ? lang.reverse + " · " + state : state,
        x,
        y + 22,
        turn ? 14 : 16,
        balanced && !tilted ? "#72e7c7" : "#ffb561",
      );
      text(hint, x, y + 43, 13);
      const offset = Math.max(-1, Math.min(1, (lean * Math.cos(turn)) / 0.52));
      ctx.fillStyle = "#63808a";
      ctx.fillRect(x - 106, y + 57, 212, 3);
      ctx.fillStyle = "#72e7c7";
      ctx.fillRect(x - 18, y + 57, 36, 3);
      text("◆", x + offset * 106, y + 63, 13, "#ffb561");
      text(
        "←    " + lang.lift + "  " + Math.round(100 * support) + " %    →",
        x,
        y + 82,
        12,
        "#d5e7ee",
      );
    } else if (s.airborne) {
      const line = sub(s.wing, s.p);
      const side = dot(line, forward(s.heading + Math.PI / 2));
      const fore = dot(line, forward(s.heading));
      const rolling = Math.abs(side) > Math.abs(fore);
      const swing = Math.atan2(rolling ? side : fore, line.z) / rad;
      const { frontal, separation, transfer } = s.flow;
      const warning =
        frontal > 0.18 ? lang.front : separation > 0.5 ? lang.stall : "";
      const top = plan?.status.y ?? (narrow ? 125 : 77);
      const turn = s.rotation;
      const x = plan
          ? plan.status.x + plan.status.w / 2
          : compact
            ? 141
            : narrow
              ? mid
              : 139,
        y = plan || narrow ? top : 20;
      if (s.parachutal && !warning) {
        const { horizontal, sink } = s.parachutal;
        panel(x - 117, y, 234, 51);
        text(lang.parachutal, x, y + 21, 15, "#ffb561");
        text(
          lang.air +
            "   → " +
            horizontal.toFixed(1) +
            "   ↓ " +
            sink.toFixed(1) +
            " m/s",
          x,
          y + 40,
          13,
          "#c8dce8",
        );
      } else if (turn && !warning) {
        const { mode, rate } = turn;
        const title =
          lang[mode] +
          "   " +
          (rate > 0 ? "↻" : "↺") +
          " " +
          Math.round(Math.abs(rate) / rad) +
          "°/s";
        const signed = (n: number) => (n >= 0 ? "+" : "") + n.toFixed(1);
        const detail =
          turn.mode === "sat"
            ? "Pilot " +
              signed(turn.pilotForward) +
              "   " +
              lang.wing +
              " " +
              signed(turn.wingForward) +
              " m/s"
            : mode === "spin"
              ? rate > 0
                ? lang.spinRight
                : lang.spinLeft
              : lang.bank + " " + Math.round(Math.abs(s.roll) / rad) + "°";
        // Leave the raised wingtip clear of the readout in the chase view.
        panel(x - 117, y, 234, 51);
        text(title, x, y + 21, 15, mode === "spin" ? "#ffb561" : "white");
        text(detail, x, y + 40, 13, "#c8dce8");
      } else if (warning || (transfer > 0.1 && Math.abs(swing) >= 12)) {
        const motion = rolling
          ? Math.abs(swing) > 60
            ? "Wingover"
            : lang.rolling
          : lang.pitching;
        const warningX = plan || compact ? x : mid;
        panel(warningX - 109, top, 218, 32);
        text(
          (warning || motion) + "   " + Math.round(swing) + "°",
          warningX,
          top + 21,
          15,
          warning ? "#ffb561" : "white",
        );
      }
    }
    // Standing on the slope, the walking buttons need this space.
    if (plan && s.launch) return;
    const b = plan ? plan.bar.w : narrow ? Math.min(W - 24, 485) : 554,
      h = plan?.bar.h ?? 70,
      X = plan ? plan.bar.x : narrow ? 12 : 22,
      Y = plan ? plan.bar.y : H - h - (narrow ? 12 : 22);
    panel(X, Y, b, h, 14);
    const vals = [
      ["MSL", Math.round(s.p.z) + " m"],
      ["AGL", Math.round(s.height) + " m"],
      ["VARIO", (s.vario > 0 ? "+" : "") + s.vario.toFixed(1) + " m/s"],
      [lang.air.toUpperCase(), Math.round(s.speed * 3.6) + " km/h"],
      [lang.ground.toUpperCase(), Math.round(s.ground * 3.6) + " km/h"],
    ];
    vals.forEach(([key, value], i) => {
      const x = X + ((i + 0.5) * b) / 5;
      text(key, x, Y + (plan ? 16 : 23), 10, "#b1c9d6");
      text(
        value,
        x,
        Y + (plan ? 37 : 49),
        Math.min(19, b / 28),
        i === 2 && s.vario > 0 ? "#62efba" : "white",
      );
    });
    if (plan) {
      const { x, y, w: wide, h: high } = plan.chip;
      panel(x, y, wide, high);
      text(
        "⚑  " + Math.round(dist) + " m   " + degrees(bearing),
        x + wide / 2,
        y + 19,
        13,
      );
      // The weight between the handles, in the middle of the flight data.
      ctx.fillStyle = "#ffffff8c";
      ctx.fillRect(mid - 36, Y - 1, 72, 2);
      text("◆", mid + 36 * s.controls.weight, Y + 5, 13, "#ffae43");
    } else {
      panel(X, Y - 44, 234, 36);
      text(
        "⚑   " +
          Math.round(dist) +
          " m    " +
          degrees(bearing) +
          "    ·    " +
          rate +
          "×",
        X + 117,
        Y - 20,
      );
    }
    // In a short landscape window, reserve the entire wind readout above
    // the map, including the vertical flow line at y = 181.
    const short = compact && showVertical && H < 450;
    const r = plan
        ? plan.map.r
        : short
          ? Math.max(20, Math.min(52, (Y - 208) / 2))
          : narrow
            ? 52
            : Math.min(96, H * 0.115),
      cx = plan?.map.x ?? W - r - 24,
      cy = plan?.map.y ?? (short ? Y - r - 10 : narrow ? Y - 108 : H - r - 26);
    // At Col Rodella the field can project directly behind the minimap.
    // Keep bearing and distance on the instruments when the flag is obscured.
    const nearMap =
      Math.abs(marker.x - cx) < r + 52 &&
      marker.y > cy - r &&
      marker.y - 50 < cy + r;
    const nearReadout = plan
      ? [plan.compass, plan.chip, plan.bar, plan.tools].some(
          ({ x, y, w, h }) =>
            Math.abs(marker.x - x - w / 2) < 52 + w / 2 &&
            marker.y > y &&
            marker.y - 50 < y + h,
        )
      : (marker.x - 52 < X + b && marker.y > Y) ||
        (marker.x - 52 < X + 234 && marker.y > Y - 44 && marker.y - 50 < Y - 8);
    if (!s.launch && marker.visible && dist > 80 && !nearMap && !nearReadout) {
      const { x, y } = marker;
      panel(x - 52, y - 50, 104, 28);
      text("⚑  " + (dist / 1000).toFixed(2) + " km", x, y - 31);
      text("▼", x, y - 7, 18, "#ffad31");
    }
    const m =
      dist < 600 ? 3 : s.convection && thermalMap ? 5 : dist < 2500 ? 13 : 44;
    const { map, overlay, ox, oy } = raster(s, s.p.x, s.p.y, m, thermalMap);
    const scale = r / 95;
    ctx.save();
    round(cx, cy, r);
    ctx.clip();
    const left = cx + ((ox - s.p.x) / m - 144) * scale;
    const top = cy + ((s.p.y - oy) / m - 144) * scale;
    ctx.drawImage(map, left, top, map.width * scale, map.height * scale);
    if (overlay) {
      ctx.drawImage(overlay, left, top, map.width * scale, map.height * scale);
    }
    ctx.strokeStyle = "#ff9028";
    ctx.lineWidth = 2.7;
    ctx.beginPath();
    for (const { position: p } of track.slice(-600))
      ctx.lineTo(
        cx + ((p.x - s.p.x) / m) * scale,
        cy - ((p.y - s.p.y) / m) * scale,
      );
    ctx.stroke();
    if (checkpoint) {
      round(
        cx + (dx * scale) / m,
        cy - (dy * scale) / m,
        (checkpoint.radius * scale) / m,
      );
      ctx.fillStyle = "#ffb55324";
      ctx.fill();
      ctx.strokeStyle = "#ffca4b";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    const k = Math.min(scale / m, (r - 10) / (dist || 1));
    round(cx + dx * k, cy - dy * k, 5);
    ctx.fillStyle = "#ff8e21";
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.translate(cx, cy);
    ctx.rotate(s.heading);
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(8, 10);
    ctx.lineTo(0, 6);
    ctx.lineTo(-8, 10);
    ctx.closePath();
    ctx.fillStyle = "white";
    ctx.fill();
    ctx.restore();
    round(cx, cy, r);
    ctx.strokeStyle = "#ffffffc9";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // The handles under the thumbs show their own pull.
    if (plan) return;
    const bx = X,
      by = Y - 110;
    panel(bx, by, 234, 58);
    for (const [i, num] of [s.controls.left, s.controls.right].entries()) {
      const x = bx + 10 + i * 128;
      if (!gamepad) text("+", x + 5, by + 17, 13, "#ffb561");
      text(
        (gamepad ? (i ? "R " : "L ") : i ? "D " : "A ") +
          Math.round(num * 100) +
          "%",
        x + (gamepad ? 43 : 35),
        by + 17,
        12,
      );
      if (!gamepad) text(i ? "−3" : "−1", x + 77, by + 17, 12, "#c8dce8");
      ctx.fillStyle = "#63808a";
      ctx.fillRect(x, by + 23, 86, 4);
      ctx.fillStyle = "#ffa638";
      ctx.fillRect(x, by + 23, 86 * num, 4);
      const response = i ? s.canopy.right : s.canopy.left;
      ctx.fillStyle = "white";
      ctx.fillRect(x + 86 * response - 1, by + 21, 2, 8);
    }
    text("◆", bx + 117 + s.controls.weight * 13, by + 23, 11, "#ffae43");
    text(
      gamepad || "+ " + lang.space + "    − S",
      bx + 10,
      by + 46,
      12,
      "#c8dce8",
      "left",
    );
    const weight = Math.round(s.controls.weight * 100);
    text(
      gamepad
        ? lang.pad.weight + " " + (weight > 0 ? "+" : "") + weight + "%"
        : "⇧ " + lang.fine,
      bx + 224,
      by + 46,
      12,
      "#c8dce8",
      "right",
    );
  };
}
