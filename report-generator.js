const PDFDocument = require("pdfkit");
const fs = require("fs");

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${day}/${month}/${year}`;
}

function pointInRing(point, ring) {
  const [lng, lat] = point;
  let inside = false;
  
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    
    const intersect = ((yi > lat) !== (yj > lat)) &&
      (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  
  return inside;
}

function pointInPolygon(point, rings) {
  return Array.isArray(rings) && rings.length > 0 &&
    pointInRing(point, rings[0]) &&
    !rings.slice(1).some(function (hole) { return pointInRing(point, hole); });
}

function getIncidentLocality(incident, localities) {
  if (!Number.isFinite(incident.lat) || !Number.isFinite(incident.lng) || !Array.isArray(localities)) return null;
  
  for (const feature of localities) {
    const geometry = feature.geometry;
    if (!geometry) continue;

    const polygons = geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates
        : [];
    if (polygons.some(function (rings) {
      return pointInPolygon([incident.lng, incident.lat], rings);
    })) {
      return feature.properties?.nom_loc || feature.properties?.name || feature.name || null;
    }
  }
  
  return null;
}

function getLocalityDistribution(incidents, localities) {
  const counts = new Map();
  incidents.forEach(function (incident) {
    const locality = getIncidentLocality(incident, localities) || "Localidad desconocida";
    counts.set(locality, (counts.get(locality) || 0) + 1);
  });
  return Array.from(counts.entries()).sort(function (a, b) { return b[1] - a[1]; });
}

class ReportGenerator {
  constructor(options = {}) {
    this.options = {
      title: "INFORME DE ANÁLISIS DE INCIDENTES",
      organization: "DSPDVT Ixtlahuaca",
      subtitle: "Centro de Operaciones Vehicular",
      reportDate: formatDate(new Date()),
      ...options
    };
    
    this.colors = {
      primary: "#1a3a5c",
      accent: "#ef4444",
      light: "#f0f4f8",
      border: "#cccccc",
      text: "#000000"
    };
    
    this.margins = { top: 40, right: 40, bottom: 40, left: 40 };
  }

  generateReport(data) {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          margin: this.margins,
          bufferPages: true,
          size: "LETTER",
          info: {
            Title: this.options.title,
            Author: "GeoTecali - Centro de Operaciones Vehicular"
          }
        });

        const chunks = [];
        doc.on("data", chunk => chunks.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);

        this.drawReport(doc, data);
        this.drawFooter(doc);
        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  drawReport(doc, data) {
    this.drawHeader(doc);
    this.drawContent(doc, data);
  }

  drawHeader(doc) {
    const pageWidth = doc.page.width;
    const headerHeight = 120;
    
    // Fondo azul oscuro
    doc.rect(0, 0, pageWidth, headerHeight).fill(this.colors.primary);
    
    // Intentar insertar logo
    try {
      const logoPath = __dirname + "/public/LogoPolicia.png";
      if (fs.existsSync(logoPath)) {
        doc.image(logoPath, 50, 15, { width: 50, height: 50 });
      }
    } catch (e) {
      console.warn("No se pudo insertar el logo:", e.message);
    }
    
    // Título principal
    doc.fillColor("white");
    doc.fontSize(16);
    doc.font("Helvetica-Bold");
    doc.text(this.options.organization, 110, 20, { width: 400 });
    
    // Subtítulo
    doc.fontSize(10);
    doc.font("Helvetica");
    doc.text(this.options.subtitle, 110, 42, { width: 400 });
    
    // Título del reporte
    doc.fontSize(13);
    doc.font("Helvetica-Bold");
    doc.text(this.options.title, 50, 65, { width: pageWidth - 100, align: "center" });
    
    // Fecha
    doc.fontSize(9);
    doc.font("Helvetica");
    doc.text(`Generado: ${this.options.reportDate}`, 50, 85, { width: pageWidth - 100, align: "center" });
    
    // Línea separadora
    doc.strokeColor("#ffffff");
    doc.lineWidth(1);
    doc.moveTo(50, 110);
    doc.lineTo(pageWidth - 50, 110);
    doc.stroke();
    
    // Resetear para contenido
    doc.fillColor("black");
    doc.y = headerHeight + 15;
  }

  drawContent(doc, data) {
    // La sección de encabezado ya aparece en drawHeader, no se necesita duplicar
    
    if (data.sections?.includes("resumenEjecutivo")) {
      this.drawExecutiveSummary(doc, data);
    }

    if (data.sections?.includes("estadisticasIncidentes")) {
      this.drawStatisticsTable(doc, data);
    }

    if (data.sections?.includes("graficosFechas")) {
      this.drawTimeDistribution(doc, data);
    }

    if (data.sections?.includes("graficosDestino")) {
      this.drawTypeDistribution(doc, data);
    }

    if (data.sections?.includes("analisisLocalidades")) {
      this.drawLocalityAnalysis(doc, data);
    }

    if (data.sections?.includes("detalleIncidentes")) {
      this.drawIncidentDetails(doc, data);
    }

    if (data.sections?.includes("puestosPoliciables")) {
      this.drawPoliceStations(doc, data);
    }

    if (data.sections?.includes("mapaGeografico")) {
      this.drawGeographicMap(doc, data);
    }

    if (data.sections?.includes("analisisZonas")) {
      this.drawZoneAnalysis(doc, data);
    }

    if (data.sections?.includes("recomendaciones")) {
      this.drawRecommendations(doc, data);
    }

    if (data.sections?.includes("firmaAutorizacion")) {
      this.drawSignatureArea(doc, data);
    }
  }

  drawHeaderSection(doc, data) {
    this.checkPageSpace(doc, 100);
    
    const pageWidth = doc.page.width;
    const headerBoxHeight = 90;
    
    // Fondo del encabezado
    doc.rect(this.margins.left, doc.y, pageWidth - this.margins.left - this.margins.right, headerBoxHeight)
      .fill(this.colors.light);
    
    // Intentar insertar logo
    let logoY = doc.y + 10;
    try {
      const logoPath = __dirname + "/public/LogoPolicia.png";
      if (fs.existsSync(logoPath)) {
        doc.image(logoPath, this.margins.left + 20, logoY, { width: 50, height: 50 });
      }
    } catch (e) {
      console.warn("No se pudo insertar el logo:", e.message);
    }
    
    // Texto del encabezado
    doc.fillColor(this.colors.text);
    doc.fontSize(14);
    doc.font("Helvetica-Bold");
    doc.text("DSPDVT Ixtlahuaca", this.margins.left + 80, logoY, { width: pageWidth - this.margins.left - this.margins.right - 100 });
    
    doc.fontSize(10);
    doc.font("Helvetica");
    doc.text("Centro de Operaciones Vehicular", this.margins.left + 80, doc.y, { width: pageWidth - this.margins.left - this.margins.right - 100 });
    
    doc.fontSize(11);
    doc.font("Helvetica-Bold");
    doc.text(data.title || "INFORME DE ANÁLISIS DE INCIDENTES", this.margins.left + 80, doc.y + 10, { width: pageWidth - this.margins.left - this.margins.right - 100 });
    
    doc.fontSize(9);
    doc.font("Helvetica");
    doc.text(`Generado: ${formatDate(new Date())}`, this.margins.left + 80, doc.y, { width: pageWidth - this.margins.left - this.margins.right - 100 });
    
    doc.moveDown(0.5);
  }

  drawExecutiveSummary(doc, data) {
    this.checkPageSpace(doc, 80);
    this.drawSectionTitle(doc, "RESUMEN EJECUTIVO");
    
    const incidents = data.incidents || [];
    const dateRange = data.dateRange || {};
    
    let incidentText = `Durante el período ${dateRange.from || "N/A"} al ${dateRange.to || "N/A"}, se registraron un total de ${incidents.length} incidentes`;
    if (data.incidentType) {
      incidentText += ` de tipo "${data.incidentType.replace(/_/g, " ")}"`;
    }
    incidentText += " en el municipio de Ixtlahuaca. Este informe presenta un análisis detallado de la distribución geográfica, temporal y tipológica de estos eventos, así como recomendaciones para optimizar la estrategia de patrullaje y prevención.";
    
    doc.fontSize(10);
    doc.font("Helvetica");
    doc.text(incidentText);
    
    doc.moveDown(0.5);
  }

  drawStatisticsTable(doc, data) {
    this.checkPageSpace(doc, 120);
    this.drawSectionTitle(doc, "ESTADÍSTICAS DE INCIDENTES");
    
    const incidents = data.incidents || [];
    const typeMap = {};
    incidents.forEach(i => {
      typeMap[i.type] = (typeMap[i.type] || 0) + 1;
    });
    
    const tableData = [
      { label: "Total de incidentes", value: incidents.length },
      { label: "Tipos diferentes identificados", value: Object.keys(typeMap).length },
      { label: "Incidente más frecuente", value: this.getMostFrequent(typeMap) },
      { label: "Período reportado", value: `${data.dateRange?.from} a ${data.dateRange?.to}` }
    ];
    
    doc.fontSize(10);
    doc.font("Helvetica");
    
    tableData.forEach(row => {
      const labelX = this.margins.left;
      const valueX = doc.page.width - this.margins.right - 150;
      
      doc.text(row.label, labelX, doc.y, { width: 250 });
      doc.font("Helvetica-Bold");
      doc.text(row.value.toString(), valueX, doc.y - 15, { width: 150, align: "right" });
      doc.font("Helvetica");
      
      doc.moveDown(1);
    });
    
    doc.moveDown(0.3);
  }

  drawTimeDistribution(doc, data) {
    this.checkPageSpace(doc, 180);
    this.drawSectionTitle(doc, "DISTRIBUCIÓN TEMPORAL");
    
    const incidents = data.incidents || [];
    const monthMap = {};
    
    incidents.forEach(i => {
      if (i.date && typeof i.date === "string") {
        const month = i.date.substring(0, 7);
        monthMap[month] = (monthMap[month] || 0) + 1;
      }
    });
    
    if (Object.keys(monthMap).length === 0) {
      doc.fontSize(9);
      doc.font("Helvetica-Oblique");
      doc.text("No hay datos de fecha disponibles.", { align: "center" });
      doc.moveDown(0.5);
      return;
    }
    
    const sortedMonths = Object.keys(monthMap).sort();
    const maxCount = Math.max(...Object.values(monthMap), 1);
    
    doc.fontSize(9);
    doc.font("Helvetica");
    doc.text("Incidentes por mes:");
    doc.moveDown(0.3);
    
    sortedMonths.forEach(month => {
      const count = monthMap[month];
      const barWidth = Math.max(1, (count / maxCount) * 300);
      
      const startY = doc.y;
      doc.text(month, this.margins.left, startY, { width: 60 });
      
      doc.fillColor(this.colors.accent);
      doc.rect(this.margins.left + 70, startY + 2, barWidth, 15).fill();
      doc.fillColor("black");
      
      doc.fontSize(8);
      doc.text(count.toString(), this.margins.left + 70 + barWidth + 5, startY + 4);
      doc.fontSize(9);
      
      doc.moveDown(1.2);
    });
    
    doc.moveDown(0.3);
  }

  drawTypeDistribution(doc, data) {
    this.checkPageSpace(doc, 200);
    this.drawSectionTitle(doc, "DISTRIBUCIÓN POR TIPO DE INCIDENTE");
    
    const incidents = data.incidents || [];
    const typeMap = {};
    
    incidents.forEach(i => {
      typeMap[i.type] = (typeMap[i.type] || 0) + 1;
    });
    
    if (Object.keys(typeMap).length === 0) {
      doc.fontSize(9);
      doc.font("Helvetica-Oblique");
      doc.text("No hay tipos de incidentes registrados.", { align: "center" });
      doc.moveDown(0.5);
      return;
    }
    
    const sortedTypes = Object.entries(typeMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
    
    const maxCount = Math.max(...sortedTypes.map(t => t[1]), 1);
    const labelWidth = 195;
    const barX = this.margins.left + labelWidth + 10;
    const valueWidth = 75;
    const valueX = doc.page.width - this.margins.right - valueWidth;
    const maxBarWidth = valueX - barX - 8;
    
    doc.fontSize(9);
    doc.font("Helvetica");
    
    sortedTypes.forEach(([type, count]) => {
      const percentage = ((count / incidents.length) * 100).toFixed(1);
      const barWidth = Math.max(1, (count / maxCount) * maxBarWidth);
      
      const truncatedType = type.length > 35 ? type.substring(0, 32) + "..." : type;
      
      const startY = doc.y;
      doc.font("Helvetica");
      doc.fontSize(8);
      doc.text(truncatedType, this.margins.left, startY, { width: labelWidth });
      
      doc.fillColor(this.colors.accent);
      doc.rect(barX, startY + 2, barWidth, 12).fill();
      doc.fillColor("black");
      
      doc.text(`${count} (${percentage}%)`, valueX, startY + 2, { width: valueWidth, align: "right" });
      doc.fontSize(9);
      
      doc.moveDown(0.9);
    });
    
    doc.moveDown(0.3);
  }

  drawLocalityAnalysis(doc, data) {
    const incidents = data.incidents || [];
    const localities = data.localities || [];
    this.checkPageSpace(doc, 60);
    this.drawSectionTitle(doc, "ANÁLISIS POR LOCALIDADES");
    
    const sortedLocalities = getLocalityDistribution(incidents, localities);
    
    if (sortedLocalities.length === 0) {
      doc.fontSize(9);
      doc.font("Helvetica-Oblique");
      doc.text("No hay localidades registradas.", { align: "center" });
      doc.moveDown(0.5);
      return;
    }

    doc.fontSize(8);
    doc.font("Helvetica-Oblique");
    doc.text(`Total de incidentes considerados: ${incidents.length}.`, {
      width: doc.page.width - this.margins.left - this.margins.right
    });
    doc.moveDown(0.4);

    const maxCount = Math.max(...sortedLocalities.map(l => l[1]), 1);
    const labelWidth = 195;
    const barX = this.margins.left + labelWidth + 10;
    const valueWidth = 75;
    const valueX = doc.page.width - this.margins.right - valueWidth;
    const maxBarWidth = valueX - barX - 8;
    
    doc.fontSize(9);
    doc.font("Helvetica");
    
    const rowHeight = 16;
    sortedLocalities.forEach(([locality, count]) => {
      if (doc.y + rowHeight > doc.page.height - this.margins.bottom) {
        doc.addPage();
        doc.y = this.margins.top;
        this.drawSectionTitle(doc, "ANÁLISIS POR LOCALIDADES (CONTINUACIÓN)");
      }
      const percentage = ((count / incidents.length) * 100).toFixed(1);
      const barWidth = Math.max(1, (count / maxCount) * maxBarWidth);
      
      const truncatedLocality = locality.length > 35 ? locality.substring(0, 32) + "..." : locality;
      
      const startY = doc.y;
      doc.font("Helvetica");
      doc.fontSize(8);
      doc.text(truncatedLocality, this.margins.left, startY, { width: labelWidth });
      
      doc.fillColor(this.colors.accent);
      doc.rect(barX, startY + 2, barWidth, 12).fill();
      doc.fillColor("black");
      
      doc.text(`${count} (${percentage}%)`, valueX, startY + 2, { width: valueWidth, align: "right" });
      doc.fontSize(9);
      doc.y = startY + rowHeight;
    });
    
    doc.moveDown(0.3);
  }

  drawIncidentDetails(doc, data) {
    this.checkPageSpace(doc, 100);
    this.drawSectionTitle(doc, "DETALLE DE INCIDENTES POR LOCALIDADES Y COORDENADAS");
    
    const incidents = data.incidents || [];
    const localities = data.localities || [];
    
    if (incidents.length === 0) {
      doc.fontSize(9);
      doc.font("Helvetica-Oblique");
      doc.text("No hay incidentes registrados.", { align: "center" });
      doc.moveDown(0.5);
      return;
    }
    
    const columns = [
      { title: "FECHA", x: this.margins.left, width: 70 },
      { title: "TIPO", x: this.margins.left + 75, width: 110 },
      { title: "LOCALIDAD", x: this.margins.left + 190, width: 145 },
      { title: "COORDENADAS", x: this.margins.left + 340, width: 135 }
    ];
    const drawTableHeader = () => {
      const headerY = doc.y;
      doc.font("Helvetica-Bold");
      doc.fontSize(7);
      columns.forEach(function (column) {
        doc.text(column.title, column.x, headerY, { width: column.width, lineBreak: false });
      });
      doc.strokeColor(this.colors.border);
      doc.lineWidth(0.5);
      doc.moveTo(this.margins.left, headerY + 12);
      doc.lineTo(doc.page.width - this.margins.right, headerY + 12);
      doc.stroke();
      doc.y = headerY + 17;
    };
    const rowHeight = 14;
    drawTableHeader();
    doc.font("Helvetica");
    doc.fontSize(6.5);
    
    incidents.forEach((incident) => {
      if (doc.y + rowHeight > doc.page.height - this.margins.bottom) {
        doc.addPage();
        doc.y = this.margins.top;
        drawTableHeader();
        doc.font("Helvetica");
        doc.fontSize(6.5);
      }
      
      const date = incident.date || "N/A";
      const type = incident.type
        ? (incident.type.length > 30 ? incident.type.substring(0, 27) + "..." : incident.type)
        : "N/A";
      const incidentLocality = getIncidentLocality(incident, localities) || "No identificada";
      const locality = incidentLocality.length > 40
        ? incidentLocality.substring(0, 37) + "..."
        : incidentLocality;
      const lat = typeof incident.lat === "number" ? incident.lat.toFixed(4) : "N/A";
      const lng = typeof incident.lng === "number" ? incident.lng.toFixed(4) : "N/A";
      const rowY = doc.y;
      const values = [date, type, locality, `${lat}, ${lng}`];
      columns.forEach(function (column, index) {
        doc.text(values[index], column.x, rowY, {
          width: column.width,
          height: rowHeight,
          lineBreak: false
        });
      });
      doc.y = rowY + rowHeight;
    });
    
    doc.moveDown(0.3);
  }

  drawPoliceStations(doc, data) {
    this.checkPageSpace(doc, 100);
    this.drawSectionTitle(doc, "PUESTOS POLICIALES REGISTRADOS");
    
    const points = data.points || [];
    
    if (points.length === 0) {
      doc.fontSize(9);
      doc.font("Helvetica-Oblique");
      doc.text("No hay puestos policiales registrados.", { align: "center" });
      doc.moveDown(0.5);
      return;
    }
    
    const headerY = doc.y;
    doc.font("Helvetica-Bold");
    doc.fontSize(8);
    doc.text("PUESTO", this.margins.left, headerY, { width: 200 });
    doc.text("ESTADO", this.margins.left + 210, headerY, { width: 100 });
    doc.text("COORDENADAS", this.margins.left + 320, headerY, { width: 140 });
    
    doc.strokeColor(this.colors.border);
    doc.lineWidth(0.5);
    doc.moveTo(this.margins.left, headerY + 15);
    doc.lineTo(doc.page.width - this.margins.right, headerY + 15);
    doc.stroke();
    
    doc.moveDown(1.5);
    doc.font("Helvetica");
    doc.fontSize(7);
    
    points.slice(0, 10).forEach((point, idx) => {
      if (doc.y > doc.page.height - 60) {
        doc.addPage();
      }
      
      const name = point.name ? point.name.substring(0, 30) : "Sin nombre";
      const status = point.status || "N/A";
      const lat = typeof point.lat === "number" && Number.isFinite(point.lat) ? point.lat.toFixed(4) : "N/A";
      const lng = typeof point.lng === "number" && Number.isFinite(point.lng) ? point.lng.toFixed(4) : "N/A";
      
      doc.text(name, this.margins.left, doc.y, { width: 200 });
      doc.text(status, this.margins.left + 210, doc.y - 12, { width: 100 });
      doc.text(`${lat}, ${lng}`, this.margins.left + 320, doc.y - 12, { width: 140 });
      
      doc.moveDown(0.9);
    });
    
    if (points.length > 10) {
      doc.fontSize(8);
      doc.text(`... y ${points.length - 10} puestos más`);
    }
    
    doc.moveDown(0.3);
  }

  drawGeographicMap(doc, data) {
    if (data.mapImage) {
      this.drawMapScreenshot(doc, data.mapImage);
      return;
    }

    this.checkPageSpace(doc, 250);
    this.drawSectionTitle(doc, "MAPA DE DISTRIBUCIÓN GEOGRÁFICA");
    
    const incidents = data.incidents || [];
    const points = data.points || [];
    
    const validIncidents = incidents.filter(i => 
      typeof i.lat === "number" && Number.isFinite(i.lat) &&
      typeof i.lng === "number" && Number.isFinite(i.lng)
    );
    const validPoints = points.filter(p =>
      typeof p.lat === "number" && Number.isFinite(p.lat) &&
      typeof p.lng === "number" && Number.isFinite(p.lng)
    );
    
    if (validIncidents.length === 0 && validPoints.length === 0) {
      doc.fontSize(9);
      doc.font("Helvetica-Oblique");
      doc.text("No hay coordenadas válidas de incidentes ni puestos para mostrar en el mapa.");
      doc.moveDown(0.5);
      return;
    }
    
    // Calcular rango geográfico con incidentes y puestos
    const mapLocations = validIncidents.concat(validPoints);
    const lats = mapLocations.map(i => i.lat);
    const lngs = mapLocations.map(i => i.lng);
    
    const latMin = Math.min(...lats);
    const latMax = Math.max(...lats);
    const lngMin = Math.min(...lngs);
    const lngMax = Math.max(...lngs);
    
    let latRange = latMax - latMin || 0.001;
    let lngRange = lngMax - lngMin || 0.001;
    const paddedLatMin = latMin - latRange * 0.08;
    const paddedLatMax = latMax + latRange * 0.08;
    const paddedLngMin = lngMin - lngRange * 0.08;
    const paddedLngMax = lngMax + lngRange * 0.08;
    latRange = paddedLatMax - paddedLatMin;
    lngRange = paddedLngMax - paddedLngMin;
    
    // Configuración del mapa
    const mapX = this.margins.left + 10;
    const mapY = doc.y + 10;
    const mapWidth = doc.page.width - this.margins.left - this.margins.right - 20;
    const mapHeight = 150;
    
    // Dibujar fondo del mapa
    doc.fillColor("#edf3f7");
    doc.rect(mapX, mapY, mapWidth, mapHeight).fill();
    
    // Dibujar grilla (líneas de referencia)
    doc.strokeColor("#bcc9d4");
    doc.lineWidth(0.7);
    for (let i = 0; i <= 4; i++) {
      const x = mapX + (mapWidth / 4) * i;
      const y = mapY + (mapHeight / 4) * i;
      doc.moveTo(x, mapY).lineTo(x, mapY + mapHeight).stroke();
      doc.moveTo(mapX, y).lineTo(mapX + mapWidth, y).stroke();
    }

    // Crear mapa de densidad
    const grid = {};
    validIncidents.forEach(incident => {
      const gridX = Math.floor((incident.lng - paddedLngMin) / lngRange * 20);
      const gridY = Math.floor((incident.lat - paddedLatMin) / latRange * 20);
      const key = `${gridX},${gridY}`;
      grid[key] = (grid[key] || 0) + 1;
    });
    
    const maxDensity = Math.max(...Object.values(grid), 1);
    
    // Dibujar incidentes como puntos/círculos
    validIncidents.forEach(incident => {
      const relLng = (incident.lng - paddedLngMin) / lngRange;
      const relLat = (incident.lat - paddedLatMin) / latRange;
      
      const pointX = mapX + 5 + (relLng * (mapWidth - 10));
      const pointY = mapY + 5 + ((1 - relLat) * (mapHeight - 10));
      
      const gridX = Math.floor(relLng * 20);
      const gridY = Math.floor(relLat * 20);
      const density = grid[`${gridX},${gridY}`] || 1;
      const intensity = Math.min(1, density / maxDensity);
      
      // Color rojo intenso según densidad
      const r = 220 + Math.floor(35 * intensity);
      const g = Math.floor(50 * (1 - intensity));
      const b = Math.floor(50 * (1 - intensity));
      
      doc.fillColor(`rgb(${r}, ${g}, ${b})`);
      doc.lineWidth(0.8);
      doc.strokeColor("#7f1d1d");
      
      // Radio grande para que cada incidente siga visible al imprimir
      const radius = 3.5 + (intensity * 2.5);
      doc.circle(pointX, pointY, radius).fillAndStroke();
    });

    // Puestos policiales en azul para distinguirlos de los incidentes
    validPoints.forEach(point => {
      const relLng = (point.lng - paddedLngMin) / lngRange;
      const relLat = (point.lat - paddedLatMin) / latRange;
      const pointX = mapX + 5 + (relLng * (mapWidth - 10));
      const pointY = mapY + 5 + ((1 - relLat) * (mapHeight - 10));

      doc.fillColor("#1d4ed8");
      doc.strokeColor("#ffffff");
      doc.lineWidth(1.2);
      doc.circle(pointX, pointY, 5).fillAndStroke();
    });
    
    // Marco del mapa
    doc.strokeColor(this.colors.primary);
    doc.lineWidth(2);
    doc.rect(mapX, mapY, mapWidth, mapHeight).stroke();
    
    // Leyenda de coordenadas en los bordes
    doc.fillColor("black");
    doc.font("Helvetica");
    doc.fontSize(7);
    
    const coordinateY = mapY + mapHeight + 3;
    const coordinateWidth = 100;
    const coordinateRightX = mapX + mapWidth - coordinateWidth;
    doc.fillColor("black");
    doc.font("Helvetica");
    doc.fontSize(7);
    doc.text(`N: ${paddedLatMax.toFixed(4)}°`, mapX + 5, mapY - 12, { width: coordinateWidth });
    doc.text(`E: ${paddedLngMax.toFixed(4)}°`, coordinateRightX, mapY - 12, {
      width: coordinateWidth,
      align: "right"
    });
    doc.text(`S: ${paddedLatMin.toFixed(4)}°`, mapX + 5, coordinateY, { width: coordinateWidth });
    doc.text(`O: ${paddedLngMin.toFixed(4)}°`, coordinateRightX, coordinateY, {
      width: coordinateWidth,
      align: "right"
    });

    // Leyenda visible
    doc.fillColor("#b91c1c");
    doc.circle(mapX + 5, mapY + mapHeight + 25, 4).fill();
    doc.fillColor("black");
    doc.text("Incidentes", mapX + 12, mapY + mapHeight + 21, { width: 55 });

    doc.fillColor("#1d4ed8");
    doc.circle(mapX + 75, mapY + mapHeight + 25, 4).fill();
    doc.fillColor("black");
    doc.text("Puestos", mapX + 82, mapY + mapHeight + 21, { width: 50 });
    
    // Información del mapa
    doc.font("Helvetica-Oblique");
    doc.fontSize(8);
    doc.text(`Incidentes visualizados: ${validIncidents.length} | Puestos visualizados: ${validPoints.length}`, 
      mapX, mapY + mapHeight + 39, { width: mapWidth });
    
    doc.y = mapY + mapHeight + 56;
    doc.moveDown(0.2);
  }

  drawMapScreenshot(doc, image) {
    const pixelWidth = image.readUInt32BE(16);
    const pixelHeight = image.readUInt32BE(20);
    const maxWidth = doc.page.width - this.margins.left - this.margins.right - 20;
    const maxHeight = 270;
    const scale = Math.min(maxWidth / pixelWidth, maxHeight / pixelHeight);
    const imageWidth = pixelWidth * scale;
    const imageHeight = pixelHeight * scale;

    this.checkPageSpace(doc, imageHeight + 65);
    this.drawSectionTitle(doc, "MAPA DE DISTRIBUCIÓN GEOGRÁFICA");

    const imageX = (doc.page.width - imageWidth) / 2;
    const imageY = doc.y + 10;
    doc.image(image, imageX, imageY, {
      fit: [imageWidth, imageHeight],
      align: "center",
      valign: "center"
    });
    doc.strokeColor(this.colors.primary);
    doc.lineWidth(1.5);
    doc.rect(imageX, imageY, imageWidth, imageHeight).stroke();
    doc.font("Helvetica-Oblique");
    doc.fontSize(8);
    doc.text("Captura de la vista actual del mapa.", imageX, imageY + imageHeight + 8, {
      width: imageWidth,
      align: "center"
    });
    doc.y = imageY + imageHeight + 30;
    doc.moveDown(0.2);
  }

  drawZoneAnalysis(doc, data) {
    this.checkPageSpace(doc, 150);
    this.drawSectionTitle(doc, "ANÁLISIS DE ZONAS DE RIESGO");
    
    const incidents = data.incidents || [];
    const validIncidents = incidents.filter(i => 
      typeof i.lat === "number" && Number.isFinite(i.lat) &&
      typeof i.lng === "number" && Number.isFinite(i.lng)
    );
    
    if (validIncidents.length === 0) {
      doc.fontSize(9);
      doc.font("Helvetica-Oblique");
      doc.text("No hay coordenadas válidas para análisis geográfico.");
      doc.moveDown(0.5);
      return;
    }
    
    const lats = validIncidents.map(i => i.lat);
    const lngs = validIncidents.map(i => i.lng);
    
    const latRange = {
      min: Math.min(...lats),
      max: Math.max(...lats)
    };
    
    const lngRange = {
      min: Math.min(...lngs),
      max: Math.max(...lngs)
    };
    
    doc.fontSize(10);
    doc.font("Helvetica");
    
    const analysisText = `El análisis de distribución geográfica revela que los incidentes se concentran principalmente en:

