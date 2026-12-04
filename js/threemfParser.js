import * as THREE from 'three';
import { ThreeMFLoader } from 'three/loaders/3MFLoader.js';
import { extract3MFMetadata } from './metadataExtractor.js';
import { resolveMulticolorMaterials } from './colorResolver.js';

/**
 * Counts triangles in a BufferGeometry.
 */
function countGeometryTriangles(geometry) {
  if (!geometry) return 0;
  if (geometry.index) {
    return Math.floor(geometry.index.count / 3);
  }
  const pos = geometry.getAttribute('position');
  return pos ? Math.floor(pos.count / 3) : 0;
}

/**
 * Extracts a representative hex color from an Object3D subtree.
 */
function extractRepresentativeColor(object3D) {
  let hex = '#8c96a8';
  object3D.traverse((node) => {
    if (!node.isMesh) return;
    const mat = Array.isArray(node.material) ? node.material[0] : node.material;
    if (mat && mat.color) {
      hex = `#${mat.color.getHexString()}`;
    } else if (node.geometry && node.geometry.getAttribute('color')) {
      const cAttr = node.geometry.getAttribute('color');
      if (cAttr.count > 0) {
        const c = new THREE.Color(cAttr.getX(0), cAttr.getY(0), cAttr.getZ(0));
        hex = `#${c.getHexString()}`;
      }
    }
  });
  return hex;
}

/**
 * Computes bounding box dimensions (in mm) and triangle count for an extracted object.
 */
function computeObjectMetrics(object3D, unitScale) {
  object3D.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object3D);
  const size = new THREE.Vector3();
  box.getSize(size);

  let triangles = 0;
  const meshes = [];
  object3D.traverse((node) => {
    if (node.isMesh && node.geometry) {
      triangles += countGeometryTriangles(node.geometry);
      meshes.push(node);
    }
  });

  return {
    triangles,
    meshes,
    dimensionsMm: {
      x: +(size.x * unitScale).toFixed(2),
      y: +(size.y * unitScale).toFixed(2),
      z: +(size.z * unitScale).toFixed(2),
    },
    estimatedBinaryBytes: 84 + triangles * 50,
  };
}

/**
 * Flattens top-level build items or component groups into selectable individual objects.
 */
function collectSelectableNodes(rootGroup) {
  const nodes = [];
  for (const child of rootGroup.children) {
    let hasMesh = false;
    child.traverse((n) => {
      if (n.isMesh && n.geometry) hasMesh = true;
    });
    if (hasMesh) {
      nodes.push(child);
    }
  }
  return nodes;
}

/**
 * Builds an ExtractedObject record from a single Three.js Object3D node.
 */
function buildExtractedObject(node, index, unitScale, slicerNames) {
  const metrics = computeObjectMetrics(node, unitScale);
  if (metrics.triangles === 0) return null;

  const rawName =
    (node.name && node.name.trim()) ||
    slicerNames[index] ||
    `object_${String(index + 1).padStart(2, '0')}`;

  const id = `obj_${index + 1}`;
  node.userData.extractedId = id;

  for (const mesh of metrics.meshes) {
    mesh.userData.extractedId = id;
  }

  return {
    id,
    index,
    name: rawName,
    exportName: rawName,
    object3D: node,
    meshes: metrics.meshes,
    triangles: metrics.triangles,
    dimensionsMm: metrics.dimensionsMm,
    estimatedBinaryBytes: metrics.estimatedBinaryBytes,
    color: extractRepresentativeColor(node),
    partCount: metrics.meshes.length,
    isAssembly: metrics.meshes.length > 1,
    selected: true,
    mergeSelected: false,
    visible: true,
  };
}

function yieldToUI() {
  return new Promise((resolve) => setTimeout(resolve, 16));
}

/**
 * Parses a .3mf ArrayBuffer into a Three.js rootGroup and an array of ExtractedObject records.
 * @param {ArrayBuffer} arrayBuffer
 * @param {string} fileName
 */
export function parse3MFBuffer(arrayBuffer, fileName = 'model.3mf') {
  const metadata = extract3MFMetadata(arrayBuffer, fileName);
  const { unit, unitScale, modelSettings } = metadata;

  const loader = new ThreeMFLoader();
  const rootGroup = loader.parse(arrayBuffer);
  rootGroup.updateMatrixWorld(true);

  const rawNodes = collectSelectableNodes(rootGroup);
  const objects = [];

  rawNodes.forEach((node, index) => {
    const obj = buildExtractedObject(node, index, unitScale, modelSettings.slicerNames);
    if (obj) objects.push(obj);
  });

  resolveMulticolorMaterials(rootGroup, objects, metadata);
  delete metadata.files;

  const totalTriangles = objects.reduce((acc, o) => acc + o.triangles, 0);

  return {
    fileName,
    unit,
    unitScale,
    rootGroup,
    objects,
    totalTriangles,
    metadata,
  };
}

/**
 * Asynchronous staged parser that yields to the UI thread and reports progress.
 */
export async function parse3MFBufferAsync(arrayBuffer, fileName = 'model.3mf', onProgress = null) {
  if (onProgress) onProgress({ stage: 'unpacking', percent: 30 });
  await yieldToUI();

  const metadata = extract3MFMetadata(arrayBuffer, fileName);
  const { unit, unitScale, modelSettings } = metadata;

  if (onProgress) onProgress({ stage: 'parsing', percent: 48 });
  await yieldToUI();

  const loader = new ThreeMFLoader();
  const rootGroup = loader.parse(arrayBuffer);
  rootGroup.updateMatrixWorld(true);

  const rawNodes = collectSelectableNodes(rootGroup);
  const objects = [];

  for (let i = 0; i < rawNodes.length; i++) {
    const obj = buildExtractedObject(rawNodes[i], i, unitScale, modelSettings.slicerNames);
    if (obj) objects.push(obj);

    if (onProgress && (i % 5 === 0 || i === rawNodes.length - 1)) {
      const pct = 72 + Math.round(((i + 1) / Math.max(1, rawNodes.length)) * 20);
      onProgress({ stage: 'measuring', percent: pct, current: i + 1, total: rawNodes.length });
      await yieldToUI();
    }
  }

  resolveMulticolorMaterials(rootGroup, objects, metadata);
  delete metadata.files;

  const totalTriangles = objects.reduce((acc, o) => acc + o.triangles, 0);

  return {
    fileName,
    unit,
    unitScale,
    rootGroup,
    objects,
    totalTriangles,
    metadata,
  };
}
