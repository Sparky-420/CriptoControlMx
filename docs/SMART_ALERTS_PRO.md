# Notificaciones inteligentes — CriptoControlMx

> **Decisión del dueño del proyecto (2026-11-29):** las alertas
> inteligentes dejan de ser Pro y pasan a ser una funcionalidad
> **gratuita para todos**. Solo Cripi es de gasto. El gate Pro
> (`pro_entitlement_active_v1` / `ProEntitlementReader`) se eliminó del
> monitor Dart, del motor Kotlin y de la UI; el archivo
> `lib/entitlements/pro_entitlement.dart` se eliminó porque ya nada lo
> referencia. La §6.1 de Billing queda **sin efecto para las alertas**:
> no hay que implementar Billing para ellas. El nombre del archivo de
> este documento (`SMART_ALERTS_PRO.md`) es histórico y se conserva.

## Estado de la auditoría

- Rama de trabajo: `fix/smart-alerts-pro-audit-20261116`.
- Base: `d6b69436f578e604fac82b2b032e90089bab5389`.
- Alcance: motor de evaluación, persistencia, supervisión, integración con WorkManager y coordinación del Worker.
- Billing, publicación, firmas y PR #43 quedan fuera de este alcance.

## 1. Arquitectura

- `lib/smart_alerts/simulation_snapshot.dart`: conserva los parámetros de la simulación original.
- `lib/smart_alerts/smart_simulation_evaluator.dart`: evalúa las simulaciones con precios actuales y contempla las comisiones.
- `lib/smart_alerts/smart_alert_store.dart`: persiste las simulaciones supervisadas y el estado de las condiciones.
- `lib/smart_alerts/smart_simulation_monitor.dart`: coordina la evaluación en primer plano (gratuita para todos; sin gate de entitlement).
- `android/app/src/main/kotlin/mx/criptocontrolmx/app/SmartSimulationEngine.kt`: ejecuta la evaluación en segundo plano (gratuita para todos; sin lectura del flag Pro).
- `android/app/src/main/kotlin/mx/criptocontrolmx/app/AlertWorker.kt`: obtiene cotizaciones y ejecuta las alertas gratuitas y el motor inteligente.
- ~~`lib/entitlements/pro_entitlement.dart`: contrato de lectura del derecho Pro.~~ Eliminado el 2026-11-29: las alertas inteligentes ya no tienen gate Pro.

El motor inteligente evalúa simulaciones. No ejecuta operaciones de compra o venta ni sustituye al motor financiero determinista de la aplicación.

## 2. Persistencia y reconciliación

La supervisión utiliza identificadores de simulaciones guardadas. Al desactivar la supervisión o eliminar una simulación, se limpia su asociación de monitoreo y su estado correspondiente.

La reconciliación elimina identificadores supervisados que ya no corresponden a simulaciones existentes. También se ejecuta durante la carga y persistencia de las simulaciones.

La carga contempla datos ausentes o JSON inválido sin omitir la reconciliación cuando se dispone de las preferencias. Los registros antiguos que no contienen los parámetros necesarios no se convierten artificialmente en simulaciones evaluables: requieren volver a guardarse.

## 3. Validación numérica

El evaluador valida precios, parámetros y resultados intermedios para rechazar valores no finitos, precios no positivos, comisiones fuera del intervalo permitido y desbordamientos.

Los datos inválidos se tratan como información insuficiente; no deben producir una alerta favorable.

Estas validaciones no modifican el esquema de persistencia de las simulaciones ni pretenden recalcular o alterar los datos canónicos del portafolio.

## 4. Estado de las alertas y anti-duplicados

El estado de cada simulación supervisada conserva la información necesaria para determinar si la condición favorable ya fue notificada.

- Una condición favorable notificada actualiza el momento de notificación.
- Una condición que deja de ser favorable limpia el momento de notificación y permite una futura notificación si vuelve a cumplirse.
- Una notificación fallida no se registra como notificada.
- Los errores de cotización y la información insuficiente no deben borrar indebidamente el estado previo.

El identificador de notificación por simulación ayuda a reemplazar la notificación correspondiente, pero no constituye por sí solo una garantía absoluta contra duplicados ante cierres del proceso o interrupciones.

## 5. WorkManager y ciclo de vida

La programación periódica utiliza el trabajo único `cripto_alerts_periodic` con política `UPDATE`. El intervalo configurado respeta el mínimo de 15 minutos de WorkManager.

La programación conserva el trabajo cuando están habilitadas las alertas gratuitas o cuando hay simulaciones supervisadas. Si ambas condiciones están deshabilitadas, se cancela el trabajo periódico.

El trabajo inmediato utiliza el identificador único `cripto_alerts_now` con política `REPLACE`.

El Worker comparte la consulta de cotizaciones entre las alertas gratuitas y el motor inteligente. Los precios se validan individualmente antes de utilizarlos.

La ejecución del Worker está serializada mediante un bloqueo en el proceso de la aplicación. Esto evita ejecuciones simultáneas dentro de ese mismo proceso. No es una exclusión distribuida entre procesos Android diferentes ni protege por sí sola frente a una interrupción después de mostrar una notificación y antes de persistir su estado.

WorkManager no garantiza ejecución en tiempo real. Doze, ahorro de batería, conectividad y políticas del fabricante pueden retrasar el trabajo. Android 13 y posteriores requieren permiso de notificaciones para mostrar avisos.

## 6. Entitlement: ya no aplica (decisión 2026-11-29)

Las alertas inteligentes son gratuitas para todos y ya no tienen gate
de entitlement: ni `SmartSimulationMonitor` (Dart) ni
`SmartSimulationEngine` (Kotlin) consultan ningún flag Pro, y la UI
permite activar la supervisión de cualquier simulación guardada con
parámetros, sin candado. No hace falta Billing para las alertas.

