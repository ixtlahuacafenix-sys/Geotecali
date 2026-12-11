import { apiRequest, loadPoints } from "./api.js";
import { createId } from "./constants.js";
import { exportCsv, importCsv } from "./csv.js";
import { PointDetails } from "./details.js";
import { elements } from "./dom.js";
import { importIncidentsCsv } from "./incidents.js";
import { setupIncidentsImportDialog } from "./incidents-import.js";
import { setupReportDialog } from "./report-dialog.js";
import { createMap } from "./map.js";
import { renderPointList } from "./points-view.js";

let points = [];
let incidents = [];
let selectedId = null;
let isPicking = false;
let noticeTimer;
let mapController;
let detailsController;

function showNotice(message, isError = false) {
  window.clearTimeout(noticeTimer);
  elements.notice.textContent = message;
  elements.notice.hidden = false;
  elements.notice.classList.toggle("is-error", Boolean(isError));
  noticeTimer = window.setTimeout(function () { elements.notice.hidden = true; }, 6500);
}

function findPoint(pointId) {
  return points.find(function (point) { return point.id === pointId; });
}

function render() {
  const visible = renderPointList(elements, points, selectedId, {
    onSelect: focusPoint,
    onOpenDetails: openDetails
  });
  if (mapController) {
    mapController.render(visible);
  }
}

function focusPoint(point) {
  selectedId = point.id;
  elements.pointList.querySelectorAll(".point-card").forEach(function (card) {
    card.classList.toggle("is-selected", card.dataset.id === selectedId);
  });
  setDirectoryMenu(false);
  if (mapController) mapController.focusPoint(point);
}

function updatePoint(point) {
  points = points.map(function (item) { return item.id === point.id ? point : item; });
  render();
  return point;
}

function updateIncidentTypeFilterOptions() {
  const selected = elements.incidentTypeFilter.value;
  const types = new Map();
  let hasUntypedIncidents = false;
  incidents.forEach(function (incident) {
    const type = typeof incident.type === "string" ? incident.type.trim() : "";
    if (!type) {
      hasUntypedIncidents = true;
      return;
    }
    const normalized = type.toLocaleLowerCase("es");
    if (!types.has(normalized)) types.set(normalized, type);
  });
  elements.incidentTypeFilter.replaceChildren();
  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = "Todos los tipos";
  elements.incidentTypeFilter.append(allOption);
  Array.from(types.entries()).sort(function (left, right) {
    return left[1].localeCompare(right[1], "es");
  }).forEach(function (entry) {
    const option = document.createElement("option");
    option.value = "type:" + entry[0];
    option.textContent = entry[1];
    elements.incidentTypeFilter.append(option);
  });
  if (hasUntypedIncidents) {
    const option = document.createElement("option");
    option.value = "__missing_type__";
    option.textContent = "Sin tipo";
    elements.incidentTypeFilter.append(option);
  }
  elements.incidentTypeFilter.value = Array.from(elements.incidentTypeFilter.options)
    .some(function (option) { return option.value === selected; }) ? selected : "";
}

function updateHeatmapControlValues() {
  const radius = Number(elements.heatmapRadius.value);
  const intensity = Number(elements.heatmapIntensity.value);
  elements.heatmapRadiusValue.textContent = radius + " px";
  elements.heatmapIntensityValue.textContent = Math.round(intensity * 100) + "%";
}

function updateHeatmapFilters() {
  const radius = Number(elements.heatmapRadius.value);
  const intensity = Number(elements.heatmapIntensity.value);
  const dateFrom = elements.incidentDateFrom.value;
  const dateTo = elements.incidentDateTo.value;
  const typeFilter = elements.incidentTypeFilter.value;
  updateHeatmapControlValues();

  let filteredIncidents = [];
  if (dateFrom && dateTo && dateFrom > dateTo) {
    elements.heatmapFilterStatus.textContent = "La fecha inicial no puede ser posterior a la fecha final.";
  } else {
    filteredIncidents = incidents.filter(function (incident) {
      const date = typeof incident.date === "string" ? incident.date : "";
      if ((dateFrom || dateTo) && (!date || (dateFrom && date < dateFrom) || (dateTo && date > dateTo))) {
        return false;
      }
      const type = typeof incident.type === "string" ? incident.type.trim().toLocaleLowerCase("es") : "";
      if (typeFilter === "__missing_type__") return !type;
      if (typeFilter.startsWith("type:")) return type === typeFilter.slice(5);
      return true;
    });
    const filteredCount = filteredIncidents.length;
    const dateOmitted = dateFrom || dateTo
      ? incidents.filter(function (incident) { return !incident.date; }).length
      : 0;
    const typeOmitted = typeFilter && typeFilter !== "__missing_type__"
      ? incidents.filter(function (incident) { return !incident.type; }).length
      : 0;
    elements.heatmapFilterStatus.textContent =
      filteredCount + " de " + incidents.length + " incidentes incluidos." +
      (dateOmitted ? " " + dateOmitted + " sin fecha omitidos." : "") +
      (typeOmitted ? " " + typeOmitted + " sin tipo omitidos." : "");
  }
  if (mapController) {
    mapController.setHeatmap(filteredIncidents, elements.heatmapToggle.checked, {
      radius: radius,
      intensity: intensity
    });
  }
}

