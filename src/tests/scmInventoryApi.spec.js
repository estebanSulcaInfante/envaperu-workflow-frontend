import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));

vi.mock('../services/api', () => ({
  default: { get: getMock },
}));
vi.mock('../services/scmEngineeringApi', () => ({
  obtenerActorScm: () => 8,
}));

import {
  explorarSaldosInventarioScm,
  exportarKardexPiezasScm,
  obtenerInventarioInicialPiezasScm,
  obtenerInventarioPiezasScm,
  listarMovimientosInventarioScm,
  listarPesajesInventarioScm,
} from '../services/scmInventoryApi';

describe('explorador paginado del Kardex', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMock.mockResolvedValue({ data: { items: [], page: { total: 0 } } });
  });

  it('envía filtros y cursor al backend sin descargar el Kardex completo', async () => {
    const params = {
      kardex: 'PIEZAS_WIP', q: 'asa', ubicacion: 'PZ-A1',
      disponibilidad: 'LIBRE', ordenar: 'CODIGO', limite: 25,
      cursor: 'cursor-segunda-pagina',
    };

    await explorarSaldosInventarioScm(params);

    expect(getMock).toHaveBeenCalledWith('/scm/v1/inventario/explorador', {
      headers: { 'X-Actor-Id': '8' },
      params,
    });
  });

  it('propaga AbortSignal de lista sin serializarlo como filtro', async () => {
    const signal = new AbortController().signal;
    const params = { q: 'nuevo' };

    await explorarSaldosInventarioScm(params, { signal });

    expect(getMock).toHaveBeenCalledWith('/scm/v1/inventario/explorador', {
      headers: { 'X-Actor-Id': '8' },
      signal,
      params: { q: 'nuevo' },
    });
  });

  it('envía unidad KG como filtro explícito en los movimientos', async () => {
    await listarMovimientosInventarioScm({ unidad: 'KG' });

    expect(getMock).toHaveBeenCalledWith('/scm/v1/inventario/movimientos', {
      headers: { 'X-Actor-Id': '8' },
      params: { limite: 100, unidad: 'KG' },
    });
  });

  it('consulta pesajes paginados con manga opcional y propaga la cancelación', async () => {
    const signal = new AbortController().signal;
    await listarPesajesInventarioScm({ manga: 'M-001', pagina: 2, limite: 100 }, { signal });

    expect(getMock).toHaveBeenCalledWith('/scm/v1/inventario/kardex-piezas/pesajes', {
      headers: { 'X-Actor-Id': '8' },
      signal,
      params: { pagina: 2, limite: 100, manga: 'M-001' },
    });
  });

  it('envía el rango Lima inclusivo junto con manga para el historial', async () => {
    await listarPesajesInventarioScm({ manga: 'M-001', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30' });

    expect(getMock).toHaveBeenCalledWith('/scm/v1/inventario/kardex-piezas/pesajes', {
      headers: { 'X-Actor-Id': '8' },
      params: { pagina: 1, limite: 25, manga: 'M-001', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30' },
    });
  });

  it('descarga el Excel binario autenticado sin filtro por defecto o con pieza_id explícito', async () => {
    getMock.mockResolvedValue({
      data: new Blob(['xlsx']),
      headers: { 'content-disposition': 'attachment; filename="kardex.xlsx"' },
    });

    await exportarKardexPiezasScm();
    expect(getMock).toHaveBeenLastCalledWith('/scm/v1/inventario/kardex-piezas/exportar', {
      headers: { 'X-Actor-Id': '8' },
      responseType: 'blob',
    });

    await exportarKardexPiezasScm(42);
    expect(getMock).toHaveBeenLastCalledWith('/scm/v1/inventario/kardex-piezas/exportar', {
      headers: { 'X-Actor-Id': '8' },
      params: { pieza_id: 42 },
      responseType: 'blob',
    });
  });

  it.each(['saldos', 'movimientos', 'inventario', 'pesajes'])(
    'identifica el libro de %s cuando el navegador no recibe el nombre del servidor',
    async (tabla) => {
      getMock.mockResolvedValue({ data: new Blob(['xlsx']), headers: {} });
      const libro = await exportarKardexPiezasScm(null, { params: { tabla } });
      expect(libro.filename).toBe(`kardex-piezas-wip-${tabla}.xlsx`);
    },
  );

  it('envía filtros propios del historial al exportar pesajes', async () => {
    getMock.mockResolvedValue({
      data: new Blob(['xlsx']),
      headers: { 'content-disposition': 'attachment; filename="pesajes.xlsx"' },
    });

    await exportarKardexPiezasScm(undefined, { params: { tabla: 'pesajes', manga: 'M-001', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30' } });

    expect(getMock).toHaveBeenLastCalledWith('/scm/v1/inventario/kardex-piezas/exportar', {
      headers: { 'X-Actor-Id': '8' },
      params: { tabla: 'pesajes', manga: 'M-001', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30' },
      responseType: 'blob',
    });
  });

  it('propaga AbortSignal para cancelar una descarga si cambia el actor', async () => {
    getMock.mockResolvedValue({ data: new Blob(['xlsx']), headers: {} });
    const signal = new AbortController().signal;

    await exportarKardexPiezasScm(null, { signal });

    expect(getMock).toHaveBeenLastCalledWith('/scm/v1/inventario/kardex-piezas/exportar', {
      headers: { 'X-Actor-Id': '8' },
      responseType: 'blob',
      signal,
    });
  });

  it('consulta el inventario de piezas por habitación con autorización de lectura', async () => {
    await obtenerInventarioPiezasScm({ q: 'asa', zona: 'Z1' });

    expect(getMock).toHaveBeenLastCalledWith('/scm/v1/inventario/kardex-piezas/inventario', {
      headers: { 'X-Actor-Id': '8' },
      params: { q: 'asa', zona: 'Z1' },
    });
  });

  it('conserva el alias histórico para la vista de inventario', async () => {
    await obtenerInventarioInicialPiezasScm();
    expect(getMock).toHaveBeenLastCalledWith('/scm/v1/inventario/kardex-piezas/inventario', {
      headers: { 'X-Actor-Id': '8' },
      params: {},
    });
  });
});
