import "./ui/styles.css";
import { desktop, enterArea, requestedArea } from "./ui/address";
import { chooser } from "./ui/chooser";

// The first page stays small. The game itself and the files of an area are
// loaded only after that area has been chosen.
const root = document.querySelector("main")!;
let playing = false;
async function open(area: string) {
  const { start } = await import("./game");
  playing = true;
  if (requestedArea() !== area) enterArea(area);
  start(area);
}
const choose = () => chooser(root, open);

window.addEventListener("popstate", () => {
  const area = requestedArea();
  // The shell reloads the desktop game when it returns to the choice.
  if (playing) return desktop || location.reload();
  if (area) open(area).catch(choose);
});
const area = requestedArea();
if (area) open(area).catch(choose);
else choose();