### 6.1 Billing para alertas: sin efecto

La lista de pasos de Billing que estaba en esta sección quedó **sin
efecto el 2026-11-29** por decisión del dueño del proyecto y se retiró
de este documento. No se debe implementar `billing-ktx`, producto de
Play, validación de compra, `acknowledgePurchase` ni
restauración/revocación para las alertas inteligentes, porque ya no
son un producto de pago. La única funcionalidad de gasto es Cripi, y
su monetización (pago único por paquetes de consultas) es un paso
aparte, fuera de este cambio.

## 7. Validación técnica ejecutada

Resultados reportados durante esta auditoría:

| Validación | Resultado |
|---|---|
| `flutter test test/smart_alerts/smart_simulation_monitor_test.dart` | 22 pruebas aprobadas |
| `flutter analyze lib/cripto_control_app.dart lib/smart_alerts test/smart_alerts` | Sin errores; advertencias e información preexistentes |
| `:app:compileDebugKotlin` | `BUILD SUCCESSFUL` |
| `git diff --check` | Sin errores de whitespace reportados |

La compilación Kotlin se ejecutó con:

`.\android\gradlew.bat -p .\android :app:compileDebugKotlin`

La compilación y las pruebas anteriores acreditan esas validaciones concretas; no equivalen a una prueba de estrés de concurrencia, una prueba de todos los ciclos de vida Android ni una validación de compras reales.

### 7.1 Auditoría de alertas 2026-11-24 (gratuitas + Pro)

Hallazgos reparados en esta auditoría (rama `feat/cripto-control-ai-integration`, sin commit todavía):

| Hallazgo | Reparación |
|---|---|
| `movements_json` ya no se escribía tras migrar a `accounting_document_v3`; el Worker calculaba posiciones en cero y las alertas gratuitas en segundo plano nunca se disparaban | Espejo `legacyMovementsMirrorJson` escrito en cada guardado (`_saveData`) y reparado al cargar (`_loadData`); no borra datos |
| Umbral predeterminado Dart `0.0` contra Kotlin `2.0` y UI "Predeterminado: 2.0" | Dart pasa a `2.0` en precio y recuperación |
| Alertas de precio sin referencia nunca avisaban hasta reiniciar la base a mano | Siembra de la referencia en la primera vista con posición, en Dart y en Kotlin, igual que ya hacía la recuperación |
| El Worker sobrescribía `prices_json` con precios en vivo y destruía los precios manuales | Fusión que conserva el precio guardado de las monedas en modo manual |
| `computeStats` nativo trataba un traspaso entre carteras propias como venta y vaciaba la posición; el ajuste de saldo se trataba como compra | Paridad con `FinancialEngine.computeStats`: traspaso estructurado solo descuenta la comisión en cripto; ajuste de saldo sin efecto |
| Textos Pro del Worker con mojibake (`rotaci├│n`, `ΓåÆ`, `despu├⌐s`) | Cadenas corregidas a las mismas del monitor Dart |

Validación ejecutada en esta auditoría:

| Validación | Resultado |
|---|---|
| `flutter test test/services/price_alert_service_test.dart` (nuevo) | 7 pruebas aprobadas |
| `flutter test test/smart_alerts/smart_simulation_monitor_test.dart` | 22 pruebas aprobadas |
| `flutter test` (suite completa) | 321 aprobadas, 3 fallidas; las 3 son preexistentes en `test/widget_test.dart` (etiquetas de alerta de simulación Fase 4.7) y fallan igual sin estos cambios |
| `flutter analyze` (archivos tocados) | 0 errores; 31 avisos/info preexistentes en `lib/cripto_control_app.dart`, ninguno en las líneas cambiadas |
| `kotlinc` directo sobre `AlertWorker.kt` + `SmartSimulationEngine.kt` (con `android-35/android.jar` y stubs de `androidx.work` y `R`) | Compila sin errores |
| `gradle :app:compileDebugKotlin` / `flutter build apk` | **No ejecutado**: el runtime bloquea el TCP de Java (`other_tcp` en Deny; "Unexpected type tag 109" al hablar con el daemon de Gradle). Lo desbloquea el dueño en Muse → Settings → Permissions → Direct network protocols (cambiar a Ask). Mismo bloqueo que impide el APK de Poleana |
| Prueba en dispositivo real con la app cerrada | Pendiente: sin APK no se puede verificar la entrega real en segundo plano |

Lo anterior no equivale a una prueba de estrés de concurrencia, una prueba de todos los ciclos de vida Android ni una validación de compras reales.

## 8. Pendientes y límites del alcance

1. Verificar en CI (`flutter analyze` / `flutter test` / build de Functions) este cambio, que no se pudo correr en local por la restricción vigente del dueño.
2. Probar en dispositivos reales los permisos, restricciones de batería, conectividad y comportamiento en segundo plano de las alertas inteligentes ya gratuitas.
3. Realizar pruebas específicas de interrupción y concurrencia si se requiere una garantía más fuerte de entrega única.
4. Monetización de Cripi por paquetes de consultas (paso aparte, fuera de este cambio).

## 9. Cierre

La implementación del motor de Notificaciones Inteligentes, su persistencia, evaluación y ejecución mediante WorkManager cuenta con validaciones técnicas reportadas en esta auditoría.

Desde el 2026-11-29 las alertas inteligentes son una funcionalidad gratuita para todos, no un producto Pro. No requieren Billing y su integración comercial queda cancelada por decisión del dueño. Solo Cripi es de gasto.

Este cierre documental no autoriza staging, commit, merge, deploy, publicación ni modificaciones en Billing o PR #43.
