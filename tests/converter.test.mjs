import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { unzipSync, strFromU8 } from '../vendor/three/libs/fflate.module.js';
import { exportObjectToBinarySTL, exportObjectToAsciiSTL } from '../js/stlExporter.js';
import { sanitizeFileName, resolveUniqueStlName, bundleObjectsToZip } from '../js/zipBundler.js';
import { createSample3MFBuffer } from '../js/sampleGenerator.js';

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
});
