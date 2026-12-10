import { Euler, Quaternion, Vector3 } from 'three';
import { solveTwoBoneLegIK } from './foot-ik.js';
import type { EvaluatedFootPose } from './gait-kinematics.js';
import type { PlayerAnimRig } from './player-animation.js';
import { ANKLE_HEIGHT } from './humanoid-anatomy.js';

const target = new Vector3();
const ankleTargets = [new Vector3(), new Vector3()] as const;
const hipOffset = new Vector3();
const inversePelvis = new Quaternion();
const hipRotation = new Quaternion();
const kneeRotation = new Quaternion();
const desiredLocalRotation = new Quaternion();
const angles = new Euler();
const up = new Vector3(0, 1, 0);
const footNormal = new Vector3();
const soleRotation = new Quaternion();
const pitchRotation = new Quaternion();

function orientSole(foot: EvaluatedFootPose): void {
  footNormal.set(-Math.tan(foot.slopeRoll), 1, -Math.tan(foot.slopePitch)).normalize();
  soleRotation.setFromUnitVectors(up, footNormal)
    .multiply(pitchRotation.setFromEuler(angles.set(foot.anklePitchOffset, 0, 0, 'XYZ')));
}
const SIDES = ['left', 'right'] as const;

/** Solve rendered feet in the coordinate frame of the applied pelvis, including hip sway and yaw. */
export function applyGroundedFootPose(
  rig: PlayerAnimRig,
  left: EvaluatedFootPose,
  right: EvaluatedFootPose,
  weight: number,
): void {
  const pelvis = rig.posePivot;
  inversePelvis.copy(pelvis.quaternion).invert();
  let maxPelvisY = pelvis.position.y;
  for (const side of SIDES) {
    const foot = side === 'left' ? left : right;
    const hip = side === 'left' ? rig.leftLegPivot : rig.rightLegPivot;
    const knee = side === 'left' ? rig.leftKneePivot : rig.rightKneePivot;
    const ankle = side === 'left' ? rig.leftAnklePivot : rig.rightAnklePivot;
    const ankleTarget = ankleTargets[side === 'left' ? 0 : 1];
    orientSole(foot);
    ankleTarget.set(0, ANKLE_HEIGHT, 0).applyQuaternion(soleRotation);
    ankleTarget.x += hip.position.x;
    ankleTarget.y += foot.localY;
    ankleTarget.z += foot.localZ;
    if (!foot.planted) continue;

    // Keep planted feet inside the actual leg reach after damping pelvis height over a step.
    hipOffset.copy(hip.position).applyQuaternion(pelvis.quaternion);
    const dx = ankleTarget.x - pelvis.position.x - hipOffset.x;
    const dz = ankleTarget.z - pelvis.position.z - hipOffset.z;
    const reach = -knee.position.y - ankle.position.y - 0.004;
    const maxRise = Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz));
    maxPelvisY = Math.min(maxPelvisY, ankleTarget.y - hipOffset.y + maxRise);
  }
  pelvis.position.y += (maxPelvisY - pelvis.position.y) * weight;

  for (const side of SIDES) {
    const foot = side === 'left' ? left : right;
    const hip = side === 'left' ? rig.leftLegPivot : rig.rightLegPivot;
    const knee = side === 'left' ? rig.leftKneePivot : rig.rightKneePivot;
    const ankle = side === 'left' ? rig.leftAnklePivot : rig.rightAnklePivot;
    orientSole(foot);
    target
      .copy(ankleTargets[side === 'left' ? 0 : 1])
      .sub(pelvis.position)
      .applyQuaternion(inversePelvis)
      .sub(hip.position);

    // Rotate the original sagittal IK plane sideways to reach the fixed support point.
    const roll = Math.atan2(target.x, -target.y);
    const { hipPitch, kneePitch } = solveTwoBoneLegIK({
      upperLen: -knee.position.y,
      lowerLen: -ankle.position.y,
      targetForward: target.z,
      targetUp: -Math.hypot(target.x, target.y),
    });
    hipRotation.setFromEuler(angles.set(hipPitch, 0, roll, 'ZXY'));
    kneeRotation.setFromEuler(angles.set(kneePitch, 0, 0, 'XYZ'));
    hip.quaternion.slerp(hipRotation, weight);
    knee.quaternion.slerp(kneeRotation, weight);
    desiredLocalRotation.copy(hipRotation).multiply(kneeRotation).invert().multiply(inversePelvis);
    desiredLocalRotation.multiply(soleRotation);
    ankle.quaternion.slerp(desiredLocalRotation, weight);
  }
}
