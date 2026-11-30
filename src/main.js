/**
 * Main Application Entry Point
 * Connects Overpass API, World rendering, Pathfinding, and UI
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { fetchOSMData, IZTECH_CENTER, latLonToLocal, localToLatLon, getDataBounds } from './overpass.js';
import { World } from './world.js';
import { Pathfinder } from './pathfinder.js';
import { AdminUI, applySavedData } from './ui.js';
import { StorageManager } from './storage.js';

// Three.js setup
const canvas = document.getElementById('map-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.FogExp2(0x9fd8f5, 0.00035);
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 5, 20000);
camera.position.set(0, 320, 440);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = true;
controls.screenSpacePanning = false;
controls.minDistance = 25;
controls.maxDistance = 1500;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.zoomToCursor = true;
controls.touches = {
  ONE: THREE.TOUCH.PAN,
  TWO: THREE.TOUCH.DOLLY_ROTATE
};
controls.target.set(0, 0, 0);

const world = new World(scene);
let pathfinder = null;
let pathMesh = null;
let startMarker = null;
let endMarker = null;
let testMode = false;
let startLatLon = { lat: IZTECH_CENTER.lat, lon: IZTECH_CENTER.lon };
let startLocal = latLonToLocal(startLatLon.lat, startLatLon.lon);
let endLocal = null;

// UI elements
const statusBadge = document.getElementById('status-badge');
const buildingInfo = document.getElementById('building-info');
const routeInfo = document.getElementById('route-info');
const testModeBtn = document.getElementById('test-mode-btn');
const infoName = document.getElementById('info-name');
const infoType = document.getElementById('info-type');
const infoHeight = document.getElementById('info-height');
const infoLevels = document.getElementById('info-levels');

function setStatus(text, type = 'loading') {
  statusBadge.textContent = text;
  statusBadge.className = `status-badge ${type}`;
}

function updateBuildingInfo(data) {
  if (!data) {
    infoName.textContent = '-';
    infoType.textContent = '-';
    infoHeight.textContent = '-';
    infoLevels.textContent = '-';
    return;
  }
  infoName.textContent = data.name || '-';
  infoType.textContent = data.type || '-';
  infoHeight.textContent = data.height ? `${data.height.toFixed(1)}m` : '-';
  infoLevels.textContent = data.levels || '-';
}

function updateRouteInfo(result) {
  if (!result || result.error) {
    routeInfo.classList.add('hidden');
    return;
  }
  routeInfo.classList.remove('hidden');
  const distKm = (result.distance / 1000).toFixed(2);
  const timeMin = Math.round(result.distance / 83.33);
  routeInfo.innerHTML = `
    <div class="route-metric">Distance: ${distKm} km</div>
    <div class="route-metric">Walk time: ~${timeMin} min</div>
  `;
}

function clearPath() {
  if (pathMesh) {
    scene.remove(pathMesh);
    pathMesh.geometry.dispose();
    pathMesh.material.dispose();
    pathMesh = null;
  }
  if (startMarker) {
    scene.remove(startMarker);
    startMarker.geometry.dispose();
    startMarker.material.dispose();
    startMarker = null;
  }
  if (endMarker) {
    scene.remove(endMarker);
    endMarker.geometry.dispose();
    endMarker.material.dispose();
    endMarker = null;
  }
  updateRouteInfo(null);
}

function showPath(result) {
  clearPath();
  if (!result || !result.path || result.path.length < 2) return;
  
  pathMesh = pathfinder.createPathMesh(result.path);
  if (pathMesh) scene.add(pathMesh);
  
  const startPos = result.path[0];
  const endPos = result.path[result.path.length - 1];
  
  startMarker = pathfinder.createMarkerMesh(startPos, 0x22c55e, 2);
  endMarker = pathfinder.createMarkerMesh(endPos, 0xef4444, 2);
  if (startMarker) scene.add(startMarker);
  if (endMarker) scene.add(endMarker);
  
  updateRouteInfo(result);
}

function findAndShowPath() {
  if (!pathfinder || !endLocal) return;
  const result = pathfinder.findPath(startLocal.x, startLocal.z, endLocal.x, endLocal.z);
  if (result.error) {
    console.warn('Pathfinding:', result.error);
    setStatus(`No route: ${result.error}`, 'error');
    setTimeout(() => setStatus('Ready', 'ready'), 3000);
  } else {
    setStatus('Route found', 'ready');
  }
  showPath(result);
}

// The end of a camera drag also fires a click; ignore those
let pressPos = null;
canvas.addEventListener('pointerdown', (e) => { pressPos = { x: e.clientX, y: e.clientY }; });
function isDrag(e) {
  return pressPos && Math.hypot(e.clientX - pressPos.x, e.clientY - pressPos.y) > 6;
}

function pickGround(event) {
  
  const rect = canvas.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(mouse, camera);
  
  return raycaster.intersectObject(world.groundMesh)[0]?.point || null;
}

function onCanvasClick(event) {
  if (!testMode || isDrag(event)) return;
  const point = pickGround(event);
  if (point) {
    endLocal = { x: point.x, z: point.z };
    const latLon = localToLatLon(point.x, point.z);
    console.log('Target set:', latLon.lat.toFixed(6), latLon.lon.toFixed(6));
    findAndShowPath();
  }
}

function toggleTestMode() {
  admin.close();
  testMode = !testMode;
  testModeBtn.classList.toggle('test-active', testMode);
  testModeBtn.textContent = testMode ? 'Exit Test Mode' : 'Test Mode (Click Map to Set Location)';
  setStatus(testMode ? 'Test Mode: Click on map to set destination' : 'Ready', testMode ? 'loading' : 'ready');
  if (!testMode) {
    endLocal = null;
    clearPath();
  }
}

const admin = new AdminUI({
  world,
  setStatus,
  leaveTestMode: () => { if (testMode) toggleTestMode(); },
  onBuildingChange: updateBuildingInfo
});

testModeBtn.addEventListener('click', toggleTestMode);
canvas.addEventListener('click', onCanvasClick);

// Building hover/selection
let hoveredBuildingId = null;
canvas.addEventListener('mousemove', (event) => {
  if (testMode || admin.placing || admin.selected) return;
  const rect = canvas.getBoundingClientRect();
  const data = world.raycastBuildings(camera, event.clientX, event.clientY, rect);
  if (data && data.buildingId !== hoveredBuildingId) {
    hoveredBuildingId = data.buildingId;
    world.highlightBuilding(hoveredBuildingId);
    updateBuildingInfo(data);
  } else if (!data && hoveredBuildingId !== null) {
    hoveredBuildingId = null;
    world.clearSelection();
    updateBuildingInfo(null);
  }
});

canvas.addEventListener('click', (event) => {
  if (testMode || admin.busy || isDrag(event)) return;
  if (admin.placing) {
    const point = pickGround(event);
    if (point) admin.placeAt(point.x, point.z);
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const data = world.raycastBuildings(camera, event.clientX, event.clientY, rect);
  hoveredBuildingId = null;
  if (data) admin.open(data);
  else admin.close();
  updateBuildingInfo(data);
});

// Resize handler
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Animation loop
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  if (world && typeof world.updateLabels === 'function') {
    world.updateLabels(camera, window.innerWidth, window.innerHeight);
  }
  world.updateShadows(camera, controls.target);
  renderer.render(scene, camera);
}

// Initialize
async function init() {
  try {
    setStatus('Fetching OSM data...', 'loading');
    const data = await fetchOSMData((msg) => setStatus(msg, 'loading'));
    
    const bounds = getDataBounds(data.buildings, data.highways);
    world.build(data.buildings, data.highways, bounds);
    // The map stays usable without the shared records
    const loadError = await StorageManager.load().catch((err) => err);
    applySavedData(world);
    world.clearSelection();
    
    pathfinder = new Pathfinder(data.highways, data.nodes);
    pathfinder.buildGraph(data.highways);
    
    // Open on the campus center; the OSM data extends kilometers beyond it
    controls.target.set(startLocal.x, 0, startLocal.z);
    camera.position.set(startLocal.x, 300, startLocal.z + 420);
    controls.update();
    
    if (loadError) setStatus(`İsimler ve sınıflar yüklenemedi: ${loadError.message}`, 'error');
    else setStatus('Ready', 'ready');
    console.log('IZTECH Campus Map initialized');
    console.log(`Buildings: ${data.buildings.length}, Highways: ${data.highways.length}`);
    console.log(`Graph nodes: ${pathfinder.graph.size}`);
    
  } catch (error) {
    console.error('Initialization error:', error);
    setStatus(`Error: ${error.message}`, 'error');
  }
}

init();
animate();