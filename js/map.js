// Map helpers (Leaflet + OpenStreetMap tiles, which show footpaths as red dashes).

const L = () => window.L;

export function makeMap(el, center, zoom = 14) {
  const map = L().map(el, { zoomControl: false, attributionControl: true }).setView([center.lat, center.lon], zoom);
  L().tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  L().control.zoom({ position: 'bottomright' }).addTo(map);
  return map;
}

export function pin(lat, lon, emoji, cls = '') {
  return L().marker([lat, lon], {
    icon: L().divIcon({ className: `pin ${cls}`, html: `<span>${emoji}</span>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
    keyboard: false,
  });
}

export function drawRoute(map, coords) {
  const group = L().layerGroup().addTo(map);
  L().polyline(coords, { color: '#fff', weight: 9, opacity: 0.9 }).addTo(group);
  L().polyline(coords, { color: '#2E7D4F', weight: 5, opacity: 1 }).addTo(group);
  // Little arrows so you know which way round to go.
  const step = Math.max(1, Math.floor(coords.length / 6));
  for (let i = step; i < coords.length - 1; i += step) {
    const [a, b] = [coords[i], coords[Math.min(coords.length - 1, i + 2)]];
    const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    L().marker(a, {
      icon: L().divIcon({ className: 'arrow', html: `<span style="transform:rotate(${angle}deg)">▲</span>`, iconSize: [16, 16], iconAnchor: [8, 8] }),
      interactive: false, keyboard: false,
    }).addTo(group);
  }
  return group;
}

export function fit(map, coords, pad = 30) {
  if (coords.length) map.fitBounds(L().latLngBounds(coords), { padding: [pad, pad] });
}

export function youAreHere(map) {
  const dot = L().circleMarker([0, 0], { radius: 8, color: '#fff', weight: 3, fillColor: '#2F80ED', fillOpacity: 1 });
  let added = false;
  return {
    move(lat, lon, follow) {
      dot.setLatLng([lat, lon]);
      if (!added) { dot.addTo(map); added = true; }
      if (follow) map.panTo([lat, lon], { animate: true });
    },
  };
}
