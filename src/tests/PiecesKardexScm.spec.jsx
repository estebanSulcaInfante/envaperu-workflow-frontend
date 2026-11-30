import { createTheme, ThemeProvider } from '@mui/material';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import PiecesKardexScm from '../components/PiecesKardexScm';

const inventoryApi = vi.hoisted(() => ({
  explorarSaldosInventarioScm: vi.fn(),
  exportarKardexPiezasScm: vi.fn(),
  listarMovimientosInventarioScm: vi.fn(),
}));
const warehouseApi = vi.hoisted(() => ({
  obtenerAlcanceAlmacenScm: vi.fn(),
  obtenerResumenInventarioScm: vi.fn(),
}));
const actor = vi.hoisted(() => ({ can: vi.fn(() => true), actorId: 7 }));

vi.mock('../services/scmInventoryApi', () => inventoryApi);
vi.mock('../services/scmWarehouseOperationsApi', () => warehouseApi);
vi.mock('../services/scmEngineeringApi', () => ({
  mensajeErrorScm: vi.fn((_error, fallback) => fallback),
}));
vi.mock('../context/ScmActorContext', () => ({
  useScmActor: () => actor,
}));

const renderView = (path = '/') => render(
  <ThemeProvider theme={createTheme()}>
    <MemoryRouter initialEntries={[path]}><PiecesKardexScm /></MemoryRouter>
  </ThemeProvider>,
);

const balancePage = (items = []) => ({
  items,
  page: { total: items.length, has_more: false, next_cursor: null, limit: 25 },
  as_of: '2026-11-30T16:00:00Z',
});

