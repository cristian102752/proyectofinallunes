import { computePlan, convertLength, createBoxPlacements } from "./planner.js";

const $ = (selector) => document.querySelector(selector);
const plannerForm = $("#planner-form");
const unitSelect = $("#unit-select");
const reserveSlider = $("#reserve-percent");
const reserveOutput = $("#reserve-output");
const validationMessage = $("#validation-message");
const canvas = $("#warehouse-canvas");
const canvasContext = canvas.getContext("2d");
const workspaceGrid = $("#workspace-grid");
const viewButtons = {
  settings: $("#view-settings"),
  scene: $("#view-scene"),
  both: $("#view-both"),
};
const MAX_RENDERED_BOXES = 560;
const INITIAL_YAW = -Math.PI / 4.4;
const ELEVATION = 0.48;

const dimensionInputIds = [
  "warehouse-length",
  "warehouse-width",
  "warehouse-height",
  "box-length",
  "box-width",
  "box-height",
];

const numberFormatter = new Intl.NumberFormat("es-CO", {
  maximumFractionDigits: 3,
});
const integerFormatter = new Intl.NumberFormat("es-CO", {
  maximumFractionDigits: 0,
});

let currentUnit = unitSelect.value;
let currentPlan = null;
let currentYaw = INITIAL_YAW;
let isDragging = false;
let lastPointerX = 0;

function formatNumber(value, integer = false) {
  if (!Number.isFinite(value)) return "—";
  return (integer ? integerFormatter : numberFormatter).format(value);
}

function formatArea(value) {
  return `${formatNumber(value)} ${currentUnit}²`;
}

function formatVolume(value) {
  return `${formatNumber(value)} ${currentUnit}³`;
}

function updateCameraReadout() {
  const angle = Math.round((currentYaw * 180) / Math.PI);
  const wrappedAngle = ((angle + 180) % 360 + 360) % 360 - 180;
  $("#camera-angle").textContent = `GIRO ${Object.is(wrappedAngle, -0) ? 0 : wrappedAngle}°`;
}

function rotateCamera(delta) {
  currentYaw += delta;
  updateCameraReadout();
  if (currentPlan) drawScene(currentPlan, currentUnit, currentYaw);
}

