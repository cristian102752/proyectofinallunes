export const UNIT_IN_METERS = Object.freeze({
  m: 1,
  cm: 0.01,
  mm: 0.001,
});

const AXIS_LETTERS = Object.freeze({ length: "l", width: "a", height: "h" });

// Each order describes the box dimensions assigned to warehouse length, width and height.
export const ORIENTATIONS = Object.freeze([
  { id: "lah", axes: ["length", "width", "height"] },
  { id: "lha", axes: ["length", "height", "width"] },
  { id: "alh", axes: ["width", "length", "height"] },
  { id: "ahl", axes: ["width", "height", "length"] },
  { id: "hla", axes: ["height", "length", "width"] },
  { id: "hal", axes: ["height", "width", "length"] },
].map((orientation) =>
  Object.freeze({
    ...orientation,
    axes: Object.freeze([...orientation.axes]),
    label: orientation.axes.map((axis) => AXIS_LETTERS[axis]).join(" × "),
  }),
));

const MAX_DIMENSION = 1_000_000;

function readDimension(value, label) {
  const dimension = Number(value);
  if (!Number.isFinite(dimension) || dimension <= 0) {
    throw new RangeError(`${label}: ingresa una medida mayor que cero.`);
  }
  if (dimension > MAX_DIMENSION) {
    throw new RangeError(`${label}: la medida supera el límite de ${MAX_DIMENSION.toLocaleString("es-CO")} unidades.`);
  }
  return dimension;
}

function readNonNegativeInteger(value, label) {
  if (value === "" || value === null || value === undefined) {
    throw new RangeError(`${label}: ingresa un número entero igual o mayor que cero.`);
  }
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError(`${label}: ingresa un número entero igual o mayor que cero.`);
  }
  return amount;
}

function finiteResult(value, label) {
  if (!Number.isFinite(value)) {
    throw new RangeError(`No se pudo calcular ${label}. Revisa las dimensiones ingresadas.`);
  }
  return value;
}

function safeCapacityProduct(lengthCount, widthCount, levelCount) {
  const capacity = lengthCount * widthCount * levelCount;
  if (!Number.isSafeInteger(capacity)) {
    throw new RangeError("La capacidad calculada supera el límite numérico seguro. Revisa las dimensiones.");
  }
  return capacity;
}

/**
 * Returns the number of complete objects that fit in a dimension.
 * The tiny tolerance only corrects floating-point noise at exact boundaries,
 * for example 0.3 / 0.1, without treating visibly short spaces as a fit.
 */
export function wholeUnitsThatFit(space, unitSize) {
  if (!Number.isFinite(space) || !Number.isFinite(unitSize) || space < 0 || unitSize <= 0) {
    throw new RangeError("Las medidas para calcular el acomodo no son válidas.");
  }
  if (space === 0) return 0;

  const ratio = space / unitSize;
  if (!Number.isFinite(ratio) || ratio > Number.MAX_SAFE_INTEGER) {
    throw new RangeError("La cantidad de unidades calculada supera el límite numérico seguro.");
  }

  const nearestInteger = Math.round(ratio);
  const boundary = nearestInteger * unitSize;
  const tolerance = Number.EPSILON * 8 * Math.max(1, Math.abs(space), Math.abs(boundary));
  const isAtBoundary = Math.abs(space - boundary) <= tolerance;
  return isAtBoundary ? nearestInteger : Math.floor(ratio);
}

export function convertLength(value, fromUnit, toUnit) {
  const numericValue = Number(value);
  const fromFactor = UNIT_IN_METERS[fromUnit];
  const toFactor = UNIT_IN_METERS[toUnit];
  if (!Number.isFinite(numericValue) || fromFactor === undefined || toFactor === undefined) {
    throw new RangeError("No se pudo convertir la unidad seleccionada.");
  }
  return (numericValue * fromFactor) / toFactor;
}

/**
 * Creates the first `limit` physical placements for the selected regular layout.
 * Every placement is anchored at a grid position, so neighbouring boxes do not overlap.
 */
export function createBoxPlacements(plan, limit = plan?.placed ?? 0) {
  if (!plan?.bestOrientation || !plan.warehouse) {
    throw new RangeError("Se necesita un plan calculado para ubicar las cajas.");
  }
  const requestedLimit = Number(limit);
  if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 0) {
    throw new RangeError("El límite de cajas para visualizar no es válido.");
  }

  const count = Math.min(plan.placed, requestedLimit);
  const orientation = plan.bestOrientation;
  const placements = [];
  for (let level = 0; level < orientation.levels && placements.length < count; level += 1) {
    for (let row = 0; row < orientation.perWidth && placements.length < count; row += 1) {
      for (let column = 0; column < orientation.perLength && placements.length < count; column += 1) {
        placements.push({
          x: column * orientation.dimensions.length,
          y: row * orientation.dimensions.width,
          z: level * orientation.dimensions.height,
          length: orientation.dimensions.length,
          width: orientation.dimensions.width,
          height: orientation.dimensions.height,
        });
      }
    }
  }
  return placements;
}

