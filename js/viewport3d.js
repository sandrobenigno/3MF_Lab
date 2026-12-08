import * as THREE from 'three';
import { OrbitControls } from 'three/controls/OrbitControls.js';

export class Viewport3D {
  constructor(canvas, container, { onSelectObject = null } = {}) {
    this.canvas = canvas;
    this.container = container;
    this.onSelectObject = onSelectObject;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 20000);
    this.camera.position.set(120, 95, 130);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;

    this._setupLights();
    this._setupStageHelpers();
    this._setupReliefPipeline();

    this.displayGroup = new THREE.Group();
    this.scene.add(this.displayGroup);

    this.rootGroup = null;
    this.unitScale = 1;
    this.shadingMode = 'original';
    this.selectedId = null;
    this.hoveredId = null;
    this.selectionBox = null;

    this.originalMaterials = new Map();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._pointerDownPos = { x: 0, y: 0 };

    this._bindEvents();
    this._handleResize();
    this._animate();
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x263244, 0.95);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(120, 180, 140);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xa8c6e8, 0.55);
    fill.position.set(-140, 80, -100);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0x88b4d8, 0.4);
    rim.position.set(0, -100, -150);
    this.scene.add(rim);
  }

  _setupStageHelpers() {
    this.buildPlateGroup = new THREE.Group();
    this.scene.add(this.buildPlateGroup);

    this.axesHelper = new THREE.AxesHelper(35);
    this.axesHelper.position.set(0, 0.05, 0);
    this.scene.add(this.axesHelper);

    this.updateBuildPlate({
      minX: -110,
      maxX: 110,
      minY: -110,
      maxY: 110,
      width: 220,
      depth: 220,
      plateCount: 1,
    });
  }

  _clearBuildPlate() {
    while (this.buildPlateGroup.children.length > 0) {
      const child = this.buildPlateGroup.children[0];
      child.traverse((n) => {
        n.geometry?.dispose();
        n.material?.dispose();
      });
      this.buildPlateGroup.remove(child);
    }
  }

  _createPlateGridLines(minX, maxX, minY, maxY, isPrimary = true) {
    const group = new THREE.Group();
    const minorPositions = [];
    const majorPositions = [];
    const borderPositions = [];

    const zStart = -maxY;
    const zEnd = -minY;

    // Vertical lines (along X)
    const startX = Math.ceil(minX / 10) * 10;
    for (let x = startX; x <= maxX; x += 10) {
      const target = Math.abs(x % 50) < 0.01 ? majorPositions : minorPositions;
      target.push(x, 0, zStart, x, 0, zEnd);
    }

    // Horizontal lines (along Y -> -Z in Three.js)
    const startY = Math.ceil(minY / 10) * 10;
    for (let y = startY; y <= maxY; y += 10) {
      const z = -y;
      const target = Math.abs(y % 50) < 0.01 ? majorPositions : minorPositions;
      target.push(minX, 0, z, maxX, 0, z);
    }

    // Outer perimeter border
    borderPositions.push(
      minX, 0.02, zStart,  maxX, 0.02, zStart,
      maxX, 0.02, zStart,  maxX, 0.02, zEnd,
      maxX, 0.02, zEnd,    minX, 0.02, zEnd,
      minX, 0.02, zEnd,    minX, 0.02, zStart
    );

    const addLines = (coords, colorHex, opacity = 1) => {
      if (coords.length === 0) return;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
      const mat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: opacity < 1,
        opacity,
      });
      group.add(new THREE.LineSegments(geom, mat));
    };

    const alpha = isPrimary ? 1 : 0.45;
    addLines(minorPositions, 0x3b4d63, alpha);
    addLines(majorPositions, 0x5c7799, alpha);
    addLines(borderPositions, isPrimary ? 0x86a6cc : 0x587190, alpha);

    return group;
  }

  updateBuildPlate(bed) {
    this._clearBuildPlate();
    if (!bed) return;

    const { minX, maxX, minY, maxY, width, depth, plateCount = 1 } = bed;
    const count = Math.max(1, Math.min(plateCount, 12));
    const pitchX = width * 1.2;
    const pitchY = depth * 1.2;
    const cols = Math.max(1, Math.ceil(Math.sqrt(count)));

    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const dx = col * pitchX;
      const dy = -row * pitchY;
      const plate = this._createPlateGridLines(
        minX + dx,
        maxX + dx,
        minY + dy,
        maxY + dy,
        i === 0
      );
      this.buildPlateGroup.add(plate);
    }
  }

  _setupReliefPipeline() {
    this._reliefTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });

    this._reliefNormalMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vViewNormal;
        varying float vViewZ;
        void main() {
          vViewNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewZ = -mvPos.z;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vViewNormal;
        varying float vViewZ;
        void main() {
          gl_FragColor = vec4(normalize(vViewNormal), vViewZ);
        }
      `,
    });

    this._reliefCompositeMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: true,
      depthWrite: true,
      uniforms: {
        tNormalDepth: { value: this._reliefTarget.texture },
        uTexelSize: { value: new THREE.Vector2(1, 1) },
        uProj22: { value: -1.0 },
        uProj23: { value: -0.1 },
      },
      vertexShader: `
        out vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        uniform sampler2D tNormalDepth;
        uniform vec2 uTexelSize;
        uniform float uProj22;
        uniform float uProj23;
        in vec2 vUv;
        out vec4 outColor;

        vec4 sampleSafe(vec2 offset, vec4 center) {
          vec4 s = texture(tNormalDepth, vUv + offset * uTexelSize);
          if (s.a <= 0.0) return center;
          float relDiff = abs(s.a - center.a) / max(center.a, 1.0);
          return relDiff > 0.035 ? center : s;
        }

        void main() {
          vec4 center = texture(tNormalDepth, vUv);
          if (center.a <= 0.0) discard;

          vec3 n = normalize(center.rgb);
          vec4 nL = sampleSafe(vec2(-1.5, 0.0), center);
          vec4 nR = sampleSafe(vec2( 1.5, 0.0), center);
          vec4 nB = sampleSafe(vec2( 0.0,-1.5), center);
          vec4 nT = sampleSafe(vec2( 0.0, 1.5), center);

          // Screen-space mean curvature (convexity > 0, concavity < 0)
          float curvature = ((nR.x - nL.x) + (nT.y - nB.y)) * 0.5;
          float c = clamp(curvature * 2.2, -1.0, 1.0);

          // View-aligned studio directional lighting + Radiance Scaling (Vergne et al.)
          vec3 lightDir = normalize(vec3(0.42, 0.72, 0.55));
          float lambert = clamp(dot(n, lightDir), 0.14, 1.0);
          float rim = pow(1.0 - max(n.z, 0.0), 2.5) * 0.12;

          float scaled = lambert * (1.0 + c * 0.82) + max(c, 0.0) * 0.18 + rim;
          vec3 clay = vec3(0.81, 0.84, 0.89);
          vec3 color = clamp(clay * scaled, 0.0, 1.0);

          // Output sRGB-approx + hardware depth so grid/axes/selection box occlude properly
          float ndcZ = (uProj22 * (-center.a) + uProj23) / center.a;
          gl_FragDepth = clamp(ndcZ * 0.5 + 0.5, 0.0, 1.0);
          outColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0);
        }
      `,
    });

    this._reliefQuadScene = new THREE.Scene();
    this._reliefQuadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._reliefCompositeMat);
    quad.frustumCulled = false;
    this._reliefQuadScene.add(quad);
  }

  _bindEvents() {
    this._resizeObserver = new ResizeObserver(() => this._handleResize());
    this._resizeObserver.observe(this.container);

    this.canvas.addEventListener('pointerdown', (e) => {
      this._pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    this.canvas.addEventListener('pointermove', (e) => {
      this._updateHover(e);
    });

    this.canvas.addEventListener('pointerup', (e) => {
      const dx = e.clientX - this._pointerDownPos.x;
      const dy = e.clientY - this._pointerDownPos.y;
      if (Math.hypot(dx, dy) < 5 && e.button === 0) {
        this._handleClick(e);
      }
    });
  }

  _handleResize() {
    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);

    if (this._reliefTarget) {
      const dpr = this.renderer.getPixelRatio();
      const rtW = Math.max(1, Math.floor(width * dpr));
      const rtH = Math.max(1, Math.floor(height * dpr));
      this._reliefTarget.setSize(rtW, rtH);
      this._reliefCompositeMat.uniforms.uTexelSize.value.set(1 / rtW, 1 / rtH);
    }
  }

  _animate() {
    this._rafId = requestAnimationFrame(() => this._animate());
    this.controls.update();

    if (this.shadingMode === 'relief' && this.rootGroup) {
      this._renderReliefFrame();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  _renderReliefFrame() {
    const prevGrid = this.buildPlateGroup.visible;
    const prevAxes = this.axesHelper.visible;
    const prevBox = this.selectionBox ? this.selectionBox.visible : false;

    // Pass 1: Render view-space normals + linear depth of 3D model into offscreen target
    this.buildPlateGroup.visible = false;
    this.axesHelper.visible = false;
    if (this.selectionBox) this.selectionBox.visible = false;

    this.scene.overrideMaterial = this._reliefNormalMat;
    this.renderer.setRenderTarget(this._reliefTarget);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.scene.overrideMaterial = null;

    this.buildPlateGroup.visible = prevGrid;
    this.axesHelper.visible = prevAxes;
    if (this.selectionBox) this.selectionBox.visible = prevBox;

    // Pass 2: Render stage helpers (grid/axes/selectionBox) to screen, then composite Radiance Scaling
    this.displayGroup.visible = false;
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.displayGroup.visible = true;

    const p = this.camera.projectionMatrix.elements;
    this._reliefCompositeMat.uniforms.uProj22.value = p[10];
    this._reliefCompositeMat.uniforms.uProj23.value = p[14];

    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.render(this._reliefQuadScene, this._reliefQuadCamera);
    this.renderer.autoClear = prevAutoClear;
  }

  _getPointerNDC(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _pickObjectId(event) {
    if (!this.rootGroup) return null;
    this._getPointerNDC(event);
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const candidates = [];
    this.rootGroup.traverse((node) => {
      if (node.isMesh && node.visible) {
        // Check ancestor visibility
        let curr = node;
        while (curr && curr !== this.displayGroup) {
          if (!curr.visible) return;
          curr = curr.parent;
        }
        candidates.push(node);
      }
    });

    const hits = this.raycaster.intersectObjects(candidates, false);
    if (hits.length === 0) return null;
    return hits[0].object.userData?.extractedId || null;
  }

  _updateHover(event) {
    const id = this._pickObjectId(event);
    if (id !== this.hoveredId) {
      this.hoveredId = id;
      this.canvas.style.cursor = id ? 'pointer' : 'grab';
      this._refreshHighlights();
    }
  }

  _handleClick(event) {
    const id = this._pickObjectId(event);
    if (this.onSelectObject) {
      this.onSelectObject(id);
    }
  }

  setModel(rootGroup, unitScale = 1, bed = null) {
    this.clearModel();

    if (bed) {
      this.updateBuildPlate(bed);
    }

    this.rootGroup = rootGroup;
    this.unitScale = unitScale;

    // 3MF is Z-up; rotate displayGroup -90deg around X so Z-up maps to Three.js Y-up
    this.displayGroup.rotation.set(-Math.PI / 2, 0, 0);
    this.displayGroup.scale.setScalar(unitScale);
    this.displayGroup.add(rootGroup);

    // Cache original materials & ensure smooth shading normals exist
    rootGroup.traverse((node) => {
      if (!node.isMesh) return;
      if (node.geometry && !node.geometry.getAttribute('normal')) {
        node.geometry.computeVertexNormals();
      }
      this.originalMaterials.set(node, node.material);
    });

    this.applyShadingMode(this.shadingMode);
    this.fitAll('iso');
  }

  clearModel() {
    this._removeSelectionBox();
    this.selectedId = null;
    this.hoveredId = null;

    if (this.rootGroup) {
      this.rootGroup.traverse((node) => {
        if (node.isMesh) {
          if (node.geometry) node.geometry.dispose();
          const origMat = this.originalMaterials.get(node);
          const mats = Array.isArray(origMat) ? origMat : [origMat];
          mats.forEach((m) => m && m.dispose && m.dispose());
          const curMats = Array.isArray(node.material) ? node.material : [node.material];
          curMats.forEach((m) => m && m.dispose && m.dispose());
        }
      });
      this.displayGroup.remove(this.rootGroup);
      this.rootGroup = null;
    }

    this.originalMaterials.clear();
  }

  setGridVisible(visible) {
    this.buildPlateGroup.visible = visible;
    this.axesHelper.visible = visible;
  }

  applyShadingMode(mode) {
    this.shadingMode = mode;
    if (!this.rootGroup) return;

    this.rootGroup.traverse((node) => {
      if (!node.isMesh) return;
      const orig = this.originalMaterials.get(node);

      if (mode === 'original' || mode === 'relief') {
        node.material = orig;
      } else if (mode === 'solid') {
        node.material = new THREE.MeshStandardMaterial({
          color: 0xbac4d4,
          roughness: 0.42,
          metalness: 0.12,
        });
      } else if (mode === 'wireframe') {
        node.material = new THREE.MeshBasicMaterial({
          color: 0x7fd4e6,
          wireframe: true,
        });
      } else if (mode === 'xray') {
        node.material = new THREE.MeshStandardMaterial({
          color: 0x6ea8d6,
          transparent: true,
          opacity: 0.38,
          depthWrite: false,
          roughness: 0.3,
        });
      }
    });

    this._refreshHighlights();
  }

  setSelectedObject(id) {
    this.selectedId = id;
    this._refreshHighlights();
  }

  _removeSelectionBox() {
    if (this.selectionBox) {
      this.scene.remove(this.selectionBox);
      this.selectionBox.geometry?.dispose();
      this.selectionBox.material?.dispose();
      this.selectionBox = null;
    }
  }

  _refreshHighlights() {
    this._removeSelectionBox();
    if (!this.rootGroup) return;

    let selectedNode = null;
    this.rootGroup.traverse((node) => {
      if (node.userData?.extractedId === this.selectedId && !selectedNode && node.parent === this.rootGroup) {
        selectedNode = node;
      }
      if (!node.isMesh) return;
      const mat = Array.isArray(node.material) ? node.material[0] : node.material;
      if (!mat || !mat.emissive) return;

      const nodeId = node.userData?.extractedId;
      if (nodeId && nodeId === this.selectedId) {
        mat.emissive.setHex(0x283568);
      } else if (nodeId && nodeId === this.hoveredId) {
        mat.emissive.setHex(0x1a3844);
      } else {
        mat.emissive.setHex(0x000000);
      }
    });

    if (selectedNode && selectedNode.visible) {
      this.displayGroup.updateMatrixWorld(true);
      this.selectionBox = new THREE.BoxHelper(selectedNode, 0xe8874a);
      this.scene.add(this.selectionBox);
    }
  }

  fitAll(preset = 'iso') {
    if (!this.rootGroup) return;
    this.displayGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.displayGroup);
    if (box.isEmpty()) return;
    this._frameBox(box, preset);
  }

  focusObject(object3D) {
    if (!object3D) return;
    this.displayGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object3D);
    if (box.isEmpty()) return;
    this._frameBox(box, 'iso');
  }

  _frameBox(box, preset = 'iso') {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const maxDim = Math.max(size.x, size.y, size.z, 10);
    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.65;

    const dir = new THREE.Vector3(1, 0.78, 1).normalize();
    if (preset === 'top') dir.set(0, 1, 0.001).normalize();
    else if (preset === 'front') dir.set(0, 0.15, 1).normalize();
    else if (preset === 'right') dir.set(1, 0.15, 0).normalize();

    this.camera.position.copy(center).addScaledVector(dir, dist);
    this.controls.target.copy(center);
    this.camera.near = Math.max(0.05, dist / 500);
    this.camera.far = Math.max(5000, dist * 20);
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }
}
