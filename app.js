
// Skycast — weather app using the free Open-Meteo APIs (no API key required).

const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const REVERSE_URL = "https://api.bigdatacloud.net/data/reverse-geocode-client";
const STORAGE_KEY = "skycast:last";
const DEFAULT_PLACE = { name: "London", admin: "England", country: "United Kingdom", lat: 51.5085, lon: -0.1257 };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const state = {
  unit: "C",
  place: null,
  data: null,
};

// ---------- Weather codes (WMO) ----------
const WEATHER = {
  0: ["Clear sky", "clear"],
  1: ["Mainly clear", "clear"],
  2: ["Partly cloudy", "partly"],
  3: ["Overcast", "cloudy"],
  45: ["Fog", "fog"],
  48: ["Rime fog", "fog"],
  51: ["Light drizzle", "rain"],
  53: ["Drizzle", "rain"],
  55: ["Heavy drizzle", "rain"],
  56: ["Freezing drizzle", "rain"],
  57: ["Freezing drizzle", "rain"],
  61: ["Light rain", "rain"],
  63: ["Rain", "rain"],
  65: ["Heavy rain", "rain"],
  66: ["Freezing rain", "rain"],
  67: ["Freezing rain", "rain"],
  71: ["Light snow", "snow"],
  73: ["Snow", "snow"],
  75: ["Heavy snow", "snow"],
  77: ["Snow grains", "snow"],
  80: ["Rain showers", "rain"],
  81: ["Rain showers", "rain"],
  82: ["Violent showers", "rain"],
  85: ["Snow showers", "snow"],
  86: ["Heavy snow showers", "snow"],
  95: ["Thunderstorm", "storm"],
  96: ["Thunderstorm, hail", "storm"],
  99: ["Thunderstorm, hail", "storm"],
};
const describe = (code) => WEATHER[code] || ["Unknown", "cloudy"];

// ---------- SVG icons ----------
const SUN = `
  <g stroke="#FDB813" stroke-width="3" stroke-linecap="round">
    <path d="M32 6v6M32 52v6M6 32h6M52 32h6M13.6 13.6l4.2 4.2M46.2 46.2l4.2 4.2M13.6 50.4l4.2-4.2M46.2 17.8l4.2-4.2"/>
  </g>
  <circle cx="32" cy="32" r="12" fill="#FDB813"/>`;
const MOON = `<path d="M40 10a22 22 0 1 0 14 34A18 18 0 0 1 40 10z" fill="#F4E9C1"/>`;
const CLOUD = (fill = "#FFFFFF") =>
  `<path d="M46 50H20a12 12 0 1 1 2.6-23.7A15 15 0 0 1 51 31.2 9.5 9.5 0 0 1 46 50z" fill="${fill}"/>`;

function icon(kind, isDay = true) {
  let body;
  switch (kind) {
    case "clear":
      body = isDay ? SUN : MOON;
      break;
    case "partly":
      body = `<g transform="translate(-10 -10) scale(0.75)">${isDay ? SUN : MOON}</g>${CLOUD("#F1F5F9")}`;
      break;
    case "cloudy":
      body = `<g transform="translate(-8 -8) scale(0.8)" opacity="0.7">${CLOUD("#CBD5E1")}</g>${CLOUD("#F1F5F9")}`;
      break;
    case "rain":
      body = `<g transform="translate(0 -6)">${CLOUD("#E2E8F0")}</g>
        <g stroke="#60A5FA" stroke-width="3" stroke-linecap="round"><path d="M24 50l-3 8M34 50l-3 8M44 50l-3 8"/></g>`;
      break;
    case "snow":
      body = `<g transform="translate(0 -6)">${CLOUD("#F8FAFC")}</g>
        <g fill="#E0F2FE"><circle cx="22" cy="54" r="2.6"/><circle cx="32" cy="58" r="2.6"/><circle cx="42" cy="54" r="2.6"/></g>`;
      break;
    case "storm":
      body = `<g transform="translate(0 -6)">${CLOUD("#94A3B8")}</g>
        <path d="M34 42l-8 12h7l-3 9 10-13h-7l4-8z" fill="#FACC15"/>`;
      break;
    case "fog":
      body = `<g transform="translate(0 -8)">${CLOUD("#E2E8F0")}</g>
        <g stroke="#E2E8F0" stroke-width="3" stroke-linecap="round"><path d="M14 50h36M20 57h30"/></g>`;
      break;
    default:
      body = CLOUD();
  }
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
}

// ---------- Helpers ----------
const toUnit = (c) => (state.unit === "F" ? c * 9 / 5 + 32 : c);
const fmtTemp = (c) => Math.round(toUnit(c));
const fmtWind = (kmh) => (state.unit === "F" ? `${Math.round(kmh * 0.621371)} mph` : `${Math.round(kmh)} km/h`);

function compass(deg) {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
}

function uvLabel(uv) {
  if (uv < 3) return "Low";
  if (uv < 6) return "Moderate";
  if (uv < 8) return "High";
  if (uv < 11) return "Very high";
  return "Extreme";
}

