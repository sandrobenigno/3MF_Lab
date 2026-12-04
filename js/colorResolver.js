import * as THREE from 'three';
import { strFromU8 } from '../vendor/three/libs/fflate.module.js';

/**
 * Decodes Bambu Studio / OrcaSlicer / PrusaSlicer `paint_color` / `mmu_segmentation` hex code
 * into a 1-based extruder/filament slot index (or null if unpainted).
 */
export function decodePaintColorSlot(code) {
  if (!code || typeof code !== 'string') return null;
  const trimmed = code.trim();
  if (!trimmed) return null;

  // PrusaSlicer / Bambu Studio / OrcaSlicer TriangleSelector nibble encoding:
  // Nibbles are written in reverse order (last hex char is the root nibble).
  // Low 2 bits = split_sides (0 = leaf), bits 2..3 = state (0=none, 1=slot1, 2=slot2, 3=extended).
  // When state === 3 (root nibble 0xC), the preceding nibble holds (slot - 3), e.g.:
  // "4" -> 1, "8" -> 2, "0C" -> 3, "1C" -> 4, "2C" -> 5, etc.
  const rootNibble = parseInt(trimmed[trimmed.length - 1], 16);
  if (!Number.isFinite(rootNibble)) return null;

  if ((rootNibble & 0x03) === 0) {
    const state = (rootNibble >> 2) & 0x03;
    if (state === 0) return null;
    if (state < 3) return state;

    const extNibble = trimmed.length >= 2 ? parseInt(trimmed[trimmed.length - 2], 16) : 0;
    return 3 + (Number.isFinite(extNibble) ? extNibble : 0);
  }

  // Subdivided triangle: walk backwards through nibbles to find the first leaf state
  for (let i = trimmed.length - 2; i >= 0; i--) {
    const nib = parseInt(trimmed[i], 16);
    if (!Number.isFinite(nib)) continue;
    if ((nib & 0x03) === 0) {
      const state = (nib >> 2) & 0x03;
      if (state === 0) continue;
      if (state < 3) return state;
      const extNibble = i >= 1 ? parseInt(trimmed[i - 1], 16) : 0;
      return 3 + (Number.isFinite(extNibble) ? extNibble : 0);
    }
  }

  return null;
}

/**
 * Encodes a 1-based extruder/filament slot index into a Bambu/Orca/Prusa `paint_color` string.
 */
export function encodeSlotToPaintColor(slot) {
  const s = Number(slot);
  if (!Number.isFinite(s) || s < 1) return null;
  if (s === 1) return '4';
  if (s === 2) return '8';
  const ext = (s - 3).toString(16).toUpperCase();
  return `${ext}C`;
}

function normalizeModelPath(p) {
  return String(p || '').replace(/^\/+/, '').toLowerCase();
}

/**
 * Parses a single .model XML into its objects (with components and per-triangle paint_color)
 * and its <build><item> list.
 */
