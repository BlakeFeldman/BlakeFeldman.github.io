/* ============================================================
   WaterfrontMatch — App Controller
   Uses Overpass API (OpenStreetMap) for live amenity data
   Falls back to FALLBACK_AMENITIES if Overpass is unavailable
   ============================================================ */

'use strict';

/* ── State ── */
const state = {
  amenities: null,       // resolved amenity data
  scoredListings: [],    // listings with scores attached
  filtered: [],          // currently displayed subset
  filters: {
    areas: new Set(['minneapolis', 'hamptonRoads']),
    priceMin: 0,
    priceMax: 9999999,
    minScore: 0,
    wfTypes: new Set(['bay', 'river', 'lake', 'inlet']),
    minBeds: 0,
    sort: 'score-desc'
  },
  viewMode: 'grid'
};

/* ── Overpass API fetch ── */
async function fetchOverpassAmenities(area) {
  const center = METRO_CENTERS[area];
  // Query for airports (iata tag = commercial), Chinese restaurants, Asian groceries
  const query = `[out:json][timeout:30];
(
  node["aeroway"="aerodrome"]["iata"](around:400000,${center.lat},${center.lng});
  node["amenity"="restaurant"]["cuisine"~"chinese|cantonese|dim_sum|szechuan|mandarin",i](around:80000,${center.lat},${center.lng});
  way["amenity"="restaurant"]["cuisine"~"chinese|cantonese|dim_sum|szechuan|mandarin",i](around:80000,${center.lat},${center.lng});
  node["shop"="asian_food"](around:80000,${center.lat},${center.lng});
  node["shop"="supermarket"]["name"~"H Mart|H-Mart|Hmart|United Noodles|Dragon Star|99 Ranch|Mitsuwa|Marukai|Kim Long|Grand Mart|Viet Hoa|Eden Foods|Oriental",i](around:80000,${center.lat},${center.lng});
  node["shop"="convenience"]["name"~"Asian|Oriental|Korean|Chinese|Vietnamese|Thai|Japanese",i](around:80000,${center.lat},${center.lng});
);
out center;`;

  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(query)
  });

  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  const data = await res.json();

  const airports = [];
  const chineseRestaurants = [];
  const asianGroceries = [];

  for (const el of data.elements) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (!lat || !lng) continue;
    const tags = el.tags || {};

    if (tags.aeroway === 'aerodrome' && tags.iata) {
      airports.push({ name: (tags.name || tags.iata) + ' (' + tags.iata + ')', lat, lng });
    } else if (tags.amenity === 'restaurant') {
      chineseRestaurants.push({ name: tags.name || 'Chinese Restaurant', lat, lng });
    } else if (tags.shop) {
      asianGroceries.push({ name: tags.name || 'Asian Grocery', lat, lng });
    }
  }

  return {
    airports:           airports.length           ? airports           : FALLBACK_AMENITIES[area].airports,
    chineseRestaurants: chineseRestaurants.length  ? chineseRestaurants : FALLBACK_AMENITIES[area].chineseRestaurants,
    asianGroceries:     asianGroceries.length      ? asianGroceries     : FALLBACK_AMENITIES[area].asianGroceries,
    source: (airports.length && chineseRestaurants.length && asianGroceries.length) ? 'live' : 'partial'
  };
}

/* ── Load amenities for both metros ── */
async function loadAmenities() {
  let minneapolisData, hamptonData, source = 'fallback';

  try {
    [minneapolisData, hamptonData] = await Promise.all([
      fetchOverpassAmenities('minneapolis'),
      fetchOverpassAmenities('hamptonRoads')
    ]);
    source = (minneapolisData.source === 'live' && hamptonData.source === 'live') ? 'live' : 'partial';
  } catch (err) {
    console.warn('Overpass API unavailable, using fallback amenity data:', err);
    minneapolisData = { ...FALLBACK_AMENITIES.minneapolis };
    hamptonData     = { ...FALLBACK_AMENITIES.hamptonRoads };
    source = 'fallback';
  }

  return {
    minneapolis:  minneapolisData,
    hamptonRoads: hamptonData,
    source
  };
}

/* ── Score all listings ── */
function scoreAllListings(amenities) {
  return LISTINGS.map(listing => {
    const result = scoreListing(listing, amenities);
    return { ...listing, scoring: result };
  });
}

