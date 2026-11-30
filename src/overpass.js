/**
  * Overpass Module - Loads IZTECH OpenStreetMap data instantly from local public/iztech-real.json
  */

export const IZTECH_CENTER = { lat: 38.3185, lon: 26.6390 };
export const FETCH_RADIUS = 2000;

// Exact projection: x = (lon - CENTER_LON) * cos(LAT) * 111320, z = -(lat - CENTER_LAT) * 110540
export function latLonToLocal(lat, lon) {
  const x = (lon - IZTECH_CENTER.lon) * Math.cos(IZTECH_CENTER.lat * Math.PI / 180) * 111320;
  const z = -(lat - IZTECH_CENTER.lat) * 110540;
  return { x, z };
}

export function localToLatLon(x, z) {
  const lat = IZTECH_CENTER.lat - (z / 110540);
  const lon = IZTECH_CENTER.lon + (x / (Math.cos(IZTECH_CENTER.lat * Math.PI / 180) * 111320));
  return { lat, lon };
}

export function getDataBounds(buildings, highways) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let hasData = false;

  // Check buildings
  for (const b of buildings) {
    if (b.coords) {
      for (const c of b.coords) {
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minZ = Math.min(minZ, c.z);
        maxZ = Math.max(maxZ, c.z);
        hasData = true;
      }
    }
  }

  // Check highways
  for (const h of highways) {
    if (h.coords) {
      for (const c of h.coords) {
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minZ = Math.min(minZ, c.z);
        maxZ = Math.max(maxZ, c.z);
        hasData = true;
      }
    }
  }

  if (!hasData) {
    return { minX: -FETCH_RADIUS, maxX: FETCH_RADIUS, minZ: -FETCH_RADIUS, maxZ: FETCH_RADIUS };
  }

  // Add some padding
  const pad = 100;
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

function isInside(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

export async function fetchOSMData(onProgress) {
  try {
    if (onProgress) onProgress('Loading OSM data...');
    const res = await fetch('/iztech-real.json');
    if (!res.ok) throw new Error(`Failed to load iztech-real.json: ${res.status}`);
    const data = await res.json();
    
    if (onProgress) onProgress('Processing buildings...');
    const buildings = [];
    const highways = [];
    const nodes = new Map();
    const ways = new Map();

    if (data.elements) {
      for (const el of data.elements) {
        if (el.type === 'node') {
          nodes.set(el.id, { lat: el.lat, lon: el.lon, ...latLonToLocal(el.lat, el.lon) });
        } else if (el.type === 'way') {
          let coords = [];
          if (el.geometry) {
            coords = el.geometry.map(pt => latLonToLocal(pt.lat, pt.lon));
          } else if (el.nodes) {
            coords = el.nodes.map(nId => nodes.get(nId)).filter(Boolean);
          }
          ways.set(el.id, { ...el, coords });
        }
      }

      for (const el of data.elements) {
        if (el.type === 'way') {
          const wayObj = ways.get(el.id);
          if (!wayObj || wayObj.coords.length === 0) continue;
          const tags = el.tags || {};
          
          if (tags.building) {
            let height = 12;
            if (tags['building:levels']) {
              height = parseFloat(tags['building:levels']) * 3.5;
            } else if (tags.height) {
              height = parseFloat(tags.height) || 12;
            }

            let name = tags.name || tags['addr:housename'] || tags['name:tr'] || '';
            if (!name && tags.building !== 'yes' && tags.building !== 'residential') {
              name = tags.building.charAt(0).toUpperCase() + tags.building.slice(1);
            }

            buildings.push({
              id: `way_${el.id}`,
              name: name || `Building ${el.id}`,
              type: tags.building,
              height: Math.max(4, height),
              levels: tags['building:levels'] || Math.max(1, Math.round(height / 3.5)),
              coords: wayObj.coords
            });
          } else if (tags.highway) {
            let width = 5;
            const ht = tags.highway;
            if (['trunk', 'primary', 'secondary', 'tertiary'].includes(ht)) width = 8;
            else if (['residential', 'service', 'unclassified'].includes(ht)) width = 6;
            else if (['footway', 'path', 'pedestrian', 'cycleway', 'steps'].includes(ht)) width = 2.5;

            highways.push({
              id: `way_${el.id}`,
              type: ht,
              name: tags.name || '',
              width,
              coords: wayObj.coords
            });
          }
        } else if (el.type === 'relation') {
          const tags = el.tags || {};
          if (tags.building && el.members) {
            let height = 12;
            if (tags['building:levels']) {
              height = parseFloat(tags['building:levels']) * 3.5;
            } else if (tags.height) {
              height = parseFloat(tags.height) || 12;
            }

            let name = tags.name || tags['addr:housename'] || tags['name:tr'] || '';
            if (!name && tags.building !== 'yes' && tags.building !== 'residential') {
              name = tags.building.charAt(0).toUpperCase() + tags.building.slice(1);
            }

            // Multipolygon members carry their own geometry; they are not separate ways in the file
            const rings = (role) => el.members
              .filter(m => m.type === 'way' && m.role === role)
              .map(m => ({
                ref: m.ref,
                coords: m.geometry ? m.geometry.map(pt => latLonToLocal(pt.lat, pt.lon)) : ways.get(m.ref)?.coords || []
              }))
              .filter(r => r.coords.length >= 3);
            const inners = rings('inner');
            for (const outer of rings('outer')) {
              buildings.push({
                id: `rel_${el.id}_way_${outer.ref}`,
                name: name || `Building ${el.id}`,
                type: tags.building,
                height: Math.max(4, height),
                levels: tags['building:levels'] || Math.max(1, Math.round(height / 3.5)),
                coords: outer.coords,
                holes: inners.filter(r => isInside(r.coords[0], outer.coords)).map(r => r.coords)
              });
            }
          }
        }
      }
    }

    if (onProgress) onProgress('Done');
    console.log(`Loaded ${buildings.length} buildings (including multipolygons) and ${highways.length} highways instantly.`);
    return { buildings, highways, nodes };
  } catch (err) {
    console.error('Error loading iztech-real.json:', err);
    return { buildings: [], highways: [], nodes: new Map() };
  }
}


