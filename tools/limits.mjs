// Set SOFTWARE_RENDERING=1 on machines without a graphics card. A picture takes
// seconds there, so the browser test waits longer. What it checks stays the same.
export const software = process.env.SOFTWARE_RENDERING === "1";
export const limit = (ms) => (software ? ms * 20 : ms);
