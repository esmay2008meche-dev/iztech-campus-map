import fs from 'fs';

const url = 'https://overpass-api.de/api/interpreter';
const query = '[out:json][timeout:45];(way["building"](around:2000,38.3185,26.6390);relation["building"](around:2000,38.3185,26.6390);way["highway"](around:2000,38.3185,26.6390););out geom;';

async function downloadOSM() {
  console.log('Downloading real IZTECH OpenStreetMap data (including relations)...');
  try {
    const res = await fetch(url, {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
      headers: { 
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'IZTECHCampusMap/1.0 (contact@iztech.edu.tr)'
      }
    });
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const json = await res.json();
    if (!json.elements || json.elements.length === 0) {
      throw new Error('Received empty elements from Overpass API');
    }
    fs.writeFileSync('public/iztech-real.json', JSON.stringify(json, null, 2));
    console.log(`Successfully saved public/iztech-real.json with ${json.elements.length} elements.`);
  } catch (err) {
    console.warn('Primary Overpass API failed:', err.message, 'Trying kumi.systems...');
    const backupUrl = 'https://overpass.kumi.systems/api/interpreter';
    const res2 = await fetch(backupUrl, {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
      headers: { 
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'IZTECHCampusMap/1.0 (contact@iztech.edu.tr)'
      }
    });
    if (!res2.ok) throw new Error(`Backup HTTP error ${res2.status}`);
    const json2 = await res2.json();
    fs.writeFileSync('public/iztech-real.json', JSON.stringify(json2, null, 2));
    console.log(`Successfully saved public/iztech-real.json from backup with ${json2.elements.length} elements.`);
  }
}

downloadOSM();


