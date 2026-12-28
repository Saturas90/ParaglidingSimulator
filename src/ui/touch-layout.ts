export type Rect = { x: number; y: number; w: number; h: number };

// One plan for the canvas readings and the DOM controls on a touch screen.
// The thumbs hold the lower edges, so every reading moves to the top or
// between them. Before takeoff the walking buttons replace the flight data.
export function touchLayout(W: number, H: number, launch: boolean) {
  const m = 12;
  const wide = W > H;
  const mid = W / 2;
  const button = 46;
  const tools: Rect = { x: W - m - 3 * button - 16, y: m, w: 154, h: button };
  const r = Math.max(34, Math.min(wide ? 50 : 44, H * 0.12));
  const under = 2 * r + 2 * m;
  const map = { x: m + r, y: m + r, r };
  const compass: Rect = { x: mid - 72, y: wide ? 18 : 62, w: 144, h: 52 };
  const chip: Rect = wide
    ? { x: under, y: m, w: Math.min(158, mid - 76 - under), h: 28 }
    : { x: mid - 79, y: H - m - 48 - 36, w: 158, h: 28 };
  const timer: Rect = wide
    ? { x: under, y: m + 34, w: mid - 76 - under, h: 40 }
    : { x: m, y: under + 4, w: W - 214 - 3 * m, h: 58 };
  // Upright and before takeoff, the free corner leaves the wing in sight.
  const wind: Rect =
    launch && !wide
      ? { x: m, y: m, w: Math.min(214, tools.x - 2 * m), h: 44 }
      : { x: W - m - 214, y: wide ? m + button + 8 : 126, w: 214, h: 44 };
  const status: Rect = wide
    ? { x: 72, y: under, w: 210, h: 51 }
    : { x: mid - 117, y: 190, w: 234, h: 51 };
  const ground: Rect = wide
    ? { x: m, y: m, w: 236, h: 91 }
    : { x: mid - 129, y: 126, w: 258, h: 91 };
  const actions: Rect = { x: m, y: H - m - 52, w: W - 2 * m, h: 52 };
  const b = wide ? Math.min(440, W - 2 * 84) : W - 2 * m;
  const bar: Rect = { x: mid - b / 2, y: H - 8 - 48, w: b, h: 48 };
  const rest = launch ? actions.y : wide ? bar.y : chip.y;
  const fold = Math.min(234, W - 2 * (m + 52 + 6));
  const slider: Rect = {
    x: mid - fold / 2,
    y: rest - 10 - 80,
    w: fold,
    h: 80,
  };
  // The handle needs its own radius beyond both ends of the travel.
  const floor = launch ? actions.y - m : wide ? H - m : bar.y - m;
  const above = wide ? wind : launch ? ground : status;
  const ceiling = Math.max(under, above.y + above.h) + m;
  const h = Math.min(250, floor - ceiling);
  const track = { y: floor - h, w: 52, h };
  return {
    wide,
    tools,
    map,
    compass,
    chip,
    timer,
    wind,
    status,
    ground,
    actions,
    bar,
    slider,
    left: { x: m, ...track } satisfies Rect,
    right: { x: W - m - 52, ...track } satisfies Rect,
  };
}
export type TouchLayout = ReturnType<typeof touchLayout>;
