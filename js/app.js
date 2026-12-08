import { getLanguage, setLanguage, t, applyTranslations } from './i18n.js';
import { parse3MFBufferAsync } from './threemfParser.js';
import { serializeMetadataToJson, serializeMetadataToXml } from './metadataExtractor.js';
import { strToU8 } from '../vendor/three/libs/fflate.module.js';
import { buildSingleStlBytes, bundleObjectsToZip, sanitizeFileName, triggerBrowserDownload } from './zipBundler.js';
import { mergeObjectsTo3MF } from './threemfMerger.js';
import { createSample3MFBuffer } from './sampleGenerator.js';
import { Viewport3D } from './viewport3d.js';
import { MetadataTreeView } from './metadataTree.js';

const state = {
  model: null, // { fileName, unit, unitScale, rootGroup, objects, totalTriangles, metadata }
  selectedId: null,
  searchQuery: '',
  format: 'binary', // 'binary' | 'ascii'
  gridVisible: true,
  metaCollapsed: false,
  isLoading: false,
  isExporting: false,
};

const dom = {
  workspaceMain: document.getElementById('workspace-main'),
  btnToggleMetaPanel: document.getElementById('btn-toggle-meta-panel'),
  btnCollapseMetaPane: document.getElementById('btn-collapse-meta-pane'),
  btnExpandMetaPane: document.getElementById('btn-expand-meta-pane'),
  btnMetaExpand: document.getElementById('btn-meta-expand'),
  btnMetaCollapse: document.getElementById('btn-meta-collapse'),
  btnExportMetaJson: document.getElementById('btn-export-meta-json'),
  btnExportMetaXml: document.getElementById('btn-export-meta-xml'),
  metaSearch: document.getElementById('meta-search'),
  metadataTree: document.getElementById('metadata-tree'),
  fileInput: document.getElementById('file-input'),
  btnOpenFile: document.getElementById('btn-open-file'),
  btnLoadSample: document.getElementById('btn-load-sample'),
  btnDropzoneOpen: document.getElementById('btn-dropzone-open'),
  btnDropzoneSample: document.getElementById('btn-dropzone-sample'),
  emptyDropzone: document.getElementById('empty-dropzone'),
  dragOverlay: document.getElementById('drag-overlay'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingFilename: document.getElementById('loading-filename'),
  loadingPercent: document.getElementById('loading-percent'),
  loadingProgressBar: document.getElementById('loading-progress-bar'),
  loadingStage: document.getElementById('loading-stage'),
  viewportContainer: document.getElementById('viewport-container'),
  viewportHud: document.getElementById('viewport-hud'),
  hudFilename: document.getElementById('hud-filename'),
  canvas: document.getElementById('webgl-canvas'),
  btnFitAll: document.getElementById('btn-fit-all'),
  btnToggleGrid: document.getElementById('btn-toggle-grid'),
  objectCountBadge: document.getElementById('object-count-badge'),
  objectSearch: document.getElementById('object-search'),
  btnSelectAll: document.getElementById('btn-select-all'),
  btnSelectNone: document.getElementById('btn-select-none'),
  btnToggleAllVis: document.getElementById('btn-toggle-all-vis'),
  objectList: document.getElementById('object-list'),
  btnDownloadZip: document.getElementById('btn-download-zip'),
  btnDownloadZipLabel: document.getElementById('btn-download-zip-label'),
  btnMerge3mf: document.getElementById('btn-merge-3mf'),
  btnMerge3mfLabel: document.getElementById('btn-merge-3mf-label'),
  progressWrap: document.getElementById('export-progress-wrap'),
  progressBar: document.getElementById('export-progress-bar'),
  statusLed: document.getElementById('status-led'),
  statusText: document.getElementById('status-text'),
  statusStats: document.getElementById('status-stats'),
  statusUnit: document.getElementById('status-unit'),
};

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function setStatus(text, mode = 'ready') {
  dom.statusText.textContent = text;
  dom.statusLed.className = 'status-led';
  if (mode === 'busy') dom.statusLed.classList.add('busy');
  if (mode === 'error') dom.statusLed.classList.add('error');
}

const viewport = new Viewport3D(dom.canvas, dom.viewportContainer, {
  onSelectObject: (id) => {
    selectObject(id, { scrollIntoView: true });
  },
});

function selectObject(id, { scrollIntoView = false } = {}) {
  state.selectedId = id;
  viewport.setSelectedObject(id);

  dom.objectList.querySelectorAll('.object-item').forEach((el) => {
    const match = el.dataset.id === id;
    el.classList.toggle('selected', match);
    if (match && scrollIntoView) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });
}

function updateExportButton() {
  if (!state.model) {
    dom.btnDownloadZip.disabled = true;
    dom.btnDownloadZipLabel.textContent = t('export.downloadZipEmpty');
    dom.btnMerge3mf.disabled = true;
    dom.btnMerge3mfLabel.textContent = t('export.merge3mfEmpty');
    return;
  }
  const selectedCount = state.model.objects.filter((o) => o.selected).length;
  dom.btnDownloadZip.disabled = selectedCount === 0 || state.isExporting;
  dom.btnDownloadZipLabel.textContent =
    selectedCount > 0
      ? t('export.downloadZipCount', { count: selectedCount })
      : t('export.downloadZipEmpty');

  const mergeCount = state.model.objects.filter((o) => o.mergeSelected).length;
  dom.btnMerge3mf.disabled = mergeCount === 0 || state.isExporting;
  dom.btnMerge3mfLabel.textContent =
    mergeCount > 0
      ? t('export.merge3mfCount', { count: mergeCount })
      : t('export.merge3mfEmpty');
}

const metadataTree = new MetadataTreeView(dom.metadataTree);

function setMetadataCollapsed(collapsed) {
  state.metaCollapsed = collapsed;
  dom.workspaceMain.classList.toggle('meta-collapsed', collapsed);
  dom.btnToggleMetaPanel.classList.toggle('active', !collapsed);
}

function updateControlsAvailability() {
  const hasModel = Boolean(state.model && state.model.objects.length > 0);
  dom.objectSearch.disabled = !hasModel;
  dom.btnSelectAll.disabled = !hasModel;
  dom.btnSelectNone.disabled = !hasModel;
  dom.btnToggleAllVis.disabled = !hasModel;
  dom.metaSearch.disabled = !hasModel;
  dom.btnMetaExpand.disabled = !hasModel;
  dom.btnMetaCollapse.disabled = !hasModel;
  dom.btnExportMetaJson.disabled = !hasModel;
  dom.btnExportMetaXml.disabled = !hasModel;
  updateExportButton();
}

function renderObjectList() {
  dom.objectList.innerHTML = '';

  if (!state.model || state.model.objects.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'object-list-empty';
    empty.textContent = t('sidebar.empty');
    dom.objectList.appendChild(empty);
    dom.objectCountBadge.textContent = '0';
    return;
  }

  const query = state.searchQuery.trim().toLowerCase();
  const filtered = state.model.objects.filter((o) =>
    !query || o.exportName.toLowerCase().includes(query) || o.name.toLowerCase().includes(query)
  );

  dom.objectCountBadge.textContent = String(state.model.objects.length);

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'object-list-empty';
    empty.textContent = t('sidebar.noMatch');
    dom.objectList.appendChild(empty);
    return;
  }

  for (const item of filtered) {
    const card = document.createElement('div');
    card.className = 'object-item';
    card.dataset.id = item.id;
    if (item.id === state.selectedId) card.classList.add('selected');
    if (!item.visible) card.classList.add('hidden-obj');

    // Top row: checkbox + color swatch + editable filename
    const topRow = document.createElement('div');
    topRow.className = 'object-top-row';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'object-check';
    checkbox.checked = item.selected;
    checkbox.title = t('item.includeZip');
    checkbox.addEventListener('click', (e) => e.stopPropagation());
    checkbox.addEventListener('change', () => {
      item.selected = checkbox.checked;
      updateExportButton();
    });

    const swatch = document.createElement('span');
    swatch.className = 'color-swatch';
    swatch.style.backgroundColor = item.color;

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'object-name-input';
    nameInput.value = item.exportName;
    nameInput.addEventListener('click', (e) => e.stopPropagation());
    nameInput.addEventListener('input', () => {
      item.exportName = nameInput.value;
    });

    topRow.append(checkbox, swatch, nameInput);
    if (item.isAssembly) {
      const asmBadge = document.createElement('span');
      asmBadge.className = 'assembly-badge mono';
      asmBadge.textContent = t('item.assembly', { count: item.partCount });
      topRow.appendChild(asmBadge);
    }

    // Meta row: dimensions + triangles + size
    const metaRow = document.createElement('div');
    metaRow.className = 'object-meta-row mono';
    const d = item.dimensionsMm;
    const dimsSpan = document.createElement('span');
    dimsSpan.textContent = `${d.x} × ${d.y} × ${d.z} mm`;
    const triSpan = document.createElement('span');
    triSpan.textContent = `${item.triangles.toLocaleString()} ${t('item.tri')} · ${formatBytes(item.estimatedBinaryBytes)}`;
    metaRow.append(dimsSpan, triSpan);

    // Actions row
    const actionsRow = document.createElement('div');
    actionsRow.className = 'object-actions-row';

    const btnWrap = document.createElement('div');
    btnWrap.className = 'object-actions-btns';

    const btnVis = document.createElement('button');
    btnVis.type = 'button';
    btnVis.className = 'motif-btn motif-btn-sm';
    btnVis.textContent = item.visible ? t('item.hide') : t('item.show');
    btnVis.addEventListener('click', (e) => {
      e.stopPropagation();
      item.visible = !item.visible;
      item.object3D.visible = item.visible;
      if (state.selectedId === item.id) {
        viewport.setSelectedObject(item.visible ? item.id : null);
      }
      renderObjectList();
    });

    const btnFocus = document.createElement('button');
    btnFocus.type = 'button';
    btnFocus.className = 'motif-btn motif-btn-sm';
    btnFocus.textContent = t('item.focus');
    btnFocus.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!item.visible) {
        item.visible = true;
        item.object3D.visible = true;
        renderObjectList();
      }
      selectObject(item.id);
      viewport.focusObject(item.object3D);
    });

    const btnSingleStl = document.createElement('button');
    btnSingleStl.type = 'button';
    btnSingleStl.className = 'motif-btn motif-btn-sm';
    btnSingleStl.textContent = t('item.downloadStl');
    btnSingleStl.addEventListener('click', (e) => {
      e.stopPropagation();
      const bytes = buildSingleStlBytes(item, {
        format: state.format,
        unitScale: state.model.unitScale,
        rootGroup: state.model.rootGroup,
      });
      const outName = `${sanitizeFileName(item.exportName || item.name)}.stl`;
      triggerBrowserDownload(bytes, outName, 'model/stl');
      setStatus(t('status.exportedSingle', { name: outName }), 'ready');
    });

    btnWrap.append(btnVis, btnFocus, btnSingleStl);
    actionsRow.append(btnWrap);

    if (item.isAssembly) {
      const mergeLabel = document.createElement('label');
      mergeLabel.className = 'merge-check-label';
      mergeLabel.title = t('item.mergeHint');
      mergeLabel.addEventListener('click', (e) => e.stopPropagation());

      const mergeCheck = document.createElement('input');
      mergeCheck.type = 'checkbox';
      mergeCheck.className = 'merge-check';
      mergeCheck.checked = Boolean(item.mergeSelected);
      mergeCheck.addEventListener('change', () => {
        item.mergeSelected = mergeCheck.checked;
        updateExportButton();
      });

      const mergeSpan = document.createElement('span');
      mergeSpan.textContent = t('item.merge3mf');
      mergeLabel.append(mergeCheck, mergeSpan);
      actionsRow.append(mergeLabel);
    }

    card.addEventListener('click', () => {
      selectObject(item.id);
    });

    card.append(topRow, metaRow, actionsRow);
    dom.objectList.appendChild(card);
  }
}

