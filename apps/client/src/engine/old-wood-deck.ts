import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAFT_DECK_TOP_Y } from '@drift/shared';
import { MODEL_TILE } from './raft-deck-geometry.js';
import { appendBoxWaterline, type WaterlineProbe } from './waterline-probes.js';

const widths = [.178, .238, .137, .250];
const gaps = [.059, .064, .054];
const lengths = [.978, .937, .992, .941];
const offsets = [-.008, .024, -.014, .012];
const heights = [.071, .079, .063, .078];
const cuts = [[.12,.43,.76], [.27,.55,.87], [.17,.64,.81], [.19,.46,.92]];
const pieces = widths.map((width, i) => {
  const across = -.493 + widths.slice(0, i).reduce((sum, size, j) => sum + size + gaps[j]!, 0) + width / 2;
  const matrix = new THREE.Matrix4().makeRotationY([-.017, .007, .022, -.016][i]!);
  matrix.setPosition(offsets[i]!, RAFT_DECK_TOP_Y - heights[i]! / 2 - .006, across);
  return { width, length: lengths[i]!, height: heights[i]!, matrix, tint: [0xe6d4bf,0xdac9ae,0xc6bba6,0xf3dfc6][i]! };
});
const shapeMatrix = new THREE.Matrix4().makeRotationY(Math.PI / 2)
  .scale(new THREE.Vector3(MODEL_TILE, 1, MODEL_TILE));

function wornPoint(point: THREE.Vector3, i: number) {
  const { length, width } = pieces[i]!;
  const { x, y, z } = point;
  const t = x / length + .5, span = z / width * 2;
  const wave = .0033 * Math.sin(t * 8.4 + i * 2) + .0018 * Math.sin(t * 19 - i * 2);
  const chip = cuts[i]!.reduce((sum, at, j) => sum + Math.max(0, 1 - Math.abs(t - at) / (.045 + j * .008))
    * (j === 2 ? .016 : .009) * (j === 1 && span > 0 ? .18 : 1), 0);
  const edge = span * (.002 * Math.cos(t * 13 + i) - chip) * Math.abs(span) ** 3;
  const end = Math.abs(x) > length * .47 ? Math.sign(x)
    * (-.007 * Math.max(0, Math.abs(span) - .44) + .008 * Math.sin(span * 12 + i + Math.sign(x))) : 0;
  const bow = .004 * Math.sin(t * 5.6 + i * 2) + .002 * Math.cos(t * 8.7 + span * 1.6);
  return point.set(x + end, y + bow, z + wave + edge);
}

function tint(geometry: THREE.BoxGeometry, colorHex: number) {
  const position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  const color = new THREE.Color(colorHex);
  const rgb = new Float32Array(position.count * 3);
  const { width, depth, height } = geometry.parameters;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / width + .5,
      (position.getZ(i) / depth + .5) * .84 + (position.getY(i) / height + .5) * .16);
    color.toArray(rgb, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
}

export function makeOldDeckWoodTexture(): THREE.DataTexture {
  const size = 256, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const grain = y + Math.sin(x * .031 + y * .015) * 1.5 + Math.sin(x * .012 + y * .033) * 3.5;
    const knot = Math.hypot((x - 106) * .27, (y - 147) * 1.8);
    const knotGrain = Math.max(0, 1 - knot / 12) * (Math.sin(knot * 2) * 6 - 13);
    const shade = Math.sin(grain * .48) * 6 + Math.cos(grain * .12) * 6 + Math.cos(grain * 2.8) * 4 + knotGrain;
    const i = (y * size + x) * 4;
    pixels.set([202 + shade, 181 + shade, 154 + shade, 255], i);
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Match the approved shape in both the installed tile and its silhouette.
export function makeOldWoodDeck(): THREE.BufferGeometry {
  const vector = new THREE.Vector3();
  const parts: THREE.BoxGeometry[] = pieces.map(({ length, height, width, matrix, tint: color }, i) => {
    const geo = new THREE.BoxGeometry(length, height, width, 42, 2, 5);
    tint(geo, color);
    const uv = geo.getAttribute('uv');
    for (let j = 0; j < uv.count; j++) uv.setX(j, i % 2 ? 1 - uv.getX(j) : uv.getX(j));
    const pos = geo.getAttribute('position');
    for (let index = 0; index < pos.count; index++) {
      wornPoint(vector.fromBufferAttribute(pos, index), i);
      pos.setXYZ(index, vector.x, vector.y, vector.z);
    }
    geo.computeVertexNormals();
    return geo.applyMatrix4(matrix);
  });

  for (const [x, z, length, angle] of [[-.338,0,.947,Math.PI / 2], [.314,0,.947,Math.PI / 2],
    [0,0,1.16,-Math.PI / 4], [0,0,1.16,Math.PI / 4]] as const) {
    const diagonal = x === 0;
    const beam = new THREE.BoxGeometry(length, diagonal ? .046 : .078, diagonal ? .068 : .094);
    tint(beam, diagonal ? 0xa09179 : 0xbeb098);
    beam.rotateY(angle).translate(x, diagonal ? -.063 : -.012, z);
    parts.push(beam);
  }
  const result = mergeGeometries(parts).applyMatrix4(shapeMatrix);
  for (const part of parts) part.dispose();
  return result;
}

export function appendOldDeckWaterline(probes: WaterlineProbe[], tile: THREE.Matrix4) {
  const matrix = new THREE.Matrix4();
  for (const [i, piece] of pieces.entries()) {
    matrix.copy(tile).multiply(shapeMatrix).multiply(piece.matrix);
    const box = { width: piece.length, height: piece.height, depth: piece.width };
    appendBoxWaterline(probes, box, matrix, undefined, point => wornPoint(point, i));
  }
}
