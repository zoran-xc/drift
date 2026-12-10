/** macOS sends logical scroll direction; a hotbar follows the mouse wheel's physical direction. */
export function getHotbarWheelStep(deltaY: number, mac: boolean, invert: boolean): number {
  return Math.sign(deltaY) * (mac ? -1 : 1) * (invert ? -1 : 1);
}
