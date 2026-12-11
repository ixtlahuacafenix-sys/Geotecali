"use strict";

const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID, timingSafeEqual } = require("node:crypto");
const ReportGenerator = require("./report-generator.js");

const HOST = process.env.HOST || (process.env.RENDER === "true" ? "0.0.0.0" : "127.0.0.1");
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIRECTORY = process.env.DATA_DIRECTORY || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIRECTORY, "points.json");
const INCIDENTS_FILE = path.join(DATA_DIRECTORY, "incidents.json");
const LOCALITY_EDITS_FILE = path.join(DATA_DIRECTORY, "locality-edits.json");
const LOCALITY_DELETIONS_FILE = path.join(DATA_DIRECTORY, "locality-deletions.json");
const LOCALITY_COLORS_FILE = path.join(DATA_DIRECTORY, "locality-colors.json");
const LOCALITY_LABELS_FILE = path.join(DATA_DIRECTORY, "locality-labels.json");
const CUSTOM_LOCALITIES_FILE = path.join(DATA_DIRECTORY, "custom-localities.json");
const LOCALITY_SEED_DIRECTORY = process.env.LOCALITY_SEED_DIRECTORY || path.join(__dirname, "locality-seed");
const PHOTO_DIRECTORY = path.join(DATA_DIRECTORY, "photos");
const PUBLIC_DIRECTORY = path.join(__dirname, "public");
const AUTH_USERNAME = process.env.GEOTECALI_USERNAME || "";
const AUTH_PASSWORD = process.env.GEOTECALI_PASSWORD || "";
const AUTH_ENABLED = Boolean(AUTH_USERNAME && AUTH_PASSWORD);
const MAX_BODY_BYTES = 7 * 1024 * 1024;
const MAX_MAP_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_INCIDENTS = 50000;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const INEGI_LOCALITIES_URL = "https://gaia.inegi.org.mx/wscatgeo/v2/geo/localidades/pol/15/042";
const INEGI_ROADS_URL = "https://gaia.inegi.org.mx/wscatgeo/v2/geo/vialidades/15/042";
const STATUS_VALUES = new Set(["active", "maintenance", "inactive"]);

if ((AUTH_USERNAME || AUTH_PASSWORD) && (!AUTH_USERNAME || !AUTH_PASSWORD || AUTH_USERNAME.includes(":"))) {
  console.error("Configura GEOTECALI_USERNAME y GEOTECALI_PASSWORD correctamente.");
  process.exit(1);
}
if ((process.env.RENDER === "true" || process.env.NODE_ENV === "production") && !AUTH_ENABLED) {
  console.error("GEOTECALI_USERNAME y GEOTECALI_PASSWORD son obligatorios en producción.");
  process.exit(1);
}
const expectedUsernameHash = createHash("sha256").update(AUTH_USERNAME).digest();
const expectedPasswordHash = createHash("sha256").update(AUTH_PASSWORD).digest();
const PHOTO_TYPES = {
  "image/jpeg": { extension: "jpg", signature: function (buffer) {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  } },
  "image/png": { extension: "png", signature: function (buffer) {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  } },
  "image/webp": { extension: "webp", signature: function (buffer) {
    return buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP";
  } }
};
const STATIC_FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/vendor/html-to-image.js": ["node_modules/html-to-image/dist/html-to-image.js", "text/javascript; charset=utf-8"],
  "/vendor/leaflet-geoman.min.js": ["node_modules/@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.min.js", "text/javascript; charset=utf-8"],
  "/vendor/leaflet-geoman.css": ["node_modules/@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css", "text/css; charset=utf-8"],
  "/vendor/leaflet-heat.js": ["node_modules/leaflet.heat/dist/leaflet-heat.js", "text/javascript; charset=utf-8"]
};
const PUBLIC_CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8"
};

let writeQueue = Promise.resolve();
let incidentsWriteQueue = Promise.resolve();
let localityEditsWriteQueue = Promise.resolve();
let localityDeletionsWriteQueue = Promise.resolve();
let localityColorsWriteQueue = Promise.resolve();
let localityLabelsWriteQueue = Promise.resolve();
let customLocalitiesWriteQueue = Promise.resolve();
let localitiesCache = null;
let roadsCache = null;

async function readLocalityFile(file) {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return fs.readFile(path.join(LOCALITY_SEED_DIRECTORY, path.basename(file)), "utf8");
  }
}

