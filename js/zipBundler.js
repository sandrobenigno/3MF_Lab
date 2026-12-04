import { zipSync, strToU8 } from '../vendor/three/libs/fflate.module.js';
import { exportObjectToBinarySTL, exportObjectToAsciiSTL } from './stlExporter.js';

/**
 * Sanitizes a filename for safe ZIP/OS extraction.
 */
export function sanitizeFileName(name, fallback = 'object') {
  const cleaned = String(name || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.stl$/i, '')
    .replace(/^\.+|\.+$/g, '');
  return cleaned || fallback;
}

/**
 * Ensures unique .stl filenames inside a ZIP archive.
 */
export function resolveUniqueStlName(baseName, usedNames) {
  const clean = sanitizeFileName(baseName);
  let candidate = `${clean}.stl`;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${clean}_${counter}.stl`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Builds a single STL payload (Uint8Array) for one extracted object.
 */
export function buildSingleStlBytes(item, { format = 'binary', unitScale = 1, rootGroup = null } = {}) {
  if (format === 'ascii') {
    const ascii = exportObjectToAsciiSTL(item.object3D, {
      unitScale,
      rootGroup,
      solidName: item.exportName || item.name,
    });
    return strToU8(ascii);
  }
  return exportObjectToBinarySTL(item.object3D, {
    unitScale,
    rootGroup,
    headerText: `3MF->STL: ${sanitizeFileName(item.exportName || item.name)}`,
  });
}

/**
 * Bundles selected objects into a single ZIP archive (1 intact STL file per object).
 */
export async function bundleObjectsToZip(items, { format = 'binary', unitScale = 1, rootGroup = null, onProgress = null } = {}) {
  const zipEntries = {};
  const usedNames = new Set();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const stlName = resolveUniqueStlName(item.exportName || item.name, usedNames);

    if (onProgress) {
      onProgress(i + 1, items.length, stlName);
      // Yield to browser UI thread so progress bar updates smoothly
      await new Promise((r) => setTimeout(r, 0));
    }

    zipEntries[stlName] = buildSingleStlBytes(item, { format, unitScale, rootGroup });
  }

  return zipSync(zipEntries, { level: 6 });
}

/**
 * Triggers a browser file download from a Uint8Array.
 */
export function triggerBrowserDownload(bytes, filename, mimeType = 'application/octet-stream') {
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
