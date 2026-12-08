import { unzipSync, strFromU8 } from '../vendor/three/libs/fflate.module.js';

const UNIT_TO_MM = {
  millimeter: 1,
  centimeter: 10,
  meter: 1000,
  inch: 25.4,
  foot: 304.8,
  micron: 0.001,
};

function formatDuration(totalSeconds) {
  const sec = Number(totalSeconds);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatByteSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function normalizeHexColor(val) {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(trimmed)) {
    return trimmed.slice(0, 7).toUpperCase();
  }
  return null;
}

function categorizeKey(key) {
  const k = key.toLowerCase();
  if (/(printer|nozzle_diameter|bed_type|printable_area|machine|extruder_clearance)/.test(k)) return 'printer';
  if (/(layer_height|wall|shell|top_solid|bottom_solid|perimeters|line_width|seam|ironing)/.test(k)) return 'quality';
  if (/(infill|fill_density|fill_pattern)/.test(k)) return 'infill';
  if (/(support|brim|skirt|raft|raft_layers)/.test(k)) return 'support';
  if (/(speed|accel|jerk|travel)/.test(k)) return 'speed';
  if (/(filament|temperature|temp|bed_temp|hot_plate|textured_plate|cool_plate|fan)/.test(k)) return 'filament_temp';
  return 'other';
}

function formatParamValue(val) {
  if (Array.isArray(val)) return val.join(', ');
  if (val && typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

/**
 * Parses INI-like slicer config files (e.g. PrusaSlicer / Slic3r_PE.config).
 */
function parseKeyValueConfig(text) {
  const result = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('[') || line.startsWith(';')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx > 0) {
      const key = line.slice(0, eqIdx).trim();
      const val = line.slice(eqIdx + 1).trim();
      if (key) result[key] = val;
    }
  }
  return result;
}

/**
 * Parses Metadata/slice_info.config (Bambu Studio / OrcaSlicer).
 */
