// The address names the chosen area, so a reload keeps it. The packaged
// desktop game serves only its exact entry page and uses the fragment.
export const desktop =
  location.protocol !== "http:" && location.protocol !== "https:";

export const requestedArea = () =>
  (desktop
    ? location.hash.slice(1)
    : new URLSearchParams(location.search).get("area")) || undefined;

function address(area?: string) {
  const url = new URL(location.href);
  if (desktop) url.hash = area ?? "";
  else if (area) url.searchParams.set("area", area);
  else url.searchParams.delete("area");
  return url;
}

// The back button of a phone then returns to the choice of areas. The desktop
// window has no such button and keeps a single entry.
export const enterArea = (area: string) =>
  desktop
    ? history.replaceState(null, "", address(area))
    : history.pushState("chosen", "", address(area));

export const openArea = (area: string) => location.assign(address(area));

// A fresh page releases the entire WebGL scene of the old area.
export function leaveArea() {
  // The choice this area came from is still the previous entry.
  if (history.state === "chosen") return history.back();
  if (!desktop) return location.replace(address());
  // The desktop shell reloads its entry page as soon as it is shown again.
  history.replaceState(null, "", address());
}
