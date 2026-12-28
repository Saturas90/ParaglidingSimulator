import "./ui/styles.css";
import { desktop, enterArea, openArea, requestedArea } from "./ui/address";
import { chooser } from "./ui/chooser";

// The first page stays small. The game itself and the files of an area are
// loaded only after that area has been chosen.
const root = document.querySelector("main")!;
let game: typeof import("./game") | undefined;
let failed = false;
async function open(area: string) {
  // A browser may remember a failed module until the page is loaded again.
  if (failed && !desktop) return openArea(area);
  try {
    game = await import("./game");
  } catch (error) {
    console.error(error);
    failed = true;
    throw error;
  }
  if (requestedArea() !== area) enterArea(area);
  game.start(area);
}
const choose = () => chooser(root, open, failed);

window.addEventListener("popstate", () => {
  // Leaving by the back button keeps the points of the flight as well.
  if (game) return void game.left().finally(() => location.reload());
  const area = requestedArea();
  if (area) open(area).catch(choose);
});
const area = requestedArea();
if (area) open(area).catch(choose);
else choose();
