const STORAGE_KEY = '3mf_stl_lang';

export const DICTIONARY = {
  'pt-BR': {
    'app.subtitle': 'INSPETOR 3MF & CONVERSOR STL',
    'action.openFile': 'Abrir .3mf',
    'action.loadSample': 'Carregar Exemplo',
    'viewport.camera': 'CÂMERA:',
    'viewport.shading': 'MODO:',
    'viewport.grid': 'Grade',
    'cam.iso': 'Iso',
    'cam.top': 'Topo',
    'cam.front': 'Frente',
    'cam.right': 'Direita',
    'cam.fitAll': 'Enquadrar',
    'shading.original': 'Original',
    'shading.solid': 'Sólido',
    'shading.wireframe': 'Wireframe',
    'shading.relief': 'Realce de Relevo',
    'shading.xray': 'Raio-X',
    'dropzone.titlebar': 'CARREGAR MODELO 3MF',
    'dropzone.heading': 'Arraste seu arquivo .3mf aqui',
    'dropzone.desc': 'Extraia objetos multi-parte em WebGL e exporte cada peça como STL intacto em um único arquivo ZIP. Processamento 100% local no navegador.',
    'dropzone.selectBtn': 'Selecionar Arquivo .3mf',
    'dropzone.release': 'Solte o arquivo .3mf para carregar',
    'sidebar.objects': 'Objetos Extraídos',
    'sidebar.searchPlaceholder': 'Filtrar objetos...',
    'sidebar.selectAll': 'Marcar todos',
    'sidebar.selectNone': 'Desmarcar',
    'sidebar.toggleVis': 'Mostrar/Ocultar',
    'sidebar.empty': 'Nenhum arquivo .3mf carregado.',
    'sidebar.noMatch': 'Nenhum objeto corresponde ao filtro.',
    'export.format': 'Formato STL:',
    'export.binary': 'Binário',
    'export.intactNote': 'Exportação na íntegra: preserva coordenadas, escala (mm) e orientação originais sem mesclar peças.',
    'export.downloadZipEmpty': 'Baixar ZIP',
    'export.downloadZipCount': 'Baixar ZIP ({count} STL)',
    'export.merge3mfEmpty': 'Mesclar → .3MF Único',
    'export.merge3mfCount': 'Mesclar ({count}) → .3MF Pintado',
    'status.merging3mf': 'Mesclando {current}/{total}: {name}...',
    'status.merged3mf': '3MF único "{name}" salvo com pintura intacta.',
    'status.ready': 'Pronto. Aguardando arquivo .3mf.',
    'status.loading': 'Lendo e extraindo arquivo .3mf...',
    'loading.titlebar': 'PROCESSANDO MODELO 3MF',
    'loading.reading': 'Lendo arquivo do disco ({loaded} / {total})...',
    'loading.unpacking': 'Descompactando pacote .3mf e metadados...',
    'loading.parsing': 'Interpretando geometrias 3MF (pode levar alguns segundos)...',
    'loading.measuring': 'Extraindo objetos ({current}/{total})...',
    'loading.scene': 'Preparando cena WebGL...',
    'status.loaded': 'Modelo "{name}" carregado: {count} objeto(s).',
    'status.exporting': 'Gerando {current}/{total}: {name}...',
    'status.exportedZip': 'ZIP gerado com sucesso ({count} arquivo(s) STL).',
    'status.exportedSingle': 'STL "{name}" baixado.',
    'status.errorInvalid': 'Erro: selecione um arquivo .3mf válido.',
    'status.errorParse': 'Falha ao processar o arquivo .3mf: {msg}',
    'item.tri': 'tri',
    'item.show': 'Mostrar',
    'item.hide': 'Ocultar',
    'item.focus': 'Focar',
    'item.downloadStl': 'Baixar .stl',
    'item.includeZip': 'Incluir no ZIP',
    'item.assembly': 'Montagem ({count})',
    'item.merge3mf': 'Merge 3MF',
    'item.mergeHint': 'Marcar para mesclar em .3MF único',
    'sample.filename': 'exemplo_multiobjeto.3mf',
    'meta.togglePanel': 'Metadados',
    'meta.title': 'Metadados & Slicer',
    'meta.searchPlaceholder': 'Filtrar parâmetros...',
    'meta.empty': 'Carregue um .3mf para inspecionar metadados.',
    'meta.noMatch': 'Nenhum parâmetro encontrado.',
    'meta.sec.summary': 'Resumo de Impressão',
    'meta.sec.filaments': 'Filamentos & Cores',
    'meta.sec.plates': 'Placas (Plates)',
    'meta.sec.core': 'Projeto & Modelo (3MF)',
    'meta.sec.slicer': 'Configurações do Slicer',
    'meta.sec.package': 'Pacote 3MF (Arquivos)',
    'meta.slicer': 'Slicer / Origem',
    'meta.unit': 'Unidade',
    'meta.estTime': 'Tempo estimado',
    'meta.totalWeight': 'Peso total',
    'meta.length': 'Comprimento',
    'meta.layerHeight': 'Altura de camada',
    'meta.infill': 'Preenchimento',
    'meta.nozzle': 'Bico (Nozzle)',
    'meta.printer': 'Impressora',
    'meta.plateObjects': 'Objetos na placa',
    'meta.slicerGroup.printer': 'Impressora & Mesa',
    'meta.slicerGroup.quality': 'Qualidade & Paredes',
    'meta.slicerGroup.infill': 'Preenchimento',
    'meta.slicerGroup.support': 'Suportes & Adesão',
    'meta.slicerGroup.speed': 'Velocidades',
    'meta.slicerGroup.filament_temp': 'Filamento & Temperaturas',
    'meta.slicerGroup.other': 'Outros Parâmetros',
    'meta.exportTree': 'Exportar árvore:',
    'status.exportedMeta': 'Metadados exportados em "{name}".',
  },
  en: {
    'app.subtitle': '3MF INSPECTOR & STL CONVERTER',
    'action.openFile': 'Open .3mf',
    'action.loadSample': 'Load Sample',
    'viewport.camera': 'CAMERA:',
    'viewport.shading': 'MODE:',
    'viewport.grid': 'Grid',
    'cam.iso': 'Iso',
    'cam.top': 'Top',
    'cam.front': 'Front',
    'cam.right': 'Right',
    'cam.fitAll': 'Fit All',
    'shading.original': 'Original',
    'shading.solid': 'Solid',
    'shading.wireframe': 'Wireframe',
    'shading.relief': 'Relief Shading',
    'shading.xray': 'X-Ray',
    'dropzone.titlebar': 'LOAD 3MF MODEL',
    'dropzone.heading': 'Drop your .3mf file here',
    'dropzone.desc': 'Inspect multi-part objects in WebGL and export each part as an intact STL inside a single ZIP archive. 100% local in-browser processing.',
    'dropzone.selectBtn': 'Select .3mf File',
    'dropzone.release': 'Release .3mf file to load',
    'sidebar.objects': 'Extracted Objects',
    'sidebar.searchPlaceholder': 'Filter objects...',
    'sidebar.selectAll': 'Select All',
    'sidebar.selectNone': 'Unselect',
    'sidebar.toggleVis': 'Show/Hide',
    'sidebar.empty': 'No .3mf file loaded.',
    'sidebar.noMatch': 'No objects match the filter.',
    'export.format': 'STL Format:',
    'export.binary': 'Binary',
    'export.intactNote': 'Intact export: preserves original coordinates, scale (mm), and orientation without merging parts.',
    'export.downloadZipEmpty': 'Download ZIP',
    'export.downloadZipCount': 'Download ZIP ({count} STL)',
    'export.merge3mfEmpty': 'Merge → Single .3MF',
    'export.merge3mfCount': 'Merge ({count}) → Painted .3MF',
    'status.merging3mf': 'Merging {current}/{total}: {name}...',
    'status.merged3mf': 'Saved single painted .3MF "{name}".',
    'status.ready': 'Ready. Waiting for a .3mf file.',
    'status.loading': 'Reading and extracting .3mf file...',
    'loading.titlebar': 'PROCESSING 3MF MODEL',
    'loading.reading': 'Reading file from disk ({loaded} / {total})...',
    'loading.unpacking': 'Unpacking .3mf archive and metadata...',
    'loading.parsing': 'Parsing 3MF geometries (this may take a moment)...',
    'loading.measuring': 'Extracting objects ({current}/{total})...',
    'loading.scene': 'Preparing WebGL scene...',
    'status.loaded': 'Loaded "{name}": {count} object(s).',
    'status.exporting': 'Generating {current}/{total}: {name}...',
    'status.exportedZip': 'ZIP generated successfully ({count} STL file(s)).',
    'status.exportedSingle': 'Downloaded STL "{name}".',
    'status.errorInvalid': 'Error: please select a valid .3mf file.',
    'status.errorParse': 'Failed to parse .3mf file: {msg}',
    'item.tri': 'tri',
    'item.show': 'Show',
    'item.hide': 'Hide',
    'item.focus': 'Focus',
    'item.downloadStl': 'Download .stl',
    'item.includeZip': 'Include in ZIP',
    'item.assembly': 'Assembly ({count})',
    'item.merge3mf': 'Merge 3MF',
    'item.mergeHint': 'Check to merge into single .3MF',
    'sample.filename': 'sample_multipart.3mf',
    'meta.togglePanel': 'Metadata',
    'meta.title': 'Metadata & Slicer',
    'meta.searchPlaceholder': 'Filter parameters...',
    'meta.empty': 'Load a .3mf file to inspect metadata.',
    'meta.noMatch': 'No matching parameters found.',
    'meta.sec.summary': 'Print Summary',
    'meta.sec.filaments': 'Filaments & Colors',
    'meta.sec.plates': 'Build Plates',
    'meta.sec.core': 'Project & Model (3MF)',
    'meta.sec.slicer': 'Slicer Settings',
    'meta.sec.package': '3MF Archive (Files)',
    'meta.slicer': 'Slicer / Source',
    'meta.unit': 'Unit',
    'meta.estTime': 'Est. print time',
    'meta.totalWeight': 'Total weight',
    'meta.length': 'Length',
    'meta.layerHeight': 'Layer height',
    'meta.infill': 'Infill density',
    'meta.nozzle': 'Nozzle',
    'meta.printer': 'Printer',
    'meta.plateObjects': 'Plate objects',
    'meta.slicerGroup.printer': 'Printer & Bed',
    'meta.slicerGroup.quality': 'Quality & Walls',
    'meta.slicerGroup.infill': 'Infill',
    'meta.slicerGroup.support': 'Supports & Adhesion',
    'meta.slicerGroup.speed': 'Speeds',
    'meta.slicerGroup.filament_temp': 'Filament & Temps',
    'meta.slicerGroup.other': 'Other Parameters',
    'meta.exportTree': 'Export tree:',
    'status.exportedMeta': 'Exported metadata to "{name}".',
  },
};

let currentLang = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'en' ? 'en' : 'pt-BR';
  } catch {
    return 'pt-BR';
  }
})();

export function getLanguage() {
  return currentLang;
}

export function setLanguage(lang) {
  currentLang = lang === 'en' ? 'en' : 'pt-BR';
  try {
    localStorage.setItem(STORAGE_KEY, currentLang);
  } catch {
    // ignore storage restrictions
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentLang;
    applyTranslations(document);
  }
}

export function t(key, params = {}) {
  const table = DICTIONARY[currentLang] || DICTIONARY['pt-BR'];
  let text = table[key] ?? DICTIONARY['pt-BR'][key] ?? key;
  for (const [k, v] of Object.entries(params)) {
    text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}

export function applyTranslations(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  });
}
