export function setupReportDialog(options) {
  const dialog = document.getElementById("report-dialog");
  const form = document.getElementById("report-form");
  const closeButton = document.getElementById("close-report-dialog");
  const cancelButton = document.getElementById("cancel-report-dialog");
  const confirmButton = document.getElementById("confirm-report-button");
  const errorElement = document.getElementById("report-error");
  const statusElement = document.getElementById("report-status");
  const titleInput = document.getElementById("report-title-input");
  const incidentFilterSelect = document.getElementById("report-incident-filter");
  const includePointsCheckbox = document.getElementById("report-include-points");
  const sectionsCheckboxes = form.querySelectorAll("input[name='sections']");
  const generateButton = document.getElementById("generate-report-button");

  if (!dialog || !generateButton) {
    console.error("Modal de reporte no encontrado");
    return;
  }

  function closeDialog() {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
    if (confirmButton) confirmButton.disabled = false;
    if (errorElement) errorElement.hidden = true;
    if (statusElement) statusElement.textContent = "";
  }

  function openDialog() {
    console.log("Abriendo modal de generación de reporte");
    try {
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else if (typeof dialog.show === "function") {
        dialog.show();
      } else {
        dialog.setAttribute("open", "");
      }
    } catch (e) {
      console.error("Error al abrir el modal de reporte:", e);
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

  function getSelectedSections() {
    const sections = [];
    sectionsCheckboxes.forEach(checkbox => {
      if (checkbox.checked) {
        sections.push(checkbox.value);
      }
    });
    return sections;
  }

  if (closeButton) closeButton.addEventListener("click", closeDialog);
  if (cancelButton) cancelButton.addEventListener("click", closeDialog);

  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      closeDialog();
    });
  }

  if (confirmButton) {
    confirmButton.addEventListener("click", async () => {
      const sections = getSelectedSections();
      
      if (sections.length === 0) {
        showError("Selecciona al menos una sección para incluir en el informe.");
        return;
      }

      confirmButton.disabled = true;
      hideError();
      if (statusElement) statusElement.textContent = "Preparando el informe...";

      try {
        const requestBody = {
          sections: sections,
          title: titleInput.value.trim() || "INFORME DE ANÁLISIS DE INCIDENTES",
          incidentType: incidentFilterSelect.value || undefined,
          includePoints: !includePointsCheckbox || includePointsCheckbox.checked
        };
        if (sections.includes("mapaGeografico")) {
          if (typeof options.captureMapImage !== "function") {
            throw new Error("No se pudo acceder al mapa para incluirlo en el informe.");
          }
          if (statusElement) statusElement.textContent = "Capturando la vista actual del mapa...";
          requestBody.mapImage = await options.captureMapImage({
            includePoints: requestBody.includePoints
          });
        }
        if (statusElement) statusElement.textContent = "Generando PDF...";
        const response = await fetch("/api/report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody)
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || "No se pudo generar el informe");
        }

        // Descargar el PDF
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `informe-incidentes-${new Date().toISOString().split("T")[0]}.pdf`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);

        closeDialog();
        if (options.onSuccess) {
          options.onSuccess();
        }
      } catch (error) {
        console.error("Error al generar el reporte:", error);
        showError(error.message || "No se pudo generar el informe");
        confirmButton.disabled = false;
      } finally {
        if (statusElement) statusElement.textContent = "";
      }
    });
  }

  // Evento principal - Abrir el modal
  generateButton.addEventListener("click", () => {
    console.log("Click en botón de generar reporte");
    openDialog();
  });

  return { openDialog, closeDialog };
}
