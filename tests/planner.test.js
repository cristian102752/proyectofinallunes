import test from "node:test";
import assert from "node:assert/strict";
import { computePlan, convertLength, createBoxPlacements, ORIENTATIONS, wholeUnitsThatFit } from "../src/planner.js";

const makeInput = (overrides = {}) => ({
  warehouse: { length: 5, width: 4, height: 3 },
  box: { length: 2.5, width: 2, height: 1.5 },
  quantity: 4,
  reservePercent: 0,
  ...overrides,
});

test("calcula el área, volumen de bodega y volumen de caja con las unidades ingresadas", () => {
  const plan = computePlan(makeInput());
  assert.equal(plan.floorArea, 20);
  assert.equal(plan.warehouseVolume, 60);
  assert.equal(plan.boxVolume, 7.5);
  assert.equal(plan.storageVolume, 60);
});

test("compara seis orientaciones y escoge la mayor capacidad de acomodo regular", () => {
  const plan = computePlan(makeInput());
  assert.equal(plan.orientations.length, 6);
  assert.deepEqual(plan.orientations.map(({ id }) => id), ["lah", "lha", "alh", "ahl", "hla", "hal"]);
  assert.equal(plan.maxCapacity, 8);
  assert.equal(plan.bestOrientation.id, "lah");
  assert.equal(plan.bestOrientation.perLength, 2);
  assert.equal(plan.bestOrientation.perWidth, 2);
  assert.equal(plan.bestOrientation.levels, 2);
});

test("reserva una franja operativa y calcula volúmenes ocupados y disponibles", () => {
  const plan = computePlan({
    warehouse: { length: 10, width: 4, height: 3 },
    box: { length: 1, width: 1, height: 1 },
    quantity: 40,
    reservePercent: 25,
  });

  assert.equal(plan.storageWidth, 3);
  assert.equal(plan.operatingWidth, 1);
  assert.equal(plan.warehouseVolume, 120);
  assert.equal(plan.storageVolume, 90);
  assert.equal(plan.operatingVolume, 30);
  assert.equal(plan.maxCapacity, 90);
  assert.equal(plan.theoreticalVolumeCapacity, 90);
  assert.equal(plan.placed, 40);
  assert.equal(plan.unplaced, 0);
  assert.equal(plan.occupiedVolume, 40);
  assert.equal(plan.availableVolume, 80);
  assert.equal(plan.storageAvailableVolume, 50);
  assert.equal(plan.occupancyPercent, (40 / 120) * 100);
  assert.equal(plan.storageFillPercent, (40 / 90) * 100);
});

test("limita las cajas simuladas a la capacidad y cuenta las que quedan por fuera", () => {
  const plan = computePlan({
    warehouse: { length: 2, width: 2, height: 2 },
    box: { length: 1, width: 1, height: 1 },
    quantity: 11,
    reservePercent: 0,
  });
  assert.equal(plan.maxCapacity, 8);
  assert.equal(plan.placed, 8);
  assert.equal(plan.unplaced, 3);
  assert.equal(plan.occupiedVolume, 8);
  assert.equal(plan.occupancyPercent, 100);
});

test("una caja más grande que el espacio produce capacidad cero sin salir de la bodega", () => {
  const plan = computePlan({
    warehouse: { length: 1, width: 1, height: 1 },
    box: { length: 2, width: 0.5, height: 0.5 },
    quantity: 3,
    reservePercent: 0,
  });
  assert.equal(plan.maxCapacity, 0);
  assert.equal(plan.placed, 0);
  assert.equal(plan.unplaced, 3);
  assert.equal(plan.occupiedVolume, 0);
});

test("admite una cantidad solicitada de cero y mantiene el volumen libre", () => {
  const plan = computePlan({ ...makeInput(), quantity: 0 });
  assert.equal(plan.placed, 0);
  assert.equal(plan.unplaced, 0);
  assert.equal(plan.occupancyPercent, 0);
  assert.equal(plan.availableVolume, plan.warehouseVolume);
});

test("corrige errores mínimos de coma flotante al calcular cajas por dimensión", () => {
  assert.equal(wholeUnitsThatFit(0.3, 0.1), 3);
  assert.equal(wholeUnitsThatFit(0.299999, 0.1), 2);
  assert.equal(wholeUnitsThatFit(0, 0.1), 0);
});

test("rechaza dimensiones no positivas, cantidad fraccionaria y porcentajes inválidos", () => {
  assert.throws(() => computePlan(makeInput({ warehouse: { length: 0, width: 4, height: 3 } })), /mayor que cero/);
  assert.throws(() => computePlan(makeInput({ box: { length: -1, width: 2, height: 1.5 } })), /mayor que cero/);
  assert.throws(() => computePlan(makeInput({ quantity: 1.5 })), /número entero/);
  assert.throws(() => computePlan(makeInput({ reservePercent: 101 })), /entre 0 % y 100 %/);
});

