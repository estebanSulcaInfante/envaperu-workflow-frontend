import { createTheme, ThemeProvider } from '@mui/material';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import PiecesKardexScm from '../components/PiecesKardexScm';

const inventoryApi = vi.hoisted(() => ({
  explorarSaldosInventarioScm: vi.fn(),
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

    expect(await screen.findByRole('heading', { name: 'Kardex de piezas y WIP' })).toBeVisible();
    expect(screen.getByRole('tab', { name: /Saldos/i })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/PZ-ASA-01/)).toBeVisible();
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ kardex: 'PIEZAS_WIP', unidad: 'KG', limite: 25 }),
    ));
    expect(warehouseApi.obtenerResumenInventarioScm).toHaveBeenCalledWith({ kardex: 'PIEZAS_WIP', unidad: 'KG' });
    const query = inventoryApi.explorarSaldosInventarioScm.mock.calls.at(-1)[0];
    expect(query).not.toHaveProperty('scope');
    expect(query).not.toHaveProperty('kardex', 'MATERIALES');
    expect(screen.getAllByText(/Saldo en Kardex/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/12.50 KG/)).toBeVisible();
  });

  it('consulta movimientos KG al cambiar de pestaña y conserva sólo lectura', async () => {
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({ items: [{
      id: 'mov-1', created_at: '2026-11-30T15:00:00Z', articulo_codigo: 'WIP-01',
      articulo_nombre: 'Cuerpo WIP', ubicacion_codigo: 'PZ-A1', tipo: 'ENTRADA',
      cantidad_delta: '4.000', saldo_fisico_resultante: '14.000', motivo: 'Recepción', unidad: 'KG',
    }] });
    renderView();
    await userEvent.click(await screen.findByRole('tab', { name: /Movimientos/i }));

    expect(await screen.findByText(/WIP-01/)).toBeVisible();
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
    expect(await screen.findByText(/No se pudo cargar el Kardex/i)).toBeVisible();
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
});
