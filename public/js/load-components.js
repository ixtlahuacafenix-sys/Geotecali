const components = [
  ["header", "/partials/header.html"],
  ["workspace", "/partials/workspace.html"],
  ["dialogs", "/partials/dialogs.html"]
];

async function loadComponents() {
  const app = document.getElementById("app-layout");
  try {
    const loaded = await Promise.all(components.map(async function ([name, url]) {
      const response = await fetch(url);
      if (!response.ok) throw new Error("No se pudo cargar el componente " + name + ".");
      return [name, await response.text()];
    }));
    loaded.forEach(function ([name, html]) {
      const slot = app.querySelector('[data-component="' + name + '"]');
      if (!slot) throw new Error("Falta el contenedor del componente " + name + ".");
      slot.outerHTML = html;
    });
    app.removeAttribute("aria-busy");
    await import("./app.js");
  } catch (error) {
    console.error("No se pudo iniciar la interfaz:", error);
    const message = document.getElementById("load-error");
    message.textContent = error.message || "No se pudo cargar la interfaz.";
    message.hidden = false;
    app.setAttribute("aria-busy", "false");
  }
}

loadComponents();
