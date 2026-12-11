import { importIncidentsCsv } from "./incidents.js";
import { parseIncidentCsv } from "./incidents.js";

export function setupIncidentsImportDialog(options) {
  const dialog = document.getElementById("incidents-import-dialog");
  const form = document.getElementById("incidents-import-form");
  const fileInput = document.getElementById("incidents-csv-input");
  const closeButton = document.getElementById("close-incidents-dialog");
  const cancelButton = document.getElementById("cancel-incidents-dialog");
  const confirmButton = document.getElementById("confirm-import-button");
  const previewContainer = document.getElementById("import-preview");
  const previewContent = document.getElementById("preview-content");
  const errorElement = document.getElementById("incidents-import-error");
  const importButton = document.getElementById("import-incidents-button");
  
  let selectedFile = null;
  let parsedIncidents = [];

  if (!dialog) {
    console.error("Modal de importación de incidentes no encontrado");
    return;
  }

  if (!importButton) {
    console.error("Botón de importación no encontrado");
    return;
  }

  function closeDialog() {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
    fileInput.value = "";
    selectedFile = null;
    parsedIncidents = [];
    if (previewContainer) previewContainer.hidden = true;
    if (confirmButton) confirmButton.disabled = true;
    if (errorElement) errorElement.hidden = true;
  }

  function openDialog() {
    console.log("Abriendo modal de importación de incidentes");
    try {
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else if (typeof dialog.show === "function") {
        dialog.show();
      } else {
        dialog.setAttribute("open", "");
      }
    } catch (e) {
      console.error("Error al abrir el modal:", e);
    }
  }

  function showError(message) {
    if (errorElement) {
      errorElement.textContent = message;
      errorElement.hidden = false;
    }
  }

  function hideError() {
    if (errorElement) errorElement.hidden = true;
  }

  function showPreview(incidents) {
    const preview = document.createElement("table");
    preview.style.cssText = "width: 100%; border-collapse: collapse; font-size: 0.85em;";
    
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["Fecha", "Latitud", "Longitud", "Tipo"].forEach(col => {
      const th = document.createElement("th");
      th.textContent = col;
      th.style.cssText = "border: 1px solid #ddd; padding: 0.5rem; text-align: left; background: #f5f5f5;";
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    preview.appendChild(thead);

    const tbody = document.createElement("tbody");
    incidents.slice(0, 5).forEach((incident, idx) => {
      const row = document.createElement("tr");
      row.style.cssText = idx % 2 ? "background: #fafafa;" : "";
      
      ["date", "lat", "lng", "type"].forEach((key, idx) => {
        const td = document.createElement("td");
        td.textContent = incident[key] || "(vacío)";
        td.style.cssText = "border: 1px solid #ddd; padding: 0.5rem;";
        row.appendChild(td);
      });
      tbody.appendChild(row);
    });
    preview.appendChild(tbody);

    if (previewContent) {
      previewContent.replaceChildren(preview);
    }
    if (previewContainer) {
      previewContainer.hidden = false;
    }
  }

  if (fileInput) {
    fileInput.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;

      selectedFile = file;
      hideError();

      try {
        const text = await file.text();
        parsedIncidents = parseIncidentCsv(text);
        showPreview(parsedIncidents);
        if (confirmButton) confirmButton.disabled = false;
      } catch (error) {
        showError(error.message || "No se pudo leer el archivo CSV");
        selectedFile = null;
        parsedIncidents = [];
        if (previewContainer) previewContainer.hidden = true;
        if (confirmButton) confirmButton.disabled = true;
      }
    });
  }

  if (confirmButton) {
    confirmButton.addEventListener("click", async () => {
      if (!selectedFile) return;

      if (confirmButton) confirmButton.disabled = true;
      hideError();

      try {
        const result = await importIncidentsCsv(selectedFile);
        closeDialog();
        if (options.onSuccess) {
          options.onSuccess(result);
        }
      } catch (error) {
        showError(error.message || "No se pudieron importar los incidentes");
        if (confirmButton) confirmButton.disabled = false;
      }
    });
  }

  if (closeButton) closeButton.addEventListener("click", closeDialog);
  if (cancelButton) cancelButton.addEventListener("click", closeDialog);
  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      closeDialog();
    });
  }

  // Evento principal - Abrir el modal
  importButton.addEventListener("click", () => {
    console.log("Click en botón de importar");
    fileInput.value = "";
    openDialog();
  });

  return { openDialog, closeDialog };
}