describe('Kardex especializado de piezas y WIP', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actor.can.mockReturnValue(true);
    warehouseApi.obtenerAlcanceAlmacenScm.mockResolvedValue({
      configurado: true,
      control_transversal: false,
      almacenes: [{ codigo: 'ALM-PZ', clases_articulo: ['PIEZA_COLOR', 'SUBENSAMBLE_WIP'] }],
    });
    warehouseApi.obtenerResumenInventarioScm.mockResolvedValue({
      piezas_kg: [{ fisico: '12.500', reservado: '2.000', no_disponible: '0.000', libre: '10.500' }],
      piezas: [{ id: 11, nombre: 'Asa azul', codigo: 'PZ-ASA' }, { id: 12, nombre: 'Cuerpo WIP', codigo: 'WIP-01' }],
      as_of: '2026-11-30T16:00:00Z',
    });
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue(balancePage());
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({ items: [] });
  });

  it('consulta sólo PIEZAS_WIP en KG, inicia en saldos y no envía scope', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue(balancePage([{
      id: 'saldo-1',
      articulo: { codigo: 'PZ-ASA-01', nombre: 'Asa azul', clase: 'PIEZA_COLOR' },
      ubicacion: { codigo: 'PZ-A1', nombre: 'Rack A1' },
      cantidad_fisica: '12.500', cantidad_reservada: '2.000',
      cantidad_no_disponible: '0.000', cantidad_libre: '10.500', unidad: 'KG',
    }]));

    renderView();

    expect(await screen.findByRole('heading', { name: 'Inventario de piezas y WIP' })).toBeVisible();
    expect(screen.getByRole('tab', { name: /Saldos/i })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/PZ-ASA-01/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Conteo C66' })).toHaveAttribute('href', '/almacen/inventario-c66');
    expect(screen.getByRole('link', { name: 'Revisión de faltantes' })).toHaveAttribute('href', '/almacen/revision-faltantes');
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ kardex: 'PIEZAS_WIP', unidad: 'KG', limite: 25 }),
    ));
    expect(warehouseApi.obtenerResumenInventarioScm).toHaveBeenCalledWith({ kardex: 'PIEZAS_WIP', unidad: 'KG' });
    const query = inventoryApi.explorarSaldosInventarioScm.mock.calls.at(-1)[0];
    expect(query).not.toHaveProperty('scope');
    expect(query).not.toHaveProperty('kardex', 'MATERIALES');
    expect(screen.getAllByText(/Saldo registrado/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/12.50 KG/)).toBeVisible();
  });

  it('consulta movimientos KG al cambiar de pestaña y conserva sólo lectura', async () => {
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({ items: [{
      id: 'mov-1', created_at: '2026-11-30T15:00:00Z', articulo_codigo: 'WIP-01',
      articulo_nombre: 'Cuerpo WIP', clase: 'SUBENSAMBLE_WIP', ubicacion_codigo: 'PZ-A1', tipo: 'ENTRADA',
      cantidad_delta: '4.000', saldo_fisico_resultante: '14.000', motivo: 'Recepción', unidad: 'KG',
    }] });
    renderView();
    await userEvent.click(await screen.findByRole('tab', { name: /Movimientos de Kardex/i }));

    expect((await screen.findAllByText(/WIP-01/)).length).toBeGreaterThan(0);
    expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ unidad: 'KG', kardex: 'PIEZAS_WIP' }),
    );
    expect(screen.queryByRole('button', { name: /Registrar|Ajustar|Apertura/i })).not.toBeInTheDocument();
  });

  it('abre el deep link de movimientos con orden reciente válido para la API', async () => {
    renderView('/almacen/kardex-piezas?tab=movements');
    expect(await screen.findByRole('tab', { name: /Movimientos/i })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ unidad: 'KG', kardex: 'PIEZAS_WIP', ordenar: 'RECIENTES' }),
    ));
    expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledTimes(1);
  });

  it('hidrata filtros desde URL, los envía al servidor y conserva q al cambiar de pestaña', async () => {
    renderView('/almacen/kardex-piezas?q=asa&ubicacion=PZ-A1&disponibilidad=LIBRE&ordenar=LIBRE_DESC&limite=50');
    const search = await screen.findByLabelText('Buscar pieza o WIP');
    expect(search).toHaveValue('asa');
    expect(search).toHaveAttribute('placeholder', 'Código, nombre o ubicación');
    expect(screen.getByRole('combobox', { name: 'Ubicación' })).toHaveTextContent('PZ-A1');
    expect(screen.getByRole('combobox', { name: 'Disponibilidad' })).toHaveTextContent('Con saldo libre');
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'asa', ubicacion: 'PZ-A1', disponibilidad: 'LIBRE', ordenar: 'LIBRE_DESC', limite: 50 }),
    ));
    await userEvent.click(screen.getByRole('tab', { name: /Movimientos/i }));
    expect(screen.getByLabelText('Buscar pieza o WIP')).toHaveValue('asa');
    expect(screen.getByLabelText('Buscar pieza o WIP')).toHaveAttribute('placeholder', 'Código, nombre, ubicación o referencia');
    await waitFor(() => expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'asa', ubicacion: 'PZ-A1', ordenar: 'RECIENTES', limite: 50 }),
    ));
    expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledTimes(1);
  });

  it('consulta una sola vez el valor final tras escribir varias letras', async () => {
    renderView();
    const search = await screen.findByLabelText('Buscar pieza o WIP');
    await userEvent.type(search, 'asa');
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'asa' }),
    ));
    const searchedCalls = inventoryApi.explorarSaldosInventarioScm.mock.calls.filter(([params]) => params.q);
    expect(searchedCalls).toHaveLength(1);
  });

  it('expone fallo recuperable y vuelve a cargar con Reintentar', async () => {
    inventoryApi.explorarSaldosInventarioScm
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(balancePage());
    renderView();
    expect(await screen.findByText(/No se pudo cargar el Inventario/i)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Reintentar/i }));
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/No hay saldos de piezas y WIP/i)).toBeVisible();
  });

  it('conserva la última respuesta al fallar Actualizar para la misma consulta y la marca desactualizada', async () => {
    const item = { id: 'saldo-stale', articulo: { codigo: 'PZ-STALE', nombre: 'Pieza conservada', clase: 'PIEZA_COLOR' }, ubicacion: { codigo: 'PZ-A1', nombre: 'Rack A1' }, cantidad_fisica: '2.000', cantidad_libre: '2.000', unidad: 'KG' };
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValueOnce(balancePage([item])).mockRejectedValueOnce(new Error('offline'));
    renderView();
    expect(await screen.findByText(/PZ-STALE/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(await screen.findByText(/última respuesta válida/i)).toBeVisible();
    expect(screen.getByText(/PZ-STALE/)).toBeVisible();
  });

  it('mantiene los kilos del resumen si falla la actualización', async () => {
    renderView();
    expect(await screen.findByText('12.50 KG')).toBeVisible();
    warehouseApi.obtenerResumenInventarioScm.mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(await screen.findByText(/Resumen desactualizado/i)).toBeVisible();
    expect(screen.getByText('12.50 KG')).toBeVisible();
  });

  it('muestra molde, color y swatch sólo desde los campos explícitos de API en saldos', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue(balancePage([{
      id: 'saldo-meta',
      articulo: { codigo: 'PZ-META', nombre: 'Pieza con nombre que no debe inferir color' },
      pieza_nombre: 'Pieza base explícita',
      articulo_nombre: 'Pieza con nombre que no debe inferir color',
      molde_nombre: 'Molde explícito', color_nombre: 'Azul explícito', color_hex: '#123ABC',
      ubicacion: { codigo: 'PZ-A1', nombre: 'Rack A1' }, cantidad_fisica: '1', cantidad_libre: '1', unidad: 'KG',
    }, {
      id: 'saldo-sin-meta', articulo: { codigo: 'PZ-SIN', nombre: 'Rojo no es color' },
      ubicacion: { codigo: 'PZ-A2', nombre: 'Rack A2' }, cantidad_fisica: '1', cantidad_libre: '1', unidad: 'KG',
    }]));

    renderView();

    expect(await screen.findByText('Molde explícito')).toBeVisible();
    expect(screen.getByText('Pieza base explícita')).toBeVisible();
    expect(screen.getAllByText('Azul explícito').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin registro').length).toBeGreaterThan(0);
    expect(screen.getByTestId('kardex-color-swatch-#123ABC')).toBeVisible();
    expect(screen.getByText(/Rojo no es color/)).toBeVisible();
  });

  it('muestra metadata explícita también en movimientos y abre exportación con todas las piezas por defecto', async () => {
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({ items: [{
      id: 'mov-meta', created_at: '2026-11-30T15:00:00Z', articulo_codigo: 'PZ-01',
      articulo_nombre: 'Pieza azul', pieza_nombre: 'Pieza base', clase: 'PIEZA_COLOR', molde_nombre: 'Molde pieza', color_nombre: 'Verde', color_hex: '#0A0',
      ubicacion_codigo: 'PZ-A1', tipo: 'ENTRADA', cantidad_delta: '4.000', saldo_fisico_resultante: '14.000', motivo: 'Recepción', unidad: 'KG',
    }] });
    renderView();
    await userEvent.click(await screen.findByRole('tab', { name: /Movimientos de Kardex/i }));
    expect(await screen.findByText('Molde pieza')).toBeVisible();
    expect(screen.getByText('Pieza base')).toBeVisible();
    expect(screen.getByText('Verde')).toBeVisible();
    expect(screen.getByTestId('kardex-color-swatch-#0A0')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: /Exportar a Excel/i }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Saldos y Movimientos');
    expect(screen.getByRole('dialog')).toHaveTextContent('Todas las piezas');
    expect(screen.getByRole('combobox', { name: /Pieza/i })).toBeVisible();
  });

  it('selecciona una pieza del catálogo ya entregado y envía sólo su id al exportar', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:excel');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    inventoryApi.exportarKardexPiezasScm.mockResolvedValue({ blob: new Blob(['xlsx']), filename: 'kardex.xlsx' });

    renderView();
    expect(await screen.findByRole('heading', { name: 'Inventario de piezas y WIP' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Exportar a Excel/i }));
    const picker = screen.getByRole('combobox', { name: /Pieza/i });
    await userEvent.click(picker);
    expect(await screen.findByRole('option', { name: /Asa azul/ })).toBeVisible();
    await userEvent.click(screen.getByRole('option', { name: /Asa azul/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Alcance seleccionado: Asa azul');
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));

    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledWith(11, expect.objectContaining({ signal: expect.any(AbortSignal) })));
    expect(screen.getByRole('alert')).toHaveTextContent('Descarga iniciada');
    expect(linkClick).toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:excel');
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    linkClick.mockRestore();
  });

  it('informa espera y error recuperable al fallar la exportación', async () => {
    let rejectExport;
    inventoryApi.exportarKardexPiezasScm.mockReturnValue(new Promise((_, reject) => { rejectExport = reject; }));
    renderView();
    expect(await screen.findByRole('heading', { name: 'Inventario de piezas y WIP' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Exportar a Excel/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Preparando el Excel');
    rejectExport(new Error('offline'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/No se pudo descargar el Excel/i);
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled();
  });

  it('aborta una exportación pendiente al desmontar el actor y no crea una descarga tardía', async () => {
    let resolveExport;
    inventoryApi.exportarKardexPiezasScm.mockReturnValue(new Promise((resolve) => { resolveExport = resolve; }));
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:stale');
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const view = renderView();
    expect(await screen.findByRole('heading', { name: 'Inventario de piezas y WIP' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Exportar a Excel/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Preparando el Excel');
    view.unmount();
    resolveExport({ blob: new Blob(['old actor']), filename: 'old.xlsx' });
    await Promise.resolve();
    await Promise.resolve();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(linkClick).not.toHaveBeenCalled();
    createObjectURL.mockRestore();
    linkClick.mockRestore();
  });
});
