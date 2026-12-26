/* global window */
// Set SOFTWARE_RENDERING=1 on machines without a graphics card. A full picture
// takes up to ten seconds there. The browser test then waits longer and draws
// the scene at half the width and height, with the same graphics quality. What
// it checks stays the same.
export const software = process.env.SOFTWARE_RENDERING === "1";
export const limit = (ms) => (software ? ms * 20 : ms);

// Runs in the page. The game reads the ratio again on every resize.
export function halveResolution() {
  Object.defineProperty(window, "devicePixelRatio", {
    configurable: true,
    value: 0.5,
  });
  window.dispatchEvent(new Event("resize"));
}