async function readPoints() {
  try {
    const contents = await fs.readFile(DATA_FILE, "utf8");
    const points = JSON.parse(contents);
    if (!Array.isArray(points)) throw new Error("El archivo de datos debe contener una lista.");
    return points;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function writePoints(points) {
  await fs.mkdir(DATA_DIRECTORY, { recursive: true });
  const temporaryFile = path.join(DATA_DIRECTORY, ".points-" + randomUUID() + ".tmp");
  try {
    await fs.writeFile(temporaryFile, JSON.stringify(points, null, 2) + "\n", "utf8");
    await fs.rename(temporaryFile, DATA_FILE);
  } catch (error) {
    await fs.rm(temporaryFile, { force: true });
    throw error;
  }
}

function validateIncident(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.lat !== "number" || !Number.isFinite(value.lat) || value.lat < -90 || value.lat > 90 ||
      typeof value.lng !== "number" || !Number.isFinite(value.lng) || value.lng < -180 || value.lng > 180) {
    throw createHttpError(400, "Cada incidente debe tener coordenadas lat y lng válidas.");
  }
  const incident = { lat: value.lat, lng: value.lng };
  if (value.date !== undefined) {
    if (typeof value.date !== "string") {
      throw createHttpError(400, "La fecha del incidente debe usar el formato AAAA-MM-DD.");
    }
    const date = value.date.trim();
    if (date) {
      const timestamp = Date.parse(date + "T00:00:00.000Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(timestamp) ||
          new Date(timestamp).toISOString().slice(0, 10) !== date) {
        throw createHttpError(400, "La fecha del incidente debe ser válida y usar el formato AAAA-MM-DD.");
      }
    }
    if (date) incident.date = date;
  }
  if (value.type !== undefined) {
    if (typeof value.type !== "string" || value.type.trim().length > 100) {
      throw createHttpError(400, "El tipo de incidente debe tener hasta 100 caracteres.");
    }
    const type = value.type.trim();
    if (type) incident.type = type;
  }
  return incident;
}

async function readIncidents() {
  let contents;
  try {
    contents = await fs.readFile(INCIDENTS_FILE, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  let incidents;
  try {
    incidents = JSON.parse(contents);
  } catch (error) {
    console.error("No se pudieron leer los incidentes:", error);
    throw createHttpError(500, "El archivo de incidentes no es válido.");
  }
  if (!Array.isArray(incidents) || incidents.length > MAX_INCIDENTS) {
    throw createHttpError(500, "El archivo de incidentes no es válido.");
  }
  try {
    return incidents.map(validateIncident);
  } catch (error) {
    if (error.statusCode !== 400) throw error;
    throw createHttpError(500, "El archivo contiene coordenadas, fechas o tipos de incidentes no válidos.");
  }
}

function updateIncidents(incidents) {
  const operation = incidentsWriteQueue.then(async function () {
    await fs.mkdir(DATA_DIRECTORY, { recursive: true });
    const temporaryFile = path.join(DATA_DIRECTORY, ".incidents-" + randomUUID() + ".tmp");
    try {
      await fs.writeFile(temporaryFile, JSON.stringify(incidents, null, 2) + "\n", "utf8");
      await fs.rename(temporaryFile, INCIDENTS_FILE);
    } catch (error) {
      await fs.rm(temporaryFile, { force: true });
      throw error;
    }
    return incidents;
  });
  incidentsWriteQueue = operation.catch(function () {});
  return operation;
}

function updatePoints(updater) {
  const operation = writeQueue.then(async function () {
    const current = await readPoints();
    const updated = updater(current);
    await writePoints(updated);
    return updated;
  });
  writeQueue = operation.catch(function () {});
  return operation;
}

function validatePoint(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw createHttpError(400, "Cada puesto debe ser un objeto válido.");
  }
  const point = {
    id: typeof value.id === "string" ? value.id.trim() : "",
    name: typeof value.name === "string" ? value.name.trim() : "",
    reference: typeof value.reference === "string" ? value.reference.trim() : "",
    lat: value.lat,
    lng: value.lng,
    status: value.status,
    inventory: value.inventory === undefined ? [] : validateInventory(value.inventory),
    photos: []
  };
  if (!point.id || point.id.length > 100 || !point.name || point.name.length > 100 ||
      point.reference.length > 160 || typeof point.lat !== "number" || !Number.isFinite(point.lat) ||
      point.lat < -90 || point.lat > 90 || typeof point.lng !== "number" ||
      !Number.isFinite(point.lng) || point.lng < -180 || point.lng > 180 ||
      !STATUS_VALUES.has(point.status)) {
    throw createHttpError(400, "El puesto contiene un nombre, referencia, coordenada o estatus no válido.");
  }
  return point;
}

function validateInventory(value) {
  if (!Array.isArray(value) || value.length > 500) {
    throw createHttpError(400, "El inventario debe ser una lista de hasta 500 artículos.");
  }
  const ids = new Set();
  return value.map(function (item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw createHttpError(400, "Cada artículo del inventario debe ser válido.");
    }
    const entry = {
      id: typeof item.id === "string" ? item.id.trim() : "",
      name: typeof item.name === "string" ? item.name.trim() : "",
      quantity: item.quantity,
      unit: typeof item.unit === "string" ? item.unit.trim() : "",
      condition: typeof item.condition === "string" ? item.condition : "good",
      notes: typeof item.notes === "string" ? item.notes.trim() : "",
      image: item.image == null ? null : validateStoredPhoto(item.image)
    };
    if (!entry.id || entry.id.length > 100 || ids.has(entry.id) || !entry.name || entry.name.length > 100 ||
        typeof entry.quantity !== "number" || !Number.isFinite(entry.quantity) ||
        entry.quantity < 0 || entry.quantity > 1000000 || entry.unit.length > 30 ||
        !["good", "regular", "needs-attention"].includes(entry.condition) || entry.notes.length > 300) {
      throw createHttpError(400, "Revisa los nombres, cantidades y estados del inventario.");
    }
    ids.add(entry.id);
    return entry;
  });
}

function validateStoredPhoto(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw createHttpError(400, "La imagen del artículo no es válida.");
  }
  const photo = {
    id: typeof value.id === "string" ? value.id : "",
    name: validatePhotoName(value.name),
    url: typeof value.url === "string" ? value.url : ""
  };
  if (!/^[0-9a-f-]{36}$/.test(photo.id) ||
      !new RegExp("^/uploads/" + photo.id + "\\.(jpg|png|webp)$").test(photo.url)) {
    throw createHttpError(400, "La imagen del artículo no es válida.");
  }
  return photo;
}

function validatePhotoName(value) {
  if (typeof value !== "string") throw createHttpError(400, "El nombre de la foto no es válido.");
  const name = path.basename(value).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!name || name.length > 120) throw createHttpError(400, "El nombre de la foto no es válido.");
  return name;
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(body));
}

function hasValidCredentials(request) {
  const match = /^Basic\s+([A-Za-z0-9+/]+={0,2})$/i.exec(request.headers.authorization || "");
  if (!match) return false;
  const credentials = Buffer.from(match[1], "base64").toString("utf8");
  const separator = credentials.indexOf(":");
  if (separator < 0) return false;
  const usernameHash = createHash("sha256").update(credentials.slice(0, separator)).digest();
  const passwordHash = createHash("sha256").update(credentials.slice(separator + 1)).digest();
  const usernameMatches = timingSafeEqual(usernameHash, expectedUsernameHash);
  const passwordMatches = timingSafeEqual(passwordHash, expectedPasswordHash);
  return usernameMatches && passwordMatches;
}

function requireAuthentication(request, response) {
  if (!AUTH_ENABLED || hasValidCredentials(request)) return true;
  response.setHeader("WWW-Authenticate", 'Basic realm="GeoTecali", charset="UTF-8"');
  sendJson(response, 401, { error: "Se requiere autenticación para acceder a GeoTecali." });
  return false;
}

async function loadLocalities() {
  if (localitiesCache) return localitiesCache;
  const geojson = await fetchINEGIJson(INEGI_LOCALITIES_URL, "las localidades");
  const validCollection = geojson && geojson.type === "FeatureCollection" &&
    Array.isArray(geojson.features) && geojson.features.length > 0 &&
    geojson.totalReg === geojson.features.length &&
    geojson.features.every(function (feature) {
      return feature && feature.type === "Feature" && feature.properties &&
        typeof feature.properties.cvegeo === "string" &&
        typeof feature.properties.nom_loc === "string" && feature.geometry &&
        ["Polygon", "MultiPolygon"].includes(feature.geometry.type);
    });
  if (!validCollection) {
    throw createHttpError(502, "INEGI devolvió una capa de localidades incompleta o no válida.");
  }
  localitiesCache = geojson;
  return localitiesCache;
}

async function loadRoads() {
  if (roadsCache) return roadsCache;
  const geojson = await fetchINEGIJson(INEGI_ROADS_URL, "las vialidades");
  const validCollection = geojson && geojson.type === "FeatureCollection" &&
    Array.isArray(geojson.features) && geojson.features.length > 0 &&
    geojson.totalReg === geojson.features.length &&
    geojson.features.every(function (feature) {
      return feature && feature.type === "Feature" && feature.properties &&
        typeof feature.properties.cvegeo === "string" &&
        typeof feature.properties.nomvial === "string" &&
        feature.geometry && feature.geometry.type === "MultiLineString" &&
        Array.isArray(feature.geometry.coordinates) && feature.geometry.coordinates.length > 0 &&
        feature.geometry.coordinates.every(function (line) {
          return Array.isArray(line) && line.length >= 2 &&
            line.every(function (position) {
              return Array.isArray(position) && typeof position[0] === "number" &&
                Number.isFinite(position[0]) && position[0] >= -180 && position[0] <= 180 &&
                typeof position[1] === "number" && Number.isFinite(position[1]) &&
                position[1] >= -90 && position[1] <= 90;
            });
        });
    });
  if (!validCollection) {
    throw createHttpError(502, "INEGI devolvió una capa de vialidades incompleta o no válida.");
  }
  roadsCache = geojson;
  return roadsCache;
}