function showLoadingOverlay(fileName, fileSize = 0) {
  state.isLoading = true;
  dom.btnOpenFile.disabled = true;
  dom.btnLoadSample.disabled = true;
  dom.btnDropzoneOpen.disabled = true;
  dom.btnDropzoneSample.disabled = true;

  const sizeLabel = fileSize > 0 ? `${fileName} (${formatBytes(fileSize)})` : fileName;
  dom.loadingFilename.textContent = sizeLabel;
  updateLoadingProgress(0, t('status.loading'));
  dom.loadingOverlay.classList.remove('hidden');
}

function updateLoadingProgress(percent, stageText) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  dom.loadingProgressBar.style.width = `${clamped}%`;
  dom.loadingPercent.textContent = `${clamped}%`;
  if (stageText) {
    dom.loadingStage.textContent = stageText;
    setStatus(stageText, 'busy');
  }
}

function hideLoadingOverlay() {
  state.isLoading = false;
  dom.btnOpenFile.disabled = false;
  dom.btnLoadSample.disabled = false;
  dom.btnDropzoneOpen.disabled = false;
  dom.btnDropzoneSample.disabled = false;
  dom.loadingOverlay.classList.add('hidden');
}

function readFileWithProgress(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) {
        const pct = Math.round((e.loaded / e.total) * 25);
        updateLoadingProgress(
          pct,
          t('loading.reading', { loaded: formatBytes(e.loaded), total: formatBytes(e.total) })
        );
      }
    };
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsArrayBuffer(file);
  });
}

