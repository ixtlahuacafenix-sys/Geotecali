# GeoTecali

Aplicación para consultar y administrar la ubicación de puestos policiales en Ixtlahuaca de Rayón, Estado de México.

## Requisitos

- Node.js 18 o posterior.

## Ejecutar

Desde esta carpeta, instala las dependencias y ejecuta:

```bash
npm install
npm start
```

Abre `http://127.0.0.1:3000`. Para desarrollo con reinicio automático, usa `npm run dev`. El mapa y sus calles usan Leaflet y OpenStreetMap, por lo que necesitan conexión a internet.

## Funciones

- Agregar puestos con nombre, referencia, coordenadas y estatus.
- Eliminar puestos desde su ficha, con confirmación y limpieza de sus fotografías.
- Elegir la ubicación haciendo clic en el mapa.
- Buscar, filtrar por estatus y enfocar cada puesto en el mapa.
- Abrir el directorio de puestos y las opciones de capas desde menús hamburguesa, disponibles en computadoras y dispositivos móviles.
- Organizar el menú derecho en pestañas de capas, edición de polígonos y archivos.
- Importar y exportar el directorio en formato CSV.
- Mostrar y ocultar los polígonos oficiales de localidades publicados por INEGI; el control también permite encuadrar la capa en el mapa.
- Mostrar y ocultar las calles del municipio publicadas por INEGI desde la pestaña **Capas**; al tocar una vialidad se muestra su nombre.
- Exportar la vista actual del mapa como PNG sin pérdida, en resolución 2×, desde la pestaña **Archivos**, con un indicador estimado de progreso.
- Importar incidentes en CSV con coordenadas y columnas opcionales `fecha` y `tipo`; guardar los datos en `data/incidents.json` y filtrar el mapa de calor por tipo, fechas, radio e intensidad, con una leyenda de concentración.
- Mostrar u ocultar los nombres de las localidades y colonias y ajustar su tamaño máximo en la pestaña **Capas**. Los nombres automáticos permanecen en una línea horizontal y usan el mayor tamaño que cabe dentro de los límites de su polígono.
- Cambiar el texto, agregar saltos de línea, mover y girar libremente la etiqueta de una localidad desde la pestaña **Polígonos** y guardar el acomodo para compartirlo entre navegadores conectados al servidor.
- Editar los vértices de una localidad y guardar, cancelar o restaurar sus cambios sin modificar el GeoJSON original de INEGI.
- Cambiar y guardar los colores de relleno y contorno de cada polígono, con opción para restaurar los colores predeterminados.
- Dibujar, guardar, editar y eliminar polígonos personalizados para colonias faltantes; también quitar localidades INEGI de este mapa sin modificar sus datos fuente.
- Consultar y modificar el inventario de cada puesto, con cantidades, unidad, estado y observaciones.
- Adjuntar y quitar fotografías JPG, PNG o WebP (hasta 5 MB por imagen; máximo 20 fotos por puesto).
- Agregar una imagen por artículo del inventario; al cargarla se guarda automáticamente y se muestra en la ficha.
- Consultar las fotografías en una ficha ampliada y adaptable a pantallas móviles.
- Abrir cada ficha en una vista profesional de solo lectura y entrar al modo de edición con un botón.
- Guardar los registros en `data/points.json` en el servidor Node.js.
- Guardar las geometrías personalizadas por separado en `data/locality-edits.json`; los cambios se comparten entre los navegadores conectados al servidor.
- Guardar las localidades INEGI quitadas del mapa en `data/locality-deletions.json`; los datos fuente de INEGI permanecen intactos.
- Guardar los colores personalizados de los polígonos en `data/locality-colors.json`.
- Guardar el texto, la posición y el giro de las etiquetas en `data/locality-labels.json`, sin alterar los nombres oficiales de INEGI.
- Guardar las colonias dibujadas en `data/custom-localities.json`, separadas de las localidades oficiales de INEGI.
- Guardar las fotografías en `data/photos/`.

## Estructura de la interfaz

- `index.html`: documento HTML y recursos globales.
- `public/partials/`: encabezado, mapa/directorio y diálogos.
- `public/js/app.js`: inicialización y eventos principales.
- `public/js/api.js`: comunicación con la API Node.js.
- `public/js/map.js` y `public/js/points-view.js`: mapa y directorio.
- `public/js/details.js`: ficha, inventario y fotografías.
- `public/js/csv.js`: importación y exportación CSV.
- `public/js/constants.js` y `public/js/dom.js`: configuración y referencias a elementos.
- `public/js/load-components.js`: carga las secciones HTML antes de iniciar la app.

