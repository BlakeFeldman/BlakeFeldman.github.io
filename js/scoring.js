/* ============================================================
   WaterfrontMatch — Scoring Engine
   Score breakdown (100 pts total):
     • Airport proximity        0–25 pts
     • Chinese food proximity   0–25 pts
     • Asian grocery proximity  0–25 pts
     • Waterfront quality       0–25 pts
   ============================================================ */

/* ── Haversine distance (miles) ── */
function haversine(lat1, lng1, lat2, lng2) {
  const R = 3958.8; // Earth radius in miles
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ── Find nearest point from an array ── */
function findNearest(propLat, propLng, points) {
  let nearest = null;
  let minDist = Infinity;
  for (const pt of points) {
    const d = haversine(propLat, propLng, pt.lat, pt.lng);
    if (d < minDist) {
      minDist = d;
      nearest = pt;
    }
  }
  return { point: nearest, distanceMiles: minDist };
}

/* ── Score: airport proximity (0–25) ── */
function scoreAirport(miles) {
  if (miles <= 5)  return 25;
  if (miles <= 10) return 22;
  if (miles <= 15) return 18;
  if (miles <= 20) return 14;
  if (miles <= 25) return 10;
  if (miles <= 35) return 6;
  if (miles <= 50) return 3;
  return 1;
}

/* ── Score: Chinese restaurant proximity (0–25) ── */
function scoreChineseFood(miles) {
  if (miles <= 0.5) return 25;
  if (miles <= 1)   return 23;
  if (miles <= 2)   return 20;
  if (miles <= 3)   return 17;
  if (miles <= 5)   return 13;
  if (miles <= 8)   return 9;
  if (miles <= 12)  return 5;
  return 2;
}

/* ── Score: Asian grocery proximity (0–25) ── */
function scoreAsianGrocery(miles) {
  if (miles <= 1)  return 25;
  if (miles <= 2)  return 22;
  if (miles <= 3)  return 18;
  if (miles <= 5)  return 14;
  if (miles <= 8)  return 10;
  if (miles <= 12) return 6;
  if (miles <= 20) return 3;
  return 1;
}

/* ── Score: waterfront quality (0–25) ── */
function scoreWaterfront(type, name) {
  const typeScores = {
    bay:    25, // Chesapeake Bay, ocean bays
    river:  19, // Mississippi, James, St. Croix
    lake:   17, // Lake Minnetonka, White Bear, etc.
    inlet:  15, // Lynnhaven, Lafayette, canals
    creek:  12,
    pond:   8
  };
  let base = typeScores[type] || 12;

  // Bonus for prestigious waterways
  const prestige = [
    'chesapeake', 'minnetonka', 'st. croix', 'croix',
    'james river', 'back bay', 'lynnhaven', 'bde maka ska',
    'lake harriet', 'white bear', 'christmas lake'
  ];
  const n = (name || '').toLowerCase();
  if (prestige.some(p => n.includes(p))) base = Math.min(25, base + 3);

  return base;
}

/* ── Distance label helper ── */
function distLabel(miles) {
  if (miles < 0.1) return '< 0.1 mi';
  if (miles < 1)   return (miles * 5280 / 1000).toFixed(1) + 'k ft';
  return miles.toFixed(1) + ' mi';
}

/* ── Distance CSS class ── */
function distClass(miles, type) {
  const thresholds = {
    airport: [15, 30],
    chinese: [3, 8],
    grocery: [5, 12]
  };
  const [close, medium] = thresholds[type] || [5, 15];
  if (miles <= close)  return 'close';
  if (miles <= medium) return 'medium';
  return 'far';
}

/* ── Score color CSS class ── */
function scoreClass(score) {
  if (score >= 80) return 'score-excellent';
  if (score >= 65) return 'score-good';
  if (score >= 50) return 'score-fair';
  return 'score-low';
}

/* ── Score bar color ── */
function scoreBarColor(score) {
  if (score >= 80) return '#059669';
  if (score >= 65) return '#0D9488';
  if (score >= 50) return '#D97706';
  return '#DC2626';
}

/* ── Main scoring function ── */
function scoreListing(listing, amenities) {
  const area = amenities[listing.area];
  if (!area) return { total: 0, components: {} };

  // Find nearest of each amenity type
  const nearestAirport  = findNearest(listing.lat, listing.lng, area.airports);
  const nearestChinese  = findNearest(listing.lat, listing.lng, area.chineseRestaurants);
  const nearestGrocery  = findNearest(listing.lat, listing.lng, area.asianGroceries);

  const sAirport  = scoreAirport(nearestAirport.distanceMiles);
  const sChinese  = scoreChineseFood(nearestChinese.distanceMiles);
  const sGrocery  = scoreAsianGrocery(nearestGrocery.distanceMiles);
  const sWater    = scoreWaterfront(listing.waterfrontType, listing.waterfrontName);

  const total = sAirport + sChinese + sGrocery + sWater;

  return {
    total,
    components: {
      airport: {
        score: sAirport,
        max: 25,
        miles: nearestAirport.distanceMiles,
        name: nearestAirport.point ? nearestAirport.point.name : '—',
        distLabel: distLabel(nearestAirport.distanceMiles),
        distClass: distClass(nearestAirport.distanceMiles, 'airport')
      },
      chinese: {
        score: sChinese,
        max: 25,
        miles: nearestChinese.distanceMiles,
        name: nearestChinese.point ? nearestChinese.point.name : '—',
        distLabel: distLabel(nearestChinese.distanceMiles),
        distClass: distClass(nearestChinese.distanceMiles, 'chinese')
      },
      grocery: {
        score: sGrocery,
        max: 25,
        miles: nearestGrocery.distanceMiles,
        name: nearestGrocery.point ? nearestGrocery.point.name : '—',
        distLabel: distLabel(nearestGrocery.distanceMiles),
        distClass: distClass(nearestGrocery.distanceMiles, 'grocery')
      },
      waterfront: {
        score: sWater,
        max: 25,
        type: listing.waterfrontType,
        name: listing.waterfrontName
      }
    },
    scoreClass: scoreClass(total),
    scoreBarColor: scoreBarColor(total)
  };
}

/* ── Format price ── */
function fmtPrice(n) {
  if (n >= 1000000) return '$' + (n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 2) + 'M';
  return '$' + (n / 1000).toFixed(0) + 'k';
}

/* ── Format sqft ── */
function fmtSqft(n) {
  return n.toLocaleString() + ' sqft';
}

/* ── Waterfront type label ── */
function wfLabel(type, name) {
  const labels = {
    bay:   '🌊 Bay / Sound',
    river: '🏞 River',
    lake:  '🏔 Lake',
    inlet: '⚓ Inlet / Canal'
  };
  return labels[type] || '💧 Waterfront';
}

/* ── Waterfront CSS class for gradient ── */
function wfClass(type) {
  const map = { bay: 'wf-bay', river: 'wf-river', lake: 'wf-lake', inlet: 'wf-inlet' };
  return map[type] || 'wf-lake';
}