async function load3MFArrayBuffer(arrayBuffer, fileName, { alreadyShowingOverlay = false } = {}) {
  if (!alreadyShowingOverlay) {
    showLoadingOverlay(fileName, arrayBuffer.byteLength);
  }
  try {
    const parsed = await parse3MFBufferAsync(arrayBuffer, fileName, ({ stage, percent, current, total }) => {
      if (stage === 'unpacking') {
        updateLoadingProgress(percent, t('loading.unpacking'));
      } else if (stage === 'parsing') {
        updateLoadingProgress(percent, t('loading.parsing'));
      } else if (stage === 'measuring') {
        updateLoadingProgress(percent, t('loading.measuring', { current, total }));
      }
    });

    if (parsed.objects.length === 0) {
      throw new Error('No 3D mesh objects found in .3mf');
    }

    updateLoadingProgress(95, t('loading.scene'));
    await new Promise((r) => setTimeout(r, 16));

    state.model = parsed;
    state.selectedId = null;
    state.searchQuery = '';
    dom.objectSearch.value = '';
    dom.metaSearch.value = '';
    metadataTree.setSearchQuery('');
    metadataTree.setData(parsed.metadata?.tree || []);

    viewport.setModel(parsed.rootGroup, parsed.unitScale, parsed.metadata?.bed || null);
    dom.emptyDropzone.classList.add('hidden');
    dom.viewportHud.classList.remove('hidden');
    dom.hudFilename.textContent = fileName;

    dom.statusStats.textContent = `${parsed.objects.length} obj | ${parsed.totalTriangles.toLocaleString()} tri`;
    dom.statusUnit.textContent = `UNIT: ${parsed.unit} → mm`;

    renderObjectList();
    updateControlsAvailability();
    updateLoadingProgress(100, t('status.loaded', { name: fileName, count: parsed.objects.length }));
    setStatus(t('status.loaded', { name: fileName, count: parsed.objects.length }), 'ready');
  } catch (err) {
    console.error(err);
    setStatus(t('status.errorParse', { msg: err.message || String(err) }), 'error');
  } finally {
    hideLoadingOverlay();
  }
}