function parseModelPaintStructure(xmlText, modelPath) {
  const objectsById = new Map();
  const buildItems = [];

  const objRegex = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
  let objM;
  while ((objM = objRegex.exec(xmlText)) !== null) {
    const attrs = objM[1];
    const body = objM[2];

    const idM = attrs.match(/\bid=["']([^"']+)["']/i);
    if (!idM) continue;
    const id = idM[1];

    const nameM = attrs.match(/\bname=["']([^"']+)["']/i);
    const name = nameM ? nameM[1].trim() : null;

    let paintSlots = null;
    let rawPaintCodes = null;
    if (body.includes('paint_color') || body.includes('mmu_segmentation')) {
      const slots = [];
      const rawCodes = [];
      const triRegex = /<triangle\b([^>]*)\/?>/gi;
      let triM;
      let hasAnyPaint = false;
      while ((triM = triRegex.exec(body)) !== null) {
        const tAttrs = triM[1];
        const pcM = tAttrs.match(/\b(?:paint_color|mmu_segmentation)=["']([^"']+)["']/i);
        const rawCode = pcM ? pcM[1].trim() : null;
        const slot = rawCode ? decodePaintColorSlot(rawCode) : null;
        if (slot) hasAnyPaint = true;
        slots.push(slot);
        rawCodes.push(rawCode || null);
      }
      if (hasAnyPaint) {
        paintSlots = slots;
        rawPaintCodes = rawCodes;
      }
    }

    const components = [];
    if (body.includes('<component')) {
      const compRegex = /<component\b([^>]*)\/?>/gi;
      let compM;
      while ((compM = compRegex.exec(body)) !== null) {
        const cAttrs = compM[1];
        const cObjIdM = cAttrs.match(/\bobjectid=["']([^"']+)["']/i);
        if (!cObjIdM) continue;
        const cPathM = cAttrs.match(/\b(?:p:)?path=["']([^"']+)["']/i);
        components.push({
          objectId: cObjIdM[1],
          modelPath: cPathM ? normalizeModelPath(cPathM[1]) : modelPath,
        });
      }
    }

    objectsById.set(id, { id, name, paintSlots, rawPaintCodes, components });
  }

  const buildMatch = xmlText.match(/<build\b[^>]*>([\s\S]*?)<\/build>/i);
  if (buildMatch) {
    const itemRegex = /<item\b([^>]*)\/?>/gi;
    let itemM;
    while ((itemM = itemRegex.exec(buildMatch[1])) !== null) {
      const iObjIdM = itemM[1].match(/\bobjectid=["']([^"']+)["']/i);
      if (iObjIdM) buildItems.push(iObjIdM[1]);
    }
  }

  return { objectsById, buildItems };
}

/**
 * Resolves exact per-build-item mesh paint arrays following 3MF Production Extension components,
 * plus fallback by object name.
 */
function extractPaintMapsFromModels(files) {
  const modelsByPath = new Map();
  const paintByObjectName = new Map();
  let mainModelPath = null;

  for (const [rawPath, bytes] of Object.entries(files)) {
    if (!rawPath.toLowerCase().endsWith('.model')) continue;
    const normPath = normalizeModelPath(rawPath);
    const xml = strFromU8(bytes);
    const parsed = parseModelPaintStructure(xml, normPath);
    modelsByPath.set(normPath, parsed);

    if (normPath.endsWith('3dmodel.model') || (!mainModelPath && parsed.buildItems.length > 0)) {
      mainModelPath = normPath;
    }

    for (const objData of parsed.objectsById.values()) {
      if (objData.name && objData.paintSlots) {
        paintByObjectName.set(objData.name, {
          paintSlots: objData.paintSlots,
          rawPaintCodes: objData.rawPaintCodes,
        });
      }
    }
  }

  const paintByBuildIndex = new Map();

  function collectMeshPaints(modelPath, objectId, outList, visited = new Set()) {
    const key = `${modelPath}#${objectId}`;
    if (visited.has(key)) return;
    visited.add(key);

    const modelData = modelsByPath.get(modelPath);
    const objData = modelData?.objectsById.get(objectId);
    if (!objData) return;

    if (objData.components.length > 0) {
      for (const comp of objData.components) {
        collectMeshPaints(comp.modelPath, comp.objectId, outList, visited);
      }
    } else {
      // Leaf mesh object (push null if unpainted so mesh indices stay aligned)
      outList.push(
        objData.paintSlots
          ? { paintSlots: objData.paintSlots, rawPaintCodes: objData.rawPaintCodes }
          : null
      );
    }
  }

  if (mainModelPath) {
    const mainModel = modelsByPath.get(mainModelPath);
    mainModel.buildItems.forEach((objId, idx) => {
      const meshPaints = [];
      collectMeshPaints(mainModelPath, objId, meshPaints);
      if (meshPaints.some(Boolean)) {
        paintByBuildIndex.set(idx, meshPaints);
      }
    });
  }

  return { paintByBuildIndex, paintByObjectName };
}

/**
 * Applies per-triangle vertex colors onto a mesh geometry using the filament palette.
 */
