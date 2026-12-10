import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Group, Vector3 } from 'three';
import { createServer } from 'vite';

const dt = 1 / 60;
const upper = 0.43;
const lower = 0.43;
const ankleHeight = 0.068;

function createRig() {
  const root = new Group();
  const child = (parent) => {
    const object = new Group();
    parent.add(object);
    return object;
  };
  const posePivot = child(root);
  const bodyPivot = child(posePivot);
  const rig = {
    posePivot, bodyPivot,
    headPivot: child(bodyPivot),
    handSocket: child(bodyPivot),
    upperLegLen: upper,
    lowerLegLen: lower,
    basePoseY: upper + lower,
    gender: 'male',
  };
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const arm = child(bodyPivot);
    const leg = child(posePivot);
    const knee = child(leg);
    const ankle = child(knee);
    leg.position.x = sign * 0.11;
    knee.position.y = -upper;
    ankle.position.y = -lower + ankleHeight;
    Object.assign(rig, {
      [`${side}ArmPivot`]: arm,
      [`${side}ForearmPivot`]: child(arm),
      [`${side}LegPivot`]: leg,
      [`${side}KneePivot`]: knee,
      [`${side}AnklePivot`]: ankle,
    });
  }
  root.userData.playerRig = rig;
  return { root, rig };
}

