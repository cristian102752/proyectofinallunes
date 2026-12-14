# Bodega Inteligente 3D

Aplicación web educativa para estimar cuántas cajas rectangulares caben en una bodega y visualizar un acomodo regular en una vista 3D isométrica. Está construida con HTML, CSS y JavaScript nativo; no requiere instalar dependencias ni conectarse a servicios externos. La interfaz usa una paleta oscura azul/negra y Space Grotesk autoalojada; la licencia SIL Open Font License está en `assets/fonts/OFL.txt`.

## Ejecutar

Requiere Node.js 18 o superior.

```bash
npm run dev
```

Abre `http://localhost:4173`. El servidor se enlaza a `0.0.0.0` para permitir la vista previa de Arena. También se puede ejecutar con cualquier servidor estático que entregue módulos JavaScript.

## Usar el simulador

1. Registra largo, ancho y alto de la bodega.
2. Registra largo, ancho y alto de una caja rectangular.
3. Indica cuántas cajas llegan y qué porcentaje del ancho de la bodega quieres reservar para operación.
4. Elige una unidad. Al cambiarla, las medidas existentes se convierten para conservar su longitud física.
5. En la barra superior elige `Parámetros`, `Simulación 3D` o `Vista conjunta`. En pantallas pequeñas inicia en la escena 3D para darle más espacio; el botón de parámetros permite volver al formulario. En escritorio la vista conjunta conserva el formulario y la escena lado a lado.
6. Revisa la capacidad, la orientación seleccionada, los seis resultados, los volúmenes y el porcentaje de ocupación. Gira la escena arrastrándola, con las flechas izquierda/derecha o usando los botones de cámara de ±15°; el ángulo actual aparece sobre la vista.

## Fórmulas y supuestos

- Área del piso: `S = L × A`.
- Volumen de la bodega: `Vb = L × A × H`.
- Volumen de una caja: `Vc = l × a × h`.
- Cajas por eje para una orientación: `nL = ⌊L/l'⌋`, `nA = ⌊Aútil/a'⌋`, `nH = ⌊H/h'⌋`.
- Capacidad de una orientación: `C = nL × nA × nH`; la capacidad física estimada es el máximo de las seis permutaciones de la caja.
- Volumen ocupado: `Vo = Vc × N`.
- Ocupación de la bodega: `%O = (Vo/Vb) × 100`.
- Volumen total libre: `Vd = Vb − Vo`.

La reserva para pasillos y operación se modela como una franja despejada a lo ancho de la bodega: `Aútil = A × (1 − reserva/100)`. Esa franja también se dibuja en la vista. Es una simplificación didáctica, no un diseño real de pasillos. El acomodo compara seis orientaciones y usa una sola orientación regular a la vez; no combina giros, tarimas ni cajas de tamaños distintos. El cociente entre volúmenes se presenta como referencia teórica y no reemplaza el cálculo geométrico. No se modelan estanterías, columnas, puertas, peso, resistencia del piso, altura de apilado ni normas de seguridad. Confirma cualquier distribución con las condiciones reales de la bodega.

## Pruebas

```bash
npm test
```

Las pruebas cubren fórmulas, las seis orientaciones, el espacio reservado, cantidad solicitada y sobrante, cajas que no caben, validación de datos, conversión de unidades y tolerancia numérica en los límites.
