import { apiRequest } from "./api.js";
import { parseCsvRows } from "./csv.js";

function normalizeHeader(value) {
  return value.replace(/^\uFEFF/, "").trim().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").replace(/[\s-]+/g, "_");
}

function findHeader(headers, names) {
  return headers.findIndex(function (header) { return names.includes(header); });
}

function parseIncidentDate(value, rowNumber) {
  const text = value.trim();
  if (!text) return "";
  const localDate = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const date = localDate
    ? localDate[3] + "-" + localDate[2].padStart(2, "0") + "-" + localDate[1].padStart(2, "0")
    : text;
  const timestamp = Date.parse(date + "T00:00:00.000Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(timestamp) ||
      new Date(timestamp).toISOString().slice(0, 10) !== date) {
    throw new Error("Revisa el registro " + rowNumber + ": la fecha debe ser válida (AAAA-MM-DD o DD/MM/AAAA).");
  }
  return date;
}

export function parseIncidentCsv(text) {
  const rows = parseCsvRows(text);
  const headers = rows[0].map(normalizeHeader);
  const latIndex = findHeader(headers, ["lat", "latitud", "latitude"]);
  const lngIndex = findHeader(headers, ["lng", "longitud", "longitude"]);
  const dateIndex = findHeader(headers, ["fecha", "date", "fecha_del_incidente"]);
  const typeIndex = findHeader(headers, [
    "tipo", "tipo_incidente", "tipo_de_incidente", "tipo_delito", "tipo_de_delito",
    "delito", "categoria", "category", "incident_type"
  ]);
  if (latIndex < 0 || lngIndex < 0) {
    throw new Error("El CSV de incidentes debe incluir las columnas lat y lng (o sus variantes en español).");
  }

  return rows.slice(1).map(function (values, rowIndex) {
    const latText = values[latIndex] || "";
    const lngText = values[lngIndex] || "";
    const lat = Number(latText);
    const lng = Number(lngText);
    if (!latText || !lngText || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
        !Number.isFinite(lng) || lng < -180 || lng > 180) {
      throw new Error("Revisa el registro " + (rowIndex + 2) + ": las coordenadas lat y lng no son válidas.");
    }
    const incident = { lat: lat, lng: lng };
    const date = dateIndex < 0 ? "" : parseIncidentDate(values[dateIndex] || "", rowIndex + 2);
    const type = typeIndex < 0 ? "" : (values[typeIndex] || "").trim();
    if (type.length > 100) {
      throw new Error("Revisa el registro " + (rowIndex + 2) + ": el tipo de incidente admite hasta 100 caracteres.");
    }
    if (date) incident.date = date;
    if (type) incident.type = type;
    return incident;
  });
}

export async function importIncidentsCsv(file) {
  const imported = parseIncidentCsv(await file.text());
  const incidents = await apiRequest({
    url: "/api/incidents",
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(imported)
  });
  return { incidents: incidents, count: imported.length };
}