test('grounded poses express stride, grade and curvature while rendered support feet stay pinned', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { updatePlayerLocomotionAnimation: update, getPlayerAnimDebug: debug } =
    await vite.ssrLoadModule('/src/engine/player-animation.ts');
  const { evalGroundedFoot, sampleContinuousTerrain, getTerrainReferenceElevation, WALK_GAIT, JOG_GAIT, RUN_GAIT } = await vite.ssrLoadModule('/src/engine/gait-kinematics.ts');

  function sample(params, action, terrain) {
    const { root, rig } = createRig();
    const profile = action === 'run' ? RUN_GAIT : action === 'jog' ? JOG_GAIT : WALK_GAIT;
    let maxPinError = 0;
    let forwardLean = 0;
    let twistProducts = 0;
    let lateralShift = 0;
    let supportAgreement = 0;
    let airborneFrames = 0;
    let contactFrames = 0;
    let maxAirClearance = 0;
    for (let frame = 0; frame < 160; frame++) {
      update(root, {
        dtSec: dt, timeSec: frame * dt, phaseOffset: 0, posture: 'stand',
        moving: action !== 'idle', sprinting: action === 'run', ...params(frame),
      });
      if (frame < 40) continue;
      const metrics = debug(root);
      forwardLean += metrics.forwardLean / 120;
      twistProducts += metrics.pelvisTwist * metrics.shoulderTwist / 120;
      lateralShift = Math.max(lateralShift, Math.abs(metrics.lateralShift));
      supportAgreement += (Number(metrics.leftPlanted) - Number(metrics.rightPlanted)) * metrics.lateralShift / 120;
      airborneFrames += Number(!metrics.leftPlanted && !metrics.rightPlanted);
      contactFrames += Number(metrics.leftPlanted) + Number(metrics.rightPlanted);
      if (!terrain) continue;
      let minClearance = Infinity;

      for (const [side, phase] of [['left', 0], ['right', 0.5]]) {
        const x = rig[`${side}LegPivot`].position.x;
        const foot = evalGroundedFoot(metrics.travelZ, phase, profile, terrain, x);
        const sole = rig[`${side}AnklePivot`].localToWorld(new Vector3(0, -ankleHeight, 0));
        const ground = sampleContinuousTerrain(terrain, metrics.travelZ + sole.z, sole.x).height
          - getTerrainReferenceElevation(terrain, metrics.travelZ);
        minClearance = Math.min(minClearance, sole.y - ground);
        if (!foot.planted) continue;
        const target = new Vector3(x, foot.localY, foot.localZ);
        maxPinError = Math.max(maxPinError, sole.distanceTo(target));
      }
      if (!metrics.leftPlanted && !metrics.rightPlanted) {
        maxAirClearance = Math.max(maxAirClearance, minClearance);
      }
    }
    return { ...debug(root), maxPinError, forwardLean, twistProducts, lateralShift, supportAgreement, airborneFrames, contactFrames, maxAirClearance };
  }

  const walk = sample(() => ({ previewAction: 'walk' }), 'walk', 'flat');
  const run = sample(() => ({ previewAction: 'run' }), 'run', 'flat');
  const stairs = sample(() => ({ previewAction: 'walk', terrainMode: 'stairs' }), 'walk', 'stairs');
  const slope = sample(() => ({ previewAction: 'walk', terrainMode: 'slope' }), 'walk', 'slope');
  const runStairs = sample(() => ({ previewAction: 'run', terrainMode: 'stairs' }), 'run', 'stairs');
  const runSlope = sample(() => ({ previewAction: 'run', terrainMode: 'slope' }), 'run', 'slope');
  const downhill = sample(() => ({ moveDeltaZ: 1.55 * dt, verticalVelocity: -0.5, stepDistance: 1.55 * dt }), 'walk');
  t.diagnostic(JSON.stringify([walk, run, stairs, slope, runStairs, runSlope, downhill].map(({ grade, forwardLean, maxPinError }) => ({ grade, forwardLean, maxPinError }))));
  assert.ok(walk.forwardLean > 0.075 && run.forwardLean > walk.forwardLean + 0.1);
  assert.ok(stairs.forwardLean > slope.forwardLean && slope.forwardLean > walk.forwardLean);
  assert.ok(downhill.grade < -0.25 && downhill.forwardLean < walk.forwardLean);
  assert.ok(walk.twistProducts < -0.001 && run.twistProducts < walk.twistProducts);
  assert.ok(walk.lateralShift > 0.014 && run.lateralShift > 0.014);
  assert.ok(walk.supportAgreement > 0.007 && run.supportAgreement > 0.007);
  for (const gait of [walk, run, stairs, slope, runStairs, runSlope]) assert.ok(gait.maxPinError < 0.001);

  for (const terrain of ['flat', 'stairs', 'stairs-down', 'slope', 'slope-down', 'slope-diagonal-up', 'slope-diagonal-down']) {
    const [w, j, r] = ['walk', 'jog', 'run'].map((action) =>
      sample(() => ({ previewAction: action, terrainMode: terrain }), action, terrain));
    assert.ok(w.airborneFrames === 0 && j.airborneFrames > 0 && r.airborneFrames > 43, terrain);
    assert.ok(w.contactFrames > j.contactFrames && j.contactFrames > r.contactFrames, terrain);
    assert.ok(r.maxAirClearance > 0.055, terrain);
    assert.ok(r.travelZ / j.travelZ > 1.7 && j.travelZ / w.travelZ > 2, terrain);
    assert.ok([w, j, r].every((gait) => gait.maxPinError < 0.001), terrain);
    if (terrain.includes('down')) assert.ok(w.grade < -0.15, terrain);
  }
  assert.ok(sampleContinuousTerrain('slope-diagonal-up', 0, 0.11).height > 0);

  const curve = (direction) => (frame) => {
    const angle = direction * frame * dt * 2;
    return {
      moveDeltaX: Math.sin(angle) * 1.55 * dt,
      moveDeltaZ: Math.cos(angle) * 1.55 * dt,
      stepDistance: 1.55 * dt,
      facingYaw: angle,
    };
  };
  const left = sample(curve(1), 'walk');
  const right = sample(curve(-1), 'walk');
  const idleSpin = sample((frame) => ({ facingYaw: frame / 20 }), 'idle');
  const straight = sample((frame) => ({ moveDeltaZ: 1.55 * dt, stepDistance: 1.55 * dt, facingYaw: frame / 20 }), 'walk');
  assert.ok(left.turnLean < -0.1 && right.turnLean > 0.1);
  assert.equal(idleSpin.turnLean, 0);
  assert.equal(straight.turnLean, 0);
  t.diagnostic(JSON.stringify({
    walkSwayCm: walk.lateralShift * 100,
    runSwayCm: run.lateralShift * 100,
    leftBankDeg: left.turnLean * 180 / Math.PI,
    rightBankDeg: right.turnLean * 180 / Math.PI,
  }));
});
