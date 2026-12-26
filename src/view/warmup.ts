import * as T from "three";

// Run one frame with every render call replaced by a compile request. The
// passes choose their own targets and cameras, so the programs are the ones
// the first real frame needs. The driver can then build them in parallel,
// where drawing at once would wait for each program in turn.
export function warmUp(renderer: T.WebGLRenderer, draw: () => void) {
  const render = renderer.render;
  const pending: Promise<unknown>[] = [];
  renderer.render = (scene, camera) => {
    // Environment maps are filtered with nested draws of a bare mesh. Their
    // result is kept, so those must really happen.
    if (scene instanceof T.Scene)
      pending.push(renderer.compileAsync(scene, camera));
    else render.call(renderer, scene, camera);
  };
  try {
    draw();
  } finally {
    renderer.render = render;
  }
  return Promise.all(pending);
}