function applyTriangleSlotColors(mesh, triSlots, baseSlot, filaments) {
  let geom = mesh.geometry;
  if (geom.index) {
    geom = geom.toNonIndexed();
    mesh.geometry.dispose();
    mesh.geometry = geom;
  }

  const pos = geom.getAttribute('position');
  if (!pos) return;
  const triCount = Math.floor(pos.count / 3);
  const colors = new Float32Array(pos.count * 3);

  const defaultHex = filaments[(baseSlot || 1) - 1]?.color || '#8C96A8';
  const defaultColor = new THREE.Color(defaultHex);
  const tmpColor = new THREE.Color();

  for (let t = 0; t < triCount; t++) {
    const slot = triSlots[t];
    if (slot && filaments[slot - 1]) {
      tmpColor.set(filaments[slot - 1].color);
    } else {
      tmpColor.copy(defaultColor);
    }

    const baseIdx = t * 9;
    for (let v = 0; v < 3; v++) {
      colors[baseIdx + v * 3] = tmpColor.r;
      colors[baseIdx + v * 3 + 1] = tmpColor.g;
      colors[baseIdx + v * 3 + 2] = tmpColor.b;
    }
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();

  if (mesh.material && mesh.material.dispose) mesh.material.dispose();
  mesh.material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.45,
    metalness: 0.08,
    flatShading: true,
  });
}

/**
 * Resolves and applies multicolor materials (standard 3MF + Bambu/Orca/Prusa extruders & paint_color)
 * to all extracted objects so "Original" shading mode renders true multicolor parts.
 */
export function resolveMulticolorMaterials(rootGroup, objects, metadata) {
  const { filaments, modelSettings, files } = metadata;
  if (!files) return;

  const { paintByBuildIndex, paintByObjectName } = extractPaintMapsFromModels(files);

  for (const obj of objects) {
    const baseExtruder =
      modelSettings.extruderByObjectName.get(obj.name) ||
      modelSettings.extruderByObjectId.get(String(obj.index + 1)) ||
      1;

    const objSettings = modelSettings.objects.find((o) => o.name === obj.name);
    const buildMeshPaints = paintByBuildIndex.get(obj.index);

    obj.meshes.forEach((mesh, meshIdx) => {
      const geom = mesh.geometry;
      const triCount = geom.index
        ? Math.floor(geom.index.count / 3)
        : Math.floor((geom.getAttribute('position')?.count || 0) / 3);

      const partExtruder = objSettings?.parts?.[meshIdx]?.extruder || baseExtruder;
      mesh.userData.baseExtruder = partExtruder;

      // 1. Check if ThreeMFLoader already gave it vertexColors (3MF <colorgroup>)
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (mat && mat.vertexColors && geom.getAttribute('color')) {
        return;
      }

      // 2. Check per-triangle paint_color / mmu_segmentation (exact build-item mesh match first)
      const structuralEntry = buildMeshPaints?.[meshIdx];
      const namedEntry = paintByObjectName.get(mesh.name) || paintByObjectName.get(obj.name);
      const matchedEntry =
        (structuralEntry && structuralEntry.paintSlots.length === triCount ? structuralEntry : null) ||
        (namedEntry && namedEntry.paintSlots.length === triCount ? namedEntry : null);

      if (matchedEntry && filaments.length > 0) {
        mesh.userData.rawPaintCodes = matchedEntry.rawPaintCodes;
        applyTriangleSlotColors(mesh, matchedEntry.paintSlots, partExtruder, filaments);
        obj.isMulticolor = true;
        return;
      }

      // 3. Check if ThreeMFLoader assigned a non-default 3MF <basematerials> color
      const hasExplicit3MFColor =
        mat && mat.color && mat.color.getHexString().toLowerCase() !== 'ffffff';

      if (!hasExplicit3MFColor && filaments.length > 0) {
        const fil = filaments[partExtruder - 1] || filaments[0];
        if (fil) {
          if (mat && mat.dispose) mat.dispose();
          mesh.material = new THREE.MeshStandardMaterial({
            color: new THREE.Color(fil.color),
            roughness: 0.45,
            metalness: 0.08,
          });
          obj.color = fil.color;
        }
      }
    });

    if (obj.meshes.length > 1) {
      const uniqueColors = new Set(
        obj.meshes
          .map((m) => (Array.isArray(m.material) ? m.material[0] : m.material)?.color?.getHexString?.())
          .filter(Boolean)
      );
      if (uniqueColors.size > 1) obj.isMulticolor = true;
    }
  }
}