function validateLocalityGeometry(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !["Polygon", "MultiPolygon"].includes(value.type)) {
    throw createHttpError(400, "La geometría debe ser un polígono o multipolígono válido.");
  }
  let positionCount = 0;
  function validateRing(ring) {
    if (!Array.isArray(ring) || ring.length < 4) {
      throw createHttpError(400, "Cada contorno debe tener al menos cuatro coordenadas.");
    }
    positionCount += ring.length;
    if (positionCount > 100000) throw createHttpError(400, "El polígono tiene demasiadas coordenadas.");
    ring.forEach(function (position) {
      if (!Array.isArray(position) || position.length !== 2 ||
          typeof position[0] !== "number" || !Number.isFinite(position[0]) ||
          position[0] < -180 || position[0] > 180 ||
          typeof position[1] !== "number" || !Number.isFinite(position[1]) ||
          position[1] < -90 || position[1] > 90) {
        throw createHttpError(400, "El polígono contiene una coordenada no válida.");
      }
    });
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      throw createHttpError(400, "Cada contorno del polígono debe estar cerrado.");
    }
  }
  function validatePolygon(coordinates) {
    if (!Array.isArray(coordinates) || coordinates.length === 0 || coordinates.length > 10000) {
      throw createHttpError(400, "El polígono debe incluir contornos válidos.");
    }
    coordinates.forEach(validateRing);
  }
  if (value.type === "Polygon") {
    validatePolygon(value.coordinates);
  } else {
    if (!Array.isArray(value.coordinates) || value.coordinates.length === 0 ||
        value.coordinates.length > 10000) {
      throw createHttpError(400, "El multipolígono debe incluir polígonos válidos.");
    }
    value.coordinates.forEach(validatePolygon);
  }
  return value;
}

async function readLocalityEdits() {
  let contents;
  try {
    contents = await readLocalityFile(LOCALITY_EDITS_FILE);
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  let edits;
  try {
    edits = JSON.parse(contents);
  } catch (error) {
    console.error("No se pudieron leer las modificaciones de localidades:", error);
    throw createHttpError(500, "El archivo de modificaciones de localidades no es válido.");
  }
  if (!edits || typeof edits !== "object" || Array.isArray(edits)) {
    throw createHttpError(500, "El archivo de modificaciones de localidades no es válido.");
  }
  Object.keys(edits).forEach(function (code) {
    if (!/^[0-9A-Za-z-]{1,20}$/.test(code)) {
      throw createHttpError(500, "El archivo contiene una clave de localidad no válida.");
    }
    validateLocalityGeometry(edits[code]);
  });
  return edits;
}

function updateLocalityEdits(code, geometry) {
  const operation = localityEditsWriteQueue.then(async function () {
    const edits = await readLocalityEdits();
    if (geometry) edits[code] = geometry;
    else delete edits[code];
    await fs.mkdir(DATA_DIRECTORY, { recursive: true });
    const temporaryFile = path.join(DATA_DIRECTORY, ".locality-edits-" + randomUUID() + ".tmp");
    try {
      await fs.writeFile(temporaryFile, JSON.stringify(edits, null, 2) + "\n", "utf8");
      await fs.rename(temporaryFile, LOCALITY_EDITS_FILE);
    } catch (error) {
      await fs.rm(temporaryFile, { force: true });
      throw error;
    }
    return edits;
  });
  localityEditsWriteQueue = operation.catch(function () {});
  return operation;
}

async function readLocalityDeletions() {
  let contents;
  try {
    contents = await readLocalityFile(LOCALITY_DELETIONS_FILE);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  let codes;
  try {
    codes = JSON.parse(contents);
  } catch (error) {
    console.error("No se pudieron leer las localidades eliminadas:", error);
    throw createHttpError(500, "El archivo de localidades eliminadas no es válido.");
  }
  if (!Array.isArray(codes) || codes.length > 10000 ||
      codes.some(function (code) {
        return typeof code !== "string" || !/^[0-9A-Za-z-]{1,20}$/.test(code) ||
          code.startsWith("custom-");
      }) || new Set(codes).size !== codes.length) {
    throw createHttpError(500, "El archivo de localidades eliminadas no es válido.");
  }
  return codes;
}

function deleteLocality(code) {
  const operation = localityDeletionsWriteQueue.then(async function () {
    const codes = await readLocalityDeletions();
    if (!codes.includes(code)) {
      if (codes.length >= 10000) {
        throw createHttpError(409, "Ya se alcanzó el límite de localidades quitadas del mapa.");
      }
      codes.push(code);
    }
    await fs.mkdir(DATA_DIRECTORY, { recursive: true });
    const temporaryFile = path.join(DATA_DIRECTORY, ".locality-deletions-" + randomUUID() + ".tmp");
    try {
      await fs.writeFile(temporaryFile, JSON.stringify(codes, null, 2) + "\n", "utf8");
      await fs.rename(temporaryFile, LOCALITY_DELETIONS_FILE);
    } catch (error) {
      await fs.rm(temporaryFile, { force: true });
      throw error;
    }
    return codes;
  });
  localityDeletionsWriteQueue = operation.catch(function () {});
  return operation;
}

function validateLocalityColors(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.fill !== "string" || !/^#[0-9a-f]{6}$/i.test(value.fill) ||
      typeof value.stroke !== "string" || !/^#[0-9a-f]{6}$/i.test(value.stroke)) {
    throw createHttpError(400, "Los colores deben ser valores hexadecimales válidos.");
  }
  return { fill: value.fill.toLowerCase(), stroke: value.stroke.toLowerCase() };
}

async function readLocalityColors() {
  let contents;
  try {
    contents = await readLocalityFile(LOCALITY_COLORS_FILE);
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  let colors;
  try {
    colors = JSON.parse(contents);
  } catch (error) {
    console.error("No se pudieron leer los colores de localidades:", error);
    throw createHttpError(500, "El archivo de colores de localidades no es válido.");
  }
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) {
    throw createHttpError(500, "El archivo de colores de localidades no es válido.");
  }
  Object.keys(colors).forEach(function (code) {
    if (!/^[0-9A-Za-z-]{1,60}$/.test(code)) {
      throw createHttpError(500, "El archivo contiene un identificador de localidad no válido.");
    }
    try {
      validateLocalityColors(colors[code]);
    } catch (error) {
      if (error.statusCode !== 400) throw error;
      throw createHttpError(500, "El archivo de colores de localidades no es válido.");
    }
  });
  return colors;
}

function updateLocalityColor(code, colors) {
  const operation = localityColorsWriteQueue.then(async function () {
    const current = await readLocalityColors();
    if (colors) current[code] = colors;
    else delete current[code];
    await fs.mkdir(DATA_DIRECTORY, { recursive: true });
    const temporaryFile = path.join(DATA_DIRECTORY, ".locality-colors-" + randomUUID() + ".tmp");
    try {
      await fs.writeFile(temporaryFile, JSON.stringify(current, null, 2) + "\n", "utf8");
      await fs.rename(temporaryFile, LOCALITY_COLORS_FILE);
    } catch (error) {
      await fs.rm(temporaryFile, { force: true });
      throw error;
    }
    return current;
  });
  localityColorsWriteQueue = operation.catch(function () {});
  return operation;
}

function validateLocalityLabel(value) {
  const name = value && typeof value.name === "string" ? value.name.trim() : "";
  const position = value && value.position;
  const rotation = value && value.rotation;
  if (!name || name.length > 100 || !position || typeof position !== "object" ||
      !Number.isFinite(position.lat) || position.lat < -90 || position.lat > 90 ||
      !Number.isFinite(position.lng) || position.lng < -180 || position.lng > 180 ||
      !Number.isFinite(rotation) || rotation < -180 || rotation > 180) {
    throw createHttpError(400, "El nombre, la posición o el giro de la etiqueta no son válidos.");
  }
  return {
    name: name,
    position: { lat: position.lat, lng: position.lng },
    rotation: rotation
  };
}

async function readLocalityLabels() {
  let contents;
  try {
    contents = await readLocalityFile(LOCALITY_LABELS_FILE);
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  let saved;
  try {
    saved = JSON.parse(contents);
  } catch (error) {
    console.error("No se pudieron leer las etiquetas de localidades:", error);
    throw createHttpError(500, "El archivo de etiquetas de localidades no es válido.");
  }
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
    throw createHttpError(500, "El archivo de etiquetas de localidades no es válido.");
  }
  const labels = {};
  Object.keys(saved).forEach(function (code) {
    if (!/^[0-9A-Za-z-]{1,60}$/.test(code)) {
      throw createHttpError(500, "El archivo contiene un identificador de localidad no válido.");
    }
    try {
      labels[code] = validateLocalityLabel(saved[code]);
    } catch (error) {
      if (error.statusCode !== 400) throw error;
      throw createHttpError(500, "El archivo contiene una etiqueta de localidad no válida.");
    }
  });
  return labels;
}

function updateLocalityLabel(code, label) {
  const operation = localityLabelsWriteQueue.then(async function () {
    const labels = await readLocalityLabels();
    if (label) labels[code] = label;
    else delete labels[code];
    await fs.mkdir(DATA_DIRECTORY, { recursive: true });
    const temporaryFile = path.join(DATA_DIRECTORY, ".locality-labels-" + randomUUID() + ".tmp");
    try {
      await fs.writeFile(temporaryFile, JSON.stringify(labels, null, 2) + "\n", "utf8");
      await fs.rename(temporaryFile, LOCALITY_LABELS_FILE);
    } catch (error) {
      await fs.rm(temporaryFile, { force: true });
      throw error;
    }
    return labels;
  });
  localityLabelsWriteQueue = operation.catch(function () {});
  return operation;
}

function validateCustomLocality(value, includeId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw createHttpError(400, "La colonia debe ser un objeto válido.");
  }
  const locality = {
    id: includeId ? value.id : randomUUID(),
    name: typeof value.name === "string" ? value.name.trim() : "",
    geometry: validateLocalityGeometry(value.geometry)
  };
  if (includeId && (typeof locality.id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(locality.id))) {
    throw createHttpError(500, "El archivo contiene un identificador de colonia no válido.");
  }
  if (!locality.name || locality.name.length > 100) {
    throw createHttpError(400, "Escribe un nombre de colonia de hasta 100 caracteres.");
  }
  return locality;
}