async function handleFile(file) {
  if (!file || state.isLoading) return;
  if (!file.name.toLowerCase().endsWith('.3mf')) {
    setStatus(t('status.errorInvalid'), 'error');
    return;
  }
  showLoadingOverlay(file.name, file.size);
  try {
    const buffer = await readFileWithProgress(file);
    await load3MFArrayBuffer(buffer, file.name, { alreadyShowingOverlay: true });
  } catch (err) {
    console.error(err);
    setStatus(t('status.errorParse', { msg: err.message || String(err) }), 'error');
    hideLoadingOverlay();
  }
}

function loadSampleModel() {
  if (state.isLoading) return;
  const buffer = createSample3MFBuffer();
  load3MFArrayBuffer(buffer, t('sample.filename'));
}

async function handleDownloadZip() {
  if (!state.model || state.isExporting) return;
  const selected = state.model.objects.filter((o) => o.selected);
  if (selected.length === 0) return;

  state.isExporting = true;
  updateExportButton();
  dom.progressWrap.classList.remove('hidden');
  dom.progressBar.style.width = '0%';

  try {
    const zipBytes = await bundleObjectsToZip(selected, {
      format: state.format,
      unitScale: state.model.unitScale,
      rootGroup: state.model.rootGroup,
      onProgress: (current, total, stlName) => {
        const pct = Math.round((current / total) * 100);
        dom.progressBar.style.width = `${pct}%`;
        setStatus(t('status.exporting', { current, total, name: stlName }), 'busy');
      },
    });

    const baseZip = sanitizeFileName(state.model.fileName.replace(/\.3mf$/i, ''), 'converted');
    triggerBrowserDownload(zipBytes, `${baseZip}_stl.zip`, 'application/zip');
    setStatus(t('status.exportedZip', { count: selected.length }), 'ready');
  } catch (err) {
    console.error(err);
    setStatus(t('status.errorParse', { msg: err.message || String(err) }), 'error');
  } finally {
    state.isExporting = false;
    updateExportButton();
    setTimeout(() => {
      dom.progressWrap.classList.add('hidden');
      dom.progressBar.style.width = '0%';
    }, 600);
  }
}

