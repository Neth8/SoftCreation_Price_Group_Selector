/* SPGS Live Order Tracking & Free OpenStreetMap Route Map Modal */
(function () {
  const SUPABASE_FN_URL = 'https://qyxgamverzdmhtvezbft.supabase.co/functions/v1/spgs-mobile';
  const DEFAULT_ANON_KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF5eGdhbXZlcnpkbWh0dmV6YmZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc4NjUwMDgsImV4cCI6MjA4MzQ0MTAwOH0.HQhMiD8DwMHMoHj0JtVIXCXhJArfiNnwMfz3a8Z5jyk';

  const SRI_LANKA_PLACES = {
    'kurunegala': { lat: 7.4863, lng: 80.3623, label: 'Kurunegala' },
    'kuliyapitiya': { lat: 7.4688, lng: 80.0401, label: 'Kuliyapitiya' },
    'narammala': { lat: 7.4328, lng: 80.2144, label: 'Narammala' },
    'wariyapola': { lat: 7.6286, lng: 80.2442, label: 'Wariyapola' },
    'pannala': { lat: 7.3264, lng: 80.0172, label: 'Pannala' },
    'mawathagama': { lat: 7.4317, lng: 80.4439, label: 'Mawathagama' },
    'alawwa': { lat: 7.2942, lng: 80.2372, label: 'Alawwa' },
    'polgahawela': { lat: 7.3350, lng: 80.3008, label: 'Polgahawela' },
    'colombo': { lat: 6.9271, lng: 79.8612, label: 'Colombo' },
    'peliyagoda': { lat: 6.9604, lng: 79.8837, label: 'Peliyagoda Hub' },
    'kelaniya': { lat: 6.9553, lng: 79.9220, label: 'Kelaniya' },
    'wattala': { lat: 6.9892, lng: 79.8917, label: 'Wattala' },
    'kadawatha': { lat: 7.0014, lng: 79.9522, label: 'Kadawatha' },
    'kiribathgoda': { lat: 6.9794, lng: 79.9289, label: 'Kiribathgoda' },
    'ragama': { lat: 7.0289, lng: 79.9219, label: 'Ragama' },
    'gampaha': { lat: 7.0873, lng: 80.0144, label: 'Gampaha' },
    'negombo': { lat: 7.2008, lng: 79.8737, label: 'Negombo' },
    'katunayake': { lat: 7.1699, lng: 79.8883, label: 'Katunayake' },
    'ja-ela': { lat: 7.0744, lng: 79.8919, label: 'Ja-Ela' },
    'ja ela': { lat: 7.0744, lng: 79.8919, label: 'Ja-Ela' },
    'minuwangoda': { lat: 7.1667, lng: 79.9500, label: 'Minuwangoda' },
    'veyangoda': { lat: 7.1525, lng: 80.0567, label: 'Veyangoda' },
    'mirigama': { lat: 7.2450, lng: 80.1286, label: 'Mirigama' },
    'nittambuwa': { lat: 7.1436, lng: 80.0956, label: 'Nittambuwa' },
    'malabe': { lat: 6.9040, lng: 79.9547, label: 'Malabe' },
    'kaduwela': { lat: 6.9356, lng: 79.9844, label: 'Kaduwela' },
    'biyagama': { lat: 6.9475, lng: 79.9889, label: 'Biyagama' },
    'nugegoda': { lat: 6.8649, lng: 79.8997, label: 'Nugegoda' },
    'maharagama': { lat: 6.8480, lng: 79.9265, label: 'Maharagama' },
    'kottawa': { lat: 6.8408, lng: 79.9656, label: 'Kottawa' },
    'homagama': { lat: 6.8442, lng: 80.0025, label: 'Homagama' },
    'piliyandala': { lat: 6.8018, lng: 79.9227, label: 'Piliyandala' },
    'dehiwala': { lat: 6.8511, lng: 79.8653, label: 'Dehiwala' },
    'mount lavinia': { lat: 6.8300, lng: 79.8669, label: 'Mount Lavinia' },
    'moratuwa': { lat: 6.7730, lng: 79.8816, label: 'Moratuwa' },
    'panadura': { lat: 6.7133, lng: 79.9044, label: 'Panadura' },
    'kalutara': { lat: 6.5854, lng: 79.9607, label: 'Kalutara' },
    'horana': { lat: 6.7158, lng: 80.0625, label: 'Horana' },
    'matugama': { lat: 6.5228, lng: 80.1142, label: 'Matugama' },
    'avissawella': { lat: 6.9544, lng: 80.2044, label: 'Avissawella' },
    'wellawatta': { lat: 6.8744, lng: 79.8606, label: 'Wellawatta' },
    'bambalapitiya': { lat: 6.8939, lng: 79.8556, label: 'Bambalapitiya' },
    'kollupitiya': { lat: 6.9117, lng: 79.8511, label: 'Kollupitiya' },
    'maradana': { lat: 6.9289, lng: 79.8656, label: 'Maradana' },
    'pettah': { lat: 6.9353, lng: 79.8500, label: 'Pettah' },
    'fort': { lat: 6.9344, lng: 79.8428, label: 'Colombo Fort' },
    'rajagiriya': { lat: 6.9094, lng: 79.8944, label: 'Rajagiriya' },
    'battaramulla': { lat: 6.9000, lng: 79.9181, label: 'Battaramulla' },
    'borella': { lat: 6.9147, lng: 79.8778, label: 'Borella' },
    'dematagoda': { lat: 6.9367, lng: 79.8789, label: 'Dematagoda' },
    'nawala': { lat: 6.8906, lng: 79.8886, label: 'Nawala' },
    'rathmalana': { lat: 6.8206, lng: 79.8744, label: 'Ratmalana' },
    'ratmalana': { lat: 6.8206, lng: 79.8744, label: 'Ratmalana' },
    'kandy': { lat: 7.2906, lng: 80.6337, label: 'Kandy' },
    'peradeniya': { lat: 7.2667, lng: 80.6000, label: 'Peradeniya' },
    'gampola': { lat: 7.1642, lng: 80.5697, label: 'Gampola' },
    'nawalapitiya': { lat: 7.0542, lng: 80.5333, label: 'Nawalapitiya' },
    'katugastota': { lat: 7.3333, lng: 80.6167, label: 'Katugastota' },
    'matale': { lat: 7.4675, lng: 80.6234, label: 'Matale' },
    'dambulla': { lat: 7.8675, lng: 80.6517, label: 'Dambulla' },
    'nuwara eliya': { lat: 6.9497, lng: 80.7891, label: 'Nuwara Eliya' },
    'hatton': { lat: 6.8917, lng: 80.5958, label: 'Hatton' },
    'galle': { lat: 6.0535, lng: 80.2210, label: 'Galle' },
    'ambalangoda': { lat: 6.2355, lng: 80.0538, label: 'Ambalangoda' },
    'elpitiya': { lat: 6.2906, lng: 80.1617, label: 'Elpitiya' },
    'matara': { lat: 5.9549, lng: 80.5550, label: 'Matara' },
    'weligama': { lat: 5.9739, lng: 80.4294, label: 'Weligama' },
    'tangalle': { lat: 6.0242, lng: 80.7942, label: 'Tangalle' },
    'hambantota': { lat: 6.1246, lng: 81.1185, label: 'Hambantota' },
    'tissamaharama': { lat: 6.2833, lng: 81.2833, label: 'Tissamaharama' },
    'ratnapura': { lat: 6.6828, lng: 80.3992, label: 'Ratnapura' },
    'balangoda': { lat: 6.6500, lng: 80.7000, label: 'Balangoda' },
    'embilipitiya': { lat: 6.3422, lng: 80.8511, label: 'Embilipitiya' },
    'kegalle': { lat: 7.2513, lng: 80.3464, label: 'Kegalle' },
    'mawanella': { lat: 7.2525, lng: 80.4458, label: 'Mawanella' },
    'warakapola': { lat: 7.2267, lng: 80.1972, label: 'Warakapola' },
    'badulla': { lat: 6.9934, lng: 81.0550, label: 'Badulla' },
    'bandarawela': { lat: 6.8300, lng: 80.9850, label: 'Bandarawela' },
    'welimada': { lat: 6.9008, lng: 80.9167, label: 'Welimada' },
    'mahiyanganaya': { lat: 7.3333, lng: 81.0000, label: 'Mahiyanganaya' },
    'monaragala': { lat: 6.8728, lng: 81.3507, label: 'Monaragala' },
    'wellawaya': { lat: 6.7367, lng: 81.1028, label: 'Wellawaya' },
    'puttalam': { lat: 8.0408, lng: 79.8394, label: 'Puttalam' },
    'chilaw': { lat: 7.5758, lng: 79.7953, label: 'Chilaw' },
    'wennappuwa': { lat: 7.3425, lng: 79.8414, label: 'Wennappuwa' },
    'marawila': { lat: 7.4200, lng: 79.8256, label: 'Marawila' },
    'anuradhapura': { lat: 8.3114, lng: 80.4037, label: 'Anuradhapura' },
    'kekirawa': { lat: 8.0394, lng: 80.5975, label: 'Kekirawa' },
    'polonnaruwa': { lat: 7.9403, lng: 81.0188, label: 'Polonnaruwa' },
    'kaduruwela': { lat: 7.9347, lng: 81.0044, label: 'Kaduruwela' },
    'trincomalee': { lat: 8.5874, lng: 81.2152, label: 'Trincomalee' },
    'batticaloa': { lat: 7.7310, lng: 81.6747, label: 'Batticaloa' },
    'ampara': { lat: 7.2975, lng: 81.6820, label: 'Ampara' },
    'kalmunai': { lat: 7.4167, lng: 81.8167, label: 'Kalmunai' },
    'akkaraipattu': { lat: 7.2167, lng: 81.8500, label: 'Akkaraipattu' },
    'vavuniya': { lat: 8.7542, lng: 80.4982, label: 'Vavuniya' },
    'mannar': { lat: 8.9810, lng: 79.9044, label: 'Mannar' },
    'kilinochchi': { lat: 9.3803, lng: 80.3770, label: 'Kilinochchi' },
    'mullaitivu': { lat: 9.2671, lng: 80.8142, label: 'Mullaitivu' },
    'jaffna': { lat: 9.6615, lng: 80.0255, label: 'Jaffna' },
    'chavakachcheri': { lat: 9.6614, lng: 80.1656, label: 'Chavakachcheri' },
    'point pedro': { lat: 9.8167, lng: 80.2333, label: 'Point Pedro' },
    'central hub': { lat: 6.9604, lng: 79.8837, label: 'Colombo Central Hub' },
    'colombo hub': { lat: 6.9604, lng: 79.8837, label: 'Colombo Hub' },
    'main hub': { lat: 6.9604, lng: 79.8837, label: 'Main Hub' },
    'head office': { lat: 6.9271, lng: 79.8612, label: 'Head Office' }
  };

  const geoCache = new Map();
  let mapState = {
    centerLat: 7.65,
    centerLng: 80.45,
    zoom: 8,
    stops: [],
    selectedIdx: -1,
    dragging: false,
    dragStartX: 0,
    dragStartY: 0
  };

  const hEsc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function getApiKey() {
    try {
      const k = (localStorage.getItem('spgs_supabase_browser_key_v1') || '').trim();
      if (k && k.indexOf('eyJ') !== -1) return k;
    } catch (_) {}
    return window.SPGS_SUPABASE_ANON_KEY || DEFAULT_ANON_KEY;
  }

  function lookupLocalPlace(raw) {
    const cleaned = String(raw || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return null;
    const keys = Object.keys(SRI_LANKA_PLACES).sort((a, b) => b.length - a.length);
    for (const k of keys) {
      const re = new RegExp('\\b' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
      if (re.test(cleaned)) return SRI_LANKA_PLACES[k];
    }
    for (const k of keys) {
      if (cleaned.includes(k)) return SRI_LANKA_PLACES[k];
    }
    return null;
  }

  async function geocodeNominatim(query) {
    const clean = String(query || '')
      .replace(/\b(hub|branch|centre|center|depot|warehouse|facility|office|sorting|checkpoint)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const key = clean.toLowerCase();
    if (!key || key.length < 3 || /^(scan|checkpoint|shipment|system|courier|unknown|n\/?a)/i.test(key)) return null;
    if (geoCache.has(key)) return geoCache.get(key);
    try {
      const url =
        'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=lk&q=' +
        encodeURIComponent(clean + ', Sri Lanka');
      const r = await fetch(url);
      if (r.ok) {
        const arr = await r.json();
        if (Array.isArray(arr) && arr.length) {
          const lat = parseFloat(arr[0].lat);
          const lng = parseFloat(arr[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            const res = { lat, lng, label: clean };
            geoCache.set(key, res);
            return res;
          }
        }
      }
    } catch (_) {}
    geoCache.set(key, null);
    return null;
  }

  function worldSize(z) {
    return 256 * Math.pow(2, z);
  }
  function lngToWorldX(lng, ws) {
    return ((lng + 180) / 360) * ws;
  }
  function latToWorldY(lat, ws) {
    const c = Math.max(-85.0511, Math.min(85.0511, lat));
    const s = Math.sin((c * Math.PI) / 180);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * ws;
  }

  function ensureModal() {
    if (document.getElementById('scCityPakTrackModal')) return;
    const style = document.createElement('style');
    style.id = 'scCityPakTrackStyles';
    style.textContent = `
      #scCityPakTrackModal .sc-trk-card{max-width:740px;width:96%;border-radius:18px;overflow:hidden}
      #scCityPakTrackModal .sc-trk-head{background:linear-gradient(135deg,#079C9F,#05787B);color:#fff;padding:16px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}
      #scCityPakTrackModal .sc-trk-sub{font-size:12px;opacity:.92;margin-top:2px}
      #scCityPakTrackModal .sc-trk-body{padding:16px 20px;max-height:76vh;overflow-y:auto}
      #scCityPakTrackModal .sc-trk-summary{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 14px;border-radius:12px;border:1px solid #d5ebe5;background:#f4fbf8;margin-bottom:14px}
      body.dark #scCityPakTrackModal .sc-trk-summary{background:#152520;border-color:#264037}
      #scCityPakTrackModal .sc-map-card{border:1px solid #d5ebe5;border-radius:14px;background:#f7fcfa;overflow:hidden;margin-bottom:16px}
      body.dark #scCityPakTrackModal .sc-map-card{background:#12201c;border-color:#264037}
      #scCityPakTrackModal .sc-map-hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px}
      #scCityPakTrackModal .sc-map-viewport{position:relative;height:255px;margin:0 10px;border-radius:12px;overflow:hidden;border:1px solid #cbe4dd;background:#e6f2ef;cursor:grab;user-select:none;touch-action:none}
      body.dark #scCityPakTrackModal .sc-map-viewport{background:#0d1916;border-color:#243f37}
      #scCityPakTrackModal .sc-map-viewport:active{cursor:grabbing}
      #scCityPakTrackModal .sc-map-tiles,#scCityPakTrackModal .sc-map-svg,#scCityPakTrackModal .sc-map-pins{position:absolute;inset:0;width:100%;height:100%}
      #scCityPakTrackModal .sc-map-svg{pointer-events:none}
      #scCityPakTrackModal .sc-map-tiles img{position:absolute;width:256px;height:256px;pointer-events:none;user-select:none;-webkit-user-drag:none}
      #scCityPakTrackModal .sc-map-ctrls{position:absolute;top:8px;right:8px;display:flex;flex-direction:column;gap:4px;z-index:5}
      #scCityPakTrackModal .sc-map-ctrl{width:28px;height:28px;border-radius:8px;border:1px solid #cbd5e1;background:rgba(255,255,255,.94);color:#0f2f28;font-weight:800;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.12)}
      #scCityPakTrackModal .sc-map-pin{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;cursor:pointer;z-index:4}
      #scCityPakTrackModal .sc-map-dot{width:26px;height:26px;border-radius:999px;color:#fff;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.25)}
      #scCityPakTrackModal .sc-map-pin.is-selected .sc-map-dot{border-color:#fde047;transform:scale(1.15)}
      #scCityPakTrackModal .sc-map-lbl{margin-top:2px;padding:1px 6px;border-radius:5px;background:rgba(255,255,255,.94);color:#0f2f28;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.15)}
      #scCityPakTrackModal .sc-map-callout{position:absolute;left:8px;right:46px;bottom:8px;background:rgba(255,255,255,.95);color:#0f2f28;border:1px solid #cbe4dd;border-radius:10px;padding:6px 10px;font-size:11px;z-index:5;box-shadow:0 2px 8px rgba(0,0,0,.1)}
      body.dark #scCityPakTrackModal .sc-map-callout{background:rgba(16,32,27,.95);color:#f1f5f9;border-color:#28473d}
      #scCityPakTrackModal .sc-map-attr{position:absolute;right:6px;bottom:4px;background:rgba(255,255,255,.8);color:#334155;font-size:9px;padding:1px 5px;border-radius:4px;z-index:5}
      #scCityPakTrackModal .sc-stop-strip{display:flex;align-items:center;gap:6px;padding:8px 10px 10px;overflow-x:auto}
      #scCityPakTrackModal .sc-stop-chip{display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:999px;border:1px solid #d5ebe5;background:#fff;color:#0f2f28;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap}
      #scCityPakTrackModal .sc-stop-chip.active{border-color:#079C9F;background:rgba(7,156,159,.14)}
      body.dark #scCityPakTrackModal .sc-stop-chip{background:#182924;border-color:#2a453c;color:#e2e8f0}
      #scCityPakTrackModal .sc-tl-item{display:flex;gap:12px;margin-bottom:10px}
      #scCityPakTrackModal .sc-tl-dot{width:12px;height:12px;border-radius:999px;margin-top:5px;flex-shrink:0}
      #scCityPakTrackModal .sc-tl-card{flex:1;padding:10px 12px;border-radius:10px;border:1px solid #e2e8f0;background:#fff}
      body.dark #scCityPakTrackModal .sc-tl-card{background:#182420;border-color:#263932}
    `;
    document.head.appendChild(style);

    const modal = document.createElement('div');
    modal.id = 'scCityPakTrackModal';
    modal.className = 'modal';
    modal.innerHTML = `
      <div class="modal-card sc-trk-card">
        <div class="sc-trk-head">
          <div>
            <b style="font-size:16px">🚚 CityPak Live Order Tracking & Route Map</b>
            <div class="sc-trk-sub" id="scTrkHeadSub">Connecting...</div>
          </div>
          <button class="closex" type="button" style="color:#fff" onclick="document.getElementById('scCityPakTrackModal').classList.remove('show')">×</button>
        </div>
        <div class="sc-trk-body" id="scTrkBody">
          <div style="padding:36px;text-align:center;color:#64748b">Fetching live courier checkpoints...</div>
        </div>
      </div>
    `;
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.remove('show');
    });
    document.body.appendChild(modal);
  }

  function renderMapViewport() {
    const vp = document.getElementById('scMapViewport');
    if (!vp) return;
    const width = vp.clientWidth || 640;
    const height = vp.clientHeight || 255;
    const z = mapState.zoom;
    const ws = worldSize(z);
    const cx = lngToWorldX(mapState.centerLng, ws);
    const cy = latToWorldY(mapState.centerLat, ws);
    const leftW = cx - width / 2;
    const topW = cy - height / 2;

    const minTx = Math.floor(leftW / 256);
    const maxTx = Math.floor((leftW + width) / 256);
    const minTy = Math.floor(topW / 256);
    const maxTy = Math.floor((topW + height) / 256);
    const maxIdx = (1 << z) - 1;

    const tilesEl = vp.querySelector('.sc-map-tiles');
    const svgEl = vp.querySelector('.sc-map-svg');
    const pinsEl = vp.querySelector('.sc-map-pins');
    if (!tilesEl || !svgEl || !pinsEl) return;

    let tileHtml = '';
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (tx < 0 || tx > maxIdx) continue;
      for (let ty = minTy; ty <= maxTy; ty++) {
        if (ty < 0 || ty > maxIdx) continue;
        const left = tx * 256 - leftW;
        const top = ty * 256 - topW;
        tileHtml += `<img src="https://tile.openstreetmap.org/${z}/${tx}/${ty}.png" style="left:${left}px;top:${top}px" alt="" onerror="this.style.display='none'">`;
      }
    }
    tilesEl.innerHTML = tileHtml;

    const pts = mapState.stops.map((s) => ({
      x: lngToWorldX(s.lng, ws) - leftW,
      y: latToWorldY(s.lat, ws) - topW
    }));

    if (pts.length >= 2) {
      const polyPts = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      let arrows = '';
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (dist < 24) continue;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        arrows += `<polygon points="6,0 -5,-4.5 -3,0 -5,4.5" fill="#046C6E" transform="translate(${mx.toFixed(1)},${my.toFixed(1)}) rotate(${deg.toFixed(1)})"/>`;
      }
      svgEl.innerHTML = `
        <polyline points="${polyPts}" fill="none" stroke="rgba(255,255,255,0.88)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
        <polyline points="${polyPts}" fill="none" stroke="#079C9F" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
        ${arrows}
      `;
    } else {
      svgEl.innerHTML = '';
    }

    pinsEl.innerHTML = mapState.stops
      .map((s, idx) => {
        const pt = pts[idx];
        const color = s.isDestination
          ? '#7C3AED'
          : s.isLatest
          ? '#10B981'
          : s.isFirst
          ? '#2563EB'
          : '#079C9F';
        const sel = mapState.selectedIdx === idx ? 'is-selected' : '';
        const badge = s.isDestination ? '★' : s.stepNumber;
        return `
          <div class="sc-map-pin ${sel}" style="left:${pt.x.toFixed(1)}px;top:${pt.y.toFixed(1)}px" data-stop-idx="${idx}">
            <div class="sc-map-dot" style="background:${color}">${badge}</div>
            <div class="sc-map-lbl">${hEsc(s.placeName)}</div>
          </div>
        `;
      })
      .join('');

    pinsEl.querySelectorAll('[data-stop-idx]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const i = Number(el.getAttribute('data-stop-idx'));
        selectStop(i);
      });
    });

    const calloutEl = document.getElementById('scMapCallout');
    if (calloutEl) {
      const sel = mapState.stops[mapState.selectedIdx];
      if (sel) {
        calloutEl.style.display = 'block';
        calloutEl.innerHTML = `<b>${sel.isDestination ? 'Destination' : 'Stop ' + sel.stepNumber}: ${hEsc(sel.placeName)}</b> • ${hEsc(sel.statusTitle)}${sel.timestamp ? ` <span style="opacity:.7">(${hEsc(sel.timestamp)})</span>` : ''}`;
      } else {
        calloutEl.style.display = 'none';
      }
    }

    document.querySelectorAll('#scStopStrip .sc-stop-chip').forEach((el) => {
      el.classList.toggle('active', Number(el.getAttribute('data-stop-idx')) === mapState.selectedIdx);
    });
  }

  function fitMapBounds() {
    const stops = mapState.stops;
    if (!stops.length) {
      mapState.centerLat = 7.65;
      mapState.centerLng = 80.55;
      mapState.zoom = 7;
    } else if (stops.length === 1) {
      mapState.centerLat = stops[0].lat;
      mapState.centerLng = stops[0].lng;
      mapState.zoom = 11;
    } else {
      let minLat = stops[0].lat, maxLat = stops[0].lat;
      let minLng = stops[0].lng, maxLng = stops[0].lng;
      stops.forEach((s) => {
        if (s.lat < minLat) minLat = s.lat;
        if (s.lat > maxLat) maxLat = s.lat;
        if (s.lng < minLng) minLng = s.lng;
        if (s.lng > maxLng) maxLng = s.lng;
      });
      const span = Math.max(maxLat - minLat, maxLng - minLng);
      let z = 12;
      if (span > 3.2) z = 7;
      else if (span > 1.6) z = 8;
      else if (span > 0.75) z = 9;
      else if (span > 0.35) z = 10;
      else if (span > 0.14) z = 11;
      mapState.centerLat = (minLat + maxLat) / 2;
      mapState.centerLng = (minLng + maxLng) / 2;
      mapState.zoom = z;
    }
    renderMapViewport();
  }

  function selectStop(idx) {
    if (idx < 0 || idx >= mapState.stops.length) return;
    mapState.selectedIdx = idx;
    mapState.centerLat = mapState.stops[idx].lat;
    mapState.centerLng = mapState.stops[idx].lng;
    if (mapState.zoom < 10) mapState.zoom = 10;
    renderMapViewport();
  }

  function bindMapInteractions() {
    const vp = document.getElementById('scMapViewport');
    if (!vp) return;
    vp.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.sc-map-ctrl') || e.target.closest('.sc-map-pin')) return;
      mapState.dragging = true;
      mapState.dragStartX = e.clientX;
      mapState.dragStartY = e.clientY;
      vp.setPointerCapture?.(e.pointerId);
    });
    vp.addEventListener('pointermove', (e) => {
      if (!mapState.dragging) return;
      const dx = e.clientX - mapState.dragStartX;
      const dy = e.clientY - mapState.dragStartY;
      mapState.dragStartX = e.clientX;
      mapState.dragStartY = e.clientY;
      const ws = worldSize(mapState.zoom);
      const nextX = lngToWorldX(mapState.centerLng, ws) - dx;
      const nextY = latToWorldY(mapState.centerLat, ws) - dy;
      mapState.centerLng = Math.max(78.5, Math.min(82.8, (nextX / ws) * 360 - 180));
      const n = Math.PI - (2 * Math.PI * nextY) / ws;
      mapState.centerLat = Math.max(5.2, Math.min(10.4, (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))));
      renderMapViewport();
    });
    const endDrag = () => {
      mapState.dragging = false;
    };
    vp.addEventListener('pointerup', endDrag);
    vp.addEventListener('pointercancel', endDrag);

    document.getElementById('scMapZoomIn')?.addEventListener('click', () => {
      if (mapState.zoom < 16) { mapState.zoom++; renderMapViewport(); }
    });
    document.getElementById('scMapZoomOut')?.addEventListener('click', () => {
      if (mapState.zoom > 6) { mapState.zoom--; renderMapViewport(); }
    });
    document.getElementById('scMapFit')?.addEventListener('click', fitMapBounds);

    document.querySelectorAll('#scStopStrip .sc-stop-chip').forEach((el) => {
      el.addEventListener('click', () => selectStop(Number(el.getAttribute('data-stop-idx'))));
    });
  }

  function externalRouteUrl(stops) {
    if (!stops.length) return 'https://www.openstreetmap.org/?mlat=7.8731&mlon=80.7718#map=8/7.8731/80.7718';
    if (stops.length === 1) {
      const s = stops[0];
      return `https://www.openstreetmap.org/?mlat=${s.lat.toFixed(5)}&mlon=${s.lng.toFixed(5)}#map=12/${s.lat.toFixed(5)}/${s.lng.toFixed(5)}`;
    }
    const o = stops[0], d = stops[stops.length - 1];
    const wp = stops.length > 2 ? '&waypoints=' + encodeURIComponent(stops.slice(1, -1).map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`).join('|')) : '';
    return `https://www.google.com/maps/dir/?api=1&origin=${o.lat.toFixed(5)},${o.lng.toFixed(5)}&destination=${d.lat.toFixed(5)},${d.lng.toFixed(5)}&travelmode=driving${wp}`;
  }

  window.openCityPakTrackingMapModal = async function (arg, directTrk, directOrderNo, directCourierName, directAddress) {
    ensureModal();
    const modal = document.getElementById('scCityPakTrackModal');
    const bodyEl = document.getElementById('scTrkBody');
    const headSub = document.getElementById('scTrkHeadSub');

    let opts = {};
    if (typeof arg === 'string') {
      const soList = Array.isArray(window.state?.salesOrders) ? window.state.salesOrders : [];
      const so = soList.find((x) => x && (x.id === arg || x.soNo === arg));
      if (so) {
        const del0 = Array.isArray(so.deliveries) && so.deliveries.length ? so.deliveries[0] : null;
        const addr = so.shipTo?.address || (del0 ? [del0.line1, del0.line2].filter(Boolean).join(', ') : '');
        opts = {
          trackingNumber: so.courierTrackingNo || so.trackingNo || directTrk || '',
          orderNo: so.soNo || directOrderNo || '',
          customerName: so.customerName || '',
          courierName: so.courierName || directCourierName || 'CityPak Courier',
          courierCharge: Number(so.courierCharge || 0),
          deliveryAddress: addr || directAddress || ''
        };
      } else {
        opts = {
          trackingNumber: directTrk || arg,
          orderNo: directOrderNo || '',
          courierName: directCourierName || 'CityPak Courier',
          deliveryAddress: directAddress || ''
        };
      }
    } else if (arg && typeof arg === 'object') {
      opts = { ...arg };
    }

    const trk = String(opts.trackingNumber || '').trim();
    headSub.textContent = `${opts.orderNo ? 'Order ' + opts.orderNo + ' • ' : ''}Waybill: ${trk || 'Not assigned'}`;
    bodyEl.innerHTML = `<div style="padding:36px;text-align:center;color:#64748b">Fetching live courier checkpoints for <b>${hEsc(trk || 'order')}</b>...</div>`;
    modal.classList.add('show');

    let trackingData = { currentStatus: 'Awaiting Scan', reference: '', receivedBy: '', milestones: [] };
    if (trk) {
      try {
        const key = getApiKey();
        const resp = await fetch(SUPABASE_FN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: key },
          body: JSON.stringify({ action: 'track_citypak', trackingNumber: trk })
        });
        const j = await resp.json().catch(() => ({}));
        if (resp.ok && j.ok) trackingData = j;
      } catch (err) {
        console.warn('track_citypak lookup failed:', err);
      }
    }

    const milestones = Array.isArray(trackingData.milestones) ? trackingData.milestones : [];
    const chronological = milestones.slice().reverse();
    const rawPts = [];
    for (const m of chronological) {
      const candidate = `${m.location || ''} ${m.subtitle || ''} ${m.title || ''}`;
      let coord = lookupLocalPlace(m.location || candidate) || lookupLocalPlace(candidate);
      if (!coord && m.location) coord = await geocodeNominatim(m.location);
      if (coord) rawPts.push({ milestone: m, coord });
    }

    const compact = [];
    for (let i = 0; i < rawPts.length; i++) {
      const item = rawPts[i];
      const prev = compact[compact.length - 1];
      if (prev && Math.abs(prev.lat - item.coord.lat) < 0.002 && Math.abs(prev.lng - item.coord.lng) < 0.002) {
        prev.statusTitle = item.milestone.title || prev.statusTitle;
        prev.timestamp = item.milestone.timestamp || prev.timestamp;
        prev.isLatest = i === rawPts.length - 1;
      } else {
        compact.push({
          stepNumber: compact.length + 1,
          placeName: item.coord.label,
          statusTitle: item.milestone.title || 'Checkpoint',
          timestamp: item.milestone.timestamp || '',
          lat: item.coord.lat,
          lng: item.coord.lng,
          isFirst: compact.length === 0,
          isLatest: i === rawPts.length - 1,
          isDestination: false
        });
      }
    }

    if (!compact.length && opts.deliveryAddress) {
      let destCoord = lookupLocalPlace(opts.deliveryAddress);
      if (!destCoord) destCoord = await geocodeNominatim(opts.deliveryAddress);
      if (destCoord) {
        compact.push({
          stepNumber: 1,
          placeName: destCoord.label,
          statusTitle: 'Delivery Destination (Awaiting First Scan)',
          timestamp: opts.deliveryAddress,
          lat: destCoord.lat,
          lng: destCoord.lng,
          isFirst: true,
          isLatest: true,
          isDestination: true
        });
      }
    }

    mapState.stops = compact;
    mapState.selectedIdx = compact.length ? compact.length - 1 : -1;

    const statusUpper = String(trackingData.currentStatus || 'AWAITING SCAN').toUpperCase();
    const isDelivered = statusUpper.includes('DELIVER') && !statusUpper.includes('OUT');
    const stColor = isDelivered ? '#10B981' : milestones.length ? '#079C9F' : '#D97706';

    const subtitleText = compact.length >= 2
      ? `${compact[0].placeName} -> ${compact[compact.length - 1].placeName} (${compact.length} stops)`
      : compact.length === 1
      ? `${compact[0].isDestination ? 'Destination' : 'Current location'}: ${compact[0].placeName}`
      : 'No hub coordinates in scan logs yet — drag/zoom map freely';

    bodyEl.innerHTML = `
      <div class="sc-trk-summary">
        <div>
          <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:800;background:${stColor};color:#fff">${hEsc(statusUpper)}</span>
          ${trackingData.reference ? `<div class="small" style="margin-top:5px">Reference: <b>${hEsc(trackingData.reference)}</b></div>` : ''}
          ${trackingData.receivedBy ? `<div class="small" style="color:#059669;font-weight:700">Received by: ${hEsc(trackingData.receivedBy)}</div>` : ''}
        </div>
        <div style="text-align:right;font-size:12px">
          <div><b>${hEsc(opts.courierName || 'CityPak Courier')}</b></div>
          <div>Waybill: <b>${hEsc(trk || '-')}</b> <button class="btn ghost sm" type="button" onclick="navigator.clipboard?.writeText('${hEsc(trk)}');typeof toast==='function'&&toast('Tracking copied')">Copy</button></div>
          ${opts.courierCharge > 0 ? `<div style="color:#0284c7;font-weight:700">Courier Fee: LKR ${typeof money === 'function' ? money(opts.courierCharge) : opts.courierCharge}</div>` : ''}
        </div>
      </div>

      <div class="sc-map-card">
        <div class="sc-map-hdr">
          <div>
            <div style="font-size:11px;font-weight:800;letter-spacing:.6px">🗺️ LIVE ORDER ROUTE MAP</div>
            <div class="small">${hEsc(subtitleText)}</div>
          </div>
          <a class="btn ghost sm" href="${hEsc(externalRouteUrl(compact))}" target="_blank" rel="noopener">Full Map ↗</a>
        </div>
        <div class="sc-map-viewport" id="scMapViewport">
          <div class="sc-map-tiles"></div>
          <svg class="sc-map-svg"></svg>
          <div class="sc-map-pins"></div>
          <div class="sc-map-ctrls">
            <button type="button" class="sc-map-ctrl" id="scMapZoomIn" title="Zoom In">+</button>
            <button type="button" class="sc-map-ctrl" id="scMapZoomOut" title="Zoom Out">−</button>
            <button type="button" class="sc-map-ctrl" id="scMapFit" title="Fit Route">⌖</button>
          </div>
          <div class="sc-map-callout" id="scMapCallout" style="display:none"></div>
          <div class="sc-map-attr">© OpenStreetMap</div>
        </div>
        ${compact.length ? `
          <div class="sc-stop-strip" id="scStopStrip">
            ${compact.map((s, idx) => `
              <button type="button" class="sc-stop-chip ${idx === compact.length - 1 ? 'active' : ''}" data-stop-idx="${idx}">
                <span>${s.isDestination ? '★' : s.stepNumber}</span>
                <span>${hEsc(s.placeName)}</span>
              </button>
              ${idx < compact.length - 1 ? '<span style="opacity:.45">→</span>' : ''}
            `).join('')}
          </div>
        ` : '<div style="height:10px"></div>'}
      </div>

      <div style="font-size:11px;font-weight:800;letter-spacing:.6px;margin-bottom:10px;opacity:.75">
        TRACKING TIMELINE (${milestones.length} checkpoints)
      </div>
      ${milestones.length ? milestones.map((m, idx) => `
        <div class="sc-tl-item">
          <div class="sc-tl-dot" style="background:${idx === 0 ? '#10B981' : '#079C9F'}"></div>
          <div class="sc-tl-card">
            <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <b style="font-size:12.5px">${hEsc(m.title)}</b>
              <span class="small">${hEsc(m.timestamp || '')}</span>
            </div>
            <div class="small" style="margin-top:3px">${hEsc(m.subtitle || m.location || '')}</div>
          </div>
        </div>
      `).join('') : `
        <div style="padding:14px;border-radius:10px;border:1px dashed #cbd5e1;font-size:12px;color:#64748b;margin-bottom:8px">
          No CityPak hub scan rows have been posted for <b>${hEsc(trk || 'this order')}</b> yet. Once CityPak scans the parcel at pickup/sorting hubs, every stop will appear here and connect on the route map automatically.
        </div>
      `}
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
        ${trk ? `<a class="btn ghost sm" href="https://track.citypak.lk/track?tracking_number=${encodeURIComponent(trk)}" target="_blank" rel="noopener">Open CityPak Page ↗</a>` : ''}
        <button class="btn primary sm" type="button" onclick="document.getElementById('scCityPakTrackModal').classList.remove('show')">Close</button>
      </div>
    `;

    bindMapInteractions();
    requestAnimationFrame(fitMapBounds);
  };
})();
