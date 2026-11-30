/**
 * World Module - Brightened & High Contrast
 */
import * as THREE from 'three';
import { createBuildingGeometry, createOutlineGeometry, getBuildingMaterial } from './building.js';

export class World {
  constructor(scene) {
    this.scene = scene;
    this.buildingMeshes = new Map();
    this.highwayMeshes = [];
    this.groundMesh = null;
    this.footprints = new Map();
    this.selectedBuildingId = null;
    this.selectionOutline = null;
    this.shadowsDirty = true;
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    this.setupFallbackEnvironment();
  }

  setupFallbackEnvironment() {
    const circleGeo = new THREE.CircleGeometry(1650, 64);
    const circleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8, metalness: 0.2, side: THREE.DoubleSide });
    this.groundMesh = new THREE.Mesh(circleGeo, circleMat);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.set(0, -0.1, 0);
    this.scene.add(this.groundMesh);
    const grid = new THREE.GridHelper(2000, 40, 0x60a5fa, 0x475569);
    this.scene.add(grid);
  }

  build(buildings, highways, bounds) {
    if (this.groundMesh) this.scene.remove(this.groundMesh);
    this.createGround(bounds);
    this.createBuildings(buildings);
    this.createHighways(highways);
    this.setupLighting();
  }

  createGround(bounds) {
    if (this.groundMesh) {
      this.scene.remove(this.groundMesh);
    }
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerZ = (bounds.minZ + bounds.maxZ) / 2;
    const radius = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2;
    const circleGeo = new THREE.CircleGeometry(radius, 128);
    // polygonOffset keeps the thin road layer from flickering against the ground
    const circleMat = new THREE.MeshLambertMaterial({ color: 0x4d7c3f, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 });
    this.groundMesh = new THREE.Mesh(circleGeo, circleMat);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.set(centerX, -0.1, centerZ);
    this.groundMesh.receiveShadow = true;
    this.scene.add(this.groundMesh);
    const grid = new THREE.GridHelper(3300, 66, 0x4d7c3f, 0x3b6330);
    grid.position.y = 0.05;
    this.scene.add(grid);
  }

  createBuildings(buildings) {
    let count = 0;
    for (const b of buildings) if (this.addBuilding(b)) count++;
    console.log("Rendered buildings:", count);
  }

  addBuilding(b) {
    if (!b.coords || b.coords.length < 3) return false;
    const geometry = createBuildingGeometry(b);
    if (!geometry) return false;
    const mesh = new THREE.Mesh(geometry, getBuildingMaterial());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { buildingId: b.id, name: b.name, type: b.type, height: b.height, levels: b.levels };
    this.buildingMeshes.set(b.id, mesh);
    this.footprints.set(b.id, { coords: b.coords, holes: b.holes, height: b.height });
    this.scene.add(mesh);
    this.shadowsDirty = true;
    return true;
  }

  removeBuilding(id) {
    const mesh = this.buildingMeshes.get(id);
    if (!mesh) return;
    if (this.selectedBuildingId === id) this.clearSelection();
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    this.buildingMeshes.delete(id);
    this.footprints.delete(id);
    this.shadowsDirty = true;
  }

  renameBuilding(id, name) {
    const mesh = this.buildingMeshes.get(id);
    if (mesh) mesh.userData.name = name;
  }

  getBuildingData(id) {
    return this.buildingMeshes.get(id)?.userData || null;
  }

  // Flat strip of the given width following the road's center line
  createRoadGeometry(coords, width, y) {
    const pts = coords.filter((c, i) => i === 0 || c.x !== coords[i - 1].x || c.z !== coords[i - 1].z);
    if (pts.length < 2) return null;
    const half = width / 2;
    const normals = pts.slice(1).map((p, i) => {
      const dx = p.x - pts[i].x, dz = p.z - pts[i].z, len = Math.hypot(dx, dz);
      return { x: -dz / len, z: dx / len };
    });
    const positions = [], indices = [];
    pts.forEach((p, i) => {
      const a = normals[Math.max(0, i - 1)], b = normals[Math.min(normals.length - 1, i)];
      let x = a.x + b.x, z = a.z + b.z;
      const len = Math.hypot(x, z);
      if (len < 1e-6) { x = b.x; z = b.z; } else { x /= len; z /= len; }
      // Miter join, capped so sharp corners do not spike
      const w = half / Math.max(0.5, x * b.x + z * b.z);
      positions.push(p.x - x * w, y, p.z - z * w, p.x + x * w, y, p.z + z * w);
      if (i > 0) { const k = i * 2; indices.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  createHighways(highways) {
    for (const h of highways) {
      if (!h.coords || h.coords.length < 2) continue;
      const ht = h.type || '';
      let color = 0x334155; // Dark asphalt for roads
      let width = h.width || 5;
      if (['footway', 'path', 'pedestrian', 'cycleway', 'steps'].includes(ht)) {
        color = 0xe2e8f0; // Light stone for footpaths
        width = Math.min(width, 2.5);
      } else {
        color = 0x334155; // Dark asphalt
        width = Math.max(width, 4);
      }
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.1 });
      const geom = this.createRoadGeometry(h.coords, width, color === 0xe2e8f0 ? 0.9 : 0.3);
      if (!geom) continue;
      const mesh = new THREE.Mesh(geom, mat);
      mesh.receiveShadow = true;
      this.highwayMeshes.push(mesh);
      this.scene.add(mesh);
    }
  }

  setupLighting() {
    this.scene.add(new THREE.HemisphereLight(0xfff6e8, 0x8f8672, 1.05));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.25;
    // Redrawn only when the view or a building changes, see updateShadows
    sun.shadow.autoUpdate = false;
    this.scene.add(sun, sun.target);
    this.sun = sun;
  }

  // Keeps the shadow area around what the camera is looking at
  updateShadows(camera, target) {
    if (!this.sun) return;
    const range = Math.min(700, Math.max(120, camera.position.distanceTo(target) * 0.9));
    const moved = Math.hypot(target.x - this.sun.target.position.x, target.z - this.sun.target.position.z);
    const zoomed = Math.abs(range / this.sun.shadow.camera.right - 1);
    if (!this.shadowsDirty && moved < range * 0.1 && zoomed < 0.15) return;
    this.sun.target.position.set(target.x, 0, target.z);
    this.sun.position.set(target.x - 420, 700, target.z + 520);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -range;
    cam.right = cam.top = range;
    cam.near = 10;
    cam.far = 2400;
    cam.updateProjectionMatrix();
    this.sun.shadow.needsUpdate = true;
    this.shadowsDirty = false;
  }

  raycastBuildings(camera, clientX, clientY, rect) {
    this.mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, camera);
    const intersects = this.raycaster.intersectObjects(Array.from(this.buildingMeshes.values()), false);
    return intersects.length > 0 ? intersects[0].object.userData : null;
  }

  highlightBuilding(id) {
    this.clearSelection();
    const footprint = this.footprints.get(id);
    if (!footprint) return;
    this.selectedBuildingId = id;
    this.selectionOutline = new THREE.LineSegments(
      createOutlineGeometry(footprint),
      new THREE.LineBasicMaterial({ color: 0x22c55e, depthTest: false, fog: false })
    );
    this.selectionOutline.renderOrder = 10;
    this.scene.add(this.selectionOutline);
  }

  clearSelection() {
    this.selectedBuildingId = null;
    if (!this.selectionOutline) return;
    this.scene.remove(this.selectionOutline);
    this.selectionOutline.geometry.dispose();
    this.selectionOutline.material.dispose();
    this.selectionOutline = null;
  }
}