async function handleMerge3MF() {
  if (!state.model || state.isExporting) return;
  const selected = state.model.objects.filter((o) => o.mergeSelected);
  if (selected.length === 0) return;

  state.isExporting = true;
  updateExportButton();
  dom.progressWrap.classList.remove('hidden');
  dom.progressBar.style.width = '0%';

  try {
    const baseName = sanitizeFileName(state.model.fileName.replace(/\.3mf$/i, ''), 'merged');
    const outName = `${baseName}_merged.3mf`;
    const bytes = await mergeObjectsTo3MF(selected, {
      rootGroup: state.model.rootGroup,
      unitScale: state.model.unitScale,
      metadata: state.model.metadata,
      mergedName: selected.length === 1 ? (selected[0].exportName || selected[0].name) : baseName,
      onProgress: (current, total, name) => {
        const pct = Math.round((current / total) * 100);
        dom.progressBar.style.width = `${pct}%`;
        setStatus(t('status.merging3mf', { current, total, name }), 'busy');
      },
    });

    triggerBrowserDownload(bytes, outName, 'model/3mf');
    setStatus(t('status.merged3mf', { name: outName }), 'ready');
  } catch (err) {
    console.error(err);
    setStatus(t('status.errorParse', { msg: err.message || String(err) }), 'error');
  } finally {
    state.isExporting = false;
    updateExportButton();
    setTimeout(() => {
      dom.progressWrap.classList.add('hidden');
      dom.progressBar.style.width = '0%';
    }, 600);
  }
}

