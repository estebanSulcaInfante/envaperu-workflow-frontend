import api from './api';
import { obtenerActorScm } from './scmEngineeringApi';

const config = (idempotent = false) => ({
  headers: {
    'X-Actor-Id': String(obtenerActorScm()),
    ...(idempotent ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
  },
});

const data = async (request) => (await request()).data;
const listRequest = (params = {}, options = {}, defaults = {}) => ({
  ...config(),
  ...(options.signal ? { signal: options.signal } : {}),
  params: { ...defaults, ...params },
});

export const explorarSaldosInventarioScm = (params = {}, options = {}) => data(
  () => api.get('/scm/v1/inventario/explorador', listRequest(params, options)),
);

// Compatibilidad para consumidores ajenos al explorador. La vista principal
// usa exclusivamente el contrato paginado anterior.
export const listarSaldosInventarioScm = () => data(
  () => api.get('/scm/v1/inventario/saldos', config()),
);

export const listarMovimientosInventarioScm = (params = {}, options = {}) => data(
  () => api.get('/scm/v1/inventario/movimientos', listRequest(params, options, { limite: 100 })),
);

export const listarPesajesInventarioScm = (params = {}, options = {}) => data(
  () => api.get('/scm/v1/inventario/kardex-piezas/pesajes', listRequest(params, options, { pagina: 1, limite: 25 })),
);

export const exportarKardexPiezasScm = async (piezaId = null, options = {}) => {
  const request = { ...config(), responseType: 'blob', ...(options.signal ? { signal: options.signal } : {}) };
  if (piezaId !== null && piezaId !== undefined && piezaId !== '') {
    request.params = { pieza_id: Array.isArray(piezaId) ? piezaId.filter(Boolean).join(',') : piezaId };
  }
  if (options.params) {
    request.params = { ...(request.params || {}), ...options.params };
    if (Array.isArray(request.params.pieza_id)) request.params.pieza_id = request.params.pieza_id.filter(Boolean).join(',');
  }
  const response = await api.get('/scm/v1/inventario/kardex-piezas/exportar', request);
  const disposition = response.headers?.['content-disposition'] || '';
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const quoted = disposition.match(/filename="?([^";]+)"?/i)?.[1];
  const tabla = request.params?.tabla;
  const defaultName = tabla ? `kardex-piezas-wip-${tabla}.xlsx` : 'kardex-piezas-wip.xlsx';
  return {
    blob: response.data,
    filename: encoded ? decodeURIComponent(encoded) : (quoted || defaultName),
  };
};

export const obtenerInventarioPiezasScm = (params = {}) => data(
  () => api.get('/scm/v1/inventario/kardex-piezas/inventario', { ...config(), params }),
);

// Alias para conservar compatibilidad con consumidores anteriores.
export const obtenerInventarioInicialPiezasScm = (params = {}) => obtenerInventarioPiezasScm(params);

export const registrarMovimientoInventarioScm = (payload) => data(
  () => api.post('/scm/v1/inventario/movimientos', payload, config(true)),
);

export const listarAperturasInventarioScm = () => data(
  () => api.get('/scm/v1/inventario/aperturas', config()),
);

export const crearAperturaInventarioScm = (payload) => data(
  () => api.post('/scm/v1/inventario/aperturas', payload, config(true)),
);

export const actualizarAperturaInventarioScm = (id, payload) => data(
  () => api.put(`/scm/v1/inventario/aperturas/${id}`, payload, config(true)),
);

export const enviarAperturaInventarioScm = (id, version) => data(
  () => api.post(`/scm/v1/inventario/aperturas/${id}/enviar`, { version }, config(true)),
);

export const resolverAperturaInventarioScm = (id, payload) => data(
  () => api.post(`/scm/v1/inventario/aperturas/${id}/resolver`, payload, config(true)),
);
