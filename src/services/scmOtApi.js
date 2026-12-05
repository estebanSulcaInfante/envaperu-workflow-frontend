import api from './api';
import { obtenerActorScm } from './scmEngineeringApi';

const headers = (idempotent = false, operationId = '') => ({
  'X-Actor-Id': String(obtenerActorScm()),
  ...(idempotent ? { 'Idempotency-Key': operationId || crypto.randomUUID() } : {}),
});
const body = async (request) => (await request()).data;

export const anularOrdenFabricacionScm = (order, motivo) => body(() => api.post(
  `/scm/v1/ordenes-fabricacion/${encodeURIComponent(order.id)}/anular`,
  { version: order.version, motivo },
  { headers: headers(true) },
));

export const reemplazarOrdenFabricacionScm = (order, motivo, operationId) => body(() => api.post(
  `/scm/v1/ordenes-fabricacion/${encodeURIComponent(order.id)}/reemplazar`,
  { version: order.version, motivo },
  { headers: { ...headers(true), ...(operationId ? { 'Idempotency-Key': operationId } : {}) } },
));

export const listarOrdenesFabricacionScm = (filters = {}) => {
  const { signal, ...params } = filters;
  return body(() => api.get(
    '/scm/v1/ordenes-fabricacion',
    { headers: headers(), params, signal },
  ));
};
export const obtenerOrdenFabricacionScm = (id, options = {}) => body(() => api.get(
  `/scm/v1/ordenes-fabricacion/${encodeURIComponent(id)}`,
  { headers: headers(), ...(options.signal ? { signal: options.signal } : {}) },
));
export const crearOrdenFabricacionExcepcionalScm = (payload, operationId = '') => body(
  () => api.post(
    '/scm/v1/ordenes-fabricacion/excepcionales',
    payload,
    { headers: headers(true, operationId) },
  ),
);
export const configurarOrdenFabricacionScm = (ofId, payload) => body(
  () => api.patch(
    `/scm/v1/ordenes-fabricacion/${encodeURIComponent(ofId)}`,
    payload,
    { headers: headers(true) },
  ),
);
export const crearFormulacionContextualScm = (ofId, runId, payload, operationId) => body(
  () => api.post(
    `/scm/v1/ordenes-fabricacion/${encodeURIComponent(ofId)}/corridas/${encodeURIComponent(runId)}/formulacion-contextual`,
    payload,
    { headers: { ...headers(), 'Idempotency-Key': operationId } },
  ),
);
export const liberarOrdenFabricacionScm = (ofId, version) => body(
  () => api.post(
    `/scm/v1/ordenes-fabricacion/${encodeURIComponent(ofId)}/liberar`,
    { version },
    { headers: headers(true) },
  ),
);
export const cerrarOrdenFabricacionScm = (ofId, payload) => body(
  () => api.post(
    `/scm/v1/ordenes-fabricacion/${encodeURIComponent(ofId)}/cerrar`,
    payload,
    { headers: headers(true) },
  ),
);
export const obtenerImpactoEjecucionOfScm = (ofId, action, options = {}) => body(() => api.get(
  `/scm/v1/ordenes-fabricacion/${encodeURIComponent(ofId)}/impacto-ejecucion`,
  { params: { accion: action }, headers: headers(), ...(options.signal ? { signal: options.signal } : {}) },
));
export const ejecutarControlOfScm = (of, action, payload, operationId = '') => body(() => api.post(
  `/scm/v1/ordenes-fabricacion/${encodeURIComponent(of.id)}/${String(action).toLowerCase()}-ejecucion`,
  payload,
  { headers: { ...headers(), 'Idempotency-Key': operationId || crypto.randomUUID() } },
));
export const obtenerPlanMangas = (ofId) => body(() => api.get(
  `/scm/v1/ordenes-fabricacion/${encodeURIComponent(ofId)}/plan-mangas`,
  { headers: headers() },
));
export const recalcularPlanMangas = (ofId) => body(() => api.post(
  `/scm/v1/ordenes-fabricacion/${encodeURIComponent(ofId)}/plan-mangas/recalcular`,
  {},
  { headers: headers(true) },
));
export const listarOtScm = (ofId, tipoOt, filters = {}) => body(() => api.get('/scm/v1/ots', {
  params: {
    ...(ofId ? { orden_operacion_id: ofId } : {}),
    ...(tipoOt ? { tipo_ot: tipoOt } : {}),
    ...(filters.fecha_operativa ? { fecha_operativa: filters.fecha_operativa } : {}),
    ...(filters.turno ? { turno: filters.turno } : {}),
    ...(filters.maquina_id ? { maquina_id: filters.maquina_id } : {}),
    ...(filters.vista ? { vista: filters.vista } : {}),
  },
  headers: headers(),
  ...(filters.signal ? { signal: filters.signal } : {}),
}));
export const obtenerOtScm = (id, options = {}) => body(() => api.get(
  `/scm/v1/ots/${encodeURIComponent(id)}`,
  {
    headers: headers(),
    ...(options.vista ? { params: { vista: options.vista } } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  },
));
export const listarJornadasPlantaScm = (filters = {}) => body(() => api.get(
  '/scm/v1/jornadas-planta',
  {
    params: {
      ...(filters.fecha_operativa ? { fecha_operativa: filters.fecha_operativa } : {}),
      ...(filters.turno ? { turno: filters.turno } : {}),
      ...(filters.maquina_id ? { maquina_id: filters.maquina_id } : {}),
      ...(filters.vista ? { vista: filters.vista } : {}),
    },
    headers: headers(),
    ...(filters.signal ? { signal: filters.signal } : {}),
  },
));
export const crearOtScm = (ofId, payload) => body(() => api.post(
  `/scm/v1/ordenes-fabricacion/${encodeURIComponent(ofId)}/ots`,
  payload,
  { headers: headers(true) },
));
export const crearOtFabricacionScm = (payload, operationId = crypto.randomUUID()) => body(() => api.post(
  '/scm/v1/ots/fabricacion',
  payload,
  { headers: { ...headers(), 'Idempotency-Key': operationId } },
));
export const anularOtScm = (otId, payload, operationId) => body(() => api.post(
  `/scm/v1/ots/${encodeURIComponent(otId)}/anular`, payload,
  { headers: { ...headers(), 'Idempotency-Key': operationId } },
));
export const crearTrabajoColorScm = (otId, payload) => body(() => api.post(
  `/scm/v1/ots/${encodeURIComponent(otId)}/trabajos-color`,
  payload,
  { headers: headers(true) },
));
export const listarContinuidadesMangaPendientesScm = (
  otId, objetivoFabricacionId,
) => body(() => api.get(
  `/scm/v1/ots/${encodeURIComponent(otId)}/continuidades-pendientes`,
  {
    params: { corrida_fabricacion_id: objetivoFabricacionId },
    headers: headers(),
  },
));
export const cambiarEstadoTrabajoColorScm = (
  workId, action, version, motivo = null,
) => body(() => api.post(
  `/scm/v1/trabajos-color/${encodeURIComponent(workId)}/${encodeURIComponent(action)}`,
  {
    version,
    ...(motivo?.trim() ? { motivo: motivo.trim() } : {}),
  },
  { headers: headers(true) },
));
export const asignarTrabajadorTrabajoColorScm = (
  workId, payload,
) => body(() => api.post(
  `/scm/v1/trabajos-color/${encodeURIComponent(workId)}/asignaciones`,
  payload,
  { headers: headers(true) },
));
// La reasignación masiva usa el mismo contrato y queda aislada para poder
// cambiar de endpoint sin alterar la pantalla cuando el backend lo especialice.
export const reasignarMangasTrabajoColorScm = (
  workId, payload,
) => asignarTrabajadorTrabajoColorScm(workId, payload);
export const agregarMangasTrabajoColorScm = (workId, payload) => body(() => api.post(
  `/scm/v1/trabajos-color/${encodeURIComponent(workId)}/mangas`,
  payload,
  { headers: headers(true) },
));
export const generarEtiquetasPrepesaje = (mangaIds, operationId) => body(() => api.post(
  `/scm/v1/mangas/${mangaIds[0]}/etiquetas-prepesaje`,
  { manga_ids: mangaIds },
  { headers: headers(true, operationId) },
));
export const cambiarEstadoOtScm = (otId, action, version) => body(() => api.post(
  `/scm/v1/ots/${otId}/${action}`,
  { version },
  { headers: headers(true) },
));
export const agregarMangasNormalesScm = (otId, payload) => body(() => api.post(
  `/scm/v1/ots/${otId}/mangas`,
  payload,
  { headers: headers(true) },
));
export const solicitarMangaExtraScm = (otId, payload) => body(() => api.post(
  `/scm/v1/ots/${otId}/mangas-extra/solicitudes`,
  payload,
  { headers: headers(true) },
));
export const listarSolicitudesMangaExtraScm = (ofId, estado) => body(
  () => api.get('/scm/v1/mangas-extra/solicitudes', {
    params: {
      ...(ofId ? { orden_operacion_id: ofId } : {}),
      ...(estado ? { estado } : {}),
    },
    headers: headers(),
  }),
);
export const aprobarMangaExtraScm = (requestId) => body(() => api.post(
  `/scm/v1/mangas-extra/solicitudes/${requestId}/aprobar`,
  {},
  { headers: headers(true) },
));
export const anularMangaScm = (mangaId, motivo) => body(() => api.post(
  `/scm/v1/mangas/${mangaId}/anular`,
  { motivo },
  { headers: headers(true) },
));
export const reemplazarEtiquetaScm = (labelId, motivo) => body(() => api.post(
  `/scm/v1/etiquetas/${labelId}/reemplazos`,
  { motivo },
  { headers: headers(true) },
));
export const obtenerPesajeMangaScm = (mangaId) => body(() => api.get(
  `/scm/v1/mangas/${mangaId}/pesaje`,
  { headers: headers() },
));
export const resolverFichaMangaScm = (entrada, options = {}) => body(() => api.get(
  '/scm/v1/mangas/ficha',
  {
    headers: headers(),
    params: { entrada },
    ...(options.signal ? { signal: options.signal } : {}),
  },
));
export const previsualizarCorreccionAsignacionMangaScm = (
  mangaId, destinoTrabajoId, destinoAsignacionId,
) => body(() => api.get(
  `/scm/v1/mangas/${encodeURIComponent(mangaId)}/correccion-asignacion/preview`,
  {
    params: {
      destino_trabajo_ot_id: destinoTrabajoId,
      ...(destinoAsignacionId ? { destino_asignacion_id: destinoAsignacionId } : {}),
    },
    headers: headers(),
  },
));
export const corregirAsignacionTrabajoMangaScm = (
  mangaId, payload, operationId,
) => body(() => api.post(
  `/scm/v1/mangas/${encodeURIComponent(mangaId)}/correcciones-asignacion`,
  payload,
  { headers: { ...headers(), 'Idempotency-Key': operationId || crypto.randomUUID() } },
));
export const solicitarCorreccionPesajeScm = (
  weighingId, payload,
) => body(() => api.post(
  `/scm/v1/pesajes/${weighingId}/correcciones`,
  payload,
  { headers: headers(true) },
));
export const anularPesajeScm = (weighingId, payload) => body(() => api.post(
  `/scm/v1/pesajes/${weighingId}/anular`, payload,
  { headers: headers(true) },
));
export const reabrirMangaScm = (mangaId, payload, operationId) => body(() => api.post(
  `/scm/v1/mangas/${mangaId}/reabrir`, payload,
  { headers: headers(true, operationId) },
));

export const aprobarCorreccionPesajeScm = (
  correctionId, payload = {},
) => body(() => api.post(
  `/scm/v1/correcciones-pesaje/${correctionId}/aprobar`,
  payload,
  { headers: headers(true) },
));

export const cerrarMangaDesdeControlScm = (mangaId, payload, operationId) => body(() => api.post(
  `/scm/v1/mangas/${mangaId}/cerrar-desde-control`, payload,
  { headers: { ...headers(), 'Idempotency-Key': operationId } },
));