function setupEventListeners() {
  // File open buttons
  dom.btnOpenFile.addEventListener('click', () => dom.fileInput.click());
  dom.btnDropzoneOpen.addEventListener('click', () => dom.fileInput.click());
  dom.fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    dom.fileInput.value = '';
  });

  // Sample model buttons
  dom.btnLoadSample.addEventListener('click', loadSampleModel);
  dom.btnDropzoneSample.addEventListener('click', loadSampleModel);

  // Global drag and drop
  let dragCounter = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    dom.dragOverlay.classList.remove('hidden');
  });
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) dom.dragOverlay.classList.add('hidden');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragCounter = 0;
    dom.dragOverlay.classList.add('hidden');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  });

  // Language switcher
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = btn.dataset.lang;
      setLanguage(lang);
      document.querySelectorAll('.lang-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.lang === getLanguage())
      );
      renderObjectList();
      metadataTree.render();
      updateExportButton();
      if (state.model) {
        setStatus(t('status.loaded', { name: state.model.fileName, count: state.model.objects.length }), 'ready');
      }
    });
  });

  // Camera presets
  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewport.fitAll(btn.dataset.cam);
    });
  });
  dom.btnFitAll.addEventListener('click', () => viewport.fitAll('iso'));

  // Shading modes
  document.querySelectorAll('[data-shading]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.shading;
      document.querySelectorAll('[data-shading]').forEach((b) =>
        b.classList.toggle('active', b.dataset.shading === mode)
      );
      viewport.applyShadingMode(mode);
    });
  });

  // Grid toggle
  dom.btnToggleGrid.addEventListener('click', () => {
    state.gridVisible = !state.gridVisible;
    dom.btnToggleGrid.classList.toggle('active', state.gridVisible);
    viewport.setGridVisible(state.gridVisible);
  });

  // Search & bulk actions
  dom.objectSearch.addEventListener('input', () => {
    state.searchQuery = dom.objectSearch.value;
    renderObjectList();
  });

  dom.btnSelectAll.addEventListener('click', () => {
    if (!state.model) return;
    state.model.objects.forEach((o) => { o.selected = true; });
    renderObjectList();
    updateExportButton();
  });

  dom.btnSelectNone.addEventListener('click', () => {
    if (!state.model) return;
    state.model.objects.forEach((o) => { o.selected = false; });
    renderObjectList();
    updateExportButton();
  });

  dom.btnToggleAllVis.addEventListener('click', () => {
    if (!state.model) return;
    const anyVisible = state.model.objects.some((o) => o.visible);
    const nextVis = !anyVisible;
    state.model.objects.forEach((o) => {
      o.visible = nextVis;
      o.object3D.visible = nextVis;
    });
    if (!nextVis) viewport.setSelectedObject(null);
    else if (state.selectedId) viewport.setSelectedObject(state.selectedId);
    renderObjectList();
  });

  // Format toggle
  document.querySelectorAll('.format-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.format = btn.dataset.format;
      document.querySelectorAll('.format-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.format === state.format)
      );
    });
  });

  // Metadata left panel controls
  dom.btnToggleMetaPanel.addEventListener('click', () => setMetadataCollapsed(!state.metaCollapsed));
  dom.btnCollapseMetaPane.addEventListener('click', () => setMetadataCollapsed(true));
  dom.btnExpandMetaPane.addEventListener('click', () => setMetadataCollapsed(false));
  dom.btnMetaExpand.addEventListener('click', () => metadataTree.expandAll());
  dom.btnMetaCollapse.addEventListener('click', () => metadataTree.collapseAll());
  dom.metaSearch.addEventListener('input', () => metadataTree.setSearchQuery(dom.metaSearch.value));

  dom.btnExportMetaJson.addEventListener('click', () => {
    if (!state.model?.metadata) return;
    const base = sanitizeFileName(state.model.fileName.replace(/\.3mf$/i, ''), 'model');
    const outName = `${base}_metadata.json`;
    const jsonText = serializeMetadataToJson(state.model.metadata, t);
    triggerBrowserDownload(strToU8(jsonText), outName, 'application/json');
    setStatus(t('status.exportedMeta', { name: outName }), 'ready');
  });

  dom.btnExportMetaXml.addEventListener('click', () => {
    if (!state.model?.metadata) return;
    const base = sanitizeFileName(state.model.fileName.replace(/\.3mf$/i, ''), 'model');
    const outName = `${base}_metadata.xml`;
    const xmlText = serializeMetadataToXml(state.model.metadata, t);
    triggerBrowserDownload(strToU8(xmlText), outName, 'application/xml');
    setStatus(t('status.exportedMeta', { name: outName }), 'ready');
  });

  // Download ZIP & Merge 3MF
  dom.btnDownloadZip.addEventListener('click', handleDownloadZip);
  dom.btnMerge3mf.addEventListener('click', handleMerge3MF);
}

// Boot
setLanguage(getLanguage());
document.querySelectorAll('.lang-btn').forEach((b) =>
  b.classList.toggle('active', b.dataset.lang === getLanguage())
);
applyTranslations(document);
setupEventListeners();
updateControlsAvailability();
