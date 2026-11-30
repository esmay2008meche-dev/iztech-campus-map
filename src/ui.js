/**
 * Admin UI - login, building names, classrooms and custom buildings.
 * The password and every change are checked by the server (server/api.mjs).
 */
import { StorageManager } from './storage.js';

const SIZE_FIELDS = ['width', 'depth', 'height', 'rotation'];
const $ = (id) => document.getElementById(id);

// Corner points of a rotated rectangle centered on (x, z)
function boxCoords({ x, z, width, depth, rotation }) {
  const a = (rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const px = (i * width) / 2, pz = (j * depth) / 2;
    return { x: x + px * c - pz * s, z: z + px * s + pz * c };
  });
}

function addCustom(world, b) {
  world.addBuilding({ ...b, coords: boxCoords(b), levels: Math.max(1, Math.round(b.height / 3.5)) });
}

// Draws saved custom buildings and applies saved names
export function applySavedData(world) {
  for (const b of StorageManager.getCustomBuildings()) {
    world.removeBuilding(b.id);
    addCustom(world, b);
  }
  for (const [id, name] of Object.entries(StorageManager.getBuildingNames())) world.renameBuilding(id, name);
}

export class AdminUI {
  constructor({ world, setStatus, leaveTestMode, onBuildingChange }) {
    Object.assign(this, { world, setStatus, leaveTestMode, onBuildingChange });
    this.isAdmin = false;
    this.busy = false;
    this.placing = false;
    this.selected = null;
    this.draft = null;
    this.draftRooms = [];

    $('admin-btn').addEventListener('click', () => (this.isAdmin ? this.setAdmin(false) : this.openLogin()));
    $('login-form').addEventListener('submit', (e) => { e.preventDefault(); this.login(); });
    $('login-cancel').addEventListener('click', () => $('login-dialog').close());
    $('add-building-btn').addEventListener('click', () => (this.placing ? this.close() : this.startPlacement()));
    $('editor-close').addEventListener('click', () => this.close());
    $('editor').addEventListener('submit', (e) => { e.preventDefault(); this.save(); });
    $('room-add').addEventListener('click', () => this.addRoom());
    $('room-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.addRoom(); }
    });
    $('editor-delete').addEventListener('click', () => this.deleteBuilding());
    for (const key of SIZE_FIELDS) $(`edit-${key}`).addEventListener('input', () => this.updateDraft());
  }

  openLogin() {
    $('login-password').value = '';
    $('login-error').textContent = '';
    $('login-dialog').showModal();
  }

  async login() {
    if (this.busy) return;
    this.busy = true;
    try {
      await StorageManager.login($('login-password').value.trim());
      await StorageManager.load();
    } catch (err) {
      $('login-error').textContent = err.message;
      $('login-password').select();
      return;
    } finally {
      this.busy = false;
    }
    $('login-password').value = '';
    $('login-dialog').close();
    applySavedData(this.world);
    this.setAdmin(true);
    await this.offerImport();
  }

  async offerImport() {
    const legacy = StorageManager.getLegacyData();
    if (!legacy || !confirm('Bu tarayıcıda daha önce eklediğin kayıtlar var. Ortak kayda aktarılsın mı?')) return;
    if (!(await this.tryStore(() => StorageManager.importLegacy(legacy)))) return;
    applySavedData(this.world);
    this.world.clearSelection();
    this.setStatus('Eski kayıtlar aktarıldı', 'ready');
  }

  setAdmin(on) {
    this.leaveTestMode();
    this.close();
    if (!on) StorageManager.logout();
    this.isAdmin = on;
    $('admin-btn').textContent = on ? 'Yönetici Modundan Çık' : 'Yönetici Modu';
    $('admin-btn').classList.toggle('test-active', on);
    $('add-building-btn').classList.toggle('hidden', !on);
    this.setStatus(on ? 'Yönetici modu: bir binaya tıkla' : 'Ready', 'ready');
  }

  // Everyone can see the card and its classrooms; only admins can edit
  open(data) {
    this.close();
    this.selected = data;
    const custom = StorageManager.getCustomBuildings().find((b) => b.id === data.buildingId);
    if (this.isAdmin && custom) this.draft = { ...custom };
    $('editor-title').textContent = this.isAdmin ? 'Binayı Düzenle' : data.name;
    $('edit-name').value = data.name || '';
    this.showEditor(!!custom);
    this.world.highlightBuilding(data.buildingId);
  }

  startPlacement() {
    this.leaveTestMode();
    this.close();
    this.placing = true;
    $('add-building-btn').classList.add('test-active');
    this.setStatus('Binanın yerini seçmek için haritaya tıkla', 'loading');
  }

  placeAt(x, z) {
    if (this.draft) {
      this.draft.x = x;
      this.draft.z = z;
      this.updateDraft();
      return;
    }
    this.draft = { id: `custom_${Date.now()}`, name: '', type: 'custom', x, z, width: 30, depth: 20, height: 12, rotation: 0 };
    this.draftRooms = [];
    $('editor-title').textContent = 'Yeni Bina';
    $('edit-name').value = '';
    this.showEditor(true);
    this.updateDraft();
    $('edit-name').focus();
    this.setStatus('Taşımak için başka yere tıkla, sonra kaydet', 'loading');
  }

  showEditor(isCustom) {
    for (const key of SIZE_FIELDS) $(`edit-${key}`).value = this.draft ? this.draft[key] : '';
    for (const id of ['editor-admin', 'room-row', 'editor-actions']) $(id).classList.toggle('hidden', !this.isAdmin);
    $('editor-size').classList.toggle('hidden', !this.draft);
    $('editor-delete').classList.toggle('hidden', this.placing || !isCustom);
    $('room-input').value = '';
    $('editor').classList.remove('hidden');
    this.renderRooms();
  }

  updateDraft() {
    if (!this.draft) return;
    for (const key of SIZE_FIELDS) {
      const value = parseFloat($(`edit-${key}`).value);
      if (!Number.isFinite(value)) continue;
      this.draft[key] = key === 'rotation' ? value : Math.min(500, Math.max(1, value));
    }
    this.renderCustom(this.draft);
  }

  renderCustom(b) {
    this.world.removeBuilding(b.id);
    addCustom(this.world, b);
    this.world.highlightBuilding(b.id);
  }

  getRooms() {
    return this.placing ? this.draftRooms : StorageManager.getClassrooms()[this.selected?.buildingId] || [];
  }

  renderRooms() {
    const rooms = this.getRooms();
    const items = rooms.map((room, index) => {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = room;
      li.append(label);
      if (this.isAdmin) {
        const del = document.createElement('button');
        del.type = 'button';
        del.textContent = '×';
        del.setAttribute('aria-label', `${room} sınıfını sil`);
        del.addEventListener('click', async () => {
          if (this.placing) this.draftRooms.splice(index, 1);
          else await this.tryStore(() => StorageManager.removeClassroom(this.selected.buildingId, room));
          this.renderRooms();
        });
        li.append(del);
      }
      return li;
    });
    if (items.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'Henüz sınıf eklenmedi.';
      items.push(li);
    }
    $('room-list').replaceChildren(...items);
  }

  async addRoom() {
    const room = $('room-input').value.trim();
    if (!room) return true;
    if (this.getRooms().includes(room)) {
      this.setStatus('Bu sınıf zaten ekli', 'error');
      return false;
    }
    if (this.placing) this.draftRooms.push(room);
    else if (!(await this.tryStore(() => StorageManager.addClassroom(this.selected.buildingId, room)))) return false;
    $('room-input').value = '';
    this.renderRooms();
    $('room-input').focus();
    return true;
  }

  async save() {
    if (!this.isAdmin) return;
    const name = $('edit-name').value.trim();
    if (!name) {
      this.setStatus('Bina ismi boş olamaz', 'error');
      $('edit-name').focus();
      return;
    }
    // A classroom typed but not yet added should not be lost
    if (!(await this.addRoom())) return;
    const id = this.draft ? this.draft.id : this.selected.buildingId;
    const stored = await this.tryStore(() => {
      if (this.draft) {
        this.updateDraft();
        this.draft.name = name;
        return StorageManager.saveCustomBuilding(this.draft, this.placing ? this.draftRooms : undefined);
      }
      return StorageManager.saveBuildingName(id, name);
    });
    if (!stored) return;
    if (this.draft) this.renderCustom(this.draft);
    else this.world.renameBuilding(id, name);
    const data = this.world.getBuildingData(id);
    this.draft = null;
    this.open(data);
    this.onBuildingChange(data);
    this.setStatus('Kaydedildi', 'ready');
  }

  async deleteBuilding() {
    const { buildingId: id, name } = this.selected || {};
    if (!id || !confirm(`"${name}" binası ve sınıfları silinsin mi?`)) return;
    if (!(await this.tryStore(() => StorageManager.removeCustomBuilding(id)))) return;
    this.draft = null;
    this.world.removeBuilding(id);
    this.close();
    this.onBuildingChange(null);
    this.setStatus('Bina silindi', 'ready');
  }

  // Locks the interface while saving so the edited building cannot change underneath
  async tryStore(action) {
    if (this.busy) return false;
    this.busy = true;
    $('ui-overlay').inert = true;
    try {
      await action();
      return true;
    } catch (err) {
      console.error('Storage error:', err);
      this.setStatus(`Kaydedilemedi: ${err.message}`, 'error');
      return false;
    } finally {
      this.busy = false;
      $('ui-overlay').inert = false;
    }
  }

  // Closes the card and drops unsaved changes
  close() {
    if (this.draft) {
      const saved = StorageManager.getCustomBuildings().find((b) => b.id === this.draft.id);
      if (saved) this.renderCustom(saved);
      else this.world.removeBuilding(this.draft.id);
    }
    if (this.placing) this.setStatus('Ready', 'ready');
    this.draft = null;
    this.placing = false;
    this.selected = null;
    this.world.clearSelection();
    $('add-building-btn').classList.remove('test-active');
    $('editor').classList.add('hidden');
  }
}
