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
  const paintCodes = [null, null, '4', '8', '0C', '8'];
  const tXml = triangles
    .map(([v1, v2, v3], idx) => {
      const pc = paintCodes[idx] ? ` paint_color="${paintCodes[idx]}"` : '';
      return `          <triangle v1="${v1}" v2="${v2}" v3="${v3}"${pc} />`;
    })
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
  const paintCodes = [null, null, '4', '8', '0C', '8'];
  const tXml = triangles
    .map(([v1, v2, v3], idx) => {
      const pc = paintCodes[idx] ? ` paint_color="${paintCodes[idx]}"` : '';
      return `          <triangle v1="${v1}" v2="${v2}" v3="${v3}"${pc} />`;
    })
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
  const paintCodes = [null, null, '4', '8', '0C', '8'];
  const tXml = triangles
    .map(([v1, v2, v3], idx) => {
      const pc = paintCodes[idx] ? ` paint_color="${paintCodes[idx]}"` : '';
      return `          <triangle v1="${v1}" v2="${v2}" v3="${v3}"${pc} />`;
    })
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
  <metadata name="Title">SGI Workstation Calibration Assembly</metadata>
  <metadata name="Designer">Antigravity 3MF Lab</metadata>
  <metadata name="Application">BambuStudio-01.10.01.50</metadata>
  <metadata name="CreationDate">2026-12-03</metadata>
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

  const sliceInfoXml = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header>
    <header_item key="X-BBL-Client-Version" value="01.10.01.50"/>
  </header>
  <plate>
    <metadata key="index" value="1"/>
    <metadata key="printer_model_id" value="Bambu Lab X1 Carbon"/>
    <metadata key="nozzle_diameters" value="0.4"/>
    <metadata key="prediction" value="2745"/>
    <metadata key="weight" value="18.42"/>
    <metadata key="length" value="6.15"/>
    <object identify_id="2" name="Base_Plate" skipped="false"/>
    <object identify_id="3" name="Hex_Pillar" skipped="false"/>
    <object identify_id="4" name="SGI_Prism" skipped="false"/>
    <filament id="1" type="PLA" color="#465094" used_m="3.40" used_g="10.20"/>
    <filament id="2" type="PLA" color="#2A6E7C" used_m="1.85" used_g="5.52"/>
    <filament id="3" type="PETG" color="#C86432" used_m="0.90" used_g="2.70"/>
  </plate>
</config>`;

  const projectSettingsJson = JSON.stringify({
    from: 'BambuStudio',
    printer_model: 'Bambu Lab X1 Carbon',
    nozzle_diameter: ['0.4'],
    curr_bed_type: 'Textured PEI Plate',
    layer_height: '0.2',
    initial_layer_print_height: '0.2',
    wall_loops: '3',
    top_shell_layers: '4',
    bottom_shell_layers: '3',
    sparse_infill_density: '15%',
    sparse_infill_pattern: 'gyroid',
    enable_support: '0',
    brim_type: 'auto_brim',
    outer_wall_speed: '200',
    inner_wall_speed: '300',
    sparse_infill_speed: '270',
    filament_colour: ['#465094', '#2A6E7C', '#C86432'],
    filament_type: ['PLA', 'PLA', 'PETG'],
    filament_vendor: ['Bambu Lab', 'Bambu Lab', 'Generic'],
    nozzle_temperature: ['220', '220', '255'],
    textured_plate_temp: ['55', '55', '70'],
  }, null, 2);

  const modelSettingsXml = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="2">
    <metadata key="name" value="Base_Plate"/>
    <metadata key="extruder" value="1"/>
  </object>
  <object id="3">
    <metadata key="name" value="Hex_Pillar"/>
    <metadata key="extruder" value="2"/>
  </object>
  <object id="4">
    <metadata key="name" value="SGI_Prism"/>
    <metadata key="extruder" value="3"/>
  </object>
</config>`;

  const zipBytes = zipSync({
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(relsXml),
    '3D/3dmodel.model': strToU8(modelXml),
    'Metadata/slice_info.config': strToU8(sliceInfoXml),
    'Metadata/project_settings.config': strToU8(projectSettingsJson),
    'Metadata/model_settings.config': strToU8(modelSettingsXml),
  });

  return zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength);
}
