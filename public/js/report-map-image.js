const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 10000;
const MAX_IMAGE_PIXELS = 30000000;

export function reportCapturePixelRatio(width, height) {
  if (width <= 0 || height <= 0) {
    throw new Error("El mapa no tiene dimensiones válidas para el informe.");
  }
  return Math.min(1, MAX_IMAGE_DIMENSION / width, MAX_IMAGE_DIMENSION / height,
    Math.sqrt(MAX_IMAGE_PIXELS / (width * height)));
}

export function fitReportMapImage(canvas) {
  let current = canvas;
  while (true) {
    const dataUrl = current.toDataURL("image/png");
    const base64 = dataUrl.slice("data:image/png;base64,".length);
    if (!dataUrl.startsWith("data:image/png;base64,") || !base64) {
      throw new Error("No se pudo crear la captura PNG del mapa.");
    }
    const bytes = base64.length * 3 / 4 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
    if (bytes <= MAX_IMAGE_BYTES && current.width <= MAX_IMAGE_DIMENSION &&
        current.height <= MAX_IMAGE_DIMENSION && current.width * current.height <= MAX_IMAGE_PIXELS) {
      return dataUrl;
    }
    if (current.width === 1 && current.height === 1) {
      throw new Error("No se pudo reducir la captura del mapa al tamaño permitido.");
    }
    const scale = Math.min(0.8, MAX_IMAGE_DIMENSION / current.width,
      MAX_IMAGE_DIMENSION / current.height, Math.sqrt(MAX_IMAGE_PIXELS / (current.width * current.height)));
    const smaller = document.createElement("canvas");
    smaller.width = Math.max(1, Math.floor(current.width * scale));
    smaller.height = Math.max(1, Math.floor(current.height * scale));
    const context = smaller.getContext("2d");
    if (!context) throw new Error("No se pudo reducir la captura del mapa.");
    context.drawImage(current, 0, 0, smaller.width, smaller.height);
    current = smaller;
  }
}
