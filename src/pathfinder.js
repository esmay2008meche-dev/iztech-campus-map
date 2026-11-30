/**
 * Pathfinder Module - A* Pathfinding on OSM Highway Graph
 * Builds a navigation graph from highway data and finds shortest paths
 */

import * as THREE from 'three';

export class Pathfinder {
  constructor(highways = [], nodes = new Map()) {
    this.highways = highways;
    this.nodes = nodes;
    this.graph = new Map();
    this.edgeWeights = new Map();
    this.localNodes = new Map();
    this.mainNodes = new Set();
  }

  buildGraph(highways) {
    this.highways = highways;
    this.graph.clear();
    this.edgeWeights.clear();
    this.localNodes.clear();

    const pointToId = new Map();
    let nextNodeId = 0;

    function getOrCreateNodeId(x, z) {
      const key = `${x.toFixed(2)},${z.toFixed(2)}`;
      if (!pointToId.has(key)) {
        pointToId.set(key, `graph_${nextNodeId++}`);
      }
      return pointToId.get(key);
    }

    for (const h of highways) {
      if (!h.coords || h.coords.length < 2) continue;

      const walkableTypes = ['footway', 'path', 'pedestrian', 'cycleway', 'steps', 'service', 'residential', 'living_street', 'track', 'unclassified', 'tertiary', 'secondary', 'primary'];
      if (!walkableTypes.includes(h.type)) continue;

      let prevNodeId = null;
      for (const coord of h.coords) {
        const nodeId = getOrCreateNodeId(coord.x, coord.z);
        this.localNodes.set(nodeId, { x: coord.x, z: coord.z });

        if (prevNodeId !== null) {
          if (!this.graph.has(prevNodeId)) this.graph.set(prevNodeId, new Set());
          if (!this.graph.has(nodeId)) this.graph.set(nodeId, new Set());

          this.graph.get(prevNodeId).add(nodeId);
          this.graph.get(nodeId).add(prevNodeId);

          const dx = coord.x - this.localNodes.get(prevNodeId).x;
          const dz = coord.z - this.localNodes.get(prevNodeId).z;
          const dist = Math.sqrt(dx * dx + dz * dz);

          this.edgeWeights.set(`${prevNodeId},${nodeId}`, dist);
          this.edgeWeights.set(`${nodeId},${prevNodeId}`, dist);
        }
        prevNodeId = nodeId;
      }
    }

    this.mainNodes = this.findLargestComponent();
    console.log(`Pathfinder graph built: ${this.graph.size} nodes, ${this.edgeWeights.size / 2} edges`);
    return this;
  }

  // Some OSM paths are isolated fragments; routing only works on the connected network
  findLargestComponent() {
    const seen = new Set();
    let largest = new Set();
    for (const startId of this.graph.keys()) {
      if (seen.has(startId)) continue;
      const component = new Set([startId]);
      for (const id of component) {
        seen.add(id);
        for (const neighbor of this.graph.get(id)) component.add(neighbor);
      }
      if (component.size > largest.size) largest = component;
    }
    return largest;
  }

  findNearestNode(x, z) {
    let nearestId = null;
    let nearestDist = Infinity;

    for (const nodeId of this.mainNodes) {
      const pos = this.localNodes.get(nodeId);
      const dx = pos.x - x;
      const dz = pos.z - z;
      const dist = dx * dx + dz * dz;
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestId = nodeId;
      }
    }

    return nearestId;
  }

  findPath(startX, startZ, endX, endZ) {
    const startNode = this.findNearestNode(startX, startZ);
    const endNode = this.findNearestNode(endX, endZ);

    if (!startNode || !endNode) {
      return { error: 'No valid start/end nodes found', path: [], distance: 0 };
    }

    if (startNode === endNode) {
      const pos = this.localNodes.get(startNode);
      return { path: [{ x: pos.x, z: pos.z }], distance: 0 };
    }

    const openSet = new Set([startNode]);
    const cameFrom = new Map();
    const gScore = new Map();
    const fScore = new Map();

    gScore.set(startNode, 0);
    const heuristic = (a, b) => {
      const pa = this.localNodes.get(a);
      const pb = this.localNodes.get(b);
      if (!pa || !pb) return Infinity;
      const dx = pa.x - pb.x;
      const dz = pa.z - pb.z;
      return Math.sqrt(dx * dx + dz * dz);
    };
    fScore.set(startNode, heuristic(startNode, endNode));

    while (openSet.size > 0) {
      let current = null;
      let lowestF = Infinity;
      for (const node of openSet) {
        const f = fScore.get(node) ?? Infinity;
        if (f < lowestF) {
          lowestF = f;
          current = node;
        }
      }

      if (current === endNode) {
        const path = [];
        let curr = endNode;
        while (curr !== undefined) {
          const pos = this.localNodes.get(curr);
          if (pos) path.unshift({ x: pos.x, z: pos.z });
          curr = cameFrom.get(curr);
        }
        const distance = gScore.get(endNode) || 0;
        return { path, distance, found: true };
      }

      openSet.delete(current);

      const neighbors = this.graph.get(current);
      if (!neighbors) continue;

      for (const neighbor of neighbors) {
        const weight = this.edgeWeights.get(`${current},${neighbor}`) ?? 1;
        const tentativeG = (gScore.get(current) ?? Infinity) + weight;

        if (tentativeG < (gScore.get(neighbor) ?? Infinity)) {
          cameFrom.set(neighbor, current);
          gScore.set(neighbor, tentativeG);
          fScore.set(neighbor, tentativeG + heuristic(neighbor, endNode));
          openSet.add(neighbor);
        }
      }
    }

    return { error: 'No path found between locations', path: [], distance: 0 };
  }

  createPathMesh(path) {
    if (!path || path.length < 2) return null;

    const points = path.map(p => new THREE.Vector3(p.x, 1.6, p.z));
    const curve = new THREE.CatmullRomCurve3(points);
    const geometry = new THREE.TubeGeometry(curve, Math.max(32, path.length * 4), 1.2, 8, false);

    const material = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x3b82f6,
      emissiveIntensity: 0.3,
      roughness: 0.3,
      metalness: 0.1,
      transparent: true,
      opacity: 0.9
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData = { isPath: true };
    return mesh;
  }

  createMarkerMesh(position, color, size = 2) {
    if (!position) return null;

    const geometry = new THREE.CylinderGeometry(size * 0.3, size * 0.8, size * 2, 16);
    const material = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.5,
      roughness: 0.3,
      metalness: 0.1
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position.x, size, position.z);
    mesh.userData = { isMarker: true };
    return mesh;
  }
}