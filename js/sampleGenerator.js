import { zipSync, strToU8 } from '../vendor/three/libs/fflate.module.js';

function makeBoxMeshXml(w, d, h) {
  const hw = w / 2;
  const hd = d / 2;
  const vertices = [
    [-hw, -hd, 0],
    [hw, -hd, 0],
    [hw, hd, 0],
    [-hw, hd, 0],
    [-hw, -hd, h],
    [hw, -hd, h],
    [hw, hd, h],
    [-hw, hd, h],
  ];
  const triangles = [
    [0, 2, 1], [0, 3, 2], // bottom
    [4, 5, 6], [4, 6, 7], // top
    [0, 1, 5], [0, 5, 4], // front
    [1, 2, 6], [1, 6, 5], // right
    [2, 3, 7], [2, 7, 6], // back
    [3, 0, 4], [3, 4, 7], // left
  ];
  const vXml = vertices
    .map(([x, y, z]) => `          <vertex x="${x}" y="${y}" z="${z}" />`)
    .join('\n');
  const tXml = triangles
    .map(([v1, v2, v3]) => `          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`)
    .join('\n');
  return { vXml, tXml };
}

function makePrismMeshXml(sides, radius, height) {
  const vertices = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    vertices.push([+(Math.cos(a) * radius).toFixed(3), +(Math.sin(a) * radius).toFixed(3), 0]);
  }
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    vertices.push([+(Math.cos(a) * radius).toFixed(3), +(Math.sin(a) * radius).toFixed(3), height]);
  }
  const bottomCenterIdx = vertices.length;
  vertices.push([0, 0, 0]);
  const topCenterIdx = vertices.length;
  vertices.push([0, 0, height]);

  const triangles = [];
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const b0 = i;
    const b1 = next;
    const t0 = sides + i;
    const t1 = sides + next;

    // Bottom cap (outward -Z)
    triangles.push([bottomCenterIdx, b1, b0]);
    // Top cap (outward +Z)
    triangles.push([topCenterIdx, t0, t1]);
    // Side quad
    triangles.push([b0, b1, t1]);
    triangles.push([b0, t1, t0]);
  }

  const vXml = vertices
    .map(([x, y, z]) => `          <vertex x="${x}" y="${y}" z="${z}" />`)
    .join('\n');
  const tXml = triangles
    .map(([v1, v2, v3]) => `          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`)
    .join('\n');
  return { vXml, tXml };
}

function makePyramidMeshXml(baseSize, height) {
  const h = baseSize / 2;
  const vertices = [
    [-h, -h, 0],
    [h, -h, 0],
    [h, h, 0],
    [-h, h, 0],
    [0, 0, height],
  ];
  const triangles = [
    [0, 2, 1], [0, 3, 2],
    [0, 1, 4],
    [1, 2, 4],
    [2, 3, 4],
    [3, 0, 4],
  ];
  const vXml = vertices
    .map(([x, y, z]) => `          <vertex x="${x}" y="${y}" z="${z}" />`)
    .join('\n');
  const tXml = triangles
    .map(([v1, v2, v3]) => `          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`)
    .join('\n');
  return { vXml, tXml };
}

/**
 * Generates a valid multi-object .3mf ArrayBuffer in memory for instant testing.
 */
export function createSample3MFBuffer() {
  const base = makeBoxMeshXml(60, 40, 6);
  const hex = makePrismMeshXml(6, 9, 24);
  const pyramid = makePyramidMeshXml(18, 22);

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <basematerials id="1">
      <base name="SGI Indigo" displaycolor="#465094FF" />
      <base name="SGI Teal" displaycolor="#2A6E7CFF" />
      <base name="SGI Terracotta" displaycolor="#C86432FF" />
    </basematerials>
    <object id="2" name="Base_Plate" type="model" pid="1" pindex="0">
      <mesh>
        <vertices>
${base.vXml}
        </vertices>
        <triangles>
${base.tXml}
        </triangles>
      </mesh>
    </object>
    <object id="3" name="Hex_Pillar" type="model" pid="1" pindex="1">
      <mesh>
        <vertices>
${hex.vXml}
        </vertices>
        <triangles>
${hex.tXml}
        </triangles>
      </mesh>
    </object>
    <object id="4" name="SGI_Prism" type="model" pid="1" pindex="2">
      <mesh>
        <vertices>
${pyramid.vXml}
        </vertices>
        <triangles>
${pyramid.tXml}
        </triangles>
      </mesh>
    </object>
  </resources>
  <build>
    <item objectid="2" transform="1 0 0 0 1 0 0 0 1 0 0 0" />
    <item objectid="3" transform="1 0 0 0 1 0 0 0 1 -14 0 6" />
    <item objectid="4" transform="1 0 0 0 1 0 0 0 1 15 2 6" />
  </build>
</model>`;

  const zipBytes = zipSync({
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(relsXml),
    '3D/3dmodel.model': strToU8(modelXml),
  });

  return zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength);
}
