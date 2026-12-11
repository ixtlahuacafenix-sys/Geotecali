export const STORAGE_KEY = "geotecali.points.v1";
export const MAP_CENTER = [19.569936, -99.7690603];
export const STATUS_LABELS = {
  active: "Operativo",
  maintenance: "En mantenimiento",
  inactive: "Fuera de servicio"
};

export function inventoryCountLabel(count) {
  return count + (count === 1 ? " artículo" : " artículos");
}

export function photoCountLabel(count) {
  return count + (count === 1 ? " foto" : " fotos");
}

export function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
  return "puesto-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function isValidPoint(point) {
  return point && typeof point.id === "string" && typeof point.name === "string" &&
    Number.isFinite(Number(point.lat)) && Number(point.lat) >= -90 && Number(point.lat) <= 90 &&
    Number.isFinite(Number(point.lng)) && Number(point.lng) >= -180 && Number(point.lng) <= 180 &&
    Object.prototype.hasOwnProperty.call(STATUS_LABELS, point.status);
}