• Rango de latitud: ${latRange.min.toFixed(4)}° a ${latRange.max.toFixed(4)}°
• Rango de longitud: ${lngRange.min.toFixed(4)}° a ${lngRange.max.toFixed(4)}°
• Total de incidentes con coordenadas válidas: ${validIncidents.length}

Las zonas de mayor concentración de incidentes representan áreas prioritarias para incrementar la presencia policial y las medidas de prevención.`;
    
    doc.text(analysisText);
    doc.moveDown(0.5);
  }

  drawRecommendations(doc, data) {
    this.checkPageSpace(doc, 150);
    this.drawSectionTitle(doc, "RECOMENDACIONES Y CONCLUSIONES");
    
    const recommendations = [
      "Incrementar la frecuencia de patrullaje en zonas de alto riesgo.",
      "Coordinar operativos especiales durante horarios de mayor incidencia.",
      "Fortalecer presencia visual policial mediante puestos móviles.",
      "Implementar sistemas de vigilancia en puntos críticos.",
      "Realizar seguimiento periódico para evaluar impacto de medidas.",
      "Capacitar personal sobre patrones de criminalidad.",
      "Mejorar comunicación con la ciudadanía para reportes.",
      "Establecer protocolos de respuesta rápida en zonas críticas."
    ];
    
    doc.fontSize(10);
    doc.font("Helvetica");
    
    recommendations.forEach((rec, idx) => {
      doc.text(`${idx + 1}. ${rec}`);
      doc.moveDown(0.4);
    });
    
    doc.moveDown(0.3);
  }

  drawSignatureArea(doc, data) {
    if (doc.y > doc.page.height - 180) {
      doc.addPage();
    }
    
    this.drawSectionTitle(doc, "AUTORIZACIÓN Y VALIDACIÓN");
    
    doc.moveDown(1);
    
    const signatureFields = [
      { title: "Director de DSPDVT", offset: 0 },
      { title: "Jefe de Operaciones Vehiculares", offset: 100 },
      { title: "Responsable del Análisis", offset: 200 }
    ];
    
    doc.fontSize(10);
    doc.font("Helvetica");
    
    signatureFields.forEach(field => {
      const x = this.margins.left + field.offset;
      
      doc.moveTo(x, doc.y + 60);
      doc.lineTo(x + 120, doc.y + 60);
      doc.stroke();
      
      doc.fontSize(8);
      doc.text(field.title, x, doc.y + 65, { width: 120, align: "center" });
      doc.text("Fecha: _______________", x, doc.y + 15, { width: 120, align: "center" });
    });
    
    doc.moveDown(5);
    doc.fontSize(7);
    doc.font("Helvetica-Oblique");
    doc.text("Este documento fue generado automáticamente por el Centro de Operaciones Vehicular de Ixtlahuaca.", 
      { align: "center" });
    doc.text(`Generado: ${formatDate(new Date())}`, { align: "center" });
  }

  drawFooter(doc) {
    const pageRange = doc.bufferedPageRange();
    for (let pageIndex = pageRange.start; pageIndex < pageRange.start + pageRange.count; pageIndex++) {
      doc.switchToPage(pageIndex);
      doc.fontSize(8);
      doc.font("Helvetica-Oblique");
      doc.text(`Página ${pageIndex - pageRange.start + 1} de ${pageRange.count}`,
        this.margins.left, doc.page.height - this.margins.bottom - 12, {
          width: doc.page.width - this.margins.left - this.margins.right,
          align: "center",
          lineBreak: false
        });
    }
    doc.switchToPage(pageRange.start + pageRange.count - 1);
  }

  drawSectionTitle(doc, title) {
    doc.fontSize(12);
    doc.font("Helvetica-Bold");
    doc.text(title, this.margins.left);
    
    // Línea bajo el título
    doc.strokeColor(this.colors.primary);
    doc.lineWidth(2);
    doc.moveTo(this.margins.left, doc.y);
    doc.lineTo(doc.page.width - this.margins.right, doc.y);
    doc.stroke();
    
    doc.strokeColor("black");
    doc.moveDown(0.7);
  }

  checkPageSpace(doc, requiredSpace) {
    if (doc.y + requiredSpace > doc.page.height - this.margins.bottom) {
      doc.addPage();
      doc.y = this.margins.top;
    }
  }

  getMostFrequent(map) {
    if (Object.keys(map).length === 0) return "N/A";
    return Object.entries(map).sort((a, b) => b[1] - a[1])[0][0];
  }
}

module.exports = ReportGenerator;
module.exports.getIncidentLocality = getIncidentLocality;
module.exports.getLocalityDistribution = getLocalityDistribution;