test("convierte medidas entre metros, centímetros y milímetros", () => {
  assert.equal(convertLength(1.25, "m", "cm"), 125);
  assert.equal(convertLength(125, "cm", "mm"), 1250);
  assert.equal(convertLength(2500, "mm", "m"), 2.5);
  assert.throws(() => convertLength(1, "m", "ft"), /convertir la unidad/);
});

test("prueba obligatoria 1: cambiar la bodega actualiza área, volumen y capacidad", () => {
  const original = computePlan({
    warehouse: { length: 5, width: 4, height: 3 },
    box: { length: 1, width: 1, height: 1 },
    quantity: 8,
    reservePercent: 0,
  });
  const enlarged = computePlan({
    warehouse: { length: 6, width: 4, height: 3 },
    box: { length: 1, width: 1, height: 1 },
    quantity: 8,
    reservePercent: 0,
  });

  assert.equal(original.floorArea, 20);
  assert.equal(enlarged.floorArea, 24);
  assert.equal(original.warehouseVolume, 60);
  assert.equal(enlarged.warehouseVolume, 72);
  assert.equal(original.maxCapacity, 60);
  assert.equal(enlarged.maxCapacity, 72);
});

test("prueba obligatoria 2: cambiar las dimensiones de caja vuelve a comparar los seis giros", () => {
  const unitBox = computePlan({
    warehouse: { length: 5, width: 4, height: 3 },
    box: { length: 1, width: 1, height: 1 },
    quantity: 0,
    reservePercent: 0,
  });
  const longerBox = computePlan({
    warehouse: { length: 5, width: 4, height: 3 },
    box: { length: 2, width: 1, height: 1 },
    quantity: 0,
    reservePercent: 0,
  });

  assert.equal(unitBox.maxCapacity, 60);
  assert.equal(longerBox.maxCapacity, 30);
  assert.equal(longerBox.orientations.length, 6);
  assert.equal(longerBox.bestOrientation.capacity, 30);
});

test("prueba obligatoria 3: cambiar la cantidad actualiza volumen ocupado y porcentaje", () => {
  const makeQuantityPlan = (quantity) => computePlan({
    warehouse: { length: 2, width: 2, height: 2 },
    box: { length: 1, width: 1, height: 1 },
    quantity,
    reservePercent: 0,
  });
  const twoBoxes = makeQuantityPlan(2);
  const fiveBoxes = makeQuantityPlan(5);

  assert.equal(twoBoxes.occupiedVolume, 2);
  assert.equal(fiveBoxes.occupiedVolume, 5);
  assert.equal(twoBoxes.occupancyPercent, 25);
  assert.equal(fiveBoxes.occupancyPercent, 62.5);
  assert.equal(fiveBoxes.availableVolume, 3);
});

test("genera ubicaciones sin superposiciones ni salidas de los límites de la zona útil", () => {
  const plan = computePlan({
    warehouse: { length: 4, width: 3, height: 2 },
    box: { length: 1, width: 1, height: 1 },
    quantity: 99,
    reservePercent: 25,
  });
  const placements = createBoxPlacements(plan);

  assert.equal(placements.length, plan.maxCapacity);
  for (const placement of placements) {
    assert.ok(placement.x >= 0 && placement.x + placement.length <= plan.warehouse.length);
    assert.ok(placement.y >= 0 && placement.y + placement.width <= plan.storageWidth);
    assert.ok(placement.z >= 0 && placement.z + placement.height <= plan.warehouse.height);
  }
  for (let firstIndex = 0; firstIndex < placements.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < placements.length; secondIndex += 1) {
      const first = placements[firstIndex];
      const second = placements[secondIndex];
      const overlaps = first.x < second.x + second.length && first.x + first.length > second.x
        && first.y < second.y + second.width && first.y + first.width > second.y
        && first.z < second.z + second.height && first.z + first.height > second.z;
      assert.equal(overlaps, false, `cajas ${firstIndex} y ${secondIndex} se superponen`);
    }
  }

  assert.equal(createBoxPlacements(plan, 3).length, 3);
  assert.throws(() => createBoxPlacements(plan, -1), /límite de cajas/);
});

test("el catálogo incluye las seis permutaciones distintas de una caja rectangular", () => {
  const arrangements = new Set(ORIENTATIONS.map(({ axes }) => axes.join("-")));
  assert.equal(ORIENTATIONS.length, 6);
  assert.equal(arrangements.size, 6);
});