function customLocalityFeature(locality) {
  return {
    type: "Feature",
    properties: {
      id: locality.id,
      cvegeo: "custom-" + locality.id,
      nom_loc: locality.name,
      ambito: "PERSONALIZADA",
      tipo_localidad: "personalizada"
    },
    geometry: locality.geometry
  };
}

async function readCustomLocalities() {
  let contents;
  try {
    contents = await readLocalityFile(CUSTOM_LOCALITIES_FILE);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  let localities;
  try {
    localities = JSON.parse(contents);
  } catch (error) {
    console.error("No se pudieron leer las colonias personalizadas:", error);
    throw createHttpError(500, "El archivo de colonias personalizadas no es válido.");
  }
  if (!Array.isArray(localities) || localities.length > 500) {
    throw createHttpError(500, "El archivo de colonias personalizadas no es válido.");
  }
  const ids = new Set();
  return localities.map(function (item) {
    const locality = validateCustomLocality(item, true);
    if (ids.has(locality.id)) throw createHttpError(500, "El archivo contiene colonias duplicadas.");
    ids.add(locality.id);
    return locality;
  });
}

function updateCustomLocalities(updater) {
  const operation = customLocalitiesWriteQueue.then(async function () {
    const current = await readCustomLocalities();
    const updated = updater(current);
    await fs.mkdir(DATA_DIRECTORY, { recursive: true });
    const temporaryFile = path.join(DATA_DIRECTORY, ".custom-localities-" + randomUUID() + ".tmp");
    try {
      await fs.writeFile(temporaryFile, JSON.stringify(updated, null, 2) + "\n", "utf8");
      await fs.rename(temporaryFile, CUSTOM_LOCALITIES_FILE);
    } catch (error) {
      await fs.rm(temporaryFile, { force: true });
      throw error;
    }
    return updated;
  });
  customLocalitiesWriteQueue = operation.catch(function () {});
  return operation;
}

async function fetchINEGIJson(url, subject) {
  let upstream;
  try {
    upstream = await fetch(url);
  } catch (error) {
    console.error("No se pudo consultar " + subject + " de INEGI:", error);
    throw createHttpError(502, "No se pudieron consultar " + subject + " de INEGI. Revisa tu conexión e inténtalo de nuevo.");
  }
  if (!upstream.ok) {
    throw createHttpError(502, "INEGI no pudo proporcionar " + subject + ".");
  }
  try {
    return await upstream.json();
  } catch (error) {
    console.error("INEGI devolvió una respuesta no válida para " + subject + ":", error);
    throw createHttpError(502, "INEGI devolvió datos no válidos para " + subject + ".");
  }
}

function readJsonBody(request) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    request.on("data", function (chunk) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(createHttpError(413, "La solicitud excede el tamaño permitido."));
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", function () {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(createHttpError(400, "El cuerpo de la solicitud debe ser JSON válido."));
      }
    });
    request.on("error", reject);
  });
}

async function handleIncidents(request, response) {
  if (request.method === "GET") {
    sendJson(response, 200, await readIncidents());
    return;
  }
  if (request.method === "PUT") {
    const body = await readJsonBody(request);
    if (!Array.isArray(body) || body.length > MAX_INCIDENTS) {
      throw createHttpError(400, "Los incidentes deben ser una lista de hasta " + MAX_INCIDENTS + " registros.");
    }
    const incidents = body.map(validateIncident);
    sendJson(response, 200, await updateIncidents(incidents));
    return;
  }
  response.setHeader("Allow", "GET, PUT");
  sendJson(response, 405, { error: "Método no permitido." });
}