/* ── Apply filters and sort ── */
function applyFilters() {
  const f = state.filters;
  let result = state.scoredListings.filter(l => {
    if (!f.areas.has(l.area)) return false;
    if (l.price < f.priceMin || l.price > f.priceMax) return false;
    if (l.scoring.total < f.minScore) return false;
    if (!f.wfTypes.has(l.waterfrontType)) return false;
    if (l.beds < f.minBeds) return false;
    return true;
  });

  // Sort
  result.sort((a, b) => {
    switch (f.sort) {
      case 'score-desc':  return b.scoring.total - a.scoring.total;
      case 'price-asc':   return a.price - b.price;
      case 'price-desc':  return b.price - a.price;
      case 'dom-asc':     return a.daysOnMarket - b.daysOnMarket;
      default:            return 0;
    }
  });

  state.filtered = result;
  renderListings();
  updateResultsHeading();
}

/* ── Render listing cards ── */
function renderListings() {
  const grid = document.getElementById('listings-grid');
  const noResults = document.getElementById('no-results');

  if (state.filtered.length === 0) {
    grid.innerHTML = '';
    noResults.classList.remove('hidden');
    return;
  }
  noResults.classList.add('hidden');
  grid.innerHTML = state.filtered.map(l => renderCard(l)).join('');

  // Attach click handlers
  grid.querySelectorAll('.listing-card').forEach(card => {
    card.addEventListener('click', () => {
      const id = parseInt(card.dataset.id, 10);
      const listing = state.scoredListings.find(l => l.id === id);
      if (listing) openModal(listing);
    });
  });

  // Animate score bars after paint
  requestAnimationFrame(() => {
    grid.querySelectorAll('.score-bar').forEach(bar => {
      const pct = bar.dataset.pct;
      bar.style.width = pct + '%';
    });
  });
}

/* ── Render a single card ── */
function renderCard(l) {
  const sc = l.scoring;
  const c  = sc.components;
  const areaLabel = l.area === 'minneapolis' ? 'Minneapolis Metro' : 'Hampton Roads';
  const gradClass = wfClass(l.waterfrontType);

  return `
  <div class="listing-card" data-id="${l.id}">
    <div class="card-visual">
      <div class="card-visual-bg ${gradClass}">
        ${waterfrontSVG(l.waterfrontType)}
      </div>
      <div class="card-area-badge">${areaLabel}</div>
      <div class="card-score-badge ${sc.scoreClass}">
        <span class="score-num">${sc.total}</span>
        <span class="score-pts">/ 100</span>
      </div>
      <div class="card-wf-badge">${wfLabel(l.waterfrontType)}</div>
    </div>
    <div class="card-body">
      <div style="display:flex;align-items:baseline;justify-content:space-between">
        <span class="card-price">${fmtPrice(l.price)}</span>
        <span class="card-dom">${l.daysOnMarket}d on market</span>
      </div>
      <div class="card-address">${l.address}</div>
      <div class="card-city">${l.city}, ${l.state} ${l.zip}</div>

      <div class="card-stats">
        <div class="stat-item">
          <span class="stat-val">${l.beds}</span>
          <span class="stat-lbl">Beds</span>
        </div>
        <div class="stat-item">
          <span class="stat-val">${l.baths}</span>
          <span class="stat-lbl">Baths</span>
        </div>
        <div class="stat-item">
          <span class="stat-val">${l.sqft.toLocaleString()}</span>
          <span class="stat-lbl">Sqft</span>
        </div>
        <div class="stat-item">
          <span class="stat-val">${l.yearBuilt}</span>
          <span class="stat-lbl">Built</span>
        </div>
      </div>

      <div class="card-amenities">
        <div class="amenity-row">
          <span class="amenity-label">
            <span class="amenity-dot" style="background:#0EA5E9"></span>
            ✈ Airport
          </span>
          <span class="amenity-dist ${c.airport.distClass}">${c.airport.distLabel}</span>
        </div>
        <div class="amenity-row">
          <span class="amenity-label">
            <span class="amenity-dot" style="background:#F97316"></span>
            🥢 Chinese food
          </span>
          <span class="amenity-dist ${c.chinese.distClass}">${c.chinese.distLabel}</span>
        </div>
        <div class="amenity-row">
          <span class="amenity-label">
            <span class="amenity-dot" style="background:#A855F7"></span>
            🛒 Asian grocery
          </span>
          <span class="amenity-dist ${c.grocery.distClass}">${c.grocery.distLabel}</span>
        </div>
      </div>

      <div class="card-tags">
        <span class="tag tag-no-hoa">✓ No HOA</span>
        <span class="tag tag-utilities">✓ City Sewer & Water</span>
        <span class="tag tag-mls">${l.mlsId}</span>
      </div>

      <div class="score-bar-wrap">
        <div class="score-bar" data-pct="${sc.total}" style="background:${sc.scoreBarColor};width:0%"></div>
      </div>
    </div>
  </div>`;
}

