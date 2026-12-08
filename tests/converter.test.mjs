import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { unzipSync, zipSync, strFromU8, strToU8 } from '../vendor/three/libs/fflate.module.js';
import { exportObjectToBinarySTL, exportObjectToAsciiSTL } from '../js/stlExporter.js';
import { sanitizeFileName, resolveUniqueStlName, bundleObjectsToZip } from '../js/zipBundler.js';
import { createSample3MFBuffer } from '../js/sampleGenerator.js';
import { extract3MFMetadata, serializeMetadataToJson, serializeMetadataToXml } from '../js/metadataExtractor.js';
import { decodePaintColorSlot, encodeSlotToPaintColor, resolveMulticolorMaterials } from '../js/colorResolver.js';
import { mergeObjectsTo3MF } from '../js/threemfMerger.js';

test('exportObjectToBinarySTL produces valid 84 + 50*N binary STL and preserves intact coordinates', () => {
  const geom = new THREE.BoxGeometry(10, 20, 30);
  const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial());
  mesh.position.set(15, -5, 10);

  // Simulate displayGroup having a -90 deg X rotation in WebGL, while rootGroup holds original 3MF coords
  const displayGroup = new THREE.Group();
  displayGroup.rotation.x = -Math.PI / 2;
  const rootGroup = new THREE.Group();
  rootGroup.add(mesh);
  displayGroup.add(rootGroup);

  const stlBytes = exportObjectToBinarySTL(mesh, { unitScale: 1, rootGroup });
  const expectedTriangles = 12; // BoxGeometry has 12 triangles
  assert.equal(stlBytes.byteLength, 84 + 50 * expectedTriangles);

  const view = new DataView(stlBytes.buffer, stlBytes.byteOffset, stlBytes.byteLength);
  assert.equal(view.getUint32(80, true), expectedTriangles);

  // Verify bounding box of exported vertices matches original intact coordinates [10..20, -15..5, -5..25]
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < expectedTriangles; i++) {
    const base = 84 + i * 50;
    const nx = view.getFloat32(base, true);
    const ny = view.getFloat32(base + 4, true);
    const nz = view.getFloat32(base + 8, true);
    const nLen = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(nLen - 1) < 1e-4, `Expected unit normal, got ${nLen}`);

    for (let v = 0; v < 3; v++) {
      const vx = view.getFloat32(base + 12 + v * 12, true);
      const vy = view.getFloat32(base + 16 + v * 12, true);
      const vz = view.getFloat32(base + 20 + v * 12, true);
      minX = Math.min(minX, vx); maxX = Math.max(maxX, vx);
      minY = Math.min(minY, vy); maxY = Math.max(maxY, vy);
      minZ = Math.min(minZ, vz); maxZ = Math.max(maxZ, vz);
    }
  }

  assert.ok(Math.abs(minX - 10) < 1e-4 && Math.abs(maxX - 20) < 1e-4);
  assert.ok(Math.abs(minY - (-15)) < 1e-4 && Math.abs(maxY - 5) < 1e-4);
  assert.ok(Math.abs(minZ - (-5)) < 1e-4 && Math.abs(maxZ - 25) < 1e-4);
});

test('exportObjectToBinarySTL flips winding and keeps outward normals on mirrored (det < 0) transform', () => {
  // Single CCW triangle in XY plane facing +Z: (0,0,0), (1,0,0), (0,1,0)
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const mesh = new THREE.Mesh(geom);
  // Mirror across X axis (det < 0)
  mesh.scale.set(-1, 1, 1);

  const stlBytes = exportObjectToBinarySTL(mesh);
  const view = new DataView(stlBytes.buffer, stlBytes.byteOffset, stlBytes.byteLength);
  const nz = view.getFloat32(84 + 8, true);
  // Outward normal should still point +Z (1), not -Z (-1)
  assert.ok(nz > 0.99, `Expected outward +Z normal after mirror flip, got ${nz}`);
});

