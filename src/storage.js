/**
 * Storage Module - Shared campus data kept on the server, with a local copy for reading
 */

const LEGACY_KEYS = {
  customBuildings: 'iztech_custom_buildings_v1',
  buildingNames: 'iztech_building_names_v1',
  classrooms: 'iztech_building_classrooms_v1'
};
const MIGRATED_KEY = 'iztech_migrated_v1';

let data = { customBuildings: [], buildingNames: {}, classrooms: {} };
let token = null;

async function request(url, body) {
  let res;
  try {
    res = await fetch(url, body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error('Sunucuya ulaşılamıyor.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.error || 'Ortak kayıt sunucusu çalışmıyor.');
  return json;
}

async function change(op) {
  data = await request('/api/campus', op);
}

export const StorageManager = {
  async load() {
    data = await request('/api/campus');
  },
  async login(password) {
    token = (await request('/api/login', { password })).token;
  },
  logout() {
    request('/api/logout', {}).catch(() => {});
    token = null;
  },
  getCustomBuildings: () => data.customBuildings,
  getBuildingNames: () => data.buildingNames,
  getClassrooms: () => data.classrooms,
  saveBuildingName: (id, name) => change({ op: 'saveName', id, name }),
  addClassroom: (id, room) => change({ op: 'addRoom', id, room }),
  removeClassroom: (id, room) => change({ op: 'removeRoom', id, room }),
  saveCustomBuilding: (building, rooms) => change({ op: 'saveBuilding', building, rooms }),
  removeCustomBuilding: (id) => change({ op: 'deleteBuilding', id }),

  // Records made before shared storage existed, still in this browser
  getLegacyData() {
    try {
      if (localStorage.getItem(MIGRATED_KEY)) return null;
      const read = (key, empty) => JSON.parse(localStorage.getItem(LEGACY_KEYS[key])) || empty;
      const legacy = {
        customBuildings: read('customBuildings', []),
        buildingNames: read('buildingNames', {}),
        classrooms: read('classrooms', {})
      };
      const empty = !legacy.customBuildings.length && !Object.keys(legacy.buildingNames).length && !Object.keys(legacy.classrooms).length;
      return empty ? null : legacy;
    } catch {
      return null;
    }
  },
  // Never overwrites what is already shared; the browser copy is kept as a backup
  async importLegacy(legacy) {
    for (const b of legacy.customBuildings) {
      if (!data.customBuildings.some((item) => item.id === b.id)) await this.saveCustomBuilding(b);
    }
    for (const [id, name] of Object.entries(legacy.buildingNames)) {
      if (!data.buildingNames[id]) await this.saveBuildingName(id, name);
    }
    for (const [id, rooms] of Object.entries(legacy.classrooms)) {
      for (const room of rooms) await this.addClassroom(id, room);
    }
    localStorage.setItem(MIGRATED_KEY, 'true');
  }
};