function updateIncidentsControl() {
  const canDisplayHeatmap = Boolean(mapController && mapController.supportsHeatmap);
  elements.heatmapToggle.disabled = !canDisplayHeatmap || incidents.length === 0;
  if (incidents.length === 0) elements.heatmapToggle.checked = false;
  elements.heatmapControls.hidden = !canDisplayHeatmap || incidents.length === 0;
  elements.incidentsStatus.textContent = incidents.length
    ? incidents.length + (incidents.length === 1 ? " incidente cargado." : " incidentes cargados.")
    : "No hay incidentes cargados.";
  if (!canDisplayHeatmap) {
    elements.heatmapToggle.disabled = true;
    if (incidents.length) elements.incidentsStatus.textContent = "No se pudo cargar el complemento del mapa de calor.";
  }
  updateIncidentTypeFilterOptions();
  updateHeatmapFilters();
}

function openDetails(pointId) {
  const point = findPoint(pointId);
  if (!point) {
    showNotice("No se encontró el puesto seleccionado.", true);
    return;
  }
  detailsController.show(point);
}

function showPointDialog() {
  if (typeof elements.dialog.showModal === "function") elements.dialog.showModal();
  else elements.dialog.setAttribute("open", "");
  elements.name.focus();
}

function openPointDialog(location) {
  elements.form.reset();
  elements.formError.hidden = true;
  if (location) {
    elements.lat.value = location.lat.toFixed(6);
    elements.lng.value = location.lng.toFixed(6);
  }
  showPointDialog();
}

function closePointDialog() {
  setPicking(false);
  if (typeof elements.dialog.close === "function") elements.dialog.close();
  else elements.dialog.removeAttribute("open");
}

function setPicking(enabled) {
  isPicking = enabled;
  elements.addPointButton.classList.toggle("is-picking", enabled);
  elements.addPointButton.setAttribute("aria-pressed", String(enabled));
  elements.addPointIcon.textContent = enabled ? "×" : "＋";
  elements.addPointLabel.textContent = enabled ? "Cancelar selección" : "Agregar puesto";
  elements.mapHint.textContent = enabled
    ? "MODO DE SELECCIÓN · Haz clic en el mapa para ubicar el puesto"
    : "Selecciona un puesto o activa Agregar puesto para marcar su ubicación";
  if (mapController) mapController.setPicking(enabled);
}

function setDirectoryMenu(open) {
  const toggle = document.getElementById("directory-menu-toggle");
  const sidebar = document.getElementById("directory-sidebar");
  sidebar.classList.toggle("is-open", open);
  document.body.classList.toggle("is-directory-open", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Cerrar menú de puestos" : "Abrir menú de puestos");
}

function setMapMenu(open) {
  const toggle = document.getElementById("map-menu-toggle");
  const content = document.getElementById("map-layer-content");
  toggle.closest(".map-layer-control").classList.toggle("is-open", open);
  content.hidden = !open;
  toggle.setAttribute("aria-expanded", String(open));
}

async function savePoint(event) {
  event.preventDefault();
  const lat = Number(elements.lat.value);
  const lng = Number(elements.lng.value);
  if (!elements.form.reportValidity()) return;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    elements.formError.textContent = "Ingresa una latitud entre -90 y 90 y una longitud entre -180 y 180.";
    elements.formError.hidden = false;
    return;
  }

  const point = {
    id: createId(),
    name: elements.name.value.trim(),
    reference: elements.reference.value.trim(),
    lat: lat,
    lng: lng,
    status: elements.status.value
  };
  if (!point.name) {
    elements.formError.textContent = "Escribe el nombre del puesto.";
    elements.formError.hidden = false;
    return;
  }
  try {
    const result = await apiRequest({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(point)
    });
    points = result.points;
    selectedId = point.id;
    render();
    closePointDialog();
    if (mapController) mapController.focusPoint(point);
    showNotice("Puesto agregado y guardado en el servidor.");
  } catch (error) {
    console.error("No se pudo guardar el puesto:", error);
    elements.formError.textContent = error.message || "No se pudo guardar el puesto en el servidor.";
    elements.formError.hidden = false;
  }
}