// Open-Meteo returns local times like "2026-10-22T14:30" (already in the location's timezone).
// Parse them as-is so we display the location's local time rather than the browser's.
function parseLocal(iso) {
  const [d, t = "00:00"] = iso.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [h, min] = t.split(":").map(Number);
  return new Date(y, m - 1, day, h, min);
}
const fmtClock = (iso) => parseLocal(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const fmtHour = (iso) => parseLocal(iso).toLocaleTimeString([], { hour: "numeric" });

function skyTheme(kind, isDay) {
  if (kind === "clear" || kind === "partly") return isDay ? "clear-day" : "clear-night";
  if (kind === "cloudy") return isDay ? "cloudy-day" : "cloudy-night";
  return kind; // rain, snow, storm, fog
}

function placeLabel(p) {
  return [p.name, p.admin && p.admin !== p.name ? p.admin : null, p.country].filter(Boolean).join(", ");
}

// ---------- Status ----------
function showStatus(message, loading = false) {
  const el = $("status");
  el.innerHTML = loading ? `<div class="spinner"></div>${message}` : message;
  el.hidden = false;
  if (loading) $("content").hidden = true;
}
const hideStatus = () => ($("status").hidden = true);

// ---------- API ----------
async function fetchWeather(place) {
  const params = new URLSearchParams({
    latitude: place.lat,
    longitude: place.lon,
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure",
    hourly: "temperature_2m,weather_code,precipitation_probability,is_day",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max",
    timezone: "auto",
    forecast_days: 7,
  });
  const res = await fetch(`${FORECAST_URL}?${params}`);
  if (!res.ok) throw new Error(`Forecast request failed (${res.status})`);
  return res.json();
}

async function searchCities(query) {
  const params = new URLSearchParams({ name: query, count: 6, language: "en", format: "json" });
  const res = await fetch(`${GEO_URL}?${params}`);
  if (!res.ok) return [];
  const json = await res.json();
  return (json.results || []).map((r) => ({
    name: r.name,
    admin: r.admin1,
    country: r.country,
    lat: r.latitude,
    lon: r.longitude,
  }));
}

async function reverseGeocode(lat, lon) {
  try {
    const params = new URLSearchParams({ latitude: lat, longitude: lon, localityLanguage: "en" });
    const res = await fetch(`${REVERSE_URL}?${params}`);
    const j = await res.json();
    return {
      name: j.city || j.locality || "Your location",
      admin: j.principalSubdivision,
      country: j.countryName,
      lat,
      lon,
    };
  } catch {
    return { name: "Your location", lat, lon };
  }
}

// ---------- Load & render ----------
async function loadPlace(place) {
  showStatus(`Loading weather for ${place.name}…`, true);
  try {
    const data = await fetchWeather(place);
    state.place = place;
    state.data = data;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(place)); } catch {}
    render();
    hideStatus();
    $("content").hidden = false;
  } catch (err) {
    console.error(err);
    showStatus("Couldn't load the weather. Check your connection and try again.");
  }
}

function render() {
  const { data, place } = state;
  if (!data) return;
  const c = data.current;
  const d = data.daily;
  const [label, kind] = describe(c.weather_code);
  const isDay = c.is_day === 1;

  document.body.dataset.sky = skyTheme(kind, isDay);
  document.title = `${fmtTemp(c.temperature_2m)}° ${place.name} · Skycast`;

  // Hero
  $("city").textContent = placeLabel(place);
  $("local-time").textContent = parseLocal(c.time).toLocaleString([], {
    weekday: "long", hour: "numeric", minute: "2-digit",
  });
  $("hero-icon").innerHTML = icon(kind, isDay);
  $("temp").textContent = fmtTemp(c.temperature_2m);
  $("condition").textContent = label;
  $("high").textContent = fmtTemp(d.temperature_2m_max[0]);
  $("low").textContent = fmtTemp(d.temperature_2m_min[0]);
  $("feels").textContent = fmtTemp(c.apparent_temperature);

  // Details
  $("humidity").textContent = `${c.relative_humidity_2m}%`;
  $("wind").textContent = fmtWind(c.wind_speed_10m);
  $("wind-dir").textContent = `from ${compass(c.wind_direction_10m)}`;
  const uv = d.uv_index_max[0] ?? 0;
  $("uv").textContent = Math.round(uv);
  $("uv-label").textContent = uvLabel(uv);
  $("pressure").textContent = Math.round(c.surface_pressure);
  $("sunrise").textContent = fmtClock(d.sunrise[0]);
  $("sunset").textContent = fmtClock(d.sunset[0]);

  renderHourly();
  renderDaily();
}

