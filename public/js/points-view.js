import { STATUS_LABELS, inventoryCountLabel, photoCountLabel } from "./constants.js";

function createPointCard(point, handlers) {
  const entry = document.createElement("div");
  const button = document.createElement("button");
  const pin = document.createElement("span");
  const copy = document.createElement("span");
  const name = document.createElement("span");
  const reference = document.createElement("span");
  const status = document.createElement("span");
  const details = document.createElement("button");
  entry.className = "point-entry";
  button.type = "button";
  button.className = "point-card";
  button.dataset.id = point.id;
  pin.className = "point-pin";
  pin.textContent = "⌖";
  copy.className = "point-copy";
  name.className = "point-name";
  name.textContent = point.name;
  reference.className = "point-reference";
  reference.textContent = point.reference || (Number(point.lat).toFixed(5) + ", " + Number(point.lng).toFixed(5));
  status.className = "point-status " + point.status;
  status.textContent = STATUS_LABELS[point.status];
  copy.append(name, reference);
  button.append(pin, copy, status);
  button.addEventListener("click", function () { handlers.onSelect(point); });

  details.type = "button";
  details.className = "point-details-button";
  details.textContent = "Consultar ficha · " + inventoryCountLabel((point.inventory || []).length) +
    " · " + photoCountLabel((point.photos || []).length);
  details.addEventListener("click", function () { handlers.onOpenDetails(point.id); });
  entry.append(button, details);
  return entry;
}

export function renderPointList(elements, points, selectedId, handlers) {
  const query = elements.search.value.trim().toLocaleLowerCase("es");
  const selectedStatus = elements.statusFilter.value;
  const visible = points.filter(function (point) {
    const matchesSearch = !query ||
      (point.name + " " + (point.reference || "")).toLocaleLowerCase("es").includes(query);
    return matchesSearch && (selectedStatus === "all" || point.status === selectedStatus);
  });
  const activeCount = points.filter(function (point) { return point.status === "active"; }).length;
  elements.totalCount.textContent = String(points.length);
  elements.activeCount.textContent = String(activeCount);
  elements.visibleCount.textContent = String(visible.length);
  elements.mapCount.textContent = visible.length + (visible.length === 1 ? " puesto visible" : " puestos visibles");
  elements.pointList.replaceChildren();

  if (visible.length === 0) {
    const empty = document.createElement("div");
    const icon = document.createElement("span");
    const heading = document.createElement("strong");
    const copy = document.createElement("p");
    empty.className = "empty-state";
    icon.className = "empty-icon";
    icon.textContent = points.length === 0 ? "⌖" : "⌕";
    heading.textContent = points.length === 0 ? "Aún no hay puestos registrados" : "No se encontraron puestos";
    copy.textContent = points.length === 0
      ? "Agrega una ubicación o importa un archivo CSV para comenzar."
      : "Prueba con otro nombre o cambia los filtros.";
    empty.append(icon, heading, copy);
    elements.pointList.append(empty);
  } else {
    visible.forEach(function (point) {
      const card = createPointCard(point, handlers);
      card.querySelector(".point-card").classList.toggle("is-selected", point.id === selectedId);
      elements.pointList.append(card);
    });
  }
  return visible;
}