async function serveStatic(pathname, request, response) {
  const uploadMatch = pathname.match(/^\/uploads\/([0-9a-f-]{36})\.(jpg|png|webp)$/);
  if (uploadMatch) {
    const contentTypes = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
    let content;
    try {
      content = await fs.readFile(path.join(PHOTO_DIRECTORY, uploadMatch[1] + "." + uploadMatch[2]));
    } catch (error) {
      if (error.code === "ENOENT") {
        sendJson(response, 404, { error: "No se encontró la fotografía." });
        return;
      }
      throw error;
    }
    response.writeHead(200, {
      "Content-Type": contentTypes[uploadMatch[2]],
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(request.method === "HEAD" ? undefined : content);
    return;
  }
  const file = STATIC_FILES[pathname];
  if (file) {
    const content = await fs.readFile(path.join(__dirname, file[0]));
    response.writeHead(200, {
      "Content-Type": file[1],
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(request.method === "HEAD" ? undefined : content);
    return;
  }

  if (!pathname.startsWith("/js/") && !pathname.startsWith("/partials/")) {
    sendJson(response, 404, { error: "No se encontró el recurso solicitado." });
    return;
  }
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendJson(response, 400, { error: "La ruta solicitada no es válida." });
    return;
  }
  const relativePath = decodedPath.slice(1);
  const filePath = path.resolve(PUBLIC_DIRECTORY, relativePath);
  if (!filePath.startsWith(PUBLIC_DIRECTORY + path.sep)) {
    sendJson(response, 404, { error: "No se encontró el recurso solicitado." });
    return;
  }
  let content;
  try {
    const stats = await fs.stat(filePath);
    if (!stats.isFile()) {
      sendJson(response, 404, { error: "No se encontró el recurso solicitado." });
      return;
    }
    content = await fs.readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      sendJson(response, 404, { error: "No se encontró el recurso solicitado." });
      return;
    }
    throw error;
  }
  const contentType = PUBLIC_CONTENT_TYPES[path.extname(filePath).toLowerCase()];
  if (!contentType) {
    sendJson(response, 404, { error: "No se encontró el recurso solicitado." });
    return;
  }
  response.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(request.method === "HEAD" ? undefined : content);
}

async function readPhotoUpload(request) {
  const body = await readJsonBody(request);
  const type = PHOTO_TYPES[body && body.type];
  if (!type || typeof body.data !== "string" || body.data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 8) {
    throw createHttpError(400, "Usa una foto JPG, PNG o WebP de hasta 5 MB.");
  }
  const match = body.data.match(/^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[1] !== body.type || match[2].length % 4 !== 0) {
    throw createHttpError(400, "No se pudo leer el archivo de imagen.");
  }
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > MAX_PHOTO_BYTES || !type.signature(buffer)) {
    throw createHttpError(400, "El contenido no coincide con una imagen JPG, PNG o WebP válida.");
  }

  return {
    buffer: buffer,
    name: validatePhotoName(body.name),
    extension: type.extension
  };
}

async function savePhoto(request, pointId, response) {
  const upload = await readPhotoUpload(request);
  const photoId = randomUUID();
  const filename = photoId + "." + upload.extension;
  await fs.mkdir(PHOTO_DIRECTORY, { recursive: true });
  const photoPath = path.join(PHOTO_DIRECTORY, filename);
  await fs.writeFile(photoPath, upload.buffer, { flag: "wx" });
  const photo = { id: photoId, name: upload.name, url: "/uploads/" + filename };
  try {
    await updatePoints(function (current) {
      const index = current.findIndex(function (point) { return point.id === pointId; });
      if (index < 0) throw createHttpError(404, "No se encontró el puesto.");
      const point = current[index];
      const photos = Array.isArray(point.photos) ? point.photos : [];
      if (photos.length >= 20) throw createHttpError(400, "Cada puesto puede tener hasta 20 fotos.");
      const updated = current.slice();
      updated[index] = Object.assign({}, point, { photos: photos.concat(photo) });
      return updated;
    });
  } catch (error) {
    await fs.rm(photoPath, { force: true });
    throw error;
  }
  sendJson(response, 201, { photo: photo });
}

async function saveInventoryPhoto(request, pointId, itemId, response) {
  const upload = await readPhotoUpload(request);
  const photoId = randomUUID();
  const filename = photoId + "." + upload.extension;
  await fs.mkdir(PHOTO_DIRECTORY, { recursive: true });
  const photoPath = path.join(PHOTO_DIRECTORY, filename);
  await fs.writeFile(photoPath, upload.buffer, { flag: "wx" });
  const photo = { id: photoId, name: upload.name, url: "/uploads/" + filename };
  let previousPhoto;
  try {
    await updatePoints(function (current) {
      const pointIndex = current.findIndex(function (point) { return point.id === pointId; });
      if (pointIndex < 0) throw createHttpError(404, "No se encontró el puesto.");
      const point = current[pointIndex];
      const inventory = Array.isArray(point.inventory) ? point.inventory.slice() : [];
      const itemIndex = inventory.findIndex(function (item) { return item.id === itemId; });
      if (itemIndex < 0) throw createHttpError(404, "Guarda primero el artículo del inventario.");
      previousPhoto = inventory[itemIndex].image || null;
      inventory[itemIndex] = Object.assign({}, inventory[itemIndex], { image: photo });
      const updated = current.slice();
      updated[pointIndex] = Object.assign({}, point, { inventory: inventory });
      return updated;
    });
  } catch (error) {
    await fs.rm(photoPath, { force: true });
    throw error;
  }
  if (previousPhoto) {
    await fs.rm(path.join(PHOTO_DIRECTORY, path.basename(previousPhoto.url)), { force: true });
  }
  sendJson(response, 201, { image: photo });
}

async function deleteInventoryPhoto(pointId, itemId, response) {
  let removedPhoto;
  await updatePoints(function (current) {
    const pointIndex = current.findIndex(function (point) { return point.id === pointId; });
    if (pointIndex < 0) throw createHttpError(404, "No se encontró el puesto.");
    const point = current[pointIndex];
    const inventory = Array.isArray(point.inventory) ? point.inventory.slice() : [];
    const itemIndex = inventory.findIndex(function (item) { return item.id === itemId; });
    if (itemIndex < 0 || !inventory[itemIndex].image) {
      throw createHttpError(404, "El artículo no tiene una imagen.");
    }
    removedPhoto = inventory[itemIndex].image;
    inventory[itemIndex] = Object.assign({}, inventory[itemIndex], { image: null });
    const updated = current.slice();
    updated[pointIndex] = Object.assign({}, point, { inventory: inventory });
    return updated;
  });
  await fs.rm(path.join(PHOTO_DIRECTORY, path.basename(removedPhoto.url)), { force: true });
  sendJson(response, 200, { imageId: removedPhoto.id });
}

async function deletePhoto(pointId, photoId, response) {
  let removedPhoto;
  await updatePoints(function (current) {
    const index = current.findIndex(function (point) { return point.id === pointId; });
    if (index < 0) throw createHttpError(404, "No se encontró el puesto.");
    const point = current[index];
    const photos = Array.isArray(point.photos) ? point.photos : [];
    removedPhoto = photos.find(function (photo) { return photo.id === photoId; });
    if (!removedPhoto) throw createHttpError(404, "No se encontró la foto.");
    const updated = current.slice();
    updated[index] = Object.assign({}, point, {
      photos: photos.filter(function (photo) { return photo.id !== photoId; })
    });
    return updated;
  });
  const filename = path.basename(removedPhoto.url);
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(filename)) {
    throw createHttpError(500, "La ruta guardada de la foto no es válida.");
  }
  await fs.rm(path.join(PHOTO_DIRECTORY, filename), { force: true });
  sendJson(response, 200, { photoId: photoId });
}