/* ── Waterfront SVG icon ── */
function waterfrontSVG(type) {
  const icons = {
    bay: `<svg class="card-visual-icon" width="120" height="80" viewBox="0 0 120 80" fill="white">
      <path d="M0 50 Q15 38 30 50 Q45 62 60 50 Q75 38 90 50 Q105 62 120 50 L120 80 L0 80 Z"/>
      <circle cx="60" cy="22" r="14" opacity=".4"/>
    </svg>`,
    river: `<svg class="card-visual-icon" width="120" height="80" viewBox="0 0 120 80" fill="white">
      <path d="M20 0 Q35 15 25 30 Q15 45 30 60 Q45 75 40 80 L80 80 Q75 75 90 60 Q105 45 95 30 Q85 15 100 0 Z" opacity=".25"/>
      <path d="M0 55 Q20 45 40 55 Q60 65 80 55 Q100 45 120 55 L120 80 L0 80 Z"/>
    </svg>`,
    lake: `<svg class="card-visual-icon" width="120" height="80" viewBox="0 0 120 80" fill="white">
      <ellipse cx="60" cy="55" rx="55" ry="28" opacity=".35"/>
      <path d="M5 60 Q25 50 45 60 Q65 70 85 60 Q100 52 115 60 L115 80 L5 80 Z"/>
    </svg>`,
    inlet: `<svg class="card-visual-icon" width="120" height="80" viewBox="0 0 120 80" fill="white">
      <path d="M0 48 Q10 42 20 48 Q30 54 40 48 Q50 42 60 48 Q70 54 80 48 Q90 42 100 48 Q110 54 120 48 L120 80 L0 80 Z"/>
      <path d="M40 0 L40 48 Q50 52 60 48 L80 0 Z" opacity=".3"/>
    </svg>`
  };
  return icons[type] || icons.lake;
}