async function handleImport(file) {
  try {
    const result = await importCsv(file);
    points = result.points;
    render();
    showNotice(result.count + (result.count === 1 ? " puesto importado." : " puestos importados."));
  } catch (error) {
    console.error("No se pudo importar el CSV:", error);
    showNotice(error.message || "No se pudo leer el archivo CSV.", true);
  } finally {
    elements.csvInput.value = "";
  }
}


function bindEvents() {
  document.getElementById("directory-menu-toggle").addEventListener("click", function () {
    const open = this.getAttribute("aria-expanded") !== "true";
    setDirectoryMenu(open);
  });
  document.getElementById("map-menu-toggle").addEventListener("click", function () {
    setMapMenu(this.getAttribute("aria-expanded") !== "true");
  });
  const mapTabs = Array.from(document.querySelectorAll(".map-tabs [role=tab]"));
  function selectMapTab(tab) {
    mapTabs.forEach(function (item) {
      const selected = item === tab;
      item.setAttribute("aria-selected", String(selected));
      item.tabIndex = selected ? 0 : -1;
      document.getElementById(item.getAttribute("aria-controls")).hidden = !selected;
    });
  }
  mapTabs.forEach(function (tab, index) {
    tab.addEventListener("click", function () { selectMapTab(tab); });
    tab.addEventListener("keydown", function (event) {
      let nextIndex;
      if (event.key === "ArrowRight") nextIndex = (index + 1) % mapTabs.length;
      else if (event.key === "ArrowLeft") nextIndex = (index + mapTabs.length - 1) % mapTabs.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = mapTabs.length - 1;
      else return;
      event.preventDefault();
      selectMapTab(mapTabs[nextIndex]);
      mapTabs[nextIndex].focus();
    });
  });
  document.getElementById("map-import-points").addEventListener("click", function () { elements.csvInput.click(); });
  document.getElementById("map-export-points").addEventListener("click", function () { exportCsv(points); });
  elements.heatmapToggle.addEventListener("change", updateHeatmapFilters);
  elements.incidentTypeFilter.addEventListener("change", updateHeatmapFilters);
  elements.incidentDateFrom.addEventListener("input", updateHeatmapFilters);
  elements.incidentDateTo.addEventListener("input", updateHeatmapFilters);
  elements.heatmapRadius.addEventListener("input", updateHeatmapControlValues);
  elements.heatmapRadius.addEventListener("change", updateHeatmapFilters);
  elements.heatmapIntensity.addEventListener("input", updateHeatmapControlValues);
  elements.heatmapIntensity.addEventListener("change", updateHeatmapFilters);
  document.addEventListener("click", function (event) {
    const sidebar = document.getElementById("directory-sidebar");
    const toggle = document.getElementById("directory-menu-toggle");
    if (sidebar.classList.contains("is-open") && !sidebar.contains(event.target) && !toggle.contains(event.target)) {
      setDirectoryMenu(false);
    }
    const mapMenu = document.querySelector(".map-layer-control");
    if (mapMenu.classList.contains("is-open") && !mapMenu.contains(event.target) && event.target !== elements.csvInput) {
      setMapMenu(false);
    }
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      setDirectoryMenu(false);
      setMapMenu(false);
    }
  });
  elements.addPointButton.addEventListener("click", function () {
    if (isPicking) {
      setPicking(false);
      showNotice("Selección de ubicación cancelada.");
      return;
    }
    if (!mapController) {
      showNotice("El mapa no está disponible. Revisa tu conexión a internet e inténtalo de nuevo.", true);
      return;
    }
    setPicking(true);
    mapController.invalidateSize();
    showNotice("Haz clic en el mapa para indicar la ubicación del puesto.");
  });
  document.getElementById("close-dialog").addEventListener("click", closePointDialog);
  document.getElementById("cancel-dialog").addEventListener("click", closePointDialog);
  document.getElementById("pick-location-button").addEventListener("click", function () {
    if (typeof elements.dialog.close === "function") elements.dialog.close();
    else elements.dialog.removeAttribute("open");
    setPicking(true);
    if (mapController) mapController.invalidateSize();
    showNotice("Haz clic en el mapa para completar las coordenadas.");
  });
  elements.form.addEventListener("submit", savePoint);
  elements.search.addEventListener("input", render);
  elements.statusFilter.addEventListener("change", render);
  document.getElementById("import-button").addEventListener("click", function () { elements.csvInput.click(); });
  elements.csvInput.addEventListener("change", function (event) {
    const file = event.target.files && event.target.files[0];
    if (file) handleImport(file);
  });
  document.getElementById("export-button").addEventListener("click", function () { exportCsv(points); });
  setupIncidentsImportDialog({
    onSuccess: function (result) {
      incidents = result.incidents;
      elements.incidentTypeFilter.value = "";
      elements.incidentDateFrom.value = "";
      elements.incidentDateTo.value = "";
      elements.heatmapToggle.checked = incidents.length > 0;
      updateIncidentsControl();
      showNotice(result.count + (result.count === 1 ? " incidente importado." : " incidentes importados.") +
        " El mapa de calor está " + (incidents.length ? "activo." : "sin datos."));
    }
  });
  setupReportDialog({
    captureMapImage: function (captureOptions) {
      if (!mapController) throw new Error("El mapa todavía no está disponible.");
      return mapController.captureReportMapImage(captureOptions);
    },
    onSuccess: function () {
      showNotice("Informe profesional generado y descargado correctamente.");
    }
  });
}