async function deletePoint(pointId, response) {
  let photoFilenames = [];
  await updatePoints(function (current) {
    const point = current.find(function (item) { return item.id === pointId; });
    if (!point) throw createHttpError(404, "No se encontró el puesto.");
    photoFilenames = pointPhotoFilenames([point]);
    return current.filter(function (item) { return item.id !== pointId; });
  });
  await Promise.all(photoFilenames.map(function (filename) {
    return fs.rm(path.join(PHOTO_DIRECTORY, filename), { force: true });
  }));
  sendJson(response, 200, { pointId: pointId });
}

function pointPhotoFilenames(pointsToDelete) {
  const photoUrls = pointsToDelete.flatMap(function (point) {
    return (Array.isArray(point.photos) ? point.photos : [])
      .concat((Array.isArray(point.inventory) ? point.inventory : []).map(function (item) {
        return item.image;
      }).filter(Boolean))
      .map(function (photo) { return photo.url; })
      .filter(function (url) { return typeof url === "string"; });
  });
  return Array.from(new Set(photoUrls.map(function (url) {
    const filename = path.basename(url);
    if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(filename)) {
      throw createHttpError(500, "La ruta guardada de una foto no es válida.");
    }
    return filename;
  })));
}

async function deletePoints(request, response) {
  const body = await readJsonBody(request);
  if (!body || !Array.isArray(body.ids) || body.ids.length === 0 || body.ids.length > 10000 ||
      body.ids.some(function (id) { return typeof id !== "string" || !id.trim(); })) {
    throw createHttpError(400, "Selecciona entre 1 y 10,000 puestos para eliminar.");
  }
  const ids = body.ids.map(function (id) { return id.trim(); });
  if (new Set(ids).size !== ids.length) {
    throw createHttpError(400, "La selección contiene puestos duplicados.");
  }
  let photoFilenames = [];
  await updatePoints(function (current) {
    const idsToDelete = new Set(ids);
    const pointsToDelete = current.filter(function (point) { return idsToDelete.has(point.id); });
    if (pointsToDelete.length !== ids.length) {
      throw createHttpError(404, "Algunos puestos seleccionados ya no existen. Actualiza la página e inténtalo de nuevo.");
    }
    photoFilenames = pointPhotoFilenames(pointsToDelete);
    return current.filter(function (point) { return !idsToDelete.has(point.id); });
  });
  await Promise.all(photoFilenames.map(function (filename) {
    return fs.rm(path.join(PHOTO_DIRECTORY, filename), { force: true });
  }));
  sendJson(response, 200, { deletedIds: ids });
}

async function handleLocalityEdits(request, response, localityCode) {
  if (!localityCode && request.method === "GET") {
    sendJson(response, 200, await readLocalityEdits());
    return;
  }
  if (localityCode && request.method === "PUT") {
    const body = await readJsonBody(request);
    const geometry = validateLocalityGeometry(body && body.geometry);
    const localities = await loadLocalities();
    if (!localities.features.some(function (feature) {
      return feature.properties.cvegeo === localityCode;
    })) {
      throw createHttpError(404, "No se encontró la localidad que quieres modificar.");
    }
    const edits = await updateLocalityEdits(localityCode, geometry);
    sendJson(response, 200, { cvegeo: localityCode, geometry: edits[localityCode] });
    return;
  }
  if (localityCode && request.method === "DELETE") {
    const edits = await readLocalityEdits();
    if (!Object.prototype.hasOwnProperty.call(edits, localityCode)) {
      throw createHttpError(404, "La localidad no tiene cambios guardados.");
    }
    await updateLocalityEdits(localityCode, null);
    sendJson(response, 200, { cvegeo: localityCode, restored: true });
    return;
  }
  response.setHeader("Allow", localityCode ? "PUT, DELETE" : "GET");
  sendJson(response, 405, { error: "Método no permitido." });
}

async function handleLocalityDeletions(request, response, localityCode) {
  if (!localityCode && request.method === "GET") {
    sendJson(response, 200, await readLocalityDeletions());
    return;
  }
  if (localityCode && request.method === "DELETE") {
    const localities = await loadLocalities();
    if (!localities.features.some(function (feature) {
      return feature.properties.cvegeo === localityCode;
    })) {
      throw createHttpError(404, "No se encontró la localidad de INEGI que quieres eliminar.");
    }
    await deleteLocality(localityCode);
    sendJson(response, 200, { cvegeo: localityCode, deleted: true });
    return;
  }
  response.setHeader("Allow", localityCode ? "DELETE" : "GET");
  sendJson(response, 405, { error: "Método no permitido." });
}

async function handleLocalityColors(request, response, localityCode) {
  if (!localityCode && request.method === "GET") {
    sendJson(response, 200, await readLocalityColors());
    return;
  }
  if (localityCode && (request.method === "PUT" || request.method === "DELETE")) {
    const isCustomLocality = localityCode.startsWith("custom-");
    const exists = isCustomLocality
      ? (await readCustomLocalities()).some(function (item) {
        return "custom-" + item.id === localityCode;
      })
      : (await loadLocalities()).features.some(function (feature) {
        return feature.properties.cvegeo === localityCode;
      });
    if (!exists) throw createHttpError(404, "No se encontró el polígono seleccionado.");

    if (request.method === "PUT") {
      const colors = validateLocalityColors(await readJsonBody(request));
      await updateLocalityColor(localityCode, colors);
      sendJson(response, 200, { cvegeo: localityCode, colors: colors });
    } else {
      await updateLocalityColor(localityCode, null);
      sendJson(response, 200, { cvegeo: localityCode, reset: true });
    }
    return;
  }
  response.setHeader("Allow", localityCode ? "PUT, DELETE" : "GET");
  sendJson(response, 405, { error: "Método no permitido." });
}

async function handleLocalityLabels(request, response, localityCode) {
  if (!localityCode && request.method === "GET") {
    sendJson(response, 200, await readLocalityLabels());
    return;
  }
  if (localityCode && (request.method === "PUT" || request.method === "DELETE")) {
    const isCustomLocality = localityCode.startsWith("custom-");
    const exists = isCustomLocality
      ? (await readCustomLocalities()).some(function (item) {
        return "custom-" + item.id === localityCode;
      })
      : (await loadLocalities()).features.some(function (feature) {
        return feature.properties.cvegeo === localityCode;
      });
    if (!exists) throw createHttpError(404, "No se encontró el polígono seleccionado.");

    if (request.method === "PUT") {
      const label = validateLocalityLabel(await readJsonBody(request));
      const labels = await updateLocalityLabel(localityCode, label);
      sendJson(response, 200, { cvegeo: localityCode, label: labels[localityCode] });
    } else {
      await updateLocalityLabel(localityCode, null);
      sendJson(response, 200, { cvegeo: localityCode, reset: true });
    }
    return;
  }
  response.setHeader("Allow", localityCode ? "PUT, DELETE" : "GET");
  sendJson(response, 405, { error: "Método no permitido." });
}