function parseSliceInfoXml(xmlText) {
  const plates = [];
  const filaments = [];
  let slicerVersion = null;

  const headerMatch = xmlText.match(/<header>([\s\S]*?)<\/header>/i);
  if (headerMatch) {
    const verMatch = headerMatch[1].match(/key=["'](?:X-BBL-Client-Version|slicer_version|version)["']\s+value=["']([^"']+)["']/i);
    if (verMatch) slicerVersion = verMatch[1];
  }

  const plateRegex = /<plate\b[^>]*>([\s\S]*?)<\/plate>/gi;
  let plateMatch;
  while ((plateMatch = plateRegex.exec(xmlText)) !== null) {
    const block = plateMatch[1];
    const plateMeta = {};
    const metaRegex = /<metadata\s+key=["']([^"']+)["']\s+value=["']([^"']*)["']\s*\/?>/gi;
    let m;
    while ((m = metaRegex.exec(block)) !== null) {
      plateMeta[m[1]] = m[2];
    }

    const plateFilaments = [];
    const filRegex = /<filament\b([^>]*)\/?>/gi;
    let f;
    while ((f = filRegex.exec(block)) !== null) {
      const attrs = f[1];
      const getAttr = (name) => {
        const am = attrs.match(new RegExp(`${name}=["']([^"']*)["']`, 'i'));
        return am ? am[1] : null;
      };
      const fil = {
        id: getAttr('id') || String(plateFilaments.length + 1),
        type: getAttr('type') || 'PLA',
        color: normalizeHexColor(getAttr('color')) || '#8C96A8',
        usedM: getAttr('used_m'),
        usedG: getAttr('used_g'),
      };
      plateFilaments.push(fil);
      if (!filaments.some((existing) => existing.id === fil.id && existing.color === fil.color)) {
        filaments.push(fil);
      }
    }

    const plateObjects = [];
    const objRegex = /<object\b([^>]*)\/?>/gi;
    let o;
    while ((o = objRegex.exec(block)) !== null) {
      const attrs = o[1];
      const nameM = attrs.match(/name=["']([^"']*)["']/i);
      const skipM = attrs.match(/skipped=["']([^"']*)["']/i);
      if (nameM) {
        plateObjects.push({ name: nameM[1], skipped: skipM?.[1] === 'true' });
      }
    }

    plates.push({
      index: plateMeta.index || String(plates.length + 1),
      predictionSec: plateMeta.prediction ? Number(plateMeta.prediction) : null,
      predictionFormatted: formatDuration(plateMeta.prediction),
      weightG: plateMeta.weight || null,
      lengthM: plateMeta.length || null,
      nozzleDiameters: plateMeta.nozzle_diameters || null,
      printerModel: plateMeta.printer_model_id || null,
      filaments: plateFilaments,
      objects: plateObjects,
      rawMeta: plateMeta,
    });
  }

  return { plates, filaments, slicerVersion };
}

/**
 * Parses Metadata/model_settings.config (Bambu Studio / OrcaSlicer / PrusaSlicer).
 */
function parseModelSettingsXml(xmlText) {
  const objects = [];
  const extruderByObjectId = new Map();
  const extruderByObjectName = new Map();
  const partExtruders = new Map(); // `${objId}:${partId}` -> extruder
  const slicerNames = [];

  const objRegex = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
  let objMatch;
  while ((objMatch = objRegex.exec(xmlText)) !== null) {
    const objAttrs = objMatch[1];
    const objBody = objMatch[2];
    const idM = objAttrs.match(/id=["']([^"']+)["']/i);
    const objId = idM ? idM[1] : String(objects.length + 1);

    // Top-level object metadata (before any <part>)
    const headerPart = objBody.split(/<part\b/i)[0];
    const nameM = headerPart.match(/<metadata\s+key=["']name["']\s+value=["']([^"']*)["']/i);
    const extM = headerPart.match(/<metadata\s+key=["']extruder["']\s+value=["']([^"']*)["']/i);

    const objName = nameM ? nameM[1].trim() : `object_${objId}`;
    const objExtruder = extM ? Number(extM[1]) : null;
    if (objName) slicerNames.push(objName);
    if (objExtruder) {
      extruderByObjectId.set(objId, objExtruder);
      extruderByObjectName.set(objName, objExtruder);
    }

    const parts = [];
    const partRegex = /<part\b([^>]*)>([\s\S]*?)<\/part>/gi;
    let partMatch;
    while ((partMatch = partRegex.exec(objBody)) !== null) {
      const pAttrs = partMatch[1];
      const pBody = partMatch[2];
      const pIdM = pAttrs.match(/id=["']([^"']+)["']/i);
      const pId = pIdM ? pIdM[1] : String(parts.length + 1);
      const pNameM = pBody.match(/<metadata\s+key=["']name["']\s+value=["']([^"']*)["']/i);
      const pExtM = pBody.match(/<metadata\s+key=["']extruder["']\s+value=["']([^"']*)["']/i);
      const pExt = pExtM ? Number(pExtM[1]) : objExtruder;
      if (pExt) {
        partExtruders.set(`${objId}:${pId}`, pExt);
      }
      parts.push({
        id: pId,
        name: pNameM ? pNameM[1].trim() : `part_${pId}`,
        extruder: pExt,
      });
    }

    objects.push({ id: objId, name: objName, extruder: objExtruder, parts });
  }

  return {
    objects,
    slicerNames,
    extruderByObjectId,
    extruderByObjectName,
    partExtruders,
  };
}

function parsePrintableArea(rawArea) {
  const pts = Array.isArray(rawArea)
    ? rawArea
    : typeof rawArea === 'string'
      ? rawArea.split(',').map((s) => s.trim())
      : [];

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const pt of pts) {
    const m = String(pt).match(/(-?\d+(?:\.\d+)?)\s*x\s*(-?\d+(?:\.\d+)?)/i);
    if (!m) continue;
    const x = Number(m[1]);
    const y = Number(m[2]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }

  if (Number.isFinite(minX) && maxX > minX && maxY > minY) {
    return {
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX,
      depth: maxY - minY,
      hasExplicitArea: true,
    };
  }

  return {
    minX: -110,
    maxX: 110,
    minY: -110,
    maxY: 110,
    width: 220,
    depth: 220,
    hasExplicitArea: false,
  };
}

/**
 * Extracts all print, slicer, filament, and package metadata from a .3mf ArrayBuffer.
 */
export function extract3MFMetadata(arrayBuffer, fileName = 'model.3mf') {
  const files = unzipSync(new Uint8Array(arrayBuffer));
  const fileEntries = Object.keys(files)
    .sort()
    .map((path) => ({ path, size: files[path].byteLength }));

  let unit = 'millimeter';
  const modelMetadata = {};

  const mainModelKey =
    fileEntries.find((f) => f.path.toLowerCase().endsWith('3dmodel.model'))?.path ||
    fileEntries.find((f) => f.path.toLowerCase().endsWith('.model'))?.path;

  if (mainModelKey) {
    const xmlText = strFromU8(files[mainModelKey]);
    const unitMatch = xmlText.match(/<model\b[^>]*\bunit\s*=\s*["']([^"']+)["']/i);
    if (unitMatch && UNIT_TO_MM[unitMatch[1].toLowerCase()]) {
      unit = unitMatch[1].toLowerCase();
    }

    const metaRegex = /<metadata\s+name=["']([^"']+)["'][^>]*>([\s\S]*?)<\/metadata>/gi;
    let m;
    while ((m = metaRegex.exec(xmlText)) !== null) {
      const key = m[1].trim();
      const val = m[2].trim();
      if (key && val) modelMetadata[key] = val;
    }
  }

  // Slicer detection & configs
  let detectedSlicer = modelMetadata.Application || '3MF Standard';
  let projectParams = {};
  let sliceInfo = { plates: [], filaments: [], slicerVersion: null };
  let modelSettings = {
    objects: [],
    slicerNames: [],
    extruderByObjectId: new Map(),
    extruderByObjectName: new Map(),
    partExtruders: new Map(),
  };

  // Bambu Studio / OrcaSlicer project_settings.config (JSON)
  let rawProjectSettingsText = null;
  const projKey = fileEntries.find((f) => f.path.toLowerCase() === 'metadata/project_settings.config')?.path;
  if (projKey) {
    try {
      rawProjectSettingsText = strFromU8(files[projKey]);
      const parsed = JSON.parse(rawProjectSettingsText);
      projectParams = parsed;
      if (parsed.from) detectedSlicer = String(parsed.from);
      else if (parsed.printer_model) detectedSlicer = `Bambu / Orca (${parsed.printer_model})`;
    } catch {
      // ignore malformed JSON
    }
  }

  // PrusaSlicer / SuperSlicer config
  const prusaKey = fileEntries.find((f) =>
    /^metadata\/(slic3r_pe\.config|prusaslicer\.ini|superslicer\.ini)$/i.test(f.path)
  )?.path;
  if (prusaKey) {
    const iniParams = parseKeyValueConfig(strFromU8(files[prusaKey]));
    projectParams = { ...iniParams, ...projectParams };
    if (!projKey) detectedSlicer = 'PrusaSlicer / Slic3r';
  }

  // slice_info.config (XML)
  const sliceInfoKey = fileEntries.find((f) => f.path.toLowerCase() === 'metadata/slice_info.config')?.path;
  if (sliceInfoKey) {
    sliceInfo = parseSliceInfoXml(strFromU8(files[sliceInfoKey]));
    if (sliceInfo.slicerVersion && detectedSlicer === '3MF Standard') {
      detectedSlicer = `Bambu / Orca (${sliceInfo.slicerVersion})`;
    }
  }

  // model_settings.config (XML)
  const modelSettingsKey = fileEntries.find((f) => f.path.toLowerCase() === 'metadata/model_settings.config')?.path;
  let modelSettingsPlateCount = 0;
  if (modelSettingsKey) {
    const msXml = strFromU8(files[modelSettingsKey]);
    modelSettings = parseModelSettingsXml(msXml);
    modelSettingsPlateCount = (msXml.match(/<plate\b/gi) || []).length;
  }

  // Detect plate_*.json files (present even before slicing)
  const plateJsonCount = fileEntries.filter((f) =>
    /^metadata\/plate_\d+\.json$/i.test(f.path)
  ).length;

  const bedBounds = parsePrintableArea(projectParams.printable_area);
  const detectedPlateCount = Math.max(1, sliceInfo.plates.length, plateJsonCount, modelSettingsPlateCount);
  const bed = { ...bedBounds, plateCount: detectedPlateCount };

  // Build unified filament palette (1-based extruder index -> { id, color, type, vendor, usedG, usedM })
  const paletteColors = Array.isArray(projectParams.filament_colour) ? projectParams.filament_colour : [];
  const paletteTypes = Array.isArray(projectParams.filament_type) ? projectParams.filament_type : [];
  const paletteVendors = Array.isArray(projectParams.filament_vendor) ? projectParams.filament_vendor : [];
  const nozzleTemps = Array.isArray(projectParams.nozzle_temperature) ? projectParams.nozzle_temperature : [];

  const filaments = [];
  const maxFilCount = Math.max(paletteColors.length, sliceInfo.filaments.length);
  for (let i = 0; i < maxFilCount; i++) {
    const sliceFil = sliceInfo.filaments.find((f) => Number(f.id) === i + 1) || sliceInfo.filaments[i];
    const color = normalizeHexColor(paletteColors[i]) || sliceFil?.color || '#8C96A8';
    const type = paletteTypes[i] || sliceFil?.type || 'PLA';
    const vendor = paletteVendors[i] || null;
    const temp = nozzleTemps[i] || null;
    filaments.push({
      slot: i + 1,
      color,
      type,
      vendor,
      nozzleTemp: temp,
      usedG: sliceFil?.usedG || null,
      usedM: sliceFil?.usedM || null,
    });
  }

  // Categorize all slicer parameters
  const slicerGroups = {
    printer: [],
    quality: [],
    infill: [],
    support: [],
    speed: [],
    filament_temp: [],
    other: [],
  };

  for (const [key, val] of Object.entries(projectParams)) {
    if (val === undefined || val === null || val === '') continue;
    const group = categorizeKey(key);
    slicerGroups[group].push({ key, value: formatParamValue(val) });
  }

  // Summary metrics
  const totalPredSec = sliceInfo.plates.reduce((acc, p) => acc + (p.predictionSec || 0), 0);
  const totalWeightG = sliceInfo.plates.reduce((acc, p) => acc + (Number(p.weightG) || 0), 0);
  const summary = {
    fileName,
    slicer: detectedSlicer,
    unit,
    plateCount: detectedPlateCount,
    bedSize: `${bed.width} × ${bed.depth} mm`,
    estimatedTime: totalPredSec > 0 ? formatDuration(totalPredSec) : null,
    totalWeightG: totalWeightG > 0 ? `${totalWeightG.toFixed(2)} g` : null,
    layerHeight: projectParams.layer_height ? `${projectParams.layer_height} mm` : null,
    infillDensity: projectParams.sparse_infill_density || projectParams.fill_density || null,
    nozzleDiameter: Array.isArray(projectParams.nozzle_diameter)
      ? `${projectParams.nozzle_diameter[0]} mm`
      : projectParams.nozzle_diameter
        ? `${projectParams.nozzle_diameter} mm`
        : null,
  };

  // Build hierarchical tree for the left inspector
  const tree = buildMetadataTree({
    summary,
    modelMetadata,
    filaments,
    plates: sliceInfo.plates,
    slicerGroups,
    fileEntries,
  });

  return {
    unit,
    unitScale: UNIT_TO_MM[unit] ?? 1,
    slicer: detectedSlicer,
    bed,
    summary,
    modelMetadata,
    filaments,
    plates: sliceInfo.plates,
    modelSettings,
    slicerGroups,
    fileEntries,
    files,
    rawProjectSettingsText,
    tree,
  };
}

function buildMetadataTree({ summary, modelMetadata, filaments, plates, slicerGroups, fileEntries }) {
  const nodes = [];

  // 1. Print Summary
  const summaryChildren = [
    { id: 'sum-slicer', labelKey: 'meta.slicer', value: summary.slicer },
    { id: 'sum-unit', labelKey: 'meta.unit', value: `${summary.unit} → mm` },
  ];
  if (summary.estimatedTime) summaryChildren.push({ id: 'sum-time', labelKey: 'meta.estTime', value: summary.estimatedTime });
  if (summary.totalWeightG) summaryChildren.push({ id: 'sum-weight', labelKey: 'meta.totalWeight', value: summary.totalWeightG });
  if (summary.layerHeight) summaryChildren.push({ id: 'sum-layer', labelKey: 'meta.layerHeight', value: summary.layerHeight });
  if (summary.infillDensity) summaryChildren.push({ id: 'sum-infill', labelKey: 'meta.infill', value: String(summary.infillDensity) });
  if (summary.nozzleDiameter) summaryChildren.push({ id: 'sum-nozzle', labelKey: 'meta.nozzle', value: summary.nozzleDiameter });

  nodes.push({
    id: 'sec-summary',
    labelKey: 'meta.sec.summary',
    badge: String(summaryChildren.length),
    defaultExpanded: true,
    children: summaryChildren,
  });

  // 2. Filaments / AMS
  if (filaments.length > 0) {
    nodes.push({
      id: 'sec-filaments',
      labelKey: 'meta.sec.filaments',
      badge: String(filaments.length),
      defaultExpanded: true,
      children: filaments.map((f) => {
        const details = [f.type];
        if (f.vendor) details.push(f.vendor);
        if (f.nozzleTemp) details.push(`${f.nozzleTemp}°C`);
        if (f.usedG) details.push(`${f.usedG}g`);
        if (f.usedM) details.push(`${f.usedM}m`);
        return {
          id: `fil-${f.slot}`,
          label: `Slot ${f.slot}`,
          value: `${f.color} · ${details.join(' · ')}`,
          swatchColor: f.color,
        };
      }),
    });
  }

  // 3. Plates
  if (plates.length > 0) {
    nodes.push({
      id: 'sec-plates',
      labelKey: 'meta.sec.plates',
      badge: String(plates.length),
      defaultExpanded: false,
      children: plates.map((p) => {
        const pChildren = [];
        if (p.predictionFormatted) pChildren.push({ id: `pl-${p.index}-t`, labelKey: 'meta.estTime', value: p.predictionFormatted });
        if (p.weightG) pChildren.push({ id: `pl-${p.index}-w`, labelKey: 'meta.totalWeight', value: `${p.weightG} g` });
        if (p.lengthM) pChildren.push({ id: `pl-${p.index}-l`, labelKey: 'meta.length', value: `${p.lengthM} m` });
        if (p.printerModel) pChildren.push({ id: `pl-${p.index}-m`, labelKey: 'meta.printer', value: p.printerModel });
        if (p.objects.length > 0) {
          pChildren.push({
            id: `pl-${p.index}-objs`,
            labelKey: 'meta.plateObjects',
            badge: String(p.objects.length),
            children: p.objects.map((o, idx) => ({
              id: `pl-${p.index}-o-${idx}`,
              label: o.name,
              value: o.skipped ? 'skipped' : 'ok',
            })),
          });
        }
        return {
          id: `plate-${p.index}`,
          label: `Plate ${p.index}`,
          value: p.predictionFormatted || '',
          children: pChildren,
        };
      }),
    });
  }

  // 4. 3MF Core Model Metadata
  const coreEntries = Object.entries(modelMetadata);
  if (coreEntries.length > 0) {
    nodes.push({
      id: 'sec-core',
      labelKey: 'meta.sec.core',
      badge: String(coreEntries.length),
      defaultExpanded: true,
      children: coreEntries.map(([key, value], idx) => ({
        id: `core-${idx}`,
        label: key,
        value,
      })),
    });
  }

  // 5. Slicer Proprietary Settings
  const groupKeys = ['printer', 'quality', 'infill', 'support', 'speed', 'filament_temp', 'other'];
  const slicerChildren = [];
  for (const gk of groupKeys) {
    const entries = slicerGroups[gk];
    if (!entries || entries.length === 0) continue;
    slicerChildren.push({
      id: `sg-${gk}`,
      labelKey: `meta.slicerGroup.${gk}`,
      badge: String(entries.length),
      defaultExpanded: false,
      children: entries.map((e) => ({
        id: `sp-${gk}-${e.key}`,
        label: e.key,
        value: e.value,
      })),
    });
  }

  if (slicerChildren.length > 0) {
    const totalParams = slicerChildren.reduce((acc, g) => acc + g.children.length, 0);
    nodes.push({
      id: 'sec-slicer',
      labelKey: 'meta.sec.slicer',
      badge: String(totalParams),
      defaultExpanded: false,
      children: slicerChildren,
    });
  }

  // 6. Internal 3MF Package Files
  nodes.push({
    id: 'sec-package',
    labelKey: 'meta.sec.package',
    badge: String(fileEntries.length),
    defaultExpanded: false,
    children: fileEntries.map((f, idx) => ({
      id: `pkg-${idx}`,
      label: f.path,
      value: formatByteSize(f.size),
    })),
  });

  return nodes;
}

function resolveTreeForExport(nodes, translateFn = (k) => k) {
  return (nodes || []).map((n) => {
    const out = {
      id: n.id,
      label: n.labelKey ? translateFn(n.labelKey) : (n.label || ''),
    };
    if (n.value !== undefined && n.value !== '') out.value = String(n.value);
    if (n.swatchColor) out.swatchColor = n.swatchColor;
    if (n.badge !== undefined) out.badge = n.badge;
    if (n.children && n.children.length > 0) {
      out.children = resolveTreeForExport(n.children, translateFn);
    }
    return out;
  });
}

function escapeXml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Serializes the full extracted metadata and hierarchical tree to pretty-printed JSON.
 */
export function serializeMetadataToJson(metadata, translateFn = (k) => k) {
  const payload = {
    exportedAt: new Date().toISOString(),
    summary: metadata.summary,
    filaments: metadata.filaments,
    plates: metadata.plates,
    modelMetadata: metadata.modelMetadata,
    slicerGroups: metadata.slicerGroups,
    fileEntries: metadata.fileEntries,
    tree: resolveTreeForExport(metadata.tree, translateFn),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Serializes the full extracted metadata tree to well-formed XML.
 */
export function serializeMetadataToXml(metadata, translateFn = (k) => k) {
  const resolvedTree = resolveTreeForExport(metadata.tree, translateFn);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<threemf_metadata file="${escapeXml(metadata.summary?.fileName || '')}" slicer="${escapeXml(metadata.slicer || '')}" unit="${escapeXml(metadata.unit || 'millimeter')}" exportedAt="${escapeXml(new Date().toISOString())}">`,
    '  <tree>',
  ];

  function writeNodes(nodes, indent) {
    for (const node of nodes) {
      const attrs = [
        `id="${escapeXml(node.id)}"`,
        `label="${escapeXml(node.label)}"`,
      ];
      if (node.swatchColor) attrs.push(`color="${escapeXml(node.swatchColor)}"`);
      if (node.badge !== undefined) attrs.push(`count="${escapeXml(node.badge)}"`);

      if (node.children && node.children.length > 0) {
        if (node.value !== undefined) attrs.push(`value="${escapeXml(node.value)}"`);
        lines.push(`${indent}<group ${attrs.join(' ')}>`);
        writeNodes(node.children, `${indent}  `);
        lines.push(`${indent}</group>`);
      } else {
        lines.push(`${indent}<item ${attrs.join(' ')}>${escapeXml(node.value ?? '')}</item>`);
      }
    }
  }

  writeNodes(resolvedTree, '    ');
  lines.push('  </tree>', '</threemf_metadata>');
  return lines.join('\n');
}
