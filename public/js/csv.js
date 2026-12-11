import { createId } from "./constants.js";
import { apiRequest } from "./api.js";

export function parseCsv(text) {
  const rows = parseCsvRows(text);
  const headers = rows[0].map(function (value) { return value.replace(/^\uFEFF/, "").toLocaleLowerCase("es"); });
  const indexes = {
    name: headers.indexOf("name") !== -1 ? headers.indexOf("name") : headers.indexOf("nombre"),
    lat: headers.indexOf("lat") !== -1 ? headers.indexOf("lat") :
      (headers.indexOf("latitud") !== -1 ? headers.indexOf("latitud") : headers.indexOf("latitude")),
    lng: headers.indexOf("lng") !== -1 ? headers.indexOf("lng") :
      (headers.indexOf("longitud") !== -1 ? headers.indexOf("longitud") : headers.indexOf("longitude")),
    id: headers.indexOf("id"),
    status: headers.indexOf("status") !== -1 ? headers.indexOf("status") : headers.indexOf("estatus"),
    reference: headers.indexOf("reference") !== -1 ? headers.indexOf("reference") : headers.indexOf("referencia")
  };
  if (indexes.name < 0 || indexes.lat < 0 || indexes.lng < 0) {
    throw new Error("Faltan encabezados requeridos: nombre, lat y lng (o sus variantes en español).");
  }

  return rows.slice(1).map(function (values, rowIndex) {
    const name = values[indexes.name] || "";
    const lat = Number(values[indexes.lat]);
    const lng = Number(values[indexes.lng]);
    const rawStatus = indexes.status < 0 ? "active" : (values[indexes.status] || "active").toLocaleLowerCase("es");
    const statusMap = {
      active: "active", operativo: "active", operativa: "active",
      maintenance: "maintenance", mantenimiento: "maintenance",
      inactive: "inactive", inactivo: "inactive", inactiva: "inactive",
      "fuera de servicio": "inactive"
    };
    if (!name.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
        !Number.isFinite(lng) || lng < -180 || lng > 180 || !statusMap[rawStatus]) {
      throw new Error("Revisa el registro " + (rowIndex + 2) + ": nombre, coordenadas o estatus no válidos.");
    }
    return {
      id: indexes.id < 0 || !values[indexes.id] ? createId() : values[indexes.id],
      name: name.trim(),
      lat: lat,
      lng: lng,
      status: statusMap[rawStatus],
      reference: indexes.reference < 0 ? "" : (values[indexes.reference] || "").trim()
    };
  });
}

export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some(function (value) { return value !== ""; })) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error("El archivo contiene una celda con comillas sin cerrar.");
  row.push(cell.trim());
  if (row.some(function (value) { return value !== ""; })) rows.push(row);
  if (rows.length < 2) throw new Error("El CSV debe incluir encabezados y al menos un registro.");
  return rows;
}

export async function importCsv(file) {
  const imported = parseCsv(await file.text());
  const points = await apiRequest({
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(imported)
  });
  return { points: points, count: imported.length };
}

export function exportCsv(points) {
  const header = ["id", "nombre", "lat", "lng", "estatus", "referencia"];
  const rows = points.map(function (point) {
    return [point.id, point.name, point.lat, point.lng, point.status, point.reference || ""];
  });
  const csv = [header].concat(rows).map(function (row) {
    return row.map(function (value) {
      const text = String(value);
      return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }).join(",");
  }).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "puestos-geotecali.csv";
  link.click();
  URL.revokeObjectURL(url);
}