/* ── Modal ── */
function openModal(l) {
  const sc = l.scoring;
  const c  = sc.components;
  const modal = document.getElementById('detail-modal');
  const content = document.getElementById('modal-content');
  const gradClass = wfClass(l.waterfrontType);

  content.innerHTML = `
    <div class="modal-visual">
      <div class="card-visual-bg ${gradClass}" style="height:100%;position:relative">
        ${waterfrontSVG(l.waterfrontType)}
        <div class="card-score-badge ${sc.scoreClass}" style="position:absolute;top:16px;right:16px;width:70px;height:70px">
          <span class="score-num" style="font-size:1.5rem">${sc.total}</span>
          <span class="score-pts">/ 100</span>
        </div>
        <div class="card-area-badge" style="position:absolute;top:16px;left:16px">
          ${l.area === 'minneapolis' ? 'Minneapolis Metro' : 'Hampton Roads'}
        </div>
        <div class="card-wf-badge" style="position:absolute;bottom:12px;left:16px">
          ${wfLabel(l.waterfrontType)}
        </div>
      </div>
    </div>
    <div class="modal-body">
      <div class="modal-price-row">
        <span class="modal-price">${new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0}).format(l.price)}</span>
        <span class="card-dom">${l.daysOnMarket} days on market</span>
      </div>
      <div class="modal-address">${l.address}</div>
      <div class="modal-city">${l.city}, ${l.state} ${l.zip} &nbsp;·&nbsp; MLS# ${l.mlsId}</div>

      <div class="modal-stats">
        <div class="modal-stat stat-item"><span class="stat-val">${l.beds}</span><span class="stat-lbl">Beds</span></div>
        <div class="modal-stat stat-item"><span class="stat-val">${l.baths}</span><span class="stat-lbl">Baths</span></div>
        <div class="modal-stat stat-item"><span class="stat-val">${l.sqft.toLocaleString()}</span><span class="stat-lbl">Sq Ft</span></div>
        <div class="modal-stat stat-item"><span class="stat-val">${l.yearBuilt}</span><span class="stat-lbl">Built</span></div>
        <div class="modal-stat stat-item"><span class="stat-val">$${Math.round(l.price/l.sqft)}</span><span class="stat-lbl">$/sqft</span></div>
      </div>

      <div class="score-breakdown">
        <h4>Score Breakdown</h4>
        <div class="score-total-row">
          <span style="font-size:.9rem;color:var(--text-2)">Overall Score</span>
          <span class="score-total-num ${sc.scoreClass}" style="padding:4px 16px;border-radius:8px">${sc.total} / 100</span>
        </div>
        ${scoreComponentHTML('✈ Airport Proximity', c.airport.score, 25, '#0EA5E9', c.airport.name, c.airport.distLabel)}
        ${scoreComponentHTML('🥢 Chinese Food', c.chinese.score, 25, '#F97316', c.chinese.name, c.chinese.distLabel)}
        ${scoreComponentHTML('🛒 Asian Grocery', c.grocery.score, 25, '#A855F7', c.grocery.name, c.grocery.distLabel)}
        ${scoreComponentHTML('🌊 Waterfront Quality', c.waterfront.score, 25, '#10B981', c.waterfront.name, null)}
      </div>

      <p class="modal-description">${l.description}</p>

      <div class="modal-features">
        ${l.features.map(f => `<span class="feature-chip">${f}</span>`).join('')}
        <span class="feature-chip tag-no-hoa" style="background:#D1FAE5;color:#065F46;border-color:#6EE7B7">✓ No HOA</span>
        <span class="feature-chip tag-utilities" style="background:#DBEAFE;color:#1E40AF;border-color:#93C5FD">✓ City Sewer & Water</span>
      </div>

      <div class="modal-amenities">
        <h4>Nearest Amenities</h4>
        <div class="modal-amenity-row">
          <span class="amenity-name">✈ Nearest Airport</span>
          <span class="amenity-detail">
            <span>${c.airport.name}</span>
            <span class="amenity-dist ${c.airport.distClass}">${c.airport.distLabel}</span>
          </span>
        </div>
        <div class="modal-amenity-row">
          <span class="amenity-name">🥢 Nearest Chinese Restaurant</span>
          <span class="amenity-detail">
            <span>${c.chinese.name}</span>
            <span class="amenity-dist ${c.chinese.distClass}">${c.chinese.distLabel}</span>
          </span>
        </div>
        <div class="modal-amenity-row">
          <span class="amenity-name">🛒 Nearest Asian Grocery</span>
          <span class="amenity-detail">
            <span>${c.grocery.name}</span>
            <span class="amenity-dist ${c.grocery.distClass}">${c.grocery.distLabel}</span>
          </span>
        </div>
        <div class="modal-amenity-row">
          <span class="amenity-name">🌊 Waterfront</span>
          <span class="amenity-detail">${l.waterfrontDesc}</span>
        </div>
      </div>
    </div>`;

  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  // Animate score component bars
  requestAnimationFrame(() => {
    content.querySelectorAll('.score-comp-fill').forEach(bar => {
      bar.style.width = bar.dataset.pct + '%';
    });
  });
}

function scoreComponentHTML(label, score, max, color, subName, distLabel) {
  const pct = (score / max * 100).toFixed(0);
  const sub = distLabel ? `${subName} · ${distLabel}` : subName;
  return `
  <div class="score-component">
    <div class="score-comp-row">
      <span class="score-comp-label">
        <span style="width:10px;height:10px;background:${color};border-radius:3px;display:inline-block;flex-shrink:0"></span>
        ${label}
      </span>
      <span class="score-comp-pts">${score} / ${max}</span>
    </div>
    <div class="score-comp-bar">
      <div class="score-comp-fill" data-pct="${pct}" style="background:${color};width:0%;transition:width .5s ease"></div>
    </div>
    ${sub ? `<div style="font-size:.72rem;color:var(--text-3);margin-top:2px">${sub}</div>` : ''}
  </div>`;
}

