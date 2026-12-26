import { test } from "node:test";
import assert from "node:assert/strict";
import {
  orchestrateFilm, validateFilmContinuity, repairFilmContinuity,
  recoverScenePlan, planScene, statesAt,
} from "../src/index.js";

const character = (x, actions = []) => ({ id: "kael", x, y: 300, size: 40, actions });
const shot = (x, duration = 2, extras = {}) => ({
  width: 640, height: 360, fps: 15, duration, set: "plain",
  characters: [character(x)], ...extras,
});

test("film orchestrator reports large character handoff jumps", () => {
  const input = { shots: [shot(100), shot(520)] };
  const result = orchestrateFilm(input);
  assert.ok(result.diagnostics.some((item) => item.code === "character-position-discontinuity" && item.character === "kael"));
  assert.equal(result.orchestration.shotCount, 2);
  assert.throws(() => orchestrateFilm(input, { continuity: "strict" }), /continuity validation failed/);
  assert.deepEqual(validateFilmContinuity(input), result.diagnostics);
});

test("explicit cuts allow intentional position and facing discontinuities", () => {
  const result = orchestrateFilm({ shots: [shot(100), { ...shot(520), transition: "cut" }] });
  assert.equal(result.diagnostics.some((item) => item.code === "character-position-discontinuity"), false);
});

test("repair mode carries shared character pose and prop positions across shot boundaries", () => {
  const first = shot(100, 2, { props: [{ id: "ball", type: "ball", x: 155, y: 280, size: 22 }],
    characters: [character(100, [{ type: "walk", at: 0, duration: 2, to: 220 }])] });
  const second = shot(520, 2, { props: [{ id: "ball", type: "ball", x: 250, y: 80, size: 22 }] });
  const result = orchestrateFilm({ shots: [first, second] }, { continuity: "repair" });
  const previousEnd = statesAt(result.film.shots[0].scene, 2)[0];
  assert.ok(Math.abs(result.shots[1].characters[0].x - previousEnd.x) < 0.01);
  assert.ok(result.diagnostics.some((item) => item.code === "character-handoff-repaired"));
  assert.ok(result.diagnostics.some((item) => item.code === "prop-handoff-repaired"));
  assert.equal(result.orchestration.repaired, true);
});

test("repair mode preserves held-prop ownership in the next shot", () => {
  const first = shot(100, 2, { props: [{ id: "phone", type: "phone", x: 130, y: 280, size: 22 }],
    characters: [character(100, [{ type: "hold", prop: "phone", at: 0, duration: 0.6 }])] });
  const second = shot(105, 2, { props: [{ id: "phone", type: "phone", x: 135, y: 280, size: 22 }] });
  const result = repairFilmContinuity({ shots: [first, second] });
  assert.ok(result.shots[1].characters[0].actions.some((action) => action.type === "hold" && action.prop === "phone" && action.at === 0));
  assert.ok(result.diagnostics.some((item) => item.code === "held-prop-handoff-repaired"));
});

test("shot orchestration lowers independent intent DAGs before continuity analysis", () => {
  const first = { ...shot(100), intents: [
    { id: "line", actor: "kael", kind: "speak", text: "Next scene!", duration: 1 },
  ] };
  const result = orchestrateFilm({ shots: [first, shot(120)] });
  assert.ok(result.shots[0].characters[0].actions.some((action) => action.type === "say"));
  assert.ok(result.film.shots[0].scene.characters[0].actions.some((action) => action.type === "say"));
});

test("safe recovery shifts dependency-conflicting starts and extends short scenes", () => {
  const input = {
    ...shot(100, 1),
    intents: [
      { id: "walk", actor: "kael", kind: "move", x: 250, y: 300, at: 0, duration: 2 },
      { id: "wave", actor: "kael", kind: "gesture", gesture: "beckon", after: "walk", at: 0, duration: 0.7 },
    ],
  };
  const recovered = recoverScenePlan(input);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.recovered, true);
  assert.ok(recovered.diagnostics.some((item) => item.code === "dependency-time-shift"));
  assert.ok(recovered.diagnostics.some((item) => item.code === "scene-duration-extended"));
  const wave = recovered.scene.characters[0].actions.find((action) => action.type === "gesture");
  assert.ok(wave.at >= 2);
  assert.ok(recovered.scene.duration >= 3);
});

test("recovery does not hide unknown actors, targets or malformed intent input", () => {
  const result = recoverScenePlan({ ...shot(100), intents: [{ id: "bad", actor: "ghost", kind: "wait" }] });
  assert.equal(result.ok, false);
  assert.match(result.error, /unknown actor/);
});

test("recovery can be disabled per repair class", () => {
  const input = { ...shot(100, 1), intents: [{ id: "wait", actor: "kael", kind: "wait", duration: 2 }] };
  const result = recoverScenePlan(input, { extendDuration: false });
  assert.equal(result.ok, false);
  assert.match(result.error, /beyond scene duration/);
});

test("orchestration validates modes and position thresholds", () => {
  assert.throws(() => orchestrateFilm({ shots: [shot(100)] }, { continuity: "guess" }), /continuity must/);
  assert.throws(() => orchestrateFilm({ shots: [shot(100)] }, { maxYawJump: NaN }), /thresholds/);
});