test('exportObjectToAsciiSTL generates valid ASCII STL', () => {
  const geom = new THREE.BoxGeometry(2, 2, 2);
  const mesh = new THREE.Mesh(geom);
  const ascii = exportObjectToAsciiSTL(mesh, { solidName: 'Cube_Test' });
  assert.ok(ascii.startsWith('solid Cube_Test\n'));
  assert.ok(ascii.includes('facet normal '));
  assert.ok(ascii.endsWith('endsolid Cube_Test'));
});

test('zipBundler deduplicates names and bundles intact STLs into a valid ZIP', async () => {
  const used = new Set();
  assert.equal(resolveUniqueStlName('Base:Part?', used), 'Base_Part_.stl');
  assert.equal(resolveUniqueStlName('Base:Part?', used), 'Base_Part__2.stl');
  assert.equal(sanitizeFileName('  my_part.stl  '), 'my_part');

  const m1 = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5));
  const m2 = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8));
  const items = [
    { name: 'Part', exportName: 'Part', object3D: m1 },
    { name: 'Part', exportName: 'Part', object3D: m2 },
  ];

  const zipBytes = await bundleObjectsToZip(items, { format: 'binary' });
  const unzipped = unzipSync(zipBytes);
  const keys = Object.keys(unzipped).sort();
  assert.deepEqual(keys, ['Part.stl', 'Part_2.stl']);
  assert.equal(unzipped['Part.stl'].byteLength, 84 + 12 * 50);
  assert.equal(unzipped['Part_2.stl'].byteLength, 84 + 12 * 50);
});

test('createSample3MFBuffer generates a valid multi-object 3MF archive', () => {
  const buffer = createSample3MFBuffer();
  const files = unzipSync(new Uint8Array(buffer));
  assert.ok(files['[Content_Types].xml']);
  assert.ok(files['_rels/.rels']);
  assert.ok(files['3D/3dmodel.model']);

  const xml = strFromU8(files['3D/3dmodel.model']);
  assert.ok(xml.includes('name="Base_Plate"'));
  assert.ok(xml.includes('name="Hex_Pillar"'));
  assert.ok(xml.includes('name="SGI_Prism"'));
  assert.ok(xml.includes('paint_color="0C"'));
});

test('extract3MFMetadata extracts slicer settings, filaments, plates, and hierarchical tree', () => {
  const buffer = createSample3MFBuffer();
  const meta = extract3MFMetadata(buffer, 'sample.3mf');

  assert.equal(meta.unit, 'millimeter');
  assert.equal(meta.slicer, 'BambuStudio');
  assert.equal(meta.summary.estimatedTime, '45m 45s');
  assert.equal(meta.summary.totalWeightG, '18.42 g');
  assert.equal(meta.filaments.length, 3);
  assert.equal(meta.filaments[0].color, '#465094');
  assert.equal(meta.filaments[2].type, 'PETG');
  assert.equal(meta.plates.length, 1);
  assert.equal(meta.modelMetadata.Title, 'SGI Workstation Calibration Assembly');
  assert.ok(meta.slicerGroups.quality.some((p) => p.key === 'layer_height' && p.value === '0.2'));
  assert.ok(meta.tree.some((n) => n.id === 'sec-filaments' && n.children.length === 3));
});