function closeModal() {
  document.getElementById('detail-modal').classList.add('hidden');
  document.body.style.overflow = '';
}

/* ── Update heading ── */
function updateResultsHeading() {
  const h = document.getElementById('results-heading');
  const n = state.filtered.length;
  h.textContent = `${n} listing${n !== 1 ? 's' : ''} found`;
  document.getElementById('listing-count').textContent =
    `${state.scoredListings.length} total · ${n} shown`;
}

/* ── Update amenity status chip ── */
function setAmenityStatus(source) {
  const el = document.getElementById('amenity-status');
  if (source === 'live') {
    el.innerHTML = '<span class="status-live">Live OpenStreetMap amenity data</span>';
  } else if (source === 'partial') {
    el.innerHTML = '<span class="status-live status-fallback">Partial live data + fallback</span>';
  } else {
    el.innerHTML = '<span class="status-live status-fallback">Fallback amenity data (OSM unavailable)</span>';
  }
}

/* ── Wire up filter controls ── */
function bindFilters() {
  // Area checkboxes
  document.getElementById('area-minneapolis').addEventListener('change', e => {
    e.target.checked ? state.filters.areas.add('minneapolis') : state.filters.areas.delete('minneapolis');
    applyFilters();
  });
  document.getElementById('area-hampton').addEventListener('change', e => {
    e.target.checked ? state.filters.areas.add('hamptonRoads') : state.filters.areas.delete('hamptonRoads');
    applyFilters();
  });

  // Price
  document.getElementById('price-min').addEventListener('change', e => {
    state.filters.priceMin = parseInt(e.target.value, 10);
    applyFilters();
  });
  document.getElementById('price-max').addEventListener('change', e => {
    state.filters.priceMax = parseInt(e.target.value, 10);
    applyFilters();
  });

  // Min score slider
  const scoreSlider = document.getElementById('min-score');
  const scoreDisplay = document.getElementById('min-score-display');
  scoreSlider.addEventListener('input', e => {
    const v = parseInt(e.target.value, 10);
    scoreDisplay.textContent = v === 0 ? 'Any' : v + '+';
    state.filters.minScore = v;
    applyFilters();
  });

  // Waterfront type checkboxes
  document.querySelectorAll('.wf-type').forEach(cb => {
    cb.addEventListener('change', e => {
      const v = e.target.value;
      e.target.checked ? state.filters.wfTypes.add(v) : state.filters.wfTypes.delete(v);
      applyFilters();
    });
  });

  // Beds pills
  document.querySelectorAll('.pill[data-beds]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pill[data-beds]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.filters.minBeds = parseInt(btn.dataset.beds, 10);
      applyFilters();
    });
  });

  // Sort
  document.getElementById('sort-by').addEventListener('change', e => {
    state.filters.sort = e.target.value;
    applyFilters();
  });

  // View toggle
  const grid = document.getElementById('listings-grid');
  document.getElementById('grid-view-btn').addEventListener('click', () => {
    state.viewMode = 'grid';
    grid.classList.remove('list-mode');
    document.getElementById('grid-view-btn').classList.add('active');
    document.getElementById('list-view-btn').classList.remove('active');
  });
  document.getElementById('list-view-btn').addEventListener('click', () => {
    state.viewMode = 'list';
    grid.classList.add('list-mode');
    document.getElementById('list-view-btn').classList.add('active');
    document.getElementById('grid-view-btn').classList.remove('active');
  });

  // Modal close
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('detail-modal').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
  });
}

/* ── Init ── */
async function init() {
  bindFilters();

  // Show loading
  document.getElementById('loading-overlay').classList.remove('hidden');
  document.getElementById('listings-grid').innerHTML = '';

  try {
    const amenities = await loadAmenities();
    state.amenities = amenities;
    setAmenityStatus(amenities.source);

    state.scoredListings = scoreAllListings(amenities);
    applyFilters();
  } catch (err) {
    console.error('Fatal init error:', err);
    document.getElementById('amenity-status').textContent = 'Error loading data. Please refresh.';
  } finally {
    document.getElementById('loading-overlay').classList.add('hidden');
  }
}

document.addEventListener('DOMContentLoaded', init);
