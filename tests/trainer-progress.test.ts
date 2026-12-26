import { expect, it } from "vitest";
import { TrainerProgress } from "../src/ui/trainer-progress";

const scope = ["hill@1", "model/1", "wing@1", "exercise@1"];

it("keeps ordered session results per level and aid without IndexedDB", async () => {
  const progress = new TrainerProgress(scope);
  const scores = Array.from({ length: 12 }, (_, i) => ({
    gain: -i - 1,
    core: i / 2,
  }));
  for (const score of scores) void progress.record("easy", "guided", score);
  const before = progress.read("easy");
  await progress.record("easy", "plain", { gain: 12, core: 90 });
  await progress.record("expert", "guided", { gain: 7, core: 0 });

  const { guided, plain, temporary } = await before;
  expect(temporary).toBe(true);
  expect(plain.count).toBe(0);
  expect(guided).toEqual({
    count: 12,
    gainSum: -78,
    coreSum: 33,
    bestGain: -1,
    bestCore: 5.5,
    recent: scores.slice(-10),
  });
  guided.recent[0].gain = 99;
  expect(await progress.read("easy")).toMatchObject({
    guided: { count: 12, recent: scores.slice(-10) },
    plain: { count: 1, bestCore: 90 },
  });
  expect((await progress.read("expert")).guided.bestGain).toBe(7);
});

it("only retains valid gain and half-second core samples from a completed score", async () => {
  const progress = new TrainerProgress(scope);
  const score = { gain: 1.5, core: 4, heights: [0, 1.5] };
  const saving = progress.record("standard", "plain", score);
  score.gain = 10;
  await saving;
  for (const invalid of [
    { gain: NaN, core: 1 },
    { gain: Infinity, core: 0 },
    { gain: 0, core: -0.5 },
    { gain: 1, core: 90.5 },
    { gain: 2, core: 1.3 },
  ])
    await progress.record("standard", "plain", invalid);
  const { plain } = await progress.read("standard");
  expect(plain.count).toBe(1);
  expect(plain.recent).toEqual([{ gain: 1.5, core: 4 }]);
});
