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
    this.gridHelper = new THREE.GridHelper(220, 22, 0x627c9c, 0x3b4d63);
    this.gridHelper.position.y = 0;
    this.scene.add(this.gridHelper);

    this.axesHelper = new THREE.AxesHelper(35);
    this.axesHelper.position.set(0, 0.05, 0);
    this.scene.add(this.axesHelper);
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
  }

  _animate() {
    this._rafId = requestAnimationFrame(() => this._animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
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

  setModel(rootGroup, unitScale = 1) {
    this.clearModel();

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
    this.gridHelper.visible = visible;
    this.axesHelper.visible = visible;
  }

  applyShadingMode(mode) {
    this.shadingMode = mode;
    if (!this.rootGroup) return;

    this.rootGroup.traverse((node) => {
      if (!node.isMesh) return;
      const orig = this.originalMaterials.get(node);

      if (mode === 'original') {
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