function setViewMode(mode, shouldScroll = false) {
  if (!Object.hasOwn(viewButtons, mode)) return;
  workspaceGrid.dataset.viewMode = mode;
  Object.entries(viewButtons).forEach(([buttonMode, button]) => {
    const active = mode === buttonMode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  if (shouldScroll && typeof workspaceGrid.scrollIntoView === "function") {
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    workspaceGrid.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }
  window.requestAnimationFrame(() => {
    if (currentPlan) drawScene(currentPlan, currentUnit, currentYaw);
  });
}

function readForm() {
  return {
    warehouse: {
      length: $("#warehouse-length").value,
      width: $("#warehouse-width").value,
      height: $("#warehouse-height").value,
    },
    box: {
      length: $("#box-length").value,
      width: $("#box-width").value,
      height: $("#box-height").value,
    },
    quantity: $("#box-quantity").value,
    reservePercent: reserveSlider.value,
  };
}

function setUnitLabels() {
  document.querySelectorAll("[data-unit-label]").forEach((label) => {
    label.textContent = currentUnit;
  });
  $("#scene-units").textContent = `UNIDADES: ${currentUnit}`;
}

function updateReserveControl() {
  const minimum = Number(reserveSlider.min);
  const maximum = Number(reserveSlider.max);
  const value = Number(reserveSlider.value);
  const progress = ((value - minimum) / (maximum - minimum)) * 100;
  reserveSlider.style.setProperty("--slider-progress", `${progress}%`);
  reserveOutput.value = `${formatNumber(value, true)}%`;
  reserveOutput.textContent = `${formatNumber(value, true)}%`;
}

function clearInvalidStates() {
  dimensionInputIds.concat("box-quantity").forEach((id) => {
    document.getElementById(id).removeAttribute("aria-invalid");
  });
}

function setInvalidState(message) {
  currentPlan = null;
  validationMessage.textContent = message;
  validationMessage.hidden = false;
  clearInvalidStates();

  const fieldNames = [
    ["largo de la bodega", "warehouse-length"],
    ["ancho de la bodega", "warehouse-width"],
    ["alto de la bodega", "warehouse-height"],
    ["largo de la caja", "box-length"],
    ["ancho de la caja", "box-width"],
    ["alto de la caja", "box-height"],
    ["cantidad de cajas", "box-quantity"],
  ];
  const lowerMessage = message.toLocaleLowerCase("es");
  const invalidField = fieldNames.find(([label]) => lowerMessage.startsWith(label));
  if (invalidField) document.getElementById(invalidField[1]).setAttribute("aria-invalid", "true");

  ["capacity-number", "placed-number", "requested-number", "occupied-volume", "occupancy-number"]
    .forEach((id) => { document.getElementById(id).textContent = "—"; });
  ["floor-area", "warehouse-volume", "box-volume", "operating-volume", "operating-percent-label", "storage-volume", "available-volume", "storage-free-volume", "theoretical-capacity"]
    .forEach((id) => { document.getElementById(id).textContent = "—"; });
  $("#capacity-caption").textContent = "Revisa las dimensiones ingresadas";
  $("#placed-caption").textContent = "No se pudo calcular el acomodo";
  $("#occupancy-bar").style.width = "0%";
  $("#orientation-rows").replaceChildren();
  $("#best-layout").textContent = "—";
  $("#best-orientation-label").textContent = "—";
  $("#scene-layout").textContent = "Esperando dimensiones válidas";
  $("#scene-count").textContent = "Sin simulación";
  $("#scene-warning").hidden = true;
  drawEmptyScene("Corrige los datos para ver la distribución");
}

function updateOrientationTable(plan) {
  const body = $("#orientation-rows");
  body.replaceChildren();

  plan.orientations.forEach((orientation) => {
    const row = document.createElement("tr");
    if (orientation.id === plan.bestOrientation.id) row.classList.add("is-best");

    const orientationCell = document.createElement("td");
    orientationCell.textContent = orientation.label;
    const countsCell = document.createElement("td");
    countsCell.textContent = `${formatNumber(orientation.perLength, true)} × ${formatNumber(orientation.perWidth, true)} × ${formatNumber(orientation.levels, true)}`;
    const capacityCell = document.createElement("td");
    capacityCell.textContent = formatNumber(orientation.capacity, true);

    row.append(orientationCell, countsCell, capacityCell);
    body.append(row);
  });
}

function updateSummary(plan) {
  $("#capacity-number").textContent = formatNumber(plan.maxCapacity, true);
  $("#placed-number").textContent = formatNumber(plan.placed, true);
  $("#requested-number").textContent = formatNumber(plan.quantity, true);
  $("#occupied-volume").textContent = formatVolume(plan.occupiedVolume);
  $("#occupancy-number").textContent = formatNumber(plan.occupancyPercent);
  $("#occupancy-bar").style.width = `${Math.max(0, Math.min(100, plan.occupancyPercent))}%`;

  const best = plan.bestOrientation;
  $("#capacity-caption").textContent = `Giro ${best.label} · ${formatNumber(best.perLength, true)} × ${formatNumber(best.perWidth, true)} × ${formatNumber(best.levels, true)}`;
  if (plan.unplaced > 0) {
    $("#placed-caption").textContent = `Quedan ${formatNumber(plan.unplaced, true)} cajas por ubicar`;
  } else if (plan.quantity === 0) {
    $("#placed-caption").textContent = "Indica la cantidad de cajas que recibes";
  } else {
    $("#placed-caption").textContent = "Todas las cajas solicitadas caben";
  }

  $("#floor-area").textContent = formatArea(plan.floorArea);
  $("#warehouse-volume").textContent = formatVolume(plan.warehouseVolume);
  $("#box-volume").textContent = formatVolume(plan.boxVolume);
  $("#operating-volume").textContent = formatVolume(plan.operatingVolume);
  $("#operating-percent-label").textContent = `${formatNumber(plan.reservePercent, true)}% del volumen total`;
  $("#storage-volume").textContent = formatVolume(plan.storageVolume);
  $("#available-volume").textContent = formatVolume(plan.availableVolume);
  $("#storage-free-volume").textContent = formatVolume(plan.storageAvailableVolume);
  $("#theoretical-capacity").textContent = formatNumber(plan.theoreticalVolumeCapacity, true);

  $("#scene-layout").textContent = `Giro ${best.label} · ${formatNumber(best.perLength, true)} × ${formatNumber(best.perWidth, true)} × ${formatNumber(best.levels, true)} espacios`;
  const visibleCount = Math.min(plan.placed, MAX_RENDERED_BOXES);
  $("#scene-count").textContent = plan.placed > MAX_RENDERED_BOXES
    ? `${formatNumber(visibleCount, true)} de ${formatNumber(plan.placed, true)} cajas dibujadas`
    : `${formatNumber(visibleCount, true)} ${visibleCount === 1 ? "caja" : "cajas"} visibles`;

  $("#best-layout").textContent = `${formatNumber(best.perLength, true)} × ${formatNumber(best.perWidth, true)} × ${formatNumber(best.levels, true)} = ${formatNumber(best.capacity, true)} cajas`;
  $("#best-orientation-label").textContent = best.label;
  updateOrientationTable(plan);

  const warning = $("#scene-warning");
  if (plan.maxCapacity === 0 && plan.quantity > 0) {
    warning.textContent = "La caja no cabe en el espacio de almacenaje con ninguna de las seis orientaciones.";
    warning.hidden = false;
  } else if (plan.unplaced > 0) {
    warning.textContent = `El acomodo admite ${formatNumber(plan.maxCapacity, true)} cajas. Quedan ${formatNumber(plan.unplaced, true)} sin ubicar.`;
    warning.hidden = false;
  } else {
    warning.hidden = true;
  }
}

function updateApp() {
  updateReserveControl();
  setUnitLabels();
  try {
    const plan = computePlan(readForm());
    currentPlan = plan;
    clearInvalidStates();
    validationMessage.hidden = true;
    updateSummary(plan);
    drawScene(plan, currentUnit, currentYaw);
  } catch (error) {
    setInvalidState(error instanceof Error ? error.message : "Revisa los datos ingresados.");
  }
}

function fillPolygon(context, points, color, stroke = null, width = 1) {
  if (points.length < 3) return;
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index += 1) {
    context.lineTo(points[index].x, points[index].y);
  }
  context.closePath();
  context.fillStyle = color;
  context.fill();
  if (stroke) {
    context.strokeStyle = stroke;
    context.lineWidth = width;
    context.stroke();
  }
}

function drawLine(context, start, end, color, width = 1, dash = []) {
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.lineTo(end.x, end.y);
  context.strokeStyle = color;
  context.lineWidth = width;
  context.setLineDash(dash);
  context.stroke();
  context.setLineDash([]);
}

function drawTag(context, point, text, options = {}) {
  const { offsetX = 0, offsetY = 0, color = "#afd7ff", background = "rgba(8, 19, 33, .94)", align = "center" } = options;
  const x = point.x + offsetX;
  const y = point.y + offsetY;
  context.save();
  context.font = "500 9px 'DM Mono', ui-monospace, monospace";
  context.textAlign = align;
  context.textBaseline = "middle";
  const textWidth = context.measureText(text).width;
  const paddingX = 6;
  const boxWidth = textWidth + paddingX * 2;
  const boxHeight = 19;
  let left = x - boxWidth / 2;
  if (align === "left") left = x;
  if (align === "right") left = x - boxWidth;
  const top = y - boxHeight / 2;
  context.fillStyle = background;
  context.strokeStyle = "rgba(75, 123, 169, .72)";
  context.lineWidth = 0.8;
  if (typeof context.roundRect === "function") {
    context.beginPath();
    context.roundRect(left, top, boxWidth, boxHeight, 5);
    context.fill();
    context.stroke();
  } else {
    context.fillRect(left, top, boxWidth, boxHeight);
    context.strokeRect(left, top, boxWidth, boxHeight);
  }
  context.fillStyle = color;
  context.fillText(text, x, y + 0.25);
  context.restore();
}

function drawCanvasBackground(context, width, height) {
  const base = context.createLinearGradient(0, 0, width, height);
  base.addColorStop(0, "#07111e");
  base.addColorStop(0.52, "#0a1728");
  base.addColorStop(1, "#081321");
  context.fillStyle = base;
  context.fillRect(0, 0, width, height);

  const glow = context.createRadialGradient(width * 0.72, height * 0.22, 4, width * 0.72, height * 0.22, width * 0.72);
  glow.addColorStop(0, "rgba(31, 97, 166, .19)");
  glow.addColorStop(1, "rgba(14, 35, 61, 0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  context.save();
  context.beginPath();
  for (let x = 20; x < width; x += 28) {
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let y = 18; y < height; y += 28) {
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.strokeStyle = "rgba(99, 157, 218, .065)";
  context.lineWidth = 0.6;
  context.stroke();
  context.restore();
}

function drawEmptyScene(message) {
  const bounds = canvas.getBoundingClientRect();
  const width = Math.max(1, bounds.width);
  const height = Math.max(1, bounds.height);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  canvasContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  canvasContext.clearRect(0, 0, width, height);
  drawCanvasBackground(canvasContext, width, height);
  canvasContext.textAlign = "center";
  canvasContext.textBaseline = "middle";
  canvasContext.fillStyle = "#9bb4ce";
  canvasContext.font = "500 12px 'Space Grotesk', sans-serif";
  canvasContext.fillText(message, width / 2, height / 2);
}

function cameraPoint(x, y, z, yaw) {
  const cosine = Math.cos(yaw);
  const sine = Math.sin(yaw);
  const depth = -sine * x + cosine * y;
  return {
    x: cosine * x + sine * y,
    y: Math.cos(ELEVATION) * depth - Math.sin(ELEVATION) * z,
    depth,
  };
}

function drawBox(context, project, box, yaw, index) {
  const { x, y, z, length, width, height } = box;
  const showPositiveX = Math.sin(yaw) < 0;
  const showPositiveY = Math.cos(yaw) > 0;
  const xSide = showPositiveX ? x + length : x;
  const ySide = showPositiveY ? y + width : y;
  const palette = index % 4;
  const topColors = ["#60b2f4", "#75c0ff", "#55a2e9", "#7bc8ff"];
  const xFaceColors = ["#14578d", "#1a639f", "#104c7f", "#1c6ca8"];
  const yFaceColors = ["#267bb7", "#2d8bc8", "#226fa9", "#338fca"];
  const boxPoints = (vertices) => vertices.map(([pointX, pointY, pointZ]) => project(pointX, pointY, pointZ));

  const yFace = boxPoints([
    [x, ySide, z], [x + length, ySide, z], [x + length, ySide, z + height], [x, ySide, z + height],
  ]);
  const xFace = boxPoints([
    [xSide, y, z], [xSide, y + width, z], [xSide, y + width, z + height], [xSide, y, z + height],
  ]);
  const topFace = boxPoints([
    [x, y, z + height], [x + length, y, z + height], [x + length, y + width, z + height], [x, y + width, z + height],
  ]);

  fillPolygon(context, yFace, yFaceColors[palette], "rgba(165, 220, 255, .58)", 0.7);
  fillPolygon(context, xFace, xFaceColors[palette], "rgba(143, 207, 255, .64)", 0.7);
  fillPolygon(context, topFace, topColors[palette], "rgba(196, 235, 255, .78)", 0.75);
}

function drawWarehouseFrame(context, project, warehouse) {
  const { length, width, height } = warehouse;
  const corners = {
    a: [0, 0, 0], b: [length, 0, 0], c: [length, width, 0], d: [0, width, 0],
    e: [0, 0, height], f: [length, 0, height], g: [length, width, height], h: [0, width, height],
  };
  const edges = [
    ["a", "b"], ["b", "c"], ["c", "d"], ["d", "a"],
    ["e", "f"], ["f", "g"], ["g", "h"], ["h", "e"],
    ["a", "e"], ["b", "f"], ["c", "g"], ["d", "h"],
  ];
  edges.forEach(([startKey, endKey]) => {
    const start = project(...corners[startKey]);
    const end = project(...corners[endKey]);
    drawLine(context, start, end, "rgba(111, 177, 233, .78)", 1.1);
  });
}

function drawScene(plan, unit, yaw) {
  const bounds = canvas.getBoundingClientRect();
  const width = Math.max(1, bounds.width);
  const height = Math.max(1, bounds.height);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  canvasContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  canvasContext.clearRect(0, 0, width, height);
  drawCanvasBackground(canvasContext, width, height);

  const { length, width: warehouseWidth, height: warehouseHeight } = plan.warehouse;
  const boundsCorners = [
    [0, 0, 0], [length, 0, 0], [length, warehouseWidth, 0], [0, warehouseWidth, 0],
    [0, 0, warehouseHeight], [length, 0, warehouseHeight],
    [length, warehouseWidth, warehouseHeight], [0, warehouseWidth, warehouseHeight],
  ].map(([x, y, z]) => cameraPoint(x, y, z, yaw));
  const minX = Math.min(...boundsCorners.map((point) => point.x));
  const maxX = Math.max(...boundsCorners.map((point) => point.x));
  const minY = Math.min(...boundsCorners.map((point) => point.y));
  const maxY = Math.max(...boundsCorners.map((point) => point.y));
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const paddingX = Math.min(50, width * 0.12);
  const paddingY = Math.min(42, height * 0.11);
  const scale = Math.max(0.00001, Math.min((width - paddingX * 2) / spanX, (height - paddingY * 2) / spanY));
  const offsetX = (width - spanX * scale) / 2 - minX * scale;
  const offsetY = (height - spanY * scale) / 2 - minY * scale;
  const project = (x, y, z) => {
    const point = cameraPoint(x, y, z, yaw);
    return { x: offsetX + point.x * scale, y: offsetY + point.y * scale, depth: point.depth };
  };

  const floor = [project(0, 0, 0), project(length, 0, 0), project(length, warehouseWidth, 0), project(0, warehouseWidth, 0)];
  fillPolygon(canvasContext, floor, "#101d2d", "#2a415c", 1);

  const storageWidth = plan.storageWidth;
  if (storageWidth > 0) {
    const storageZone = [project(0, 0, 0), project(length, 0, 0), project(length, storageWidth, 0), project(0, storageWidth, 0)];
    fillPolygon(canvasContext, storageZone, "#102b44", "rgba(71, 132, 190, .52)", 0.7);
  }
  if (plan.operatingWidth > 0) {
    const operationZone = [project(0, storageWidth, 0), project(length, storageWidth, 0), project(length, warehouseWidth, 0), project(0, warehouseWidth, 0)];
    fillPolygon(canvasContext, operationZone, "#2c2119", "rgba(201, 137, 77, .62)", 0.7);
  }

  // Light floor grid makes the dimensions and operating strip easier to read.
  canvasContext.save();
  for (let step = 1; step < 8; step += 1) {
    const x = (length * step) / 8;
    drawLine(canvasContext, project(x, 0, 0), project(x, warehouseWidth, 0), "rgba(105, 163, 222, .15)", 0.65);
  }
  for (let step = 1; step < 6; step += 1) {
    const y = (warehouseWidth * step) / 6;
    drawLine(canvasContext, project(0, y, 0), project(length, y, 0), "rgba(105, 163, 222, .14)", 0.65);
  }
  canvasContext.restore();

  const boxes = createBoxPlacements(plan, MAX_RENDERED_BOXES).map((box) => {
    const centerZ = box.z + box.height / 2;
    const horizontalDepth = cameraPoint(box.x + box.length / 2, box.y + box.width / 2, centerZ, yaw).depth;
    return {
      ...box,
      depth: horizontalDepth * Math.sin(ELEVATION) + centerZ * Math.cos(ELEVATION),
    };
  });
  boxes.sort((first, second) => first.depth - second.depth);
  boxes.forEach((box, index) => drawBox(canvasContext, project, box, yaw, index));

  if (plan.operatingWidth > 0) {
    drawLine(canvasContext, project(0, storageWidth, 0.012), project(length, storageWidth, 0.012), "#ffb66e", 1.5, [4, 4]);
  }
  drawWarehouseFrame(canvasContext, project, plan.warehouse);

  drawTag(canvasContext, project(length / 2, 0, 0), `LARGO ${formatNumber(length)} ${unit}`, { offsetY: 20 });
  drawTag(canvasContext, project(0, warehouseWidth / 2, 0), `ANCHO ${formatNumber(warehouseWidth)} ${unit}`, { offsetX: -4, offsetY: 19 });
  drawTag(canvasContext, project(0, 0, warehouseHeight * 0.52), `ALTO ${formatNumber(warehouseHeight)} ${unit}`, { offsetX: -24, offsetY: 0 });

  if (plan.operatingWidth > 0 && plan.reservePercent >= 8) {
    const aislePoint = project(length * 0.55, storageWidth + plan.operatingWidth / 2, 0);
    drawTag(canvasContext, aislePoint, `OPERACIÓN ${formatNumber(plan.reservePercent, true)}%`, {
      color: "#ffc17e",
      background: "rgba(39, 29, 21, .94)",
      offsetY: 1,
    });
  }
  if (plan.placed === 0) {
    canvasContext.save();
    canvasContext.textAlign = "center";
    canvasContext.textBaseline = "middle";
    canvasContext.fillStyle = "#9bb4ce";
    canvasContext.font = "500 11px 'Space Grotesk', sans-serif";
    canvasContext.fillText("No hay cajas ubicadas en esta simulación", width / 2, height - 22);
    canvasContext.restore();
  }
}

plannerForm.addEventListener("input", updateApp);
plannerForm.addEventListener("change", updateApp);
plannerForm.addEventListener("submit", (event) => event.preventDefault());

unitSelect.addEventListener("change", () => {
  const nextUnit = unitSelect.value;
  if (nextUnit === currentUnit) return;

  try {
    dimensionInputIds.forEach((id) => {
      const field = document.getElementById(id);
      if (field.value.trim() === "") return;
      const converted = convertLength(field.value, currentUnit, nextUnit);
      field.value = Number(converted.toPrecision(9)).toString();
    });
    currentUnit = nextUnit;
    updateApp();
  } catch (error) {
    setInvalidState(error instanceof Error ? error.message : "No se pudo cambiar la unidad.");
  }
});

viewButtons.settings.addEventListener("click", () => setViewMode("settings", true));
viewButtons.scene.addEventListener("click", () => setViewMode("scene", true));
viewButtons.both.addEventListener("click", () => setViewMode("both", true));

$("#rotate-left").addEventListener("click", () => rotateCamera(-Math.PI / 12));
$("#rotate-right").addEventListener("click", () => rotateCamera(Math.PI / 12));

$("#reset-camera").addEventListener("click", () => {
  currentYaw = INITIAL_YAW;
  updateCameraReadout();
  if (currentPlan) drawScene(currentPlan, currentUnit, currentYaw);
});

canvas.addEventListener("pointerdown", (event) => {
  isDragging = true;
  lastPointerX = event.clientX;
  canvas.classList.add("is-dragging");
  canvas.setPointerCapture?.(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  if (!isDragging) return;
  const deltaX = event.clientX - lastPointerX;
  lastPointerX = event.clientX;
  currentYaw += deltaX * 0.012;
  updateCameraReadout();
  if (currentPlan) drawScene(currentPlan, currentUnit, currentYaw);
});

function stopDragging(event) {
  isDragging = false;
  canvas.classList.remove("is-dragging");
  if (event?.pointerId !== undefined && canvas.hasPointerCapture?.(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId);
  }
}

canvas.addEventListener("pointerup", stopDragging);
canvas.addEventListener("pointercancel", stopDragging);
canvas.addEventListener("lostpointercapture", stopDragging);
canvas.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    rotateCamera(-0.12);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    rotateCamera(0.12);
  } else if (event.key === "Home") {
    event.preventDefault();
    currentYaw = INITIAL_YAW;
    updateCameraReadout();
    if (currentPlan) drawScene(currentPlan, currentUnit, currentYaw);
  }
});

if ("ResizeObserver" in window) {
  const resizeObserver = new ResizeObserver(() => {
    if (currentPlan) drawScene(currentPlan, currentUnit, currentYaw);
    else drawEmptyScene("Corrige los datos para ver la distribución");
  });
  resizeObserver.observe(canvas);
} else {
  window.addEventListener("resize", () => {
    if (currentPlan) drawScene(currentPlan, currentUnit, currentYaw);
  });
}

setUnitLabels();
updateCameraReadout();
const startsInSceneView = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 900px)").matches;
setViewMode(startsInSceneView ? "scene" : "both");
updateApp();