El mapa inicia centrado en Ixtlahuaca de Rayón, cerca de Plaza Rayón (19.569936, -99.7690603). La vista inicial no agrega puestos ni ubicaciones inventadas; agrega las ubicaciones autorizadas o importa un CSV para comenzar. Las coordenadas de ejemplo del CSV deben sustituirse por las ubicaciones verificadas de cada puesto.

La capa muestra los polígonos de localidades del Marco Geoestadístico de INEGI tal como los publica el servicio. Puede haber espacios entre ellos; no se rellenan ni se les asignan territorios aproximados. La capa requiere conexión a internet.

Para ajustar una localidad, haz clic en su polígono, selecciona **Editar polígono**, arrastra los vértices y pulsa **Guardar cambios**. **Cancelar edición** descarta los cambios que aún no se guardan; **Restaurar original** elimina la geometría personalizada guardada y recupera la de INEGI.

Para cambiar sus colores, selecciona el polígono y ajusta **Relleno** o **Contorno**; los cambios se guardan automáticamente. Pulsa **Restaurar colores predeterminados** para volver a la apariencia inicial.

Para quitar una localidad o polígono, selecciónalo y pulsa **Eliminar polígono**. Las colonias propias se eliminan del servidor. Las localidades de INEGI se ocultan de este mapa de forma persistente, sin modificar la fuente oficial.

Para agregar una colonia faltante, escribe su nombre, pulsa **Dibujar polígono**, marca los puntos de su contorno en el mapa y cierra haciendo clic en el primer punto. Revisa la forma y elige **Guardar colonia** o **Cancelar dibujo**. Las colonias propias se pueden editar o eliminar después. Se distinguen visualmente y se guardan en el servidor sin alterar la capa oficial; las personalizaciones se comparten con los demás navegadores conectados.

### Formato CSV

Se requieren los encabezados `nombre`, `lat` y `lng`. Son opcionales `id`, `estatus` y `referencia`. También se aceptan `name`, `latitude`/`latitud`, `longitude`/`longitud`, `status` y `reference`. Los estatus admitidos son `operativo`, `mantenimiento` y `fuera de servicio` (también sus valores en inglés `active`, `maintenance` e `inactive`).

### Incidentes para el mapa de calor

En **Capas y localidades > Archivos**, importa un CSV con las columnas `lat` y `lng` (también se aceptan `latitud`/`longitud` o `latitude`/`longitude`). Cada fila representa un incidente y requiere coordenadas válidas. Importar otro archivo reemplaza el conjunto de incidentes anterior; las ubicaciones se guardan en el servidor local y solo se muestran como concentración, no como marcadores individuales.

```csv
id,nombre,lat,lng,estatus,referencia
puesto-01,Puesto Centro,19.569936,-99.7690603,operativo,Coordenada de ejemplo
```

El servidor escucha en `127.0.0.1` de forma predeterminada y permite configurar `HOST` y `PORT` mediante variables de entorno. En uso local no requiere autenticación. Para producción exige credenciales cuando se inicia con `NODE_ENV=production` o en Render; no la expongas sin configurar ambas variables. La autenticación es compartida y no reemplaza cuentas individuales ni controles de acceso por usuario. Las coordenadas solo deben compartirse con personal autorizado.

## Desplegar en Render

El archivo `render.yaml` configura un servicio Node.js gratuito con datos temporales en `/tmp/geotecali`. Render puede crear el servicio desde **New > Blueprint** al conectar el repositorio. Si el servicio se creó manualmente, configura `DATA_DIRECTORY=/tmp/geotecali`.

Al crear el Blueprint, define `GEOTECALI_USERNAME` y `GEOTECALI_PASSWORD` como variables secretas en Render. El nombre de usuario no puede contener `:`. Usa una contraseña larga, única y que no hayas compartido: una contraseña corta o conocida facilita el acceso no autorizado a los datos. El servidor rechaza el inicio en producción si faltan esas credenciales; el acceso se solicita mediante el diálogo de autenticación del navegador. La ruta `/health` queda disponible para las comprobaciones de Render y no devuelve datos de la aplicación.

Los archivos de `data/`, las fotografías y los CSV locales se excluyen del repositorio. La carpeta `locality-seed/` contiene únicamente una copia inicial de localidades, colores y etiquetas; estos archivos serán visibles para quien tenga acceso al repositorio. La aplicación los usa cuando no existe una versión guardada en el directorio de datos. No incluye puestos ni incidentes.

**En el plan gratuito los cambios y fotografías no son persistentes**: al reiniciar o desplegar de nuevo se pueden perder, y las localidades vuelven a la copia inicial. Para conservar cambios posteriores se necesita almacenamiento persistente externo. La autenticación básica usa una credencial compartida, no cuentas individuales.
"# Geotecali" 
