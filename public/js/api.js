import { STORAGE_KEY, isValidPoint } from "./constants.js";

export async function apiRequest(options = {}) {
  const response = await fetch(options.url || "/api/points", options);
  if (response.status === 405) {
    throw new Error("El servidor Node.js está ejecutando una versión anterior. Deténlo con Ctrl+C y vuelve a iniciar con npm start.");
  }
  if (response.status === 404 && options.url === "/api/localities") {
    throw new Error("El servidor todavía no incluye la capa de localidades. Deténlo con Ctrl+C, reinícialo con npm start y recarga la página.");
  }
  if (response.status === 404 && options.url === "/api/incidents") {
    throw new Error("El servidor todavía no incluye el mapa de calor. Deténlo con Ctrl+C, reinícialo con npm start y recarga la página.");
  }
  if (response.status === 404 && options.url === "/api/roads") {
    throw new Error("El servidor todavía no incluye la capa de calles. Deténlo con Ctrl+C, reinícialo con npm start y recarga la página.");
  }
  if (response.status === 404 && options.url &&
      (options.url.startsWith("/api/locality-edits") || options.url.startsWith("/api/custom-localities") ||
       options.url === "/api/locality-colors" || options.url.startsWith("/api/locality-labels"))) {
    throw new Error("El servidor todavía no incluye la edición, los colores y las etiquetas de polígonos. Deténlo con Ctrl+C, reinícialo con npm start y recarga la página.");
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error("El servidor devolvió una respuesta no válida.");
  }
  if (!response.ok) throw new Error(body.error || "No se pudo completar la solicitud.");
  return body;
}

export async function loadPoints(onNotice) {
  let points = await apiRequest({ method: "GET" });
  if (!Array.isArray(points)) throw new Error("El servidor devolvió una lista de puestos no válida.");

  if (points.length === 0) {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const legacyPoints = saved ? JSON.parse(saved) : [];
      if (Array.isArray(legacyPoints)) {
        const validLegacyPoints = legacyPoints.filter(isValidPoint);
        if (validLegacyPoints.length > 0) {
          points = await apiRequest({
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(validLegacyPoints)
          });
          localStorage.removeItem(STORAGE_KEY);
          onNotice("Los puestos guardados anteriormente en este navegador se copiaron al servidor.");
        }
      }
    } catch (error) {
      console.error("No se pudieron migrar los puestos guardados en este navegador:", error);
      onNotice("No se pudieron migrar los datos anteriores. Importa un CSV para recuperarlos.", true);
    }
  }
  return points;
}