async function handleCustomLocalities(request, response, localityId) {
  if (!localityId && request.method === "GET") {
    const localities = await readCustomLocalities();
    sendJson(response, 200, {
      type: "FeatureCollection",
      totalReg: localities.length,
      features: localities.map(customLocalityFeature)
    });
    return;
  }
  if (!localityId && request.method === "POST") {
    const body = await readJsonBody(request);
    const locality = validateCustomLocality(body, false);
    const localities = await updateCustomLocalities(function (current) {
      if (current.length >= 500) throw createHttpError(409, "Ya se alcanzó el límite de 500 colonias personalizadas.");
      return current.concat(locality);
    });
    sendJson(response, 201, customLocalityFeature(localities[localities.length - 1]));
    return;
  }
  if (localityId && request.method === "PUT") {
    const body = await readJsonBody(request);
    const geometry = validateLocalityGeometry(body && body.geometry);
    let updatedLocality;
    await updateCustomLocalities(function (current) {
      const index = current.findIndex(function (item) { return item.id === localityId; });
      if (index < 0) throw createHttpError(404, "No se encontró la colonia personalizada.");
      updatedLocality = Object.assign({}, current[index], { geometry: geometry });
      const updated = current.slice();
      updated[index] = updatedLocality;
      return updated;
    });
    sendJson(response, 200, customLocalityFeature(updatedLocality));
    return;
  }
  if (localityId && request.method === "DELETE") {
    await updateCustomLocalities(function (current) {
      const updated = current.filter(function (item) { return item.id !== localityId; });
      if (updated.length === current.length) throw createHttpError(404, "No se encontró la colonia personalizada.");
      return updated;
    });
    sendJson(response, 200, { id: localityId, deleted: true });
    return;
  }
  response.setHeader("Allow", localityId ? "PUT, DELETE" : "GET, POST");
  sendJson(response, 405, { error: "Método no permitido." });
}

function decodeMapImage(dataUrl) {
  const match = typeof dataUrl === "string" &&
    /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match || match[1].length > 4 * Math.ceil(MAX_MAP_IMAGE_BYTES / 3)) {
    throw createHttpError(400, "La captura del mapa debe ser una imagen PNG válida de hasta 5 MB.");
  }
  const image = Buffer.from(match[1], "base64");
  if (image.length > MAX_MAP_IMAGE_BYTES || image.toString("base64") !== match[1] ||
      image.length < 33 || !image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      image.toString("ascii", 12, 16) !== "IHDR") {
    throw createHttpError(400, "La captura del mapa no es un PNG válido o supera el tamaño permitido.");
  }
  const width = image.readUInt32BE(16);
  const height = image.readUInt32BE(20);
  if (width < 1 || height < 1 || width > 10000 || height > 10000 || width * height > 30000000) {
    throw createHttpError(400, "Las dimensiones de la captura del mapa no son válidas.");
  }
  return image;
}

async function handleReportGeneration(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, 405, { error: "Método no permitido." });
    return;
  }

  try {
    const body = await readJsonBody(request);
    
    // Validar que se proporcionen secciones
    if (!Array.isArray(body.sections)) {
      throw createHttpError(400, "Se requiere un array de secciones.");
    }
    const includePoints = body.includePoints !== false;
    const mapImage = body.sections.includes("mapaGeografico") ? decodeMapImage(body.mapImage) : null;

    // Cargar datos necesarios
    const points = await readPoints();
    let incidents = await readIncidents();
    
    // Usar las mismas geometrías del mapa: localidades oficiales editadas y colonias personalizadas.
    const [localityGeoJson, localityEdits, customLocalities, deletedLocalities] = await Promise.all([
      loadLocalities(),
      readLocalityEdits(),
      readCustomLocalities(),
      readLocalityDeletions()
    ]);
    const deletedLocalityCodes = new Set(deletedLocalities);
    const localities = localityGeoJson.features
      .filter(function (feature) { return !deletedLocalityCodes.has(feature.properties.cvegeo); })
      .map(function (feature) {
        return localityEdits[feature.properties.cvegeo]
          ? Object.assign({}, feature, { geometry: localityEdits[feature.properties.cvegeo] })
          : feature;
      })
      .concat(customLocalities.map(customLocalityFeature));
    
    // Filtrar por tipo de incidente si se proporciona
    if (body.incidentType) {
      incidents = incidents.filter(i => i.type === body.incidentType);
    }
    
    // Calcular rango de fechas
    const dates = incidents
      .map(i => i.date)
      .filter(d => d && typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    
    const dateRange = {
      from: dates.length > 0 ? dates[0] : "N/A",
      to: dates.length > 0 ? dates[dates.length - 1] : "N/A"
    };

    // Preparar datos para el reporte
    const reportData = {
      incidents: incidents,
      points: includePoints ? points : [],
      localities: localities,
      mapImage: mapImage,
      sections: includePoints
        ? body.sections
        : body.sections.filter(function (section) { return section !== "puestosPoliciables"; }),
      dateRange: dateRange,
      title: body.title || "INFORME DE ANÁLISIS DE INCIDENTES",
      incidentType: body.incidentType || null
    };

    // Generar PDF
    const generator = new ReportGenerator({
      title: reportData.title,
      organization: "DSPDVT Ixtlahuaca",
      reportDate: new Date().toLocaleDateString("es-MX")
    });

    const pdfBuffer = await generator.generateReport(reportData);

    // Enviar PDF como descarga
    response.setHeader("Content-Type", "application/pdf");
    response.setHeader("Content-Disposition", 'attachment; filename="informe-incidentes.pdf"');
    response.setHeader("Content-Length", pdfBuffer.length);
    response.writeHead(200);
    response.end(pdfBuffer);
  } catch (error) {
    const statusCode = error.statusCode || 500;
    if (statusCode === 500) console.error("Error al generar el reporte:", error);
    sendJson(response, statusCode, {
      error: statusCode === 500 ? "Error interno del servidor." : error.message
    });
  }
}

