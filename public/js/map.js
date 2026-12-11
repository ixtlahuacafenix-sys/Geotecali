import { MAP_CENTER, STATUS_LABELS, inventoryCountLabel, photoCountLabel } from "./constants.js";
import { apiRequest } from "./api.js";
import { localityLabelAreas, rectangleFitsPolygon } from "./locality-labels.js";
import { fitReportMapImage, reportCapturePixelRatio } from "./report-map-image.js";

export function createMap(onPickLocation, onOpenDetails, onSelectPoint, onNotice) {
  const mapElement = document.getElementById("map");
  const exportMapImageButton = document.getElementById("export-map-image");
  const exportProgressDialog = document.getElementById("map-export-dialog");
  const exportProgress = document.getElementById("map-export-progress");
  const exportProgressValue = document.getElementById("map-export-progress-value");
  const exportProgressStatus = document.getElementById("map-export-status");
  if (!window.L) {
    document.getElementById("map-error").hidden = false;
    return null;
  }

  const map = L.map(mapElement, {
    zoomControl: false,
    zoomDelta: 0.25,
    zoomSnap: 0.25
  }).setView(MAP_CENTER, 13);
  exportMapImageButton.disabled = false;
  const markerLayer = L.layerGroup().addTo(map);
  const pointsToggle = document.getElementById("points-toggle");
  const mapCount = document.getElementById("map-count");
  let renderedPointCount = 0;
  function updateMapPointCount() {
    mapCount.textContent = pointsToggle.checked
      ? renderedPointCount + (renderedPointCount === 1 ? " puesto visible" : " puestos visibles")
      : "Puestos ocultos";
  }
  pointsToggle.addEventListener("change", function () {
    if (pointsToggle.checked) {
      markerLayer.addTo(map);
    } else {
      map.closePopup();
      map.removeLayer(markerLayer);
    }
    updateMapPointCount();
  });
  const heatmapLayer = typeof L.heatLayer === "function"
    ? L.heatLayer([], {
      radius: 32,
      blur: 24,
      maxZoom: 17,
      minOpacity: 0.2,
      max: 0.5,
      gradient: { 0.15: "#0b67ff", 0.4: "#00d26a", 0.65: "#ffeb00", 0.82: "#ff7a00", 1: "#e00021" }
    })
    : null;
  let heatmapActive = false;
  if (heatmapLayer) {
    const removeHeatmapLayer = heatmapLayer.onRemove;
    heatmapLayer.onRemove = function (layerMap) {
      if (this._frame) {
        L.Util.cancelAnimFrame(this._frame);
        this._frame = null;
      }
      removeHeatmapLayer.call(this, layerMap);
    };
  }
  const localitiesToggle = document.getElementById("localities-toggle");
  const roadsToggle = document.getElementById("roads-toggle");
  const roadsStatus = document.getElementById("roads-status");
  roadsToggle.disabled = false;
  const localityLabelsToggle = document.getElementById("locality-labels-toggle");
  const localityLabelSize = document.getElementById("locality-label-size");
  const localityLabelSizeValue = document.getElementById("locality-label-size-value");
  const localityLabelNameInput = document.getElementById("locality-label-name");
  const editLocalityLabelButton = document.getElementById("edit-locality-label");
  const saveLocalityLabelButton = document.getElementById("save-locality-label");
  const cancelLocalityLabelButton = document.getElementById("cancel-locality-label");
  const localityLabelContents = new WeakMap();
  const localityFeatures = new Map();
  const localityLayers = new Map();
  const editLocalityButton = document.getElementById("edit-locality");
  const saveLocalityButton = document.getElementById("save-locality");
  const cancelLocalityButton = document.getElementById("cancel-locality-edit");
  const restoreLocalityButton = document.getElementById("restore-locality");
  const deleteLocalityButton = document.getElementById("delete-locality");
  const localityEditStatus = document.getElementById("locality-edit-status");
  const localityFillColor = document.getElementById("locality-fill-color");
  const localityStrokeColor = document.getElementById("locality-stroke-color");
  const resetLocalityColorsButton = document.getElementById("reset-locality-colors");
  const newLocalityName = document.getElementById("new-locality-name");
  const drawLocalityButton = document.getElementById("draw-locality");
  const saveNewLocalityButton = document.getElementById("save-new-locality");
  const cancelNewLocalityButton = document.getElementById("cancel-new-locality");
  let localityOverrides = {};
  let localityColors = {};
  let localityLabelOverrides = {};
  let selectedLocalityCode = null;
  let isEditingLocality = false;
  let isEditingLocalityLabel = false;
  let isUpdatingLocality = false;
  let isDrawingLocality = false;
  let draftLocality = null;
  let canEditLocalities = false;
  let canEditLocalityColors = false;
  let canEditLocalityLabels = false;
  let localityLabelDraft = null;
  let activeLocalityLabelDrag = null;
  function updateLocalitiesStatus() {
    let customCount = 0;
    localityFeatures.forEach(function (feature) {
      if (feature.properties.tipo_localidad === "personalizada") customCount++;
    });
    document.getElementById("localities-status").textContent =
      (localityFeatures.size - customCount) + " localidades INEGI · " + customCount + " colonias propias";
  }
  function updateLocalityStyles() {
    localitiesLayer.eachLayer(function (layer) {
      layer.setStyle(localityStyle(layer.feature));
    });
    updateSelectionControls();
  }
  function defaultLocalityColors(feature) {
    const palette = [
      "#f2c879", "#a8c8ed", "#c7b2dd", "#a6d5bd", "#f2a89a", "#d7d48d",
      "#8fc9d0", "#e8b3c9", "#c8d3aa", "#b2c1e0", "#e5c4a4", "#b8d9c4"
    ];
    const code = feature.properties.cvegeo || feature.properties.nom_loc || "";
    let hash = 0;
    for (let index = 0; index < code.length; index++) hash = (hash * 31 + code.charCodeAt(index)) >>> 0;
    const custom = feature.properties.tipo_localidad === "personalizada";
    return {
      fill: custom ? "#bda7d6" : palette[hash % palette.length],
      stroke: "#20252b"
    };
  }
  function localityStyle(feature) {
    const code = feature.properties.cvegeo;
    const selected = code === selectedLocalityCode;
    const custom = feature.properties.tipo_localidad === "personalizada";
    const colors = localityColors[code] || defaultLocalityColors(feature);
    return {
      color: selected && !localityColors[code] ? "#f5cf72" : colors.stroke,
      weight: selected ? 3 : 1.5,
      opacity: 0.95,
      dashArray: null,
      fillColor: heatmapActive ? "#ffffff" : colors.fill,
      fillOpacity: heatmapActive ? 0.08 : selected ? 0.62 : custom ? 0.58 : 0.48
    };
  }
  function updateSelectionControls() {
    const feature = localityFeatures.get(selectedLocalityCode);
    const custom = feature && feature.properties.tipo_localidad === "personalizada";
    const colors = feature
      ? localityColors[selectedLocalityCode] || defaultLocalityColors(feature)
      : { fill: "#f2c879", stroke: "#20252b" };
    editLocalityButton.disabled = !canEditLocalities || !feature || isEditingLocality ||
      isEditingLocalityLabel || isUpdatingLocality;
    restoreLocalityButton.hidden = Boolean(custom);
    restoreLocalityButton.disabled = !canEditLocalities || !feature || isEditingLocality ||
      isEditingLocalityLabel || isUpdatingLocality || !localityOverrides[selectedLocalityCode];
    deleteLocalityButton.disabled = !feature || isEditingLocality || isEditingLocalityLabel || isUpdatingLocality;
    localityFillColor.value = colors.fill;
    localityStrokeColor.value = colors.stroke;
    localityFillColor.disabled = !feature || !canEditLocalityColors || isEditingLocality ||
      isEditingLocalityLabel || isUpdatingLocality;
    localityStrokeColor.disabled = !feature || !canEditLocalityColors || isEditingLocality ||
      isEditingLocalityLabel || isUpdatingLocality;
    resetLocalityColorsButton.disabled = !feature || !localityColors[selectedLocalityCode] ||
      !canEditLocalityColors || isEditingLocality || isEditingLocalityLabel || isUpdatingLocality;
    editLocalityLabelButton.disabled = !canEditLocalityLabels || !feature || isEditingLocality ||
      isEditingLocalityLabel || isUpdatingLocality;
    localityLabelNameInput.disabled = !isEditingLocalityLabel || isUpdatingLocality;
    saveLocalityLabelButton.hidden = !isEditingLocalityLabel;
    saveLocalityLabelButton.disabled = !isEditingLocalityLabel || isUpdatingLocality;
    cancelLocalityLabelButton.hidden = !isEditingLocalityLabel;
    cancelLocalityLabelButton.disabled = !isEditingLocalityLabel || isUpdatingLocality;
    drawLocalityButton.disabled = !canEditLocalities || Boolean(draftLocality) ||
      isEditingLocality || isEditingLocalityLabel || isUpdatingLocality;
    drawLocalityButton.textContent = isDrawingLocality ? "Cancelar dibujo" : "Dibujar polígono";
    newLocalityName.disabled = !canEditLocalities || isDrawingLocality || Boolean(draftLocality) ||
      isEditingLocality || isEditingLocalityLabel || isUpdatingLocality;
    saveNewLocalityButton.hidden = !draftLocality;
    saveNewLocalityButton.disabled = !draftLocality || isUpdatingLocality;
    cancelNewLocalityButton.hidden = !draftLocality;
    cancelNewLocalityButton.disabled = !draftLocality || isUpdatingLocality;
  }
  function bindLocality(feature, layer) {
    const code = feature.properties.cvegeo;
    localityLayers.set(code, layer);
    const popup = document.createElement("div");
    const name = document.createElement("strong");
    const type = document.createElement("p");
    name.className = "popup-title";
    type.className = "popup-meta";
    name.textContent = feature.properties.nom_loc;
    type.textContent = feature.properties.tipo_localidad === "personalizada"
      ? "Colonia personalizada"
      : "Localidad " + (feature.properties.ambito === "URBANO" ? "urbana" : "rural");
    popup.append(name, type);
    layer.bindPopup(popup);
    layer.on("tooltipopen pm:edit pm:markerdrag", function () {
      const fits = fitLocalityLabel(layer);
      attachLocalityLabelDrag(layer);
      return fits;
    });
    updateLocalityLabel(layer);
    layer.on("click", function (event) {
      if (isEditingLocality || isEditingLocalityLabel || isUpdatingLocality ||
          isDrawingLocality || draftLocality) return;
      if (document.body.classList.contains("is-picking")) {
        layer.closePopup();
        onPickLocation(event.latlng);
        return;
      }
      selectedLocalityCode = code;
      localitiesLayer.eachLayer(function (localityLayer) {
        localityLayer.setStyle(localityStyle(localityLayer.feature));
      });
      updateSelectionControls();
      localityEditStatus.textContent = feature.properties.nom_loc +
        (feature.properties.tipo_localidad === "personalizada"
          ? " · polígono propio"
          : localityOverrides[code]
            ? " · cambios guardados en polígono INEGI"
            : " · polígono base de INEGI");
    });
  }
  const localitiesLayer = L.geoJSON(null, {
    style: localityStyle,
    bubblingMouseEvents: false,
    onEachFeature: bindLocality
  });
  let roadsLoaded = false;
  const roadsLayer = L.geoJSON(null, {
    style: { color: "#284d69", weight: 2, opacity: 0.9, lineCap: "round", lineJoin: "round" },
    smoothFactor: 0.8,
    bubblingMouseEvents: false,
    onEachFeature: function (feature, layer) {
      const name = feature.properties && feature.properties.nomvial;
      if (typeof name === "string" && name.trim() && name.trim().toLowerCase() !== "ninguno") {
        layer.bindTooltip(name, { sticky: true, direction: "top" });
      } else {
        layer.options.interactive = false;
      }
    }
  });
  function getLocalityLabelValue(layer) {
    const code = layer.feature.properties.cvegeo;
    return isEditingLocalityLabel && selectedLocalityCode === code
      ? localityLabelDraft
      : localityLabelOverrides[code];
  }
  function getLocalityLabelContent(layer) {
    let content = localityLabelContents.get(layer);
    if (!content) {
      const wrapper = document.createElement("span");
      const text = document.createElement("span");
      const rotateHandle = document.createElement("button");
      wrapper.className = "locality-label-wrapper";
      text.className = "locality-label-text";
      rotateHandle.className = "locality-label-rotate-handle";
      rotateHandle.type = "button";
      rotateHandle.title = "Arrastra para girar la etiqueta";
      rotateHandle.setAttribute("aria-label", "Girar etiqueta");
      wrapper.append(text, rotateHandle);
      content = { wrapper: wrapper, text: text, rotateHandle: rotateHandle };
      localityLabelContents.set(layer, content);
    }
    const label = getLocalityLabelValue(layer);
    content.text.textContent = label ? label.name : layer.feature.properties.nom_loc;
    setLocalityLabelRotation(layer, label && label.rotation || 0);
    return content;
  }
  function setLocalityLabelRotation(layer, rotation) {
    const content = localityLabelContents.get(layer);
    if (!content) return;
    content.text.style.setProperty("--locality-label-rotation", rotation + "deg");
    const angle = (rotation - 90) * Math.PI / 180;
    const radius = Math.max(content.text.offsetWidth, content.text.offsetHeight) / 2 + 12;
    content.rotateHandle.style.left =
      (content.text.offsetWidth / 2 + Math.cos(angle) * radius) + "px";
    content.rotateHandle.style.top =
      (content.text.offsetHeight / 2 + Math.sin(angle) * radius) + "px";
  }
  function getProjectedLocalityPolygons(layer) {
    const latlngs = layer.getLatLngs();
    const polygons = layer.feature.geometry.type === "MultiPolygon" ? latlngs : [latlngs];
    return polygons.map(function (rings) {
      return rings.map(function (ring) {
        return ring.map(function (point) { return map.latLngToLayerPoint(point); });
      });
    });
  }
  function getLocalityLabelRectangle(element, text, rotation) {
    const position = L.DomUtil.getPosition(element);
    const width = text.offsetWidth;
    const height = text.offsetHeight;
    const radians = rotation * Math.PI / 180;
    const rotatedWidth = Math.abs(width * Math.cos(radians)) + Math.abs(height * Math.sin(radians));
    const rotatedHeight = Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians));
    const padding = Math.min(1, parseFloat(element.style.fontSize) * 0.1);
    return {
      left: position.x + (width - rotatedWidth) / 2 - padding,
      top: position.y + (height - rotatedHeight) / 2 - padding,
      right: position.x + (width + rotatedWidth) / 2 + padding,
      bottom: position.y + (height + rotatedHeight) / 2 + padding
    };
  }
  function localityLabelFitsAtCurrentPosition(layer) {
    const tooltip = layer.getTooltip();
    const element = tooltip && tooltip.getElement();
    if (!element) return false;
    const label = getLocalityLabelValue(layer);
    return rectangleFitsPolygon(
      getProjectedLocalityPolygons(layer),
      getLocalityLabelRectangle(element, localityLabelContents.get(layer).text,
        label && label.rotation || 0)
    );
  }
  function fitLocalityLabel(layer) {
    const tooltip = layer.getTooltip();
    const element = tooltip && tooltip.getElement();
    if (!element || !map.hasLayer(layer)) return;
    const projected = getProjectedLocalityPolygons(layer);
    const scale = Math.pow(2, Math.min(0, map.getZoom() - 13));
    const areas = localityLabelAreas(projected);
    const label = getLocalityLabelValue(layer);
    const content = localityLabelContents.get(layer);
    const anchors = label && label.position
      ? [map.latLngToLayerPoint(L.latLng(label.position.lat, label.position.lng))]
      : areas.reduce(function (all, area) { return all.concat(area.anchors); }, []);
    const rotation = label && label.rotation || 0;
    setLocalityLabelRotation(layer, rotation);
    let fits = false;
    for (let fontSize = Number(localityLabelSize.value);
      fontSize >= Number(localityLabelSize.min) && !fits;
      fontSize--) {
      const scaledFontSize = fontSize * scale;
      element.style.fontSize = scaledFontSize + "px";
      element.style.maxWidth = "none";
      for (const anchor of anchors) {
        tooltip.setLatLng(map.layerPointToLatLng(L.point(anchor.x, anchor.y)));
        if (rectangleFitsPolygon(projected, getLocalityLabelRectangle(element, content.text, rotation))) {
          fits = true;
          break;
        }
      }
    }
    element.style.visibility = fits ? "" : "hidden";
    setLocalityLabelRotation(layer, rotation);
    return fits;
  }
  function finishLocalityLabelDrag() {
    if (!activeLocalityLabelDrag) return;
    const element = activeLocalityLabelDrag.element;
    const pointerId = activeLocalityLabelDrag.pointerId;
    activeLocalityLabelDrag = null;
    if (element.hasPointerCapture && element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
    map.dragging.enable();
  }
  function normalizeLocalityLabelRotation(rotation) {
    return ((rotation + 180) % 360 + 360) % 360 - 180;
  }
  function attachLocalityLabelDrag(layer) {
    const tooltip = layer.getTooltip();
    const element = tooltip && tooltip.getElement();
    if (!element) return;
    const code = layer.feature.properties.cvegeo;
    const content = localityLabelContents.get(layer);
    element.classList.toggle("locality-label-editing",
      isEditingLocalityLabel && selectedLocalityCode === code);
    element.classList.toggle("leaflet-interactive",
      isEditingLocalityLabel && selectedLocalityCode === code);
    if (element.dataset.localityLabelDragBound) return;
    element.dataset.localityLabelDragBound = "true";
    element.addEventListener("pointerdown", function (event) {
      if (!isEditingLocalityLabel || selectedLocalityCode !== code || isUpdatingLocality) return;
      event.preventDefault();
      event.stopPropagation();
      const position = tooltip.getLatLng();
      const pointer = map.mouseEventToContainerPoint(event);
      const anchor = map.latLngToContainerPoint(position);
      activeLocalityLabelDrag = {
        element: element,
        pointerId: event.pointerId,
        mode: "move",
        lastPosition: L.latLng(position.lat, position.lng),
        pointerOffset: L.point(anchor.x - pointer.x, anchor.y - pointer.y)
      };
      map.dragging.disable();
      element.setPointerCapture(event.pointerId);
    });
    element.addEventListener("pointermove", function (event) {
      if (!activeLocalityLabelDrag || activeLocalityLabelDrag.element !== element ||
          activeLocalityLabelDrag.mode !== "move" ||
          activeLocalityLabelDrag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      const pointer = map.mouseEventToContainerPoint(event);
      const position = map.containerPointToLatLng(pointer.add(activeLocalityLabelDrag.pointerOffset));
      tooltip.setLatLng(position);
      if (localityLabelFitsAtCurrentPosition(layer)) {
        localityLabelDraft.position = { lat: position.lat, lng: position.lng };
        activeLocalityLabelDrag.lastPosition = position;
      } else {
        tooltip.setLatLng(activeLocalityLabelDrag.lastPosition);
      }
    });
    element.addEventListener("pointerup", function (event) {
      if (!activeLocalityLabelDrag || activeLocalityLabelDrag.element !== element ||
          activeLocalityLabelDrag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      finishLocalityLabelDrag();
    });
    element.addEventListener("pointercancel", finishLocalityLabelDrag);
    const rotateHandle = content.rotateHandle;
    if (rotateHandle.dataset.localityLabelRotateBound) return;
    rotateHandle.dataset.localityLabelRotateBound = "true";
    rotateHandle.addEventListener("pointerdown", function (event) {
      if (!isEditingLocalityLabel || selectedLocalityCode !== code || isUpdatingLocality) return;
      event.preventDefault();
      event.stopPropagation();
      const current = tooltip.getLatLng();
      const center = map.latLngToContainerPoint(current);
      const pointer = map.mouseEventToContainerPoint(event);
      activeLocalityLabelDrag = {
        element: rotateHandle,
        pointerId: event.pointerId,
        mode: "rotate",
        center: center,
        startRotation: localityLabelDraft.rotation,
        startPointerAngle: Math.atan2(pointer.y - center.y, pointer.x - center.x) * 180 / Math.PI
      };
      map.dragging.disable();
      rotateHandle.setPointerCapture(event.pointerId);
    });
    rotateHandle.addEventListener("pointermove", function (event) {
      if (!activeLocalityLabelDrag || activeLocalityLabelDrag.element !== rotateHandle ||
          activeLocalityLabelDrag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      const pointer = map.mouseEventToContainerPoint(event);
      const pointerAngle = Math.atan2(
        pointer.y - activeLocalityLabelDrag.center.y,
        pointer.x - activeLocalityLabelDrag.center.x
      ) * 180 / Math.PI;
      const delta = normalizeLocalityLabelRotation(
        pointerAngle - activeLocalityLabelDrag.startPointerAngle
      );
      const previousRotation = localityLabelDraft.rotation;
      localityLabelDraft.rotation = normalizeLocalityLabelRotation(
        activeLocalityLabelDrag.startRotation + delta
      );
      setLocalityLabelRotation(layer, localityLabelDraft.rotation);
      if (!fitLocalityLabel(layer)) {
        localityLabelDraft.rotation = previousRotation;
        setLocalityLabelRotation(layer, previousRotation);
        fitLocalityLabel(layer);
      } else {
        localityEditStatus.textContent =
          "Giro " + Math.round(localityLabelDraft.rotation) + "°; guarda para conservar los cambios.";
      }
    });
    rotateHandle.addEventListener("pointerup", function (event) {
      if (!activeLocalityLabelDrag || activeLocalityLabelDrag.element !== rotateHandle ||
          activeLocalityLabelDrag.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      finishLocalityLabelDrag();
    });
    rotateHandle.addEventListener("pointercancel", finishLocalityLabelDrag);
  }
  function updateLocalityLabelSize() {
    const scale = Math.pow(2, Math.min(0, map.getZoom() - 13));
    mapElement.style.setProperty("--locality-label-font-size", (Number(localityLabelSize.value) * scale) + "px");
    localityLabelSizeValue.textContent = localityLabelSize.value + " px";
    localitiesLayer.eachLayer(fitLocalityLabel);
  }
  async function captureMapImage() {
    if (!window.htmlToImage || typeof window.htmlToImage.toPng !== "function") {
      throw new Error("No se pudo cargar el exportador de imágenes.");
    }
    await new Promise(function (resolve) {
      window.requestAnimationFrame(resolve);
    });
    return window.htmlToImage.toPng(mapElement, {
      backgroundColor: "#e7ece8",
      cacheBust: true,
      pixelRatio: 2,
      filter: function (node) {
        return !node.classList || (!node.classList.contains("leaflet-control-zoom") &&
          !node.classList.contains("locality-label-rotate-handle"));
      }
    });
  }
  async function captureReportMapImage(options = {}) {
    if (!window.htmlToImage || typeof window.htmlToImage.toCanvas !== "function") {
      throw new Error("No se pudo cargar el exportador de imágenes.");
    }
    const pointMarkersVisible = map.hasLayer(markerLayer);
    const shouldShowPointMarkers = options.includePoints !== false;
    if (shouldShowPointMarkers !== pointMarkersVisible) {
      if (shouldShowPointMarkers) markerLayer.addTo(map);
      else map.removeLayer(markerLayer);
    }
    try {
      await new Promise(function (resolve) {
        window.requestAnimationFrame(resolve);
      });
      const canvas = await window.htmlToImage.toCanvas(mapElement, {
        backgroundColor: "#e7ece8",
        cacheBust: true,
        pixelRatio: reportCapturePixelRatio(mapElement.clientWidth, mapElement.clientHeight),
        filter: function (node) {
          return !node.classList || (!node.classList.contains("leaflet-control-zoom") &&
            !node.classList.contains("locality-label-rotate-handle"));
        }
      });
      return fitReportMapImage(canvas);
    } finally {
      if (pointMarkersVisible !== map.hasLayer(markerLayer)) {
        if (pointMarkersVisible) markerLayer.addTo(map);
        else map.removeLayer(markerLayer);
      }
    }
  }
  localityLabelSize.addEventListener("input", updateLocalityLabelSize);
  exportMapImageButton.addEventListener("click", async function () {
    exportMapImageButton.disabled = true;
    let estimatedProgress = 0;
    exportProgress.value = estimatedProgress;
    exportProgressValue.value = estimatedProgress + "%";
    exportProgressValue.textContent = exportProgressValue.value;
    exportProgressStatus.textContent = "Preparando la exportación...";
    exportProgressDialog.showModal();
    const progressTimer = window.setInterval(function () {
      estimatedProgress = Math.min(90, estimatedProgress + Math.max(1, (90 - estimatedProgress) * 0.08));
      exportProgress.value = estimatedProgress;
      exportProgressValue.value = Math.floor(estimatedProgress) + "%";
      exportProgressValue.textContent = exportProgressValue.value;
      exportProgressStatus.textContent = "Creando la imagen del mapa...";
    }, 250);
    try {
      const image = await captureMapImage();
      window.clearInterval(progressTimer);
      exportProgress.value = 100;
      exportProgressValue.value = "100%";
      exportProgressValue.textContent = exportProgressValue.value;
      exportProgressStatus.textContent = "Imagen lista. Iniciando la descarga...";
      const link = document.createElement("a");
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      link.href = image;
      link.download = "geotecali-mapa-" + timestamp + ".png";
      document.body.append(link);
      link.click();
      link.remove();
      onNotice("Mapa exportado como PNG sin pérdida, en resolución 2×.");
      await new Promise(function (resolve) {
        window.setTimeout(resolve, 900);
      });
    } catch (error) {
      console.error("No se pudo exportar el mapa como PNG:", error);
      onNotice(error.message || "No se pudo exportar el mapa. Comprueba que las capas se hayan cargado.", true);
    } finally {
      window.clearInterval(progressTimer);
      exportProgressDialog.close();
      exportMapImageButton.disabled = false;
    }
  });
  map.on("zoomstart", function () { mapElement.classList.add("locality-labels-zooming"); });
  map.on("zoomend", function () {
    updateLocalityLabelSize();
    mapElement.classList.remove("locality-labels-zooming");
  });
  updateLocalityLabelSize();
  function updateLocalityLabel(layer) {
    if (localityLabelsToggle.checked) {
      const content = getLocalityLabelContent(layer);
      if (!layer.getTooltip()) {
        layer.bindTooltip(content.wrapper, {
          permanent: true,
          direction: "center",
          className: "locality-label",
          opacity: 1,
          maxWidth: 10000
        });
      } else if (layer.getTooltip().getElement() &&
          !layer.getTooltip().getElement().contains(content.wrapper)) {
        layer.getTooltip().setContent(content.wrapper);
      }
      const label = getLocalityLabelValue(layer);
      if (label && label.position) {
        layer.getTooltip().setLatLng([label.position.lat, label.position.lng]);
      }
      const fits = fitLocalityLabel(layer);
      attachLocalityLabelDrag(layer);
      return fits;
    } else {
      layer.unbindTooltip();
    }
  }
  localityLabelsToggle.addEventListener("change", function () {
    if (isEditingLocalityLabel && !localityLabelsToggle.checked) {
      localityLabelsToggle.checked = true;
      return;
    }
    localitiesLayer.eachLayer(updateLocalityLabel);
  });
  function setLocalityMouseBubbling(enabled) {
    localitiesLayer.eachLayer(function (layer) {
      layer.options.bubblingMouseEvents = enabled;
    });
  }
  async function saveSelectedLocalityColors() {
    const code = selectedLocalityCode;
    const feature = localityFeatures.get(code);
    if (!feature || !canEditLocalityColors) return;
    const colors = { fill: localityFillColor.value, stroke: localityStrokeColor.value };
    isUpdatingLocality = true;
    updateSelectionControls();
    try {
      const result = await apiRequest({
        url: "/api/locality-colors/" + encodeURIComponent(code),
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(colors)
      });
      localityColors[code] = result.colors;
      updateLocalityStyles();
      localityEditStatus.textContent = feature.properties.nom_loc + " · colores guardados";
      onNotice("Colores del polígono guardados.");
    } catch (error) {
      localityEditStatus.textContent = "No se pudieron guardar los colores.";
      onNotice(error.message || "No se pudieron guardar los colores del polígono.", true);
    } finally {
      isUpdatingLocality = false;
      updateLocalityStyles();
    }
  }
  async function resetSelectedLocalityColors() {
    const code = selectedLocalityCode;
    const feature = localityFeatures.get(code);
    if (!feature || !localityColors[code] || !canEditLocalityColors) return;
    isUpdatingLocality = true;
    updateSelectionControls();
    try {
      await apiRequest({
        url: "/api/locality-colors/" + encodeURIComponent(code),
        method: "DELETE"
      });
      delete localityColors[code];
      updateLocalityStyles();
      localityEditStatus.textContent = feature.properties.nom_loc + " · colores predeterminados restaurados";
      onNotice("Se restauraron los colores predeterminados.");
    } catch (error) {
      localityEditStatus.textContent = "No se pudieron restaurar los colores.";
      onNotice(error.message || "No se pudieron restaurar los colores del polígono.", true);
    } finally {
      isUpdatingLocality = false;
      updateLocalityStyles();
    }
  }
  localityFillColor.addEventListener("change", saveSelectedLocalityColors);
  localityStrokeColor.addEventListener("change", saveSelectedLocalityColors);
  resetLocalityColorsButton.addEventListener("click", resetSelectedLocalityColors);
  const markers = new Map();
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  map.on("click", function (event) {
    if (!isEditingLocality && !isEditingLocalityLabel && !isUpdatingLocality &&
        !isDrawingLocality) onPickLocation(event.latlng);
  });
  map.on("tileerror", function () { document.getElementById("map-error").hidden = false; });
  map.on("tileload", function () { document.getElementById("map-error").hidden = true; });
  localitiesToggle.addEventListener("change", function () {
    if (localitiesToggle.checked) {
      localitiesLayer.addTo(map);
    } else {
      map.removeLayer(localitiesLayer);
    }
  });
  roadsToggle.addEventListener("change", async function () {
    if (!roadsToggle.checked) {
      map.removeLayer(roadsLayer);
      return;
    }
    roadsToggle.disabled = true;
    roadsStatus.textContent = "Cargando calles de INEGI...";
    try {
      if (!roadsLoaded) {
        const geojson = await apiRequest({ url: "/api/roads", method: "GET" });
        if (!geojson || geojson.type !== "FeatureCollection" || !Array.isArray(geojson.features)) {
          throw new Error("INEGI devolvió una capa de calles no válida.");
        }
        roadsLayer.addData(geojson);
        roadsLoaded = true;
      }
      roadsLayer.addTo(map);
      roadsStatus.textContent = "Calles cargadas. Toca una para ver su nombre.";
    } catch (error) {
      roadsToggle.checked = false;
      roadsStatus.textContent = "No se pudieron cargar las calles.";
      console.error("No se pudieron cargar las vialidades de INEGI:", error);
      onNotice(error.message || "No se pudieron cargar las calles del municipio.", true);
    } finally {
      roadsToggle.disabled = false;
    }
  });
  document.getElementById("fit-localities").addEventListener("click", function () {
    const bounds = localitiesLayer.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds.pad(0.04));
  });
  function setLocalityEditMode(enabled) {
    isEditingLocality = enabled;
    document.body.classList.toggle("is-editing-locality", enabled);
    if (enabled) {
      updateLocalityStyles();
    }
    saveLocalityButton.disabled = !enabled;
    cancelLocalityButton.disabled = !enabled;
    updateSelectionControls();
  }
  function setLocalityLabelEditMode(enabled) {
    if (!enabled) finishLocalityLabelDrag();
    isEditingLocalityLabel = enabled;
    document.body.classList.toggle("is-editing-locality-label", enabled);
    if (enabled) {
      const layer = localityLayers.get(selectedLocalityCode);
      if (layer) attachLocalityLabelDrag(layer);
    } else {
      localitiesLayer.eachLayer(updateLocalityLabel);
    }
    updateSelectionControls();
  }
  editLocalityLabelButton.addEventListener("click", function () {
    const code = selectedLocalityCode;
    const feature = localityFeatures.get(code);
    const layer = localityLayers.get(code);
    if (!feature || !layer || !canEditLocalityLabels) return;
    localitiesToggle.checked = true;
    localitiesLayer.addTo(map);
    localityLabelsToggle.checked = true;
    updateLocalityLabel(layer);
    fitLocalityLabel(layer);
    const position = layer.getTooltip().getLatLng();
    const saved = localityLabelOverrides[code];
    localityLabelDraft = {
      name: saved ? saved.name : feature.properties.nom_loc,
      position: { lat: position.lat, lng: position.lng },
      rotation: saved ? saved.rotation : 0
    };
    localityLabelNameInput.value = localityLabelDraft.name;
    setLocalityLabelEditMode(true);
    localityEditStatus.textContent = "Arrastra la etiqueta para moverla y el círculo para girarla.";
  });
  localityLabelNameInput.addEventListener("input", function () {
    if (!isEditingLocalityLabel || !localityLabelDraft) return;
    localityLabelDraft.name = localityLabelNameInput.value;
    const layer = localityLayers.get(selectedLocalityCode);
    getLocalityLabelContent(layer);
    if (fitLocalityLabel(layer)) {
      localityEditStatus.textContent = "Texto actualizado; guarda para conservar los cambios.";
    } else {
      localityEditStatus.textContent = "El texto no cabe dentro del polígono. Acórtalo o cambia el giro.";
    }
  });
  saveLocalityLabelButton.addEventListener("click", async function () {
    const code = selectedLocalityCode;
    const feature = localityFeatures.get(code);
    const layer = localityLayers.get(code);
    if (!feature || !layer || !localityLabelDraft) return;
    const label = {
      name: localityLabelDraft.name.trim(),
      position: localityLabelDraft.position,
      rotation: localityLabelDraft.rotation
    };
    if (!label.name || label.name.length > 100) {
      localityEditStatus.textContent = "Escribe un nombre de hasta 100 caracteres.";
      localityLabelNameInput.focus();
      return;
    }
    if (!fitLocalityLabel(layer)) {
      localityEditStatus.textContent = "La etiqueta no cabe dentro del polígono con este tamaño.";
      return;
    }
    isUpdatingLocality = true;
    updateSelectionControls();
    try {
      const saved = await apiRequest({
        url: "/api/locality-labels/" + encodeURIComponent(code),
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(label)
      });
      localityLabelOverrides[code] = saved.label;
      localityLabelDraft = null;
      setLocalityLabelEditMode(false);
      localityEditStatus.textContent = feature.properties.nom_loc + " · etiqueta guardada";
      onNotice("Nombre, posición y giro guardados.");
    } catch (error) {
      localityEditStatus.textContent = "No se pudo guardar la etiqueta.";
      onNotice(error.message || "No se pudo guardar la etiqueta de la localidad.", true);
    } finally {
      isUpdatingLocality = false;
      updateSelectionControls();
    }
  });
  cancelLocalityLabelButton.addEventListener("click", function () {
    const code = selectedLocalityCode;
    const layer = localityLayers.get(code);
    localityLabelDraft = null;
    setLocalityLabelEditMode(false);
    if (layer) updateLocalityLabel(layer);
    localityEditStatus.textContent = "Cambios de etiqueta cancelados.";
  });
  function replaceLocalityLayer(code, geometry) {
    const feature = localityFeatures.get(code);
    const previousLayer = localityLayers.get(code);
    if (!feature || !previousLayer) return;
    localitiesLayer.removeLayer(previousLayer);
    localitiesLayer.addData(Object.assign({}, feature, { geometry: geometry }));
    const newLayer = localityLayers.get(code);
    newLayer.setStyle(localityStyle(newLayer.feature));
  }
  editLocalityButton.addEventListener("click", function () {
    const layer = localityLayers.get(selectedLocalityCode);
    if (!layer || !layer.pm) {
      localityEditStatus.textContent = "No se pudo cargar el editor de polígonos.";
      return;
    }
    layer.pm.enable({ allowSelfIntersection: false });
    setLocalityEditMode(true);
    localityEditStatus.textContent = "Arrastra los vértices para ajustar el límite.";
  });
  drawLocalityButton.addEventListener("click", function () {
    if (isDrawingLocality) {
      map.pm.disableDraw();
      isDrawingLocality = false;
      setLocalityMouseBubbling(false);
      updateSelectionControls();
      localityEditStatus.textContent = "Dibujo cancelado.";
      return;
    }
    const name = newLocalityName.value.trim();
    if (!name || name.length > 100) {
      localityEditStatus.textContent = "Escribe el nombre de la colonia antes de dibujar.";
      newLocalityName.focus();
      return;
    }
    if (!map.pm) {
      localityEditStatus.textContent = "No se pudo cargar el editor de polígonos.";
      return;
    }
    selectedLocalityCode = null;
    updateSelectionControls();
    updateLocalityStyles();
    isDrawingLocality = true;
    setLocalityMouseBubbling(true);
    updateSelectionControls();
    localityEditStatus.textContent = "Marca los puntos del contorno y cierra haciendo clic en el primer punto.";
    map.pm.enableDraw("Polygon", { allowSelfIntersection: false });
  });
  map.on("pm:create", function (event) {
    if (!isDrawingLocality || event.shape !== "Polygon") return;
    map.pm.disableDraw();
    isDrawingLocality = false;
    setLocalityMouseBubbling(false);
    draftLocality = { name: newLocalityName.value.trim(), layer: event.layer };
    event.layer.setStyle({ color: "#20252b", weight: 1.5, opacity: 0.95, dashArray: null, fillColor: "#bda7d6", fillOpacity: 0.58 });
    updateSelectionControls();
    localityEditStatus.textContent = "Revisa el contorno de " + draftLocality.name + " y guárdalo.";
  });
  saveNewLocalityButton.addEventListener("click", async function () {
    if (!draftLocality) return;
    const draft = draftLocality;
    isUpdatingLocality = true;
    updateSelectionControls();
    localityEditStatus.textContent = "Guardando colonia...";
    try {
      const saved = await apiRequest({
        url: "/api/custom-localities",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: draft.name, geometry: draft.layer.toGeoJSON().geometry })
      });
      map.removeLayer(draft.layer);
      draftLocality = null;
      newLocalityName.value = "";
      localityFeatures.set(saved.properties.cvegeo, saved);
      localitiesLayer.addData(saved);
      updateLocalitiesStatus();
      selectedLocalityCode = saved.properties.cvegeo;
      localitiesLayer.eachLayer(function (layer) {
        layer.setStyle(localityStyle(layer.feature));
      });
      updateSelectionControls();
      localityEditStatus.textContent = saved.properties.nom_loc + " · colonia personalizada";
      onNotice("Colonia guardada en el servidor.");
    } catch (error) {
      localityEditStatus.textContent = "No se pudo guardar la colonia. Puedes reintentar o cancelar el dibujo.";
      onNotice(error.message || "No se pudo guardar la colonia.", true);
    } finally {
      isUpdatingLocality = false;
      updateSelectionControls();
    }
  });
  cancelNewLocalityButton.addEventListener("click", function () {
    if (!draftLocality) return;
    map.removeLayer(draftLocality.layer);
    draftLocality = null;
    newLocalityName.disabled = false;
    updateSelectionControls();
    localityEditStatus.textContent = "Dibujo cancelado.";
  });
  saveLocalityButton.addEventListener("click", async function () {
    const layer = localityLayers.get(selectedLocalityCode);
    if (!layer) return;
    const code = selectedLocalityCode;
    const feature = localityFeatures.get(code);
    const isCustomLocality = feature.properties.tipo_localidad === "personalizada";
    const geometry = layer.toGeoJSON().geometry;
    saveLocalityButton.disabled = true;
    cancelLocalityButton.disabled = true;
    localityEditStatus.textContent = "Guardando cambios...";
    try {
      const saved = await apiRequest({
        url: isCustomLocality
          ? "/api/custom-localities/" + encodeURIComponent(feature.properties.id)
          : "/api/locality-edits/" + encodeURIComponent(code),
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geometry: geometry })
      });
      if (isCustomLocality) localityFeatures.set(code, saved);
      else localityOverrides[code] = saved.geometry;
      layer.feature.geometry = saved.geometry;
      layer.pm.disable();
      setLocalityEditMode(false);
      localityEditStatus.textContent = layer.feature.properties.nom_loc +
        (isCustomLocality ? " · colonia personalizada guardada" : " · cambios guardados");
      onNotice("Cambios del polígono guardados en el servidor.");
    } catch (error) {
      saveLocalityButton.disabled = false;
      cancelLocalityButton.disabled = false;
      localityEditStatus.textContent = "No se pudieron guardar los cambios.";
      onNotice(error.message || "No se pudieron guardar los cambios del polígono.", true);
    }
  });
  cancelLocalityButton.addEventListener("click", function () {
    const layer = localityLayers.get(selectedLocalityCode);
    if (!layer) return;
    layer.pm.disable();
    const feature = localityFeatures.get(selectedLocalityCode);
    replaceLocalityLayer(selectedLocalityCode,
      localityOverrides[selectedLocalityCode] || feature.geometry);
    setLocalityEditMode(false);
    localityEditStatus.textContent = feature.properties.nom_loc +
      (localityOverrides[selectedLocalityCode] ? " · cambios guardados" : " · edición cancelada");
  });
  deleteLocalityButton.addEventListener("click", async function () {
    const code = selectedLocalityCode;
    const feature = localityFeatures.get(code);
    if (!feature) return;
    const isCustomLocality = feature.properties.tipo_localidad === "personalizada";
    const confirmMessage = isCustomLocality
      ? "¿Eliminar el polígono propio " + feature.properties.nom_loc + "?"
      : "¿Quitar la localidad " + feature.properties.nom_loc +
        " de este mapa? Los datos fuente de INEGI no se modificarán.";
    if (!window.confirm(confirmMessage)) return;
    isUpdatingLocality = true;
    updateSelectionControls();
    try {
      await apiRequest({
        url: isCustomLocality
          ? "/api/custom-localities/" + encodeURIComponent(feature.properties.id)
          : "/api/localities/" + encodeURIComponent(code),
        method: "DELETE"
      });
      localitiesLayer.removeLayer(localityLayers.get(code));
      localityLayers.delete(code);
      localityFeatures.delete(code);
      updateLocalitiesStatus();
      selectedLocalityCode = null;
      localityEditStatus.textContent = "Polígono eliminado del mapa.";
      onNotice(isCustomLocality
        ? "Polígono propio eliminado del servidor."
        : "Localidad eliminada de este mapa; los datos fuente de INEGI permanecen intactos.");
    } catch (error) {
      localityEditStatus.textContent = "No se pudo eliminar el polígono.";
      onNotice(error.message || "No se pudo eliminar el polígono.", true);
    } finally {
      isUpdatingLocality = false;
      updateSelectionControls();
    }
  });
  restoreLocalityButton.addEventListener("click", async function () {
    const code = selectedLocalityCode;
    const feature = localityFeatures.get(code);
    if (!feature || !localityOverrides[code]) return;
    if (!window.confirm("¿Restaurar el polígono original de INEGI para " +
        feature.properties.nom_loc + "? Se eliminarán los cambios guardados de esta localidad.")) return;
    isUpdatingLocality = true;
    restoreLocalityButton.disabled = true;
    editLocalityButton.disabled = true;
    try {
      await apiRequest({
        url: "/api/locality-edits/" + encodeURIComponent(code),
        method: "DELETE"
      });
      delete localityOverrides[code];
      replaceLocalityLayer(code, feature.geometry);
      if (selectedLocalityCode === code) {
        localityEditStatus.textContent = feature.properties.nom_loc + " · geometría original restaurada";
      }
      setLocalityEditMode(false);
      onNotice("Se restauró el polígono original de INEGI.");
    } catch (error) {
      restoreLocalityButton.disabled = false;
      localityEditStatus.textContent = "No se pudo restaurar el polígono original.";
      onNotice(error.message || "No se pudo restaurar el polígono original.", true);
    } finally {
      isUpdatingLocality = false;
      if (selectedLocalityCode) {
        editLocalityButton.disabled = !canEditLocalities;
        restoreLocalityButton.disabled = !localityOverrides[selectedLocalityCode];
      }
    }
  });
  localitiesToggle.addEventListener("change", function () {
    if ((isEditingLocality || isEditingLocalityLabel) && !localitiesToggle.checked) {
      localitiesToggle.checked = true;
      localitiesLayer.addTo(map);
    }
  });

  function createMarkerIcon(status) {
    const colors = {
      active: { fill: "#193654", accent: "#d8b15f" },
      maintenance: { fill: "#86612c", accent: "#f0d48d" },
      inactive: { fill: "#8e3f40", accent: "#f0b2a7" }
    };
    const color = colors[status] || colors.active;
    return L.divIcon({
      className: "",
      html: '<span class="custom-marker"><svg width="38" height="44" viewBox="0 0 38 44" aria-hidden="true"><path d="M19 2 35 8v12c0 10-6.7 17.8-16 22C9.7 37.8 3 30 3 20V8l16-6Z" fill="' + color.fill + '" stroke="white" stroke-width="2.5"/><path d="M19 7 30 11v9c0 7.1-4.1 12.7-11 16.4C12.1 32.7 8 27.1 8 20v-9l11-4Z" fill="none" stroke="' + color.accent + '" stroke-width="1.5"/><path d="m19 12 2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7L19 12Z" fill="' + color.accent + '" stroke="' + color.accent + '" stroke-linejoin="round"/></svg></span>',
      iconSize: [38, 44],
      iconAnchor: [19, 42],
      popupAnchor: [0, -39]
    });
  }

  function createPopup(point) {
    const content = document.createElement("div");
    const title = document.createElement("p");
    const reference = document.createElement("p");
    const status = document.createElement("p");
    const inventory = document.createElement("p");
    const details = document.createElement("button");
    title.className = "popup-title";
    reference.className = "popup-meta";
    status.className = "popup-meta";
    title.textContent = point.name;
    reference.textContent = point.reference || "Sin referencia registrada";
    status.textContent = STATUS_LABELS[point.status];
    inventory.className = "popup-meta";
    inventory.textContent = inventoryCountLabel((point.inventory || []).length) +
      " en inventario · " + photoCountLabel((point.photos || []).length);
    details.type = "button";
    details.className = "popup-details-button";
    details.textContent = "Consultar inventario y fotos";
    details.addEventListener("click", function () { onOpenDetails(point.id); });
    content.append(title, reference, status, inventory, details);
    return content;
  }

  function render(points) {
    renderedPointCount = points.length;
    markerLayer.clearLayers();
    markers.clear();
    points.forEach(function (point) {
      const marker = L.marker([Number(point.lat), Number(point.lng)], {
        icon: createMarkerIcon(point.status)
      }).bindPopup(createPopup(point)).addTo(markerLayer);
      marker.options.pointId = point.id;
      marker.on("click", function () {
        onSelectPoint(point.id);
      });
      markers.set(point.id, marker);
    });
    updateMapPointCount();
  }

  function focusPoint(point) {
    map.setView([Number(point.lat), Number(point.lng)], Math.max(map.getZoom(), 16));
    const marker = markers.get(point.id);
    if (marker && map.hasLayer(markerLayer)) marker.openPopup();
  }

  function setHeatmap(incidents, enabled, options) {
    if (!heatmapLayer) {
      if (enabled) onNotice("No se pudo cargar el complemento del mapa de calor.", true);
      return;
    }
    heatmapActive = enabled;
    localitiesLayer.eachLayer(function (layer) {
      layer.setStyle(localityStyle(layer.feature));
    });
    if (!enabled) {
      if (map.hasLayer(heatmapLayer)) map.removeLayer(heatmapLayer);
      return;
    }
    options = options || {};
    const radius = Number(options.radius) || 32;
    const intensity = Number(options.intensity) || 1;
    heatmapLayer.addTo(map);
    heatmapLayer.setOptions({
      radius: radius,
      blur: Math.round(radius * 0.75),
      minOpacity: 0.2,
      max: 1 / intensity
    });
    heatmapLayer.setLatLngs(incidents.map(function (incident) {
      return [incident.lat, incident.lng, 1];
    }));
  }

  function setLocalities(geojson, edits, customGeojson, deletedCodes, colors, labels, editable, colorsEditable) {
    if (!geojson || geojson.type !== "FeatureCollection" || !Array.isArray(geojson.features) ||
        geojson.features.length === 0 || geojson.totalReg !== geojson.features.length) {
      throw new Error("INEGI devolvió una capa de localidades no válida.");
    }
    if (!customGeojson || customGeojson.type !== "FeatureCollection" ||
        !Array.isArray(customGeojson.features) || customGeojson.totalReg !== customGeojson.features.length) {
      throw new Error("El servidor devolvió una capa de colonias personalizadas no válida.");
    }
    if (!Array.isArray(deletedCodes) ||
        deletedCodes.some(function (code) { return typeof code !== "string"; })) {
      throw new Error("El servidor devolvió una lista de localidades eliminadas no válida.");
    }
    if (!colors || typeof colors !== "object" || Array.isArray(colors)) {
      throw new Error("El servidor devolvió una lista de colores no válida.");
    }
    if (!labels || typeof labels !== "object" || Array.isArray(labels)) {
      throw new Error("El servidor devolvió una lista de etiquetas no válida.");
    }
    localityOverrides = edits || {};
    localityColors = colors;
    localityLabelOverrides = labels;
    canEditLocalities = Boolean(editable && window.L.PM);
    canEditLocalityColors = Boolean(colorsEditable);
    canEditLocalityLabels = Boolean(editable);
    localityFeatures.clear();
    localityLayers.clear();
    localitiesLayer.clearLayers();
    const deletedLocalities = new Set(deletedCodes);
    const features = geojson.features.filter(function (feature) {
      return !deletedLocalities.has(feature.properties.cvegeo);
    }).concat(customGeojson.features).map(function (feature) {
      localityFeatures.set(feature.properties.cvegeo, feature);
      return localityOverrides[feature.properties.cvegeo]
        ? Object.assign({}, feature, { geometry: localityOverrides[feature.properties.cvegeo] })
        : feature;
    });
    localitiesLayer.addData(features);
    localitiesToggle.checked = true;
    localitiesToggle.disabled = false;
    updateLocalitiesStatus();
    document.getElementById("fit-localities").disabled = false;
    exportMapImageButton.disabled = false;
    selectedLocalityCode = null;
    editLocalityButton.disabled = true;
    editLocalityLabelButton.disabled = true;
    saveLocalityButton.disabled = true;
    cancelLocalityButton.disabled = true;
    saveLocalityLabelButton.disabled = true;
    cancelLocalityLabelButton.disabled = true;
    restoreLocalityButton.disabled = true;
    deleteLocalityButton.disabled = true;
    drawLocalityButton.disabled = !canEditLocalities;
    newLocalityName.disabled = !canEditLocalities;
    localityEditStatus.textContent = canEditLocalities
      ? "Selecciona una localidad para editarla o dibuja una colonia nueva."
      : "El editor no está disponible. Recarga la página para volver a intentar.";
    localitiesLayer.addTo(map);
  }

  return {
    render: render,
    focusPoint: focusPoint,
    setHeatmap: setHeatmap,
    captureMapImage: captureMapImage,
    captureReportMapImage: captureReportMapImage,
    supportsHeatmap: Boolean(heatmapLayer),
    setLocalities: setLocalities,
    setPicking: function (enabled) {
      document.body.classList.toggle("is-picking", enabled);
    },
    invalidateSize: function () { map.invalidateSize(); }
  };
}
