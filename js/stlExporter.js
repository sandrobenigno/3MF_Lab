import * as THREE from 'three';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _cb = new THREE.Vector3();
const _ab = new THREE.Vector3();

/**
 * Collects all triangles for an Object3D subtree in intact 3MF coordinates (scaled to mm).
 */
function collectObjectTriangles(object3D, unitScale = 1, rootGroup = null) {
  object3D.updateMatrixWorld(true);

  let invRoot = null;
  if (rootGroup) {
    rootGroup.updateMatrixWorld(true);
    invRoot = new THREE.Matrix4().copy(rootGroup.matrixWorld).invert();
  }

  const scaleMatrix = new THREE.Matrix4().makeScale(unitScale, unitScale, unitScale);
  const meshEntries = [];
  let totalTriangles = 0;

  object3D.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    const pos = node.geometry.getAttribute('position');
    if (!pos) return;

    const index = node.geometry.getIndex();
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    if (triCount === 0) return;

    const matrix = new THREE.Matrix4().copy(node.matrixWorld);
    if (invRoot) {
      matrix.premultiply(invRoot);
    }
    if (unitScale !== 1) {
      matrix.premultiply(scaleMatrix);
    }

    const flipWinding = matrix.determinant() < 0;
    meshEntries.push({ pos, index, triCount, matrix, flipWinding });
    totalTriangles += triCount;
  });

  return { meshEntries, totalTriangles };
}

/**
 * Reads triangle vertex positions into _vA, _vB, _vC, applies matrix, and computes outward normal.
 */
function readTriangle(entry, triIdx) {
  const { pos, index, matrix, flipWinding } = entry;
  const i0 = index ? index.getX(triIdx * 3) : triIdx * 3;
  const i1 = index ? index.getX(triIdx * 3 + 1) : triIdx * 3 + 1;
  const i2 = index ? index.getX(triIdx * 3 + 2) : triIdx * 3 + 2;

  _vA.fromBufferAttribute(pos, i0).applyMatrix4(matrix);
  if (flipWinding) {
    _vB.fromBufferAttribute(pos, i2).applyMatrix4(matrix);
    _vC.fromBufferAttribute(pos, i1).applyMatrix4(matrix);
  } else {
    _vB.fromBufferAttribute(pos, i1).applyMatrix4(matrix);
    _vC.fromBufferAttribute(pos, i2).applyMatrix4(matrix);
  }

  _cb.subVectors(_vC, _vB);
  _ab.subVectors(_vA, _vB);
  _cb.cross(_ab);
  if (_cb.lengthSq() > 0) {
    _cb.normalize();
  } else {
    _cb.set(0, 0, 0);
  }
}

/**
 * Exports a single extracted 3D object to Binary STL (Uint8Array).
 * Preserves intact original coordinates and scale (mm).
 */
export function exportObjectToBinarySTL(object3D, { unitScale = 1, rootGroup = null, headerText = '3MF-to-STL Workstation' } = {}) {
  const { meshEntries, totalTriangles } = collectObjectTriangles(object3D, unitScale, rootGroup);
  const bufferLength = 84 + totalTriangles * 50;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  // 80-byte ASCII header
  const encoder = new TextEncoder();
  const headerBytes = encoder.encode(headerText.slice(0, 80));
  new Uint8Array(arrayBuffer, 0, 80).set(headerBytes);

  // Triangle count (uint32 little-endian)
  view.setUint32(80, totalTriangles, true);

  let offset = 84;
  for (const entry of meshEntries) {
    for (let t = 0; t < entry.triCount; t++) {
      readTriangle(entry, t);

      // Normal
      view.setFloat32(offset, _cb.x, true);
      view.setFloat32(offset + 4, _cb.y, true);
      view.setFloat32(offset + 8, _cb.z, true);

      // Vertex 1
      view.setFloat32(offset + 12, _vA.x, true);
      view.setFloat32(offset + 16, _vA.y, true);
      view.setFloat32(offset + 20, _vA.z, true);

      // Vertex 2
      view.setFloat32(offset + 24, _vB.x, true);
      view.setFloat32(offset + 28, _vB.y, true);
      view.setFloat32(offset + 32, _vB.z, true);

      // Vertex 3
      view.setFloat32(offset + 36, _vC.x, true);
      view.setFloat32(offset + 40, _vC.y, true);
      view.setFloat32(offset + 44, _vC.z, true);

      // Attribute byte count = 0
      view.setUint16(offset + 48, 0, true);
      offset += 50;
    }
  }

  return new Uint8Array(arrayBuffer);
}

/**
 * Exports a single extracted 3D object to ASCII STL (string).
 */
export function exportObjectToAsciiSTL(object3D, { unitScale = 1, rootGroup = null, solidName = 'object' } = {}) {
  const { meshEntries } = collectObjectTriangles(object3D, unitScale, rootGroup);
  const safeSolid = solidName.replace(/[^\w.-]+/g, '_') || 'object';
  const lines = [`solid ${safeSolid}`];

  for (const entry of meshEntries) {
    for (let t = 0; t < entry.triCount; t++) {
      readTriangle(entry, t);
      lines.push(`  facet normal ${_cb.x} ${_cb.y} ${_cb.z}`);
      lines.push('    outer loop');
      lines.push(`      vertex ${_vA.x} ${_vA.y} ${_vA.z}`);
      lines.push(`      vertex ${_vB.x} ${_vB.y} ${_vB.z}`);
      lines.push(`      vertex ${_vC.x} ${_vC.y} ${_vC.z}`);
      lines.push('    endloop');
      lines.push('  endfacet');
    }
  }

  lines.push(`endsolid ${safeSolid}`);
  return lines.join('\n');
}
