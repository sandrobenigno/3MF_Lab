import * as THREE from 'three';
import { zipSync, strToU8 } from '../vendor/three/libs/fflate.module.js';
import { encodeSlotToPaintColor } from './colorResolver.js';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();

function escapeXmlAttr(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function fmtCoord(n) {
  // 4 decimal places (0.1 micron precision in mm), stripping trailing zeros
  const rounded = Math.round(n * 10000) / 10000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Merges one or more selected 3MF objects/assemblies into a single unified <object>
 * inside a clean, lightweight .3mf archive, preserving all per-triangle `paint_color`
 * and per-part extruder assignments.
 */
export async function mergeObjectsTo3MF(
  items,
  {
    rootGroup = null,
    unitScale = 1,
    metadata = null,
    mergedName = 'Merged_Object',
    onProgress = null,
  } = {}
) {
  if (!items || items.length === 0) {
    throw new Error('No objects selected for merge');
  }

  let invRoot = null;
  if (rootGroup) {
    rootGroup.updateMatrixWorld(true);
    invRoot = new THREE.Matrix4().copy(rootGroup.matrixWorld).invert();
  }
  const scaleMatrix = new THREE.Matrix4().makeScale(unitScale, unitScale, unitScale);

  const vertexMap = new Map();
  const vertexLines = [];
  const triangleLines = [];
  let nextVertexIdx = 0;

  function addVertex(v) {
    const xStr = fmtCoord(v.x);
    const yStr = fmtCoord(v.y);
    const zStr = fmtCoord(v.z);
    const key = `${xStr},${yStr},${zStr}`;
    let idx = vertexMap.get(key);
    if (idx === undefined) {
      idx = nextVertexIdx++;
      vertexMap.set(key, idx);
      vertexLines.push(`          <vertex x="${xStr}" y="${yStr}" z="${zStr}"/>`);
    }
    return idx;
  }

  for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
    const item = items[itemIdx];
    item.object3D.updateMatrixWorld(true);

    if (onProgress) {
      onProgress(itemIdx + 1, items.length, item.exportName || item.name);
      await new Promise((r) => setTimeout(r, 0));
    }

    const meshes = [];
    item.object3D.traverse((node) => {
      if (node.isMesh && node.geometry) meshes.push(node);
    });

    for (const mesh of meshes) {
      const pos = mesh.geometry.getAttribute('position');
      if (!pos) continue;

      const index = mesh.geometry.getIndex();
      const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
      if (triCount === 0) continue;

      const matrix = new THREE.Matrix4().copy(mesh.matrixWorld);
      if (invRoot) matrix.premultiply(invRoot);
      if (unitScale !== 1) matrix.premultiply(scaleMatrix);
      const flipWinding = matrix.determinant() < 0;

      const rawPaintCodes = mesh.userData?.rawPaintCodes || null;
      const baseExtruder = mesh.userData?.baseExtruder || 1;
      const fallbackPaintCode = baseExtruder > 1 ? encodeSlotToPaintColor(baseExtruder) : null;

      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

        _vA.fromBufferAttribute(pos, i0).applyMatrix4(matrix);
        if (flipWinding) {
          _vB.fromBufferAttribute(pos, i2).applyMatrix4(matrix);
          _vC.fromBufferAttribute(pos, i1).applyMatrix4(matrix);
        } else {
          _vB.fromBufferAttribute(pos, i1).applyMatrix4(matrix);
          _vC.fromBufferAttribute(pos, i2).applyMatrix4(matrix);
        }

        const v1 = addVertex(_vA);
        const v2 = addVertex(_vB);
        const v3 = addVertex(_vC);

        const paintCode = rawPaintCodes?.[t] || fallbackPaintCode;
        const paintAttr = paintCode ? ` paint_color="${escapeXmlAttr(paintCode)}"` : '';
        triangleLines.push(`          <triangle v1="${v1}" v2="${v2}" v3="${v3}"${paintAttr}/>`);
      }
    }
  }

  // Free vertex lookup map before ZIP assembly
  vertexMap.clear();

  const safeName = escapeXmlAttr(mergedName || 'Merged_Object');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">
  <metadata name="Application">3MF Lab by EvilPlaymobil</metadata>
  <metadata name="BambuStudio:3mfVersion">1</metadata>
  <metadata name="BambuStudio:MmPaintingVersion">1</metadata>
  <resources>
    <object id="1" name="${safeName}" type="model">
      <mesh>
        <vertices>
${vertexLines.join('\n')}
        </vertices>
        <triangles>
${triangleLines.join('\n')}
        </triangles>
      </mesh>
    </object>
  </resources>
  <build>
    <item objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
  </build>
</model>`;

  const modelSettingsXml = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="1">
    <metadata key="name" value="${safeName}"/>
    <metadata key="extruder" value="1"/>
  </object>
</config>`;

  const zipEntries = {
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(relsXml),
    '3D/3dmodel.model': strToU8(modelXml),
    'Metadata/model_settings.config': strToU8(modelSettingsXml),
  };

  if (metadata?.rawProjectSettingsText) {
    zipEntries['Metadata/project_settings.config'] = strToU8(metadata.rawProjectSettingsText);
  } else if (metadata?.filaments?.length > 0) {
    const proj = {
      filament_colour: metadata.filaments.map((f) => f.color),
      filament_type: metadata.filaments.map((f) => f.type),
      filament_vendor: metadata.filaments.map((f) => f.vendor || 'Generic'),
    };
    zipEntries['Metadata/project_settings.config'] = strToU8(JSON.stringify(proj, null, 2));
  }

  return zipSync(zipEntries, { level: 6 });
}