async function handleApi(request, response, pointId, photoId, inventoryItemId) {
  if (inventoryItemId && request.method === "POST") {
    await saveInventoryPhoto(request, pointId, inventoryItemId, response);
    return;
  }
  if (inventoryItemId && request.method === "DELETE") {
    await deleteInventoryPhoto(pointId, inventoryItemId, response);
    return;
  }
  if (photoId && request.method === "DELETE") {
    await deletePhoto(pointId, photoId, response);
    return;
  }
  if (pointId && !photoId && !inventoryItemId && request.method === "DELETE") {
    await deletePoint(pointId, response);
    return;
  }
  if (!pointId && request.method === "DELETE") {
    await deletePoints(request, response);
    return;
  }
  if (pointId && !photoId && request.method === "POST") {
    await savePhoto(request, pointId, response);
    return;
  }
  if (pointId && !photoId && request.method === "PUT") {
    const body = await readJsonBody(request);
    const removedInventoryPhotos = [];
    const points = await updatePoints(function (current) {
      const index = current.findIndex(function (point) { return point.id === pointId; });
      if (index < 0) throw createHttpError(404, "No se encontró el puesto.");
      const existing = current[index];
      const updatedPoint = validatePoint(Object.assign({}, body, {
        id: existing.id,
        photos: undefined
      }));
      updatedPoint.photos = Array.isArray(existing.photos) ? existing.photos : [];
      const retainedImageUrls = new Set(updatedPoint.inventory.map(function (item) {
        return item.image && item.image.url;
      }).filter(Boolean));
      (Array.isArray(existing.inventory) ? existing.inventory : []).forEach(function (item) {
        if (item.image && !retainedImageUrls.has(item.image.url)) {
          removedInventoryPhotos.push(item.image.url);
        }
      });
      const updated = current.slice();
      updated[index] = updatedPoint;
      return updated;
    });
    await Promise.all(removedInventoryPhotos.map(function (url) {
      return fs.rm(path.join(PHOTO_DIRECTORY, path.basename(url)), { force: true });
    }));
    sendJson(response, 200, points.find(function (point) { return point.id === pointId; }));
    return;
  }
  if (!pointId && request.method === "GET") {
    sendJson(response, 200, await readPoints());
    return;
  }
  if (!pointId && request.method === "POST") {
    const point = validatePoint(await readJsonBody(request));
    const points = await updatePoints(function (current) {
      if (current.some(function (item) { return item.id === point.id; })) {
        throw createHttpError(409, "Ya existe un puesto con ese identificador.");
      }
      return current.concat(point);
    });
    sendJson(response, 201, { point: point, points: points });
    return;
  }
  if (!pointId && request.method === "PUT") {
    const body = await readJsonBody(request);
    if (!Array.isArray(body) || body.length > 10000) {
      throw createHttpError(400, "Se esperaba una lista de hasta 10,000 puestos.");
    }
    const imported = body.map(validatePoint);
    const ids = new Set();
    for (const point of imported) {
      if (ids.has(point.id)) throw createHttpError(400, "La lista contiene identificadores duplicados.");
      ids.add(point.id);
    }
    const points = await updatePoints(function (current) {
      const byId = new Map(current.map(function (point) { return [point.id, point]; }));
      imported.forEach(function (point) {
        const existing = byId.get(point.id);
        if (existing) {
          point.inventory = Array.isArray(existing.inventory) ? existing.inventory : [];
          point.photos = Array.isArray(existing.photos) ? existing.photos : [];
        }
        byId.set(point.id, point);
      });
      return Array.from(byId.values());
    });
    sendJson(response, 200, points);
    return;
  }
  response.setHeader("Allow", inventoryItemId ? "POST, DELETE" : photoId ? "DELETE" : pointId ? "PUT, POST, DELETE" : "GET, POST, PUT");
  sendJson(response, 405, { error: "Método no permitido." });
}

const server = http.createServer(async function (request, response) {
  try {
    const url = new URL(request.url, "http://" + (request.headers.host || "localhost"));
    if (url.pathname === "/health" && (request.method === "GET" || request.method === "HEAD")) {
      sendJson(response, 200, { status: "ok" });
      return;
    }
    if (!requireAuthentication(request, response)) return;
    const pointRoute = url.pathname.match(/^\/api\/points\/([^/]+)(?:\/photos(?:\/([^/]+))?|\/inventory\/([^/]+)\/photo)?$/);
    if (url.pathname === "/api/incidents") {
      await handleIncidents(request, response);
    } else if (url.pathname === "/api/localities") {
      if (request.method !== "GET") {
        response.setHeader("Allow", "GET");
        sendJson(response, 405, { error: "Método no permitido." });
      } else {
        sendJson(response, 200, await loadLocalities());
      }
    } else if (url.pathname === "/api/roads") {
      if (request.method !== "GET") {
        response.setHeader("Allow", "GET");
        sendJson(response, 405, { error: "Método no permitido." });
      } else {
        sendJson(response, 200, await loadRoads());
      }
    } else if (url.pathname === "/api/locality-deletions") {
      await handleLocalityDeletions(request, response, null);
    } else if (/^\/api\/localities\/[0-9A-Za-z-]{1,20}$/.test(url.pathname)) {
      await handleLocalityDeletions(request, response, url.pathname.slice("/api/localities/".length));
    } else if (url.pathname === "/api/locality-colors") {
      await handleLocalityColors(request, response, null);
    } else if (/^\/api\/locality-colors\/[0-9A-Za-z-]{1,60}$/.test(url.pathname)) {
      await handleLocalityColors(request, response, url.pathname.slice("/api/locality-colors/".length));
    } else if (url.pathname === "/api/locality-labels") {
      await handleLocalityLabels(request, response, null);
    } else if (/^\/api\/locality-labels\/[0-9A-Za-z-]{1,60}$/.test(url.pathname)) {
      await handleLocalityLabels(request, response, url.pathname.slice("/api/locality-labels/".length));
    } else if (url.pathname === "/api/locality-edits") {
      await handleLocalityEdits(request, response, null);
    } else if (/^\/api\/locality-edits\/[0-9A-Za-z-]{1,20}$/.test(url.pathname)) {
      await handleLocalityEdits(request, response, url.pathname.slice("/api/locality-edits/".length));
    } else if (url.pathname === "/api/custom-localities") {
      await handleCustomLocalities(request, response, null);
    } else if (/^\/api\/custom-localities\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.pathname)) {
      await handleCustomLocalities(request, response, url.pathname.slice("/api/custom-localities/".length));
    } else if (url.pathname === "/api/report") {
      await handleReportGeneration(request, response);
    } else if (url.pathname === "/api/points") {
      await handleApi(request, response, null, null);
    } else if (pointRoute) {
      let pointId;
      let photoId;
      let inventoryItemId;
      try {
        pointId = decodeURIComponent(pointRoute[1]);
        photoId = pointRoute[2] ? decodeURIComponent(pointRoute[2]) : null;
        inventoryItemId = pointRoute[3] ? decodeURIComponent(pointRoute[3]) : null;
      } catch {
        throw createHttpError(400, "El identificador de la ruta no es válido.");
      }
      await handleApi(request, response, pointId, photoId, inventoryItemId);
    } else if (request.method === "GET" || request.method === "HEAD") {
      await serveStatic(url.pathname, request, response);
    } else {
      response.setHeader("Allow", "GET, HEAD");
      sendJson(response, 405, { error: "Método no permitido." });
    }
  } catch (error) {
    const statusCode = error.statusCode || 500;
    if (statusCode === 500) console.error("Error al procesar la solicitud:", error);
    if (!response.headersSent) {
      sendJson(response, statusCode, {
        error: statusCode === 500 ? "Error interno del servidor." : error.message
      });
    } else {
      response.destroy(error);
    }
  }
});

server.listen(PORT, HOST, function () {
  console.log("GeoTecali disponible en http://" + HOST + ":" + PORT);
  console.log("Los puestos se guardan en " + DATA_FILE);
});

server.on("error", function (error) {
  console.error("No se pudo iniciar el servidor:", error);
  process.exitCode = 1;
});