async function start() {
  detailsController = new PointDetails(elements, findPoint, updatePoint, function (pointId) {
    points = points.filter(function (point) { return point.id !== pointId; });
    if (selectedId === pointId) selectedId = null;
    render();
  }, showNotice);
  mapController = createMap(function (location) {
    if (!isPicking) return;
    elements.lat.value = location.lat.toFixed(6);
    elements.lng.value = location.lng.toFixed(6);
    setPicking(false);
    showPointDialog();
  }, openDetails, function (pointId) {
    selectedId = pointId;
    elements.pointList.querySelectorAll(".point-card").forEach(function (card) {
      card.classList.toggle("is-selected", card.dataset.id === selectedId);
    });
  }, showNotice);
  bindEvents();
  render();
  updateIncidentsControl();
  if (mapController) {
    try {
      const localities = await apiRequest({ url: "/api/localities", method: "GET" });
      let edits = {};
      let customLocalities = { type: "FeatureCollection", totalReg: 0, features: [] };
      let deletedCodes = [];
      let localityColors = {};
      let localityLabels = {};
      let editable = true;
      let colorsEditable = true;
      try {
        const results = await Promise.all([
          apiRequest({ url: "/api/locality-edits", method: "GET" }),
          apiRequest({ url: "/api/custom-localities", method: "GET" }),
          apiRequest({ url: "/api/locality-deletions", method: "GET" }),
          apiRequest({ url: "/api/locality-labels", method: "GET" })
        ]);
        edits = results[0];
        customLocalities = results[1];
        deletedCodes = results[2];
        localityLabels = results[3];
      } catch (error) {
        editable = false;
        console.error("No se pudieron cargar las modificaciones o cambios de localidades:", error);
        showNotice("Los polígonos están disponibles, pero no se pueden modificar hasta reiniciar el servidor actualizado.", true);
      }
      try {
        const savedIncidents = await apiRequest({ url: "/api/incidents", method: "GET" });
        if (!Array.isArray(savedIncidents)) throw new Error("El servidor devolvió una lista de incidentes no válida.");
        incidents = savedIncidents;
        updateIncidentsControl();
      } catch (error) {
        console.error("No se pudieron cargar los incidentes:", error);
        showNotice(error.message || "No se pudieron cargar los incidentes.", true);
      }
      try {
        localityColors = await apiRequest({ url: "/api/locality-colors", method: "GET" });
      } catch (error) {
        colorsEditable = false;
        console.error("No se pudieron cargar los colores de polígonos:", error);
        showNotice(error.message || "No se pudieron cargar los colores de los polígonos.", true);
      }
      mapController.setLocalities(localities, edits, customLocalities, deletedCodes, localityColors,
        localityLabels, editable, colorsEditable);
    } catch (error) {
      console.error("No se pudieron cargar los polígonos de localidades:", error);
      document.getElementById("localities-status").textContent =
        "Capa no disponible. Reinicia el servidor y recarga.";
      document.getElementById("localities-status").classList.add("is-error");
      showNotice(error.message || "No se pudieron cargar los polígonos de localidades.", true);
    }
  }
  try {
    points = await loadPoints(showNotice);
    render();
  } catch (error) {
    console.error("No se pudieron cargar los puestos del servidor:", error);
    showNotice(error.message || "No se pudieron cargar los puestos. Verifica que el servidor Node.js esté disponible.", true);
  }
}

start();