function renderHourly() {
  const h = state.data.hourly;
  const nowKey = state.data.current.time.slice(0, 13); // "YYYY-MM-DDTHH"
  let start = h.time.findIndex((t) => t.slice(0, 13) === nowKey);
  if (start < 0) start = 0;

  const items = [];
  for (let i = start; i < Math.min(start + 24, h.time.length); i++) {
    const [, kind] = describe(h.weather_code[i]);
    const pop = h.precipitation_probability[i];
    const isNow = i === start;
    items.push(`
      <div class="hour${isNow ? " now" : ""}">
        <span class="hour-time">${isNow ? "Now" : fmtHour(h.time[i])}</span>
        ${icon(kind, h.is_day[i] === 1)}
        <span class="hour-temp">${fmtTemp(h.temperature_2m[i])}°</span>
        <span class="hour-pop">${pop >= 10 ? `💧${pop}%` : ""}</span>
      </div>`);
  }
  $("hourly").innerHTML = items.join("");
  $("hourly").scrollLeft = 0;
}

function renderDaily() {
  const d = state.data.daily;
  const weekMin = Math.min(...d.temperature_2m_min);
  const weekMax = Math.max(...d.temperature_2m_max);
  const span = weekMax - weekMin || 1;

  $("daily").innerHTML = d.time
    .map((t, i) => {
      const [label, kind] = describe(d.weather_code[i]);
      const lo = d.temperature_2m_min[i];
      const hi = d.temperature_2m_max[i];
      const left = ((lo - weekMin) / span) * 100;
      const width = ((hi - lo) / span) * 100;
      const pop = d.precipitation_probability_max[i];
      const name = i === 0 ? "Today" : parseLocal(t).toLocaleDateString([], { weekday: "short" });
      return `
        <li class="day" title="${label}">
          <span class="day-name">${name}</span>
          ${icon(kind, true)}
          <span class="day-pop">${pop >= 10 ? `💧${pop}%` : ""}</span>
          <span class="day-min">${fmtTemp(lo)}°</span>
          <div class="range"><div class="range-fill" style="left:${left}%;width:${Math.max(width, 4)}%"></div></div>
          <span class="day-max">${fmtTemp(hi)}°</span>
        </li>`;
    })
    .join("");
}

// ---------- Search with suggestions ----------
function setupSearch() {
  const input = $("search-input");
  const list = $("suggestions");
  let results = [];
  let active = -1;
  let timer;
  let requestId = 0;

  const close = () => { list.hidden = true; active = -1; };

  const choose = (place) => {
    input.value = "";
    input.blur();
    close();
    loadPlace(place);
  };

  const draw = () => {
    if (!results.length) {
      list.innerHTML = `<li class="muted">No matching cities</li>`;
    } else {
      list.innerHTML = results
        .map((r, i) => `<li role="option" data-i="${i}" class="${i === active ? "active" : ""}">
          ${esc(r.name)}<small>${esc([r.admin, r.country].filter(Boolean).join(", "))}</small></li>`)
        .join("");
    }
    list.hidden = false;
  };

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { close(); return; }
    timer = setTimeout(async () => {
      const id = ++requestId;
      const found = await searchCities(q);
      if (id !== requestId) return; // a newer search superseded this one
      results = found;
      active = -1;
      draw();
    }, 250);
  });

  input.addEventListener("keydown", (e) => {
    if (list.hidden || !results.length) return;
    if (e.key === "ArrowDown") { active = (active + 1) % results.length; draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = (active - 1 + results.length) % results.length; draw(); e.preventDefault(); }
    else if (e.key === "Enter") { choose(results[Math.max(active, 0)]); e.preventDefault(); }
    else if (e.key === "Escape") { close(); }
  });

  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (li) { e.preventDefault(); choose(results[Number(li.dataset.i)]); }
  });

  input.addEventListener("blur", () => setTimeout(close, 100));
}

// ---------- Geolocation ----------
function locate() {
  if (!navigator.geolocation) {
    showStatus("Geolocation isn't supported by this browser.");
    return;
  }
  showStatus("Finding your location…", true);
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude, longitude } = pos.coords;
      loadPlace(await reverseGeocode(latitude, longitude));
    },
    () => {
      // Permission denied or unavailable — fall back to last/default place.
      if (state.data) { hideStatus(); $("content").hidden = false; }
      else loadPlace(DEFAULT_PLACE);
    },
    { timeout: 10000 }
  );
}

// ---------- Units ----------
function setupUnits() {
  const buttons = document.querySelectorAll(".unit-toggle button");
  const apply = (unit) => {
    state.unit = unit;
    buttons.forEach((b) => b.classList.toggle("active", b.dataset.unit === unit));
    try { localStorage.setItem(`${STORAGE_KEY}:unit`, unit); } catch {}
    render();
  };
  buttons.forEach((b) => b.addEventListener("click", () => apply(b.dataset.unit)));

  let saved = null;
  try { saved = localStorage.getItem(`${STORAGE_KEY}:unit`); } catch {}
  if (saved === "C" || saved === "F") apply(saved);
}

// ---------- Init ----------
function init() {
  setupUnits();
  setupSearch();
  $("locate-btn").addEventListener("click", locate);

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch {}
  if (saved && typeof saved.lat === "number") loadPlace(saved);
  else locate();
}

init();
