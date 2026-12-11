import { apiRequest } from "./api.js";
import { createId, STATUS_LABELS, inventoryCountLabel, photoCountLabel } from "./constants.js";

const INVENTORY_CONDITIONS = {
  good: "Bueno",
  regular: "Regular",
  "needs-attention": "Requiere atención"
};
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export class PointDetails {
  constructor(elements, getPointById, onPointChanged, onPointDeleted, onNotice) {
    this.elements = elements;
    this.getPointById = getPointById;
    this.onPointChanged = onPointChanged;
    this.onPointDeleted = onPointDeleted;
    this.onNotice = onNotice;
    this.pointId = null;
    this.bindEvents();
  }

  bindEvents() {
    document.getElementById("close-details").addEventListener("click", this.close.bind(this));
    document.getElementById("edit-details").addEventListener("click", this.startEditing.bind(this));
    document.getElementById("delete-point").addEventListener("click", () => this.removePoint());
    document.getElementById("cancel-details").addEventListener("click", this.cancelEditing.bind(this));
    document.getElementById("save-details").addEventListener("click", () => this.save());
    document.getElementById("add-inventory-item").addEventListener("click", () => {
      this.elements.inventoryList.append(this.createInventoryRow());
      this.elements.inventoryList.lastElementChild.querySelector(".inventory-name").focus();
    });
    this.elements.inventoryList.addEventListener("change", (event) => {
      const input = event.target.closest(".inventory-image-input");
      if (input && input.files && input.files[0]) {
        this.uploadInventoryImage(input.closest(".inventory-row"), input.files[0]);
      }
    });
    this.elements.photoInput.addEventListener("change", (event) => {
      const files = Array.from(event.target.files || []);
      if (files.length > 0) this.uploadPhotos(files);
    });
  }

  show(point) {
    this.pointId = point.id;
    this.elements.detailsTitle.textContent = point.name;
    this.elements.detailsSubtitle.textContent = STATUS_LABELS[point.status] + " · Ficha de consulta";
    this.elements.detailsReference.textContent = point.reference || "Sin referencia registrada";
    this.elements.detailsCoordinates.textContent =
      Number(point.lat).toFixed(6) + ", " + Number(point.lng).toFixed(6);
    this.elements.detailsError.hidden = true;
    this.renderPhotos(point, true);
    this.renderPhotos(point, false);
    this.renderInventory(point);
    this.loadInventoryEditor(point);
    this.setMode(false);
    if (typeof this.elements.detailsDialog.showModal === "function") this.elements.detailsDialog.showModal();
    else this.elements.detailsDialog.setAttribute("open", "");
  }

  close() {
    if (typeof this.elements.detailsDialog.close === "function") this.elements.detailsDialog.close();
    else this.elements.detailsDialog.removeAttribute("open");
    this.pointId = null;
    this.elements.photoInput.value = "";
  }

  setMode(editing) {
    this.elements.detailsView.hidden = editing;
    this.elements.detailsEdit.hidden = !editing;
    document.getElementById("delete-point").hidden = editing;
    document.getElementById("edit-details").hidden = editing;
    document.getElementById("cancel-details").hidden = !editing;
    document.getElementById("save-details").hidden = !editing;
    this.elements.detailsError.hidden = true;
  }

  startEditing() {
    const point = this.getPoint();
    if (!point) return;
    this.loadInventoryEditor(point);
    this.renderPhotos(point, false);
    this.setMode(true);
  }

  cancelEditing() {
    const point = this.getPoint();
    if (point) {
      this.loadInventoryEditor(point);
      this.renderPhotos(point, true);
      this.renderPhotos(point, false);
      this.renderInventory(point);
    }
    this.setMode(false);
  }

  getPoint() {
    const point = this.getPointById(this.pointId);
    if (point) return point;
    this.onNotice("No se encontró el puesto seleccionado.", true);
    return null;
  }

  loadInventoryEditor(point) {
    this.elements.inventoryList.replaceChildren();
    (Array.isArray(point.inventory) ? point.inventory : []).forEach((item) => {
      this.elements.inventoryList.append(this.createInventoryRow(item));
    });
  }

  createInventoryRow(item) {
    const row = document.createElement("div");
    const fields = document.createElement("div");
    const imageEditor = document.createElement("div");
    const imagePreview = document.createElement("img");
    const imagePlaceholder = document.createElement("span");
    const imagePicker = document.createElement("label");
    const imageInput = document.createElement("input");
    const imageAction = document.createElement("span");
    const name = document.createElement("input");
    const quantity = document.createElement("input");
    const unit = document.createElement("input");
    const condition = document.createElement("select");
    const notes = document.createElement("input");
    const remove = document.createElement("button");
    row.className = "inventory-row";
    row.dataset.id = item && item.id ? item.id : createId();
    row.inventoryImage = item && item.image ? item.image : null;

    fields.className = "inventory-fields";
    imageEditor.className = "inventory-image-editor";
    imagePreview.className = "inventory-image-preview";
    imagePlaceholder.className = "inventory-image-placeholder";
    imagePlaceholder.textContent = "SIN FOTO";
    imagePicker.className = "inventory-image-picker";
    imageInput.type = "file";
    imageInput.className = "inventory-image-input";
    imageInput.accept = PHOTO_TYPES.join(",");
    imageInput.hidden = true;
    imageAction.textContent = row.inventoryImage ? "Cambiar imagen" : "Agregar imagen";
    imagePicker.append(imageAction, imageInput);
    if (row.inventoryImage) {
      imagePreview.src = row.inventoryImage.url;
      imagePreview.alt = row.inventoryImage.name;
      imageEditor.append(imagePreview);
    } else {
      imageEditor.append(imagePlaceholder);
    }
    imageEditor.append(imagePicker);
    fields.append(name, quantity, unit, condition, notes, remove);
    name.type = "text";
    name.className = "inventory-name";
    name.maxLength = 100;
    name.placeholder = "Artículo (ej. Radio portátil)";
    name.setAttribute("aria-label", "Nombre del artículo");
    name.value = item ? item.name : "";
    quantity.type = "number";
    quantity.className = "inventory-quantity";
    quantity.min = "0";
    quantity.max = "1000000";
    quantity.step = "any";
    quantity.placeholder = "0";
    quantity.setAttribute("aria-label", "Cantidad");
    quantity.value = item ? String(item.quantity) : "1";
    unit.type = "text";
    unit.className = "inventory-unit";
    unit.maxLength = 30;
    unit.placeholder = "Unidad";
    unit.setAttribute("aria-label", "Unidad");
    unit.value = item ? item.unit || "" : "pieza";

    [["good", "Bueno"], ["regular", "Regular"], ["needs-attention", "Requiere atención"]]
      .forEach(function (optionData) {
        const option = document.createElement("option");
        option.value = optionData[0];
        option.textContent = optionData[1];
        condition.append(option);
      });
    condition.className = "inventory-condition";
    condition.setAttribute("aria-label", "Estado del artículo");
    condition.value = item ? item.condition : "good";
    notes.type = "text";
    notes.className = "inventory-notes";
    notes.maxLength = 300;
    notes.placeholder = "Observaciones";
    notes.setAttribute("aria-label", "Observaciones del artículo");
    notes.value = item ? item.notes || "" : "";
    remove.type = "button";
    remove.className = "inventory-remove";
    remove.setAttribute("aria-label", "Quitar artículo");
    remove.textContent = "×";
    remove.addEventListener("click", function () { row.remove(); });
    row.append(fields, imageEditor);
    this.updateInventoryImageActions(row, imageAction);
    return row;
  }

  updateInventoryImageActions(row, action) {
    let remove = row.querySelector(".inventory-image-remove");
    if (row.inventoryImage && !remove) {
      remove = document.createElement("button");
      remove.type = "button";
      remove.className = "inventory-image-remove";
      remove.textContent = "Quitar foto";
      remove.addEventListener("click", () => this.removeInventoryImage(row));
      row.querySelector(".inventory-image-editor").append(remove);
    } else if (!row.inventoryImage && remove) {
      remove.remove();
    }
    action.textContent = row.inventoryImage ? "Cambiar imagen" : "Agregar imagen";
  }

  async uploadInventoryImage(row, file) {
    let point = this.getPoint();
    if (!point) return;
    if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO_BYTES) {
      this.showError(file.name + ": selecciona JPG, PNG o WebP de hasta 5 MB.");
      return;
    }
    try {
      if (!(point.inventory || []).some((item) => item.id === row.dataset.id)) {
        const saved = await this.save(true);
        if (!saved) return;
        point = this.getPoint();
        if (!point) return;
        row = Array.from(this.elements.inventoryList.querySelectorAll(".inventory-row"))
          .find((item) => item.dataset.id === row.dataset.id);
        if (!row) return;
      }
      const data = await this.readFileAsDataUrl(file);
      const result = await apiRequest({
        url: "/api/points/" + encodeURIComponent(point.id) + "/inventory/" +
          encodeURIComponent(row.dataset.id) + "/photo",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, type: file.type, data: data })
      });
      row.inventoryImage = result.image;
      const inventoryItem = (point.inventory || []).find((item) => item.id === row.dataset.id);
      if (inventoryItem) inventoryItem.image = result.image;
      this.onPointChanged(point);
      const editor = row.querySelector(".inventory-image-editor");
      const preview = document.createElement("img");
      preview.className = "inventory-image-preview";
      preview.src = result.image.url;
      preview.alt = result.image.name;
      editor.querySelector(".inventory-image-preview, .inventory-image-placeholder").replaceWith(preview);
      this.updateInventoryImageActions(row, row.querySelector(".inventory-image-picker span"));
      this.elements.detailsError.hidden = true;
      this.onNotice("Imagen del artículo guardada.");
    } catch (error) {
      console.error("No se pudo guardar la imagen del artículo:", error);
      this.showError(error.message || "No se pudo guardar la imagen del artículo.");
    } finally {
      const input = row && row.querySelector(".inventory-image-input");
      if (input) input.value = "";
    }
  }

  async removeInventoryImage(row) {
    const point = this.getPoint();
    if (!point || !row.inventoryImage) return;
    try {
      await apiRequest({
        url: "/api/points/" + encodeURIComponent(point.id) + "/inventory/" +
          encodeURIComponent(row.dataset.id) + "/photo",
        method: "DELETE"
      });
      row.inventoryImage = null;
      const item = (point.inventory || []).find((entry) => entry.id === row.dataset.id);
      if (item) item.image = null;
      this.onPointChanged(point);
      const editor = row.querySelector(".inventory-image-editor");
      const placeholder = document.createElement("span");
      placeholder.className = "inventory-image-placeholder";
      placeholder.textContent = "SIN FOTO";
      editor.querySelector(".inventory-image-preview").replaceWith(placeholder);
      this.updateInventoryImageActions(row, row.querySelector(".inventory-image-picker span"));
      this.onNotice("Imagen del artículo eliminada.");
    } catch (error) {
      console.error("No se pudo eliminar la imagen del artículo:", error);
      this.showError(error.message || "No se pudo eliminar la imagen del artículo.");
    }
  }

  renderPhotos(point, viewOnly) {
    const container = viewOnly ? this.elements.photoViewList : this.elements.photoList;
    container.replaceChildren();
    const photos = Array.isArray(point.photos) ? point.photos : [];
    if (viewOnly) this.elements.photosViewCount.textContent = photoCountLabel(photos.length);
    if (photos.length === 0) {
      const empty = document.createElement("p");
      empty.className = "photo-empty";
      empty.textContent = viewOnly ? "No hay fotografías registradas." : "Aún no hay fotografías para este puesto.";
      container.append(empty);
      return;
    }
    photos.forEach((photo) => {
      const card = document.createElement("figure");
      const image = document.createElement("img");
      const caption = document.createElement("figcaption");
      card.className = "photo-card";
      image.src = photo.url;
      image.alt = photo.name;
      image.loading = "lazy";
      caption.textContent = photo.name;
      card.append(image, caption);
      if (!viewOnly) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "photo-remove";
        remove.textContent = "Quitar";
        remove.addEventListener("click", () => this.removePhoto(point, photo));
        card.append(remove);
      }
      container.append(card);
    });
  }

  renderInventory(point) {
    const inventory = Array.isArray(point.inventory) ? point.inventory : [];
    this.elements.inventoryViewList.replaceChildren();
    this.elements.inventoryViewCount.textContent = inventoryCountLabel(inventory.length);
    if (inventory.length === 0) {
      const empty = document.createElement("p");
      empty.className = "inventory-empty";
      empty.textContent = "Aún no hay artículos registrados en el inventario.";
      this.elements.inventoryViewList.append(empty);
      return;
    }
    inventory.forEach((item) => {
      const card = document.createElement("article");
      const main = document.createElement("div");
      const name = document.createElement("h4");
      const notes = document.createElement("p");
      const quantity = document.createElement("strong");
      const condition = document.createElement("span");
      card.className = "inventory-view-card";
      main.className = "inventory-view-main";
      name.className = "inventory-view-name";
      name.textContent = item.name;
      notes.className = "inventory-view-notes";
      notes.textContent = item.notes || "Sin observaciones";
      quantity.className = "inventory-view-quantity";
      quantity.textContent = String(item.quantity) + (item.unit ? " " + item.unit : "");
      condition.className = "inventory-view-condition " +
        (item.condition === "needs-attention" ? "needs-attention" : item.condition || "good");
      condition.textContent = INVENTORY_CONDITIONS[item.condition] || "Estado no especificado";
      if (item.image) {
        const image = document.createElement("img");
        image.className = "inventory-view-image";
        image.src = item.image.url;
        image.alt = item.image.name || "Imagen de " + item.name;
        image.loading = "lazy";
        card.append(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "inventory-view-image inventory-view-image-empty";
        placeholder.textContent = "SIN FOTO";
        card.append(placeholder);
      }
      main.append(name, notes);
      card.append(main, quantity, condition);
      this.elements.inventoryViewList.append(card);
    });
  }

  async save(stayEditing) {
    const point = this.getPoint();
    if (!point) return;
    const inventory = [];
    for (const row of this.elements.inventoryList.querySelectorAll(".inventory-row")) {
      const name = row.querySelector(".inventory-name").value.trim();
      const quantity = Number(row.querySelector(".inventory-quantity").value);
      if (!name || !Number.isFinite(quantity) || quantity < 0 || quantity > 1000000) {
        this.showError("Cada artículo necesita nombre y una cantidad válida.");
        return;
      }
      inventory.push({
        id: row.dataset.id,
        name: name,
        quantity: quantity,
        unit: row.querySelector(".inventory-unit").value.trim(),
        condition: row.querySelector(".inventory-condition").value,
        notes: row.querySelector(".inventory-notes").value.trim(),
        image: row.inventoryImage || null
      });
    }
    try {
      const updated = await apiRequest({
        url: "/api/points/" + encodeURIComponent(point.id),
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.assign({}, point, { inventory: inventory }))
      });
      this.onPointChanged(updated);
      this.renderAfterSave(updated);
      if (stayEditing === true) this.setMode(true);
      else this.onNotice("Inventario actualizado correctamente.");
      return updated;
    } catch (error) {
      console.error("No se pudo guardar el inventario:", error);
      this.showError(error.message || "No se pudo guardar el inventario.");
      return null;
    }
  }

  renderAfterSave(point) {
    this.elements.detailsSubtitle.textContent = STATUS_LABELS[point.status] + " · Ficha de consulta";
    this.renderPhotos(point, true);
    this.renderPhotos(point, false);
    this.renderInventory(point);
    this.loadInventoryEditor(point);
    this.setMode(false);
  }

  readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error("No se pudo leer " + file.name + ".")); };
      reader.readAsDataURL(file);
    });
  }

  async uploadPhotos(files) {
    const point = this.getPoint();
    if (!point) return;
    this.elements.detailsError.hidden = true;
    try {
      for (const file of files) {
        if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO_BYTES) {
          throw new Error(file.name + ": selecciona JPG, PNG o WebP de hasta 5 MB.");
        }
        const data = await this.readFileAsDataUrl(file);
        const result = await apiRequest({
          url: "/api/points/" + encodeURIComponent(point.id) + "/photos",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: file.name, type: file.type, data: data })
        });
        point.photos = (Array.isArray(point.photos) ? point.photos : []).concat(result.photo);
        this.onPointChanged(point);
      }
      this.renderPhotos(point, true);
      this.renderPhotos(point, false);
      this.onNotice(files.length + (files.length === 1 ? " foto agregada." : " fotos agregadas."));
    } catch (error) {
      console.error("No se pudieron cargar las fotografías:", error);
      this.showError(error.message || "No se pudieron cargar las fotografías.");
    } finally {
      this.elements.photoInput.value = "";
    }
  }

  async removePhoto(point, photo) {
    try {
      await apiRequest({
        url: "/api/points/" + encodeURIComponent(point.id) + "/photos/" + encodeURIComponent(photo.id),
        method: "DELETE"
      });
      point.photos = (point.photos || []).filter(function (item) { return item.id !== photo.id; });
      this.onPointChanged(point);
      this.renderPhotos(point, true);
      this.renderPhotos(point, false);
      this.onNotice("Fotografía eliminada.");
    } catch (error) {
      console.error("No se pudo eliminar la fotografía:", error);
      this.showError(error.message || "No se pudo eliminar la fotografía.");
    }
  }

  async removePoint() {
    const point = this.getPoint();
    if (!point) return;
    const confirmed = window.confirm(
      '¿Eliminar "' + point.name + '"? Se borrarán también sus fotografías y su inventario. Esta acción no se puede deshacer.'
    );
    if (!confirmed) return;

    try {
      await apiRequest({
        url: "/api/points/" + encodeURIComponent(point.id),
        method: "DELETE"
      });
      this.close();
      this.onPointDeleted(point.id);
      this.onNotice("Puesto eliminado correctamente.");
    } catch (error) {
      console.error("No se pudo eliminar el puesto:", error);
      this.showError(error.message || "No se pudo eliminar el puesto.");
    }
  }

  showError(message) {
    this.elements.detailsError.textContent = message;
    this.elements.detailsError.hidden = false;
  }
}