/**
 * Calculates a regular, single-orientation box layout in a rectangular warehouse.
 * A reserved operating percentage is modelled as a clear strip across the full
 * warehouse length and height; it is not a substitute for a real aisle plan.
 */
export function computePlan({ warehouse, box, quantity, reservePercent = 0 }) {
  if (!warehouse || !box) {
    throw new RangeError("Ingresa las dimensiones de la bodega y de la caja.");
  }

  const warehouseDimensions = {
    length: readDimension(warehouse.length, "Largo de la bodega"),
    width: readDimension(warehouse.width, "Ancho de la bodega"),
    height: readDimension(warehouse.height, "Alto de la bodega"),
  };
  const boxDimensions = {
    length: readDimension(box.length, "Largo de la caja"),
    width: readDimension(box.width, "Ancho de la caja"),
    height: readDimension(box.height, "Alto de la caja"),
  };
  const requested = readNonNegativeInteger(quantity, "Cantidad de cajas");
  const reserve = Number(reservePercent);

  if (!Number.isFinite(reserve) || reserve < 0 || reserve > 100) {
    throw new RangeError("La reserva para operación debe estar entre 0 % y 100 %.");
  }

  const { length: warehouseLength, width: warehouseWidth, height: warehouseHeight } = warehouseDimensions;
  const floorArea = finiteResult(warehouseLength * warehouseWidth, "el área del piso");
  const warehouseVolume = finiteResult(floorArea * warehouseHeight, "el volumen de la bodega");
  const boxVolume = finiteResult(
    boxDimensions.length * boxDimensions.width * boxDimensions.height,
    "el volumen de la caja",
  );

  const storageWidth = warehouseWidth * (1 - reserve / 100);
  const operatingWidth = warehouseWidth - storageWidth;
  const storageVolume = finiteResult(warehouseLength * storageWidth * warehouseHeight, "el volumen de almacenaje");
  const operatingVolume = Math.max(0, warehouseVolume - storageVolume);

  const orientations = ORIENTATIONS.map((orientation, index) => {
    const [lengthAxis, widthAxis, heightAxis] = orientation.axes;
    const dimensions = {
      length: boxDimensions[lengthAxis],
      width: boxDimensions[widthAxis],
      height: boxDimensions[heightAxis],
    };
    const perLength = wholeUnitsThatFit(warehouseLength, dimensions.length);
    const perWidth = wholeUnitsThatFit(storageWidth, dimensions.width);
    const levels = wholeUnitsThatFit(warehouseHeight, dimensions.height);
    const capacity = safeCapacityProduct(perLength, perWidth, levels);

    return {
      ...orientation,
      index,
      dimensions,
      perLength,
      perWidth,
      levels,
      capacity,
    };
  });

  // If multiple orientations fit the same quantity, prefer fewer vertical levels
  // (a lower stack) and then keep the listed orientation order for consistency.
  const bestOrientation = orientations.reduce((best, candidate) => {
    if (candidate.capacity > best.capacity) return candidate;
    if (candidate.capacity === best.capacity && candidate.levels < best.levels) return candidate;
    return best;
  });

  const maxCapacity = bestOrientation.capacity;
  const placed = Math.min(requested, maxCapacity);
  const unplaced = requested - placed;
  const occupiedVolume = finiteResult(boxVolume * placed, "el volumen ocupado");
  const availableVolume = Math.max(0, warehouseVolume - occupiedVolume);
  const storageAvailableVolume = Math.max(0, storageVolume - occupiedVolume);
  const occupancyPercent = warehouseVolume > 0 ? (occupiedVolume / warehouseVolume) * 100 : 0;
  const storageFillPercent = storageVolume > 0 ? (occupiedVolume / storageVolume) * 100 : 0;
  const theoreticalVolumeCapacity = wholeUnitsThatFit(storageVolume, boxVolume);

  return {
    warehouse: warehouseDimensions,
    box: boxDimensions,
    quantity: requested,
    reservePercent: reserve,
    floorArea,
    warehouseVolume,
    boxVolume,
    storageWidth,
    operatingWidth,
    storageVolume,
    operatingVolume,
    orientations,
    bestOrientation,
    maxCapacity,
    theoreticalVolumeCapacity,
    placed,
    unplaced,
    occupiedVolume,
    availableVolume,
    storageAvailableVolume,
    occupancyPercent,
    storageFillPercent,
  };
}