test('decodePaintColorSlot and resolveMulticolorMaterials apply per-triangle vertex colors', () => {
  assert.equal(decodePaintColorSlot('4'), 1);
  assert.equal(decodePaintColorSlot('8'), 2);
  assert.equal(decodePaintColorSlot('0C'), 3);
  assert.equal(decodePaintColorSlot('1C'), 4);
  assert.equal(decodePaintColorSlot('2C'), 5);

  const buffer = createSample3MFBuffer();
  const meta = extract3MFMetadata(buffer, 'sample.3mf');

  // Create a mock 6-triangle mesh named SGI_Prism (matching the 6 triangles in sampleGenerator)
  const positions = new Float32Array(6 * 3 * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mesh = new THREE.Mesh(geom, new THREE.MeshPhongMaterial({ color: 0xffffff }));
  mesh.name = 'SGI_Prism';

  const rootGroup = new THREE.Group();
  rootGroup.add(mesh);
  const objects = [{ index: 2, name: 'SGI_Prism', meshes: [mesh], color: '#ffffff' }];

  resolveMulticolorMaterials(rootGroup, objects, meta);

  assert.equal(objects[0].isMulticolor, true);
  assert.equal(mesh.material.vertexColors, true);
  const colorAttr = mesh.geometry.getAttribute('color');
  assert.ok(colorAttr);
  assert.equal(colorAttr.count, 18); // 6 triangles * 3 vertices
});

test('resolveMulticolorMaterials resolves Production Extension components with identical triangle counts without collision', () => {
  const obj1Xml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" type="model">
      <mesh>
        <vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="1" y="1" z="0"/></vertices>
        <triangles><triangle v1="0" v2="1" v3="2" paint_color="4"/><triangle v1="1" v2="3" v3="2" paint_color="4"/></triangles>
      </mesh>
    </object>
  </resources>
</model>`;
  const obj2Xml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" type="model">
      <mesh>
        <vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="1" y="1" z="0"/></vertices>
        <triangles><triangle v1="0" v2="1" v3="2" paint_color="8"/><triangle v1="1" v2="3" v3="2" paint_color="8"/></triangles>
      </mesh>
    </object>
  </resources>
</model>`;
  const mainXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
  <resources>
    <object id="10" type="model"><components><component p:path="/3D/Objects/obj1.model" objectid="1"/></components></object>
    <object id="11" type="model"><components><component p:path="/3D/Objects/obj2.model" objectid="1"/></components></object>
  </resources>
  <build>
    <item objectid="10"/>
    <item objectid="11"/>
  </build>
</model>`;

  const files = {
    '3D/3dmodel.model': strToU8(mainXml),
    '3D/Objects/obj1.model': strToU8(obj1Xml),
    '3D/Objects/obj2.model': strToU8(obj2Xml),
  };
  const metadata = {
    filaments: [{ slot: 1, color: '#FF0000' }, { slot: 2, color: '#00FF00' }],
    modelSettings: { objects: [], extruderByObjectId: new Map(), extruderByObjectName: new Map() },
    files,
  };

  const mkMesh = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * 3 * 3), 3));
    return new THREE.Mesh(g, new THREE.MeshPhongMaterial({ color: 0xffffff }));
  };

  const m0 = mkMesh();
  const m1 = mkMesh();
  const rootGroup = new THREE.Group();
  rootGroup.add(m0, m1);

  resolveMulticolorMaterials(rootGroup, [
    { index: 0, name: 'object_01', meshes: [m0], color: '#ffffff' },
    { index: 1, name: 'object_02', meshes: [m1], color: '#ffffff' },
  ], metadata);

  // m0 must be Red (#FF0000: r=1, g=0), m1 must be Green (#00FF00: r=0, g=1)
  const c0 = m0.geometry.getAttribute('color');
  const c1 = m1.geometry.getAttribute('color');
  assert.ok(c0.getX(0) > 0.9 && c0.getY(0) < 0.1, 'Object 0 should be painted Red (Slot 1)');
  assert.ok(c1.getY(0) > 0.9 && c1.getX(0) < 0.1, 'Object 1 should be painted Green (Slot 2)');
});

test('serializeMetadataToJson and serializeMetadataToXml export complete tree with resolved labels', () => {
  const buffer = createSample3MFBuffer();
  const meta = extract3MFMetadata(buffer, 'sample & test.3mf');
  const mockT = (k) => `tr:${k}`;

  const json = JSON.parse(serializeMetadataToJson(meta, mockT));
  assert.equal(json.summary.fileName, 'sample & test.3mf');
  assert.ok(Array.isArray(json.tree) && json.tree.length >= 4);
  assert.equal(json.tree[0].label, 'tr:meta.sec.summary');

  const xml = serializeMetadataToXml(meta, mockT);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('file="sample &amp; test.3mf"'));
  assert.ok(xml.includes('<group id="sec-summary" label="tr:meta.sec.summary"'));
  assert.ok(xml.includes('</threemf_metadata>'));
});

test('mergeObjectsTo3MF merges multiple painted/extruder parts into 1 single object preserving paint_color', async () => {
  assert.equal(encodeSlotToPaintColor(1), '4');
  assert.equal(encodeSlotToPaintColor(2), '8');
  assert.equal(encodeSlotToPaintColor(3), '0C');
  assert.equal(encodeSlotToPaintColor(4), '1C');

  const g1 = new THREE.BufferGeometry();
  g1.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0,  1, 0, 0,  0, 1, 0,
    1, 0, 0,  1, 1, 0,  0, 1, 0,
  ], 3));
  const m1 = new THREE.Mesh(g1);
  m1.userData.rawPaintCodes = ['1C', '8'];
  m1.userData.baseExtruder = 1;

  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 2,  1, 0, 2,  0, 1, 2,
  ], 3));
  const m2 = new THREE.Mesh(g2);
  m2.position.set(10, 0, 0);
  m2.userData.baseExtruder = 3; // solid part on Extruder 3 -> should encode as paint_color="0C"

  const rootGroup = new THREE.Group();
  const assemblyGroup = new THREE.Group();
  assemblyGroup.add(m1, m2);
  rootGroup.add(assemblyGroup);

  const zipBytes = await mergeObjectsTo3MF(
    [{ name: 'Montagem_41', exportName: 'Jesus_Chaveiro', object3D: assemblyGroup }],
    {
      rootGroup,
      unitScale: 1,
      mergedName: 'Jesus_Chaveiro',
      metadata: {
        filaments: [
          { slot: 1, color: '#E10600', type: 'PLA', vendor: 'Anycubic' },
          { slot: 2, color: '#F6F1ED', type: 'PLA', vendor: 'Anycubic' },
          { slot: 3, color: '#7C4D3A', type: 'PLA', vendor: 'Anycubic' },
          { slot: 4, color: '#F7C494', type: 'PLA', vendor: 'Anycubic' },
        ],
      },
    }
  );

  const files = unzipSync(zipBytes);
  assert.ok(files['3D/3dmodel.model']);
  assert.ok(files['Metadata/model_settings.config']);
  assert.ok(files['Metadata/project_settings.config']);

  const modelXml = strFromU8(files['3D/3dmodel.model']);
  const objectMatches = modelXml.match(/<object\b/g) || [];
  const itemMatches = modelXml.match(/<item\b/g) || [];
  assert.equal(objectMatches.length, 1, 'Merged 3MF must contain exactly 1 <object>');
  assert.equal(itemMatches.length, 1, 'Merged 3MF must contain exactly 1 <item>');
  assert.ok(modelXml.includes('paint_color="1C"'));
  assert.ok(modelXml.includes('paint_color="8"'));
  assert.ok(modelXml.includes('paint_color="0C"'));
});

test('extract3MFMetadata parses printable_area bed bounds and multi-plate count', () => {
  const zipBytes = zipSync({
    '3D/3dmodel.model': strToU8('<model unit="millimeter"><resources/><build/></model>'),
    'Metadata/project_settings.config': strToU8(JSON.stringify({
      printable_area: ['0x0', '260x0', '260x260', '0x260'],
    })),
    'Metadata/plate_1.json': strToU8('{}'),
    'Metadata/plate_2.json': strToU8('{}'),
  });

  const meta = extract3MFMetadata(zipBytes.buffer, 'multiplate.3mf');
  assert.equal(meta.bed.minX, 0);
  assert.equal(meta.bed.maxX, 260);
  assert.equal(meta.bed.minY, 0);
  assert.equal(meta.bed.maxY, 260);
  assert.equal(meta.bed.width, 260);
  assert.equal(meta.bed.depth, 260);
  assert.equal(meta.bed.hasExplicitArea, true);
  assert.equal(meta.bed.plateCount, 2);
});
