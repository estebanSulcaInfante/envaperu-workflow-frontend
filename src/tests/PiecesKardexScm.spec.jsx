import { createTheme, ThemeProvider } from '@mui/material';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import PiecesKardexScm from '../components/PiecesKardexScm';

const inventoryApi = vi.hoisted(() => ({
  explorarSaldosInventarioScm: vi.fn(),
  exportarKardexPiezasScm: vi.fn(),
  obtenerInventarioPiezasScm: vi.fn(),
  listarMovimientosInventarioScm: vi.fn(),
  listarPesajesInventarioScm: vi.fn(),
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

const LocationProbe = () => <output data-testid="location-search">{useLocation().search}</output>;
const BackProbe = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>Atrás de prueba</button>;
};

const renderView = (path = '/', { probe = false, back = false } = {}) => render(
  <ThemeProvider theme={createTheme()}>
    <MemoryRouter initialEntries={[path]}><PiecesKardexScm />{probe && <LocationProbe />}{back && <BackProbe />}</MemoryRouter>
  </ThemeProvider>,
);

const balancePage = (items = []) => ({
  items,
  page: { total: items.length, has_more: false, next_cursor: null, limit: 25 },
  as_of: '2026-11-30T16:00:00Z',
  totales: { fisico_kg: '12.500', reservado_kg: '2.000', no_disponible_kg: '0.000', libre_kg: '10.500' },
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
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({ items: [], total: 0 });
    inventoryApi.obtenerInventarioPiezasScm.mockResolvedValue({ items: [], zonas: [] });
  });

  it('indica el alcance al consultar el historial sin permiso de pesajes de Producción', async () => {
    actor.can.mockImplementation((permission) => permission === 'INVENTARIO_VER');
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-001');
    expect(await screen.findByText(/Los pesajes de Producción requieren el permiso/)).toBeVisible();
    expect(await screen.findByText('No hay pesajes visibles para esta consulta.')).toBeVisible();
  });

  it('mantiene disponible la pestaña de inventario inicial sin consultarlo mientras la vista principal sigue abierta', async () => {
    renderView();

    expect(await screen.findByRole('heading', { name: 'Inventario de piezas y WIP' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Inventario por habitación' })).toBeVisible();
    expect(inventoryApi.obtenerInventarioPiezasScm).not.toHaveBeenCalled();
  });

  it('mantiene un shell único con pestañas sobre el contenido dinámico y sin subtítulo redundante', async () => {
    renderView('/almacen/kardex-piezas?vista=inventario-inicial');

    const shell = await screen.findByTestId('pieces-kardex-shell');
    const tablist = within(shell).getByRole('tablist');
    const panel = within(shell).getByRole('tabpanel');

    expect(tablist.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(panel).getByRole('heading', { name: 'Inventario por habitación' })).toBeVisible();
    expect(screen.queryByText('Consulta saldos, movimientos e inventario físico por habitación de piezas y subensambles en kilos.')).not.toBeInTheDocument();
  });

  it('carga el historial de pesajes sólo al abrirlo y conserva la ruta estable de la vista', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({
      items: [{
        id: 'pes-1', manga: 'M-001', fecha: '2026-11-30T15:00:00Z', operacion: 'CONTROL_INVENTARIO',
        pieza: 'Asa', color: 'Azul', bruto_kg: '12.000', tara_kg: '2.000', neto_kg: '10.000',
        variacion_kg: null, estado: 'EN_REVISION', zona: 'Almacén general',
      }],
      total: 1,
    });
    renderView('/almacen/kardex-piezas');

    expect(inventoryApi.listarPesajesInventarioScm).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('tab', { name: 'Historial de pesajes' }));
    expect(await screen.findByRole('heading', { name: 'Historial de pesajes' })).toBeVisible();
    await waitFor(() => expect(inventoryApi.listarPesajesInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ pagina: 1, limite: 25 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    expect(screen.getByText('30/11/2026, 10:00')).toBeVisible();
    expect(screen.getByText('Control de inventario')).toBeVisible();
    expect(screen.getByText('—')).toBeVisible();
    expect(screen.getByText('M-001')).toBeVisible();
  });

  it('descarga el historial usando sólo manga y fechas propios, y muestra éxito', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({ items: [], total: 0 });
    inventoryApi.exportarKardexPiezasScm.mockResolvedValue({ blob: new Blob(['xlsx']), filename: 'pesajes.xlsx' });
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pesajes');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-EXPORT&pesajes_fecha_desde=2026-11-01&pesajes_fecha_hasta=2026-11-30&q=ignorar&ubicacion=Z1&pieza_id=PIEZA%3A4', { probe: true });
    await screen.findByText('No hay pesajes visibles para esta consulta.');
    expect(screen.getByText('Descargar Excel')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Descargar historial de pesajes en Excel' }));
    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledWith(undefined, expect.objectContaining({
      params: { tabla: 'pesajes', manga: 'M-EXPORT', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30' },
    })));
    expect(screen.getByText('Excel descargado: historial de pesajes.')).toBeVisible();
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:pesajes');
    expect(linkClick).toHaveBeenCalled();
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    linkClick.mockRestore();
  });

  it('bloquea la exportación del historial mientras se confirma manga o el rango es inválido', async () => {
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-EXPORT&pesajes_fecha_desde=2026-12-01&pesajes_fecha_hasta=2026-11-30');
    expect(await screen.findByRole('alert', { name: 'Rango de fechas inválido' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Descargar historial de pesajes en Excel' })).toBeDisabled();
    expect(inventoryApi.exportarKardexPiezasScm).not.toHaveBeenCalled();
  });

  it('deshabilita la exportación mientras el filtro de manga espera su debounce', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({ items: [], total: 0 });
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-EXPORT');
    const mangaFilter = await screen.findByRole('textbox', { name: 'Filtrar por manga exacta' });
    await screen.findByRole('button', { name: 'Descargar historial de pesajes en Excel' });
    await userEvent.type(mangaFilter, 'X');
    expect(screen.getByRole('button', { name: 'Descargar historial de pesajes en Excel' })).toBeDisabled();
    expect(inventoryApi.exportarKardexPiezasScm).not.toHaveBeenCalled();
  });

  it('reintenta el historial con la solicitud original sin pieza', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({ items: [], total: 0 });
    inventoryApi.exportarKardexPiezasScm
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ blob: new Blob(['xlsx']), filename: 'pesajes.xlsx' });
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-RETRY&pesajes_fecha_desde=2026-11-01&pesajes_fecha_hasta=2026-11-30');
    await screen.findByText('No hay pesajes visibles para esta consulta.');
    await userEvent.click(screen.getByRole('button', { name: 'Descargar historial de pesajes en Excel' }));
    expect(await screen.findByRole('alert', { name: 'Error de exportación' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar exportación' }));
    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledTimes(2));
    expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenLastCalledWith(undefined, expect.objectContaining({
      params: { tabla: 'pesajes', manga: 'M-RETRY', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30' },
    }));
  });

  it('oculta un error de exportación al cambiar de pestaña para no mostrar feedback ajeno', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({ items: [], total: 0 });
    inventoryApi.exportarKardexPiezasScm.mockRejectedValueOnce(new Error('offline'));
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-RETRY');
    await screen.findByText('No hay pesajes visibles para esta consulta.');
    await userEvent.click(screen.getByRole('button', { name: 'Descargar historial de pesajes en Excel' }));
    expect(await screen.findByRole('alert', { name: 'Error de exportación' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Movimientos de Kardex' }));
    expect(screen.queryByRole('alert', { name: 'Error de exportación' })).not.toBeInTheDocument();
  });

  it('hidrata el filtro exacto de manga desde URL, distingue cero de ausente y al quitarlo consulta todas', async () => {
    inventoryApi.listarPesajesInventarioScm
      .mockResolvedValueOnce({ items: [{
        id: 'pes-2', manga: 'M-EXACTA', fecha: '2026-11-30T15:00:00Z', operacion: 'RECEPCION_ALMACEN',
        pieza: 'Cuerpo', color: 'Rojo', bruto_kg: '0', tara_kg: null, neto_kg: '0', variacion_kg: '0', estado: null, zona: null,
      }], total: 1 })
      .mockResolvedValueOnce({ items: [], total: 0 });
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-EXACTA');

    const mangaFilter = await screen.findByRole('textbox', { name: 'Filtrar por manga exacta' });
    expect(mangaFilter).toHaveValue('M-EXACTA');
    expect(screen.getByRole('button', { name: 'Quitar filtro de manga exacta' })).toBeVisible();
    expect(screen.getAllByText(/0[,.]000 kg/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ausente').length).toBeGreaterThan(0);
    expect(screen.getByText('Sin zona registrada')).toBeVisible();
    expect(screen.getByText('Recepción en almacén')).toBeVisible();
    await userEvent.clear(mangaFilter);
    await waitFor(() => expect(inventoryApi.listarPesajesInventarioScm.mock.calls.some(([params]) => !Object.prototype.hasOwnProperty.call(params, 'manga'))).toBe(true));
    expect(inventoryApi.listarPesajesInventarioScm.mock.calls.at(-1)[0]).not.toHaveProperty('manga');
  });

  it('abre el mismo historial con filtro exacto desde el detalle por manga', async () => {
    inventoryApi.obtenerInventarioPiezasScm.mockResolvedValue({ items: [{
      manga: 'M-DEEP', pieza: 'Asa', color: 'Verde', zona_codigo: 'Z1', zona: 'Almacén general',
      neto_kg: '4', disponible_kg: '4',
    }], zonas: [] });
    renderView('/almacen/kardex-piezas?vista=inventario');
    const manga = await screen.findByRole('link', { name: 'M-DEEP' });
    expect(manga).toHaveAttribute('href', '/almacen/kardex-piezas?vista=pesajes&manga=M-DEEP');
  });

  it('persiste búsqueda y zona del inventario por habitación y las recupera al volver desde pesajes', async () => {
    inventoryApi.obtenerInventarioPiezasScm.mockResolvedValue({ items: [{
      manga: 'M-CONTEXTO', pieza: 'Asa', color: 'Azul', zona_codigo: 'Z1', zona: 'Zona uno', neto_kg: '4', disponible_kg: '4',
    }], zonas: [{ codigo: 'Z1', nombre: 'Zona uno' }] });
    renderView('/almacen/kardex-piezas?vista=inventario', { probe: true, back: true });
    expect(await screen.findByText('M-CONTEXTO')).toBeVisible();
    await userEvent.type(screen.getByRole('textbox', { name: 'Buscar manga, pieza u orden' }), 'M-CONTEXTO');
    await userEvent.click(screen.getByRole('combobox', { name: 'Zona física' }));
    await userEvent.click(screen.getByRole('option', { name: 'Zona uno' }));
    expect(screen.getByTestId('location-search')).toHaveTextContent('vista=inventario');
    expect(screen.getByTestId('location-search')).toHaveTextContent('inventario_q=M-CONTEXTO');
    expect(screen.getByTestId('location-search')).toHaveTextContent('inventario_zona=Z1');
    await userEvent.click(screen.getByRole('link', { name: 'M-CONTEXTO' }));
    expect(screen.getByRole('textbox', { name: 'Filtrar por manga exacta' })).toHaveValue('M-CONTEXTO');
    await userEvent.click(screen.getByRole('button', { name: 'Atrás de prueba' }));
    expect(await screen.findByRole('textbox', { name: 'Buscar manga, pieza u orden' })).toHaveValue('M-CONTEXTO');
    expect(screen.getByRole('combobox', { name: 'Zona física' })).toHaveTextContent('Zona uno');
  });

  it('mantiene foco mientras confirma el filtro de manga y no consulta la página anterior durante el debounce', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({ items: [], total: 0 });
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-FOCUS');
    const mangaFilter = await screen.findByRole('textbox', { name: 'Filtrar por manga exacta' });
    await userEvent.clear(mangaFilter);
    await userEvent.type(mangaFilter, 'M-LARGO');
    expect(inventoryApi.listarPesajesInventarioScm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(inventoryApi.listarPesajesInventarioScm).toHaveBeenCalledTimes(2));
    expect(document.activeElement).toBe(mangaFilter);
    expect(inventoryApi.listarPesajesInventarioScm).toHaveBeenLastCalledWith(
      expect.objectContaining({ manga: 'M-LARGO', pagina: 1 }),
      expect.anything(),
    );
  });

  it('combina manga y rango de fechas del historial, conserva manga al limpiar fechas y persiste el rango', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({ items: [], total: 0 });
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-FECHA&pesajes_fecha_desde=2026-11-01&pesajes_fecha_hasta=2026-11-30', { probe: true });

    expect(await screen.findByLabelText('Desde')).toHaveValue('2026-11-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-11-30');
    await waitFor(() => expect(inventoryApi.listarPesajesInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ manga: 'M-FECHA', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30', pagina: 1 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    await userEvent.click(screen.getByRole('button', { name: 'Todas las fechas' }));
    expect(screen.getByTestId('location-search')).toHaveTextContent('manga=M-FECHA');
    expect(screen.getByTestId('location-search')).not.toHaveTextContent('pesajes_fecha_desde');
    await waitFor(() => expect(inventoryApi.listarPesajesInventarioScm.mock.calls.some(([params]) => params.manga === 'M-FECHA' && !params.fecha_desde && !params.fecha_hasta)).toBe(true));
  });

  it('bloquea la consulta del historial cuando el rango es inválido y muestra corrección', async () => {
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-FECHA&pesajes_fecha_desde=2026-12-01&pesajes_fecha_hasta=2026-11-01');
    expect(await screen.findByRole('alert', { name: 'Rango de fechas inválido' })).toHaveTextContent('La fecha inicial no puede ser posterior a la fecha final.');
    expect(inventoryApi.listarPesajesInventarioScm).not.toHaveBeenCalled();
  });

  it('oculta resultados previos al invertir el rango del historial y no solicita la página anterior', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({
      items: [{ id: 'pes-1', manga: 'M-FECHA', fecha: '2026-11-30T15:00:00Z', neto_kg: '1.000' }],
      total: 1,
    });
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-FECHA&pesajes_fecha_desde=2026-11-01&pesajes_fecha_hasta=2026-11-30');
    expect(await screen.findByText('1 pesaje')).toBeVisible();
    const callsBeforeInvalid = inventoryApi.listarPesajesInventarioScm.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } });
    expect(await screen.findByRole('alert', { name: 'Rango de fechas inválido' })).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(inventoryApi.listarPesajesInventarioScm).toHaveBeenCalledTimes(callsBeforeInvalid);
  });

  it('mantiene separados y persistentes los rangos de Movimientos y del Historial al alternar pestañas', async () => {
    renderView('/almacen/kardex-piezas?tab=movements&fecha_desde=2026-11-01&fecha_hasta=2026-11-02', { probe: true });
    await userEvent.click(await screen.findByRole('tab', { name: 'Historial de pesajes' }));
    expect(screen.getByTestId('location-search')).toHaveTextContent('fecha_desde=2026-11-01');
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-03' } });
    await waitFor(() => expect(screen.getByTestId('location-search')).toHaveTextContent('pesajes_fecha_desde=2026-12-01'));
    await userEvent.click(screen.getByRole('tab', { name: 'Movimientos de Kardex' }));
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-11-01');
    await userEvent.click(screen.getByRole('tab', { name: 'Historial de pesajes' }));
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
  });

  it('reinicia a la página 1 al cambiar el rango desde una página posterior', async () => {
    inventoryApi.listarPesajesInventarioScm.mockResolvedValue({
      items: [{ id: 'pes-1', manga: 'M-PAG', fecha: '2026-11-30T15:00:00Z' }],
      total: 26,
    });
    renderView('/almacen/kardex-piezas?vista=pesajes&manga=M-PAG&pesajes_fecha_desde=2026-11-01&pesajes_fecha_hasta=2026-11-30');
    const nextPage = await screen.findByRole('button', { name: 'Go to next page' });
    await userEvent.click(nextPage);
    await waitFor(() => expect(inventoryApi.listarPesajesInventarioScm).toHaveBeenLastCalledWith(
      expect.objectContaining({ pagina: 2 }),
      expect.anything(),
    ));
    const callsBeforeRange = inventoryApi.listarPesajesInventarioScm.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-01' } });
    await waitFor(() => expect(inventoryApi.listarPesajesInventarioScm).toHaveBeenLastCalledWith(
      expect.objectContaining({ pagina: 1, fecha_hasta: '2026-12-01' }),
      expect.anything(),
    ));
    expect(inventoryApi.listarPesajesInventarioScm.mock.calls.slice(callsBeforeRange).every(([params]) => params.pagina === 1)).toBe(true);
  });

  it('mantiene rótulos estables y la misma referencia de pestañas al cambiar de vista', async () => {
    renderView();

    const tablist = await screen.findByRole('tablist');
    expect(screen.getByRole('tab', { name: 'Stock' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Movimientos de Kardex' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Inventario por habitación' })).toBeVisible();

    await userEvent.click(screen.getByRole('tab', { name: 'Movimientos de Kardex' }));
    expect(screen.getByRole('tablist')).toBe(tablist);
    expect(screen.getByRole('tab', { name: 'Stock' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Movimientos de Kardex' })).toBeVisible();

    await userEvent.click(screen.getByRole('tab', { name: 'Inventario por habitación' }));
    expect(screen.getByRole('tablist')).toBe(tablist);
    expect(screen.getByRole('tab', { name: 'Inventario por habitación' })).toBeVisible();
  });

  it('presenta Stock y Ubicación en Kardex sin cambiar contrato de navegación', async () => {
    renderView('/', { probe: true });
    const stockTab = await screen.findByRole('tab', { name: 'Stock' });
    expect(stockTab).toHaveAttribute('id', 'pieces-kardex-tab-balances');
    expect(screen.getByRole('combobox', { name: 'Ubicación en Kardex' })).toBeVisible();
    expect(screen.getAllByText('Ubicación en Kardex').length).toBeGreaterThan(1);

    await userEvent.click(screen.getByRole('tab', { name: 'Movimientos de Kardex' }));
    expect(screen.getByTestId('location-search')).toHaveTextContent('tab=movements');
    expect(screen.getAllByText('Ubicación en Kardex').length).toBeGreaterThan(1);
    await userEvent.click(screen.getByRole('tab', { name: 'Stock' }));
    expect(screen.getByTestId('location-search')).toHaveTextContent('tab=balances');
  });

  it('carga el inventario inicial sólo al abrir el permalink, filtra por zona y separa histórico de disponible', async () => {
    inventoryApi.obtenerInventarioPiezasScm.mockResolvedValue({
      items: [
        {
          manga: 'M-001', of: 'OF-10', ot: 'OT-20', pieza: 'Asa', color: 'Azul',
          fecha_pesaje: '2026-11-30T14:00:00Z', neto_kg: '12.500', disponible_kg: '10.000',
          custodia: 'Producción', zona_codigo: 'Z1', zona: 'Almacén de piezas general', estado: 'DISPONIBLE',
        },
        {
          manga: 'M-002', of: 'OF-11', ot: 'OT-21', pieza: 'Cuerpo', color: 'Rojo',
          fecha_pesaje: '2026-11-29T14:00:00Z', neto_kg: '8.000', disponible_kg: '8.000',
          custodia: 'Armado', zona_codigo: null, zona: null, estado: 'EN_CUSTODIA',
        },
      ],
      zonas: [
        { codigo: 'Z1', nombre: 'Almacén de piezas general' },
        { codigo: 'Z2', nombre: 'Almacén de armado · 2.º piso' },
      ],
      pendientes: [{ pieza: 'Tapa', of: 'OF-12', zona_codigo: 'Z1', zona: 'Almacén de piezas general' }],
    });

    renderView('/almacen/kardex-piezas?vista=inventario-inicial');

    expect(await screen.findByRole('heading', { name: 'Inventario por habitación' })).toBeVisible();
    expect(inventoryApi.obtenerInventarioPiezasScm).toHaveBeenCalledTimes(1);
    expect(screen.getByText('M-001')).toBeVisible();
    expect(screen.getAllByText('12.500 KG').length).toBeGreaterThan(0);
    expect(screen.getAllByText('10.000 KG').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Zona por confirmar').length).toBeGreaterThan(0);
    expect(screen.getByText('Resumen por zona')).toBeVisible();
    expect(screen.getByText('Piezas informadas sin pesaje')).toBeVisible();
    expect(screen.getByText('Tapa')).toBeVisible();
    expect(screen.getByText('Producción')).toBeVisible();

    await userEvent.click(screen.getByRole('combobox', { name: 'Zona física' }));
    await userEvent.click(screen.getByRole('option', { name: 'Almacén de piezas general' }));
    expect(screen.getByText('M-001')).toBeVisible();
    expect(screen.queryByText('M-002')).not.toBeInTheDocument();
  });

  it('mantiene las tres vistas y el Excel general visibles al abrir inventario inicial', async () => {
    renderView('/almacen/kardex-piezas?vista=inventario-inicial');

    expect(await screen.findByRole('heading', { name: 'Inventario de piezas y WIP' })).toBeVisible();
    expect(screen.getByRole('tab', { name: /Stock/i })).toBeVisible();
    expect(screen.getByRole('tab', { name: /Movimientos de Kardex/i })).toBeVisible();
    expect(screen.getByRole('tab', { name: /Inventario por habitación/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/Integra las mangas del conteo y la precarga histórica/i)).toBeVisible();
    expect(inventoryApi.explorarSaldosInventarioScm).not.toHaveBeenCalled();
    expect(inventoryApi.listarMovimientosInventarioScm).not.toHaveBeenCalled();
  });

  it('conserva la búsqueda pendiente al entrar a inventario inicial', async () => {
    renderView('/', { probe: true });

    const search = await screen.findByLabelText('Buscar pieza o WIP');
    await userEvent.type(search, 'asa');
    await userEvent.click(screen.getByRole('tab', { name: /Inventario por habitación/i }));

    expect(await screen.findByRole('heading', { name: 'Inventario por habitación' })).toBeVisible();
    expect(screen.getByTestId('location-search')).toHaveTextContent('q=asa&vista=inventario');
  });

  it('conecta cada pestaña con su panel mediante ARIA', async () => {
    renderView();

    const balancesTab = await screen.findByRole('tab', { name: /Stock/i });
    const balancesPanel = screen.getByRole('tabpanel');
    expect(balancesTab).toHaveAttribute('aria-controls', balancesPanel.id);
    expect(balancesPanel).toHaveAttribute('aria-labelledby', balancesTab.id);
  });

  it('conserva la navegación y el Excel si falla el inventario inicial, y permite reintentar', async () => {
    inventoryApi.obtenerInventarioPiezasScm
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [], zonas: [] });

    renderView('/almacen/kardex-piezas?vista=inventario-inicial');

    expect(await screen.findByText(/No se pudo cargar el inventario/i)).toBeVisible();
    expect(screen.getByRole('tab', { name: /Stock/i })).toBeVisible();
    expect(screen.getByRole('tab', { name: /Movimientos de Kardex/i })).toBeVisible();
    expect(screen.getByRole('tab', { name: /Inventario por habitación/i })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(inventoryApi.obtenerInventarioPiezasScm).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Resumen por zona')).toBeVisible();
  });

  it('ignora una respuesta tardía de inventario inicial después de Actualizar', async () => {
    let resolveFirst;
    const firstResponse = new Promise((resolve) => { resolveFirst = resolve; });
    inventoryApi.obtenerInventarioPiezasScm
      .mockReturnValueOnce(firstResponse)
      .mockResolvedValueOnce({ items: [{ manga: 'M-NEW', zona_codigo: 'Z1', zona: 'Zona nueva', neto_kg: '1', disponible_kg: '1' }], zonas: [] });

    renderView('/almacen/kardex-piezas?vista=inventario-inicial');
    await waitFor(() => expect(inventoryApi.obtenerInventarioPiezasScm).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(inventoryApi.obtenerInventarioPiezasScm).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('M-NEW')).toBeVisible();

    resolveFirst({ items: [{ manga: 'M-OLD', zona_codigo: 'Z1', zona: 'Zona vieja', neto_kg: '9', disponible_kg: '9' }], zonas: [] });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText('M-OLD')).not.toBeInTheDocument();
    expect(screen.getByText('M-NEW')).toBeVisible();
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
    expect(screen.getByRole('tab', { name: /Stock/i })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/PZ-ASA-01/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Conteo C66' })).toHaveAttribute('href', '/almacen/inventario-c66');
    expect(screen.getByRole('link', { name: 'Revisión de faltantes' })).toHaveAttribute('href', '/almacen/revision-faltantes');
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ kardex: 'PIEZAS_WIP', unidad: 'KG', limite: 25 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    expect(warehouseApi.obtenerResumenInventarioScm).toHaveBeenCalledWith({ kardex: 'PIEZAS_WIP', unidad: 'KG' });
    const query = inventoryApi.explorarSaldosInventarioScm.mock.calls.at(-1)[0];
    expect(query).not.toHaveProperty('scope');
    expect(query).not.toHaveProperty('kardex', 'MATERIALES');
    expect(screen.getAllByText(/Stock registrado/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/12.50 KG/)).toBeVisible();
    expect(screen.getByText('Ubicación en Kardex: Rack A1 · PZ-A1')).toBeVisible();
  });

  it('usa los totales paginados activos para las tarjetas de Saldos', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue({
      ...balancePage([{ id: 'saldo-1', cantidad_fisica: '12.500', unidad: 'KG' }]),
      totales: { fisico_kg: '22', reservado_kg: '3', no_disponible_kg: '0', libre_kg: '19' },
    });
    renderView();

    expect((await screen.findAllByText('Stock registrado')).length).toBeGreaterThan(0);
    expect(screen.getByText('22.00 KG')).toBeVisible();
    expect(screen.getByText('3.00 KG')).toBeVisible();
    expect(screen.getAllByText('0.00 KG').length).toBeGreaterThan(0);
    expect(screen.getByText('19.00 KG')).toBeVisible();
    expect(screen.queryByText('12.50 KG')).not.toBeInTheDocument();
  });

  it('muestra todas las zonas registradas y el último inventariado sin inferir ubicación', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue({
      ...balancePage([{
        id: 'saldo-zonas',
        articulo: { codigo: 'PZ-ZONAS', nombre: 'Pieza con zonas', clase: 'PIEZA_COLOR' },
        cantidad_fisica: '4', cantidad_libre: '4', unidad: 'KG',
        zonas_registradas: ['Producción norte', 'Producción sur'],
        sin_zona_registrada: true,
        ultimo_inventariado: { tipo: 'PRECARGA_HISTORICA', fecha: '2026-11-01T15:00:00Z' },
      }, {
        id: 'saldo-sin-zona',
        articulo: { codigo: 'PZ-SIN-ZONA', nombre: 'Pieza sin zona', clase: 'PIEZA_COLOR' },
        cantidad_fisica: '0', cantidad_libre: '0', unidad: 'KG',
        zonas_registradas: [], sin_zona_registrada: true,
        ultimo_inventariado: { tipo: 'CONTEO_C66', estado_sesion: 'EN_CURSO', clase_evidencia: 'NO_HABIDA' },
      }]),
      ubicaciones_kardex: ['PRODUCCION_KG'],
    });
    renderView();

    expect(await screen.findByText('Ubicación en Kardex: PRODUCCION_KG')).toBeVisible();
    expect(screen.getAllByText('Ubicación en Kardex: PRODUCCION_KG')).toHaveLength(1);
    expect(screen.getAllByText('Zonas registradas').length).toBeGreaterThan(0);
    expect(screen.getByText(/Producción norte · Producción sur · Sin zona registrada/)).toBeVisible();
    expect(screen.getByText('Sin zona registrada')).toBeVisible();
    expect(screen.getByText('No habida · En curso sin fecha de conteo')).toBeVisible();
    expect(screen.getByText('Precarga histórica · sin fecha de conteo')).toBeVisible();
    const stockTable = screen.getByRole('table', { name: 'Stock registrado' });
    const headers = within(stockTable).getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers.indexOf('Stock registrado')).toBeLessThan(headers.indexOf('Zonas registradas'));
    expect(headers.indexOf('Zonas registradas')).toBeLessThan(headers.indexOf('Último inventariado · por manga'));
    expect(headers.indexOf('Último inventariado · por manga')).toBeLessThan(headers.indexOf('Libre'));
    const zoneCell = screen.getByText(/Producción norte · Producción sur · Sin zona registrada/).closest('td');
    expect(within(zoneCell).getByRole('link', { name: /Ver zonas de/ })).toBeVisible();
  });

  it('explicita varias ubicaciones y conserva la identidad Kardex de cada fila', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue({
      ...balancePage([{
        id: 'saldo-zona-a', articulo: { codigo: 'PZ-A', nombre: 'Pieza A', clase: 'PIEZA_COLOR' },
        ubicacion: { codigo: 'PRODUCCION_KG', nombre: 'Producción' },
        zonas_registradas: ['Zona norte'], cantidad_fisica: '2', cantidad_libre: '2', unidad: 'KG',
      }, {
        id: 'saldo-zona-b', articulo: { codigo: 'PZ-B', nombre: 'Pieza B', clase: 'PIEZA_COLOR' },
        ubicacion: { codigo: 'PRODUCCION_UN', nombre: 'Producción unidades' },
        zonas_registradas: ['Zona sur'], cantidad_fisica: '3', cantidad_libre: '3', unidad: 'KG',
      }]),
      ubicaciones_kardex: ['PRODUCCION_KG', 'PRODUCCION_UN'],
    });
    renderView();

    expect(await screen.findByText('Ubicación en Kardex: Varias ubicaciones en Kardex (PRODUCCION_KG · PRODUCCION_UN)')).toBeVisible();
    expect(screen.getByText('Ubicación en Kardex: Producción · PRODUCCION_KG')).toBeVisible();
    expect(screen.getByText('Ubicación en Kardex: Producción unidades · PRODUCCION_UN')).toBeVisible();
  });

  it('mantiene el código Kardex al paginar entre ubicaciones distintas', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockImplementation((params) => params.cursor
      ? Promise.resolve({
        ...balancePage([{
          id: 'saldo-pagina-2', articulo: { codigo: 'PZ-B', nombre: 'Pieza B', clase: 'PIEZA_COLOR' },
          ubicacion: { codigo: 'PRODUCCION_UN', nombre: 'Producción unidades' },
          zonas_registradas: ['Zona sur'], cantidad_fisica: '3', cantidad_libre: '3', unidad: 'KG',
        }]),
        page: { total: 26, has_more: false, next_cursor: null, limit: 25 },
        ubicaciones_kardex: ['PRODUCCION_KG', 'PRODUCCION_UN'],
      })
      : Promise.resolve({
        ...balancePage([{
          id: 'saldo-pagina-1', articulo: { codigo: 'PZ-A', nombre: 'Pieza A', clase: 'PIEZA_COLOR' },
          ubicacion: { codigo: 'PRODUCCION_KG', nombre: 'Producción' },
          zonas_registradas: ['Zona norte'], cantidad_fisica: '2', cantidad_libre: '2', unidad: 'KG',
        }]),
        page: { total: 26, has_more: true, next_cursor: 'pagina-2', limit: 25 },
        ubicaciones_kardex: ['PRODUCCION_KG', 'PRODUCCION_UN'],
      }));
    renderView();

    expect(await screen.findByText('Ubicación en Kardex: Producción · PRODUCCION_KG')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
    expect(await screen.findByText('Ubicación en Kardex: Producción unidades · PRODUCCION_UN')).toBeVisible();
    expect(screen.queryByText('Ubicación en Kardex: Producción · PRODUCCION_KG')).not.toBeInTheDocument();
  });

  it('avisa en el buscador si falla el catálogo y lo recupera sin recargar la tabla', async () => {
    warehouseApi.obtenerResumenInventarioScm
      .mockRejectedValueOnce(new Error('catalog-offline'))
      .mockResolvedValueOnce({ articulos: [], piezas: [], piezas_kg: [] });
    renderView();

    expect(await screen.findByRole('alert', { name: 'Catálogo de piezas no disponible' })).toBeVisible();
    expect(screen.getByText('12.50 KG')).toBeVisible();
    expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar catálogo' }));
    await waitFor(() => expect(warehouseApi.obtenerResumenInventarioScm).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert', { name: 'Catálogo de piezas no disponible' })).not.toBeInTheDocument();
    expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledTimes(1);
  });

  it('combina fallos de tabla y catálogo en una sola recuperación', async () => {
    warehouseApi.obtenerResumenInventarioScm.mockRejectedValueOnce(new Error('catalog-offline'));
    inventoryApi.explorarSaldosInventarioScm.mockRejectedValueOnce(new Error('table-offline'));
    renderView();

    expect(await screen.findByText(/No se pudo cargar el catálogo de piezas/i)).toBeVisible();
    expect(screen.getAllByRole('button', { name: /Reintentar/i })).toHaveLength(1);
  });

  it('usa los totales paginados activos para las tarjetas de Movimientos', async () => {
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({
      items: [],
      page: { total: 0, has_more: false, next_cursor: null, limit: 25 },
      as_of: '2026-11-30T16:00:00Z',
      totales: { entradas_kg: '5', salidas_kg: '2', saldo_neto_kg: '3' },
    });
    renderView('/almacen/kardex-piezas?tab=movements');

    expect(await screen.findByText('Entradas')).toBeVisible();
    expect(screen.getByText('5.00 KG')).toBeVisible();
    expect(screen.getByText('Salidas')).toBeVisible();
    expect(screen.getByText('2.00 KG')).toBeVisible();
    expect(screen.getByText('Saldo del período')).toBeVisible();
    expect(screen.getByText('3.00 KG')).toBeVisible();
    expect(screen.getByText(/Entradas menos salidas/i)).toBeVisible();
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
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.queryByRole('button', { name: /Registrar|Ajustar|Apertura/i })).not.toBeInTheDocument();
  });

  it('muestra la fecha del movimiento en hora America/Lima', async () => {
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({ items: [{
      id: 'mov-lima', created_at: '2026-11-30T15:00:00Z', articulo_codigo: 'PZ-LIMA',
      articulo_nombre: 'Pieza Lima', ubicacion_codigo: 'PZ-A1', tipo: 'ENTRADA', unidad: 'KG',
    }] });
    renderView('/almacen/kardex-piezas?tab=movements');
    await screen.findByText(/Pieza Lima/);
    expect(screen.getByText(/30\/11\/2026, 10:00/)).toBeVisible();
  });

  it('abre el deep link de movimientos con orden reciente válido para la API', async () => {
    renderView('/almacen/kardex-piezas?tab=movements');
    expect(await screen.findByRole('tab', { name: /Movimientos/i })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ unidad: 'KG', kardex: 'PIEZAS_WIP', ordenar: 'RECIENTES' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledTimes(1);
  });

  it('hidrata filtros desde URL, los envía al servidor y conserva q al cambiar de pestaña', async () => {
    renderView('/almacen/kardex-piezas?q=asa&ubicacion=PZ-A1&disponibilidad=LIBRE&ordenar=LIBRE_DESC&limite=50');
    const search = await screen.findByLabelText('Buscar pieza o WIP');
    expect(search).toHaveValue('asa');
    expect(search).toHaveAttribute('placeholder', 'Código, nombre o ubicación');
    expect(screen.getByRole('combobox', { name: 'Ubicación en Kardex' })).toHaveTextContent('PZ-A1');
    expect(screen.getByRole('combobox', { name: 'Disponibilidad' })).toHaveTextContent('Con stock libre');
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'asa', ubicacion: 'PZ-A1', disponibilidad: 'LIBRE', ordenar: 'LIBRE_DESC', limite: 50 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    await userEvent.click(screen.getByRole('tab', { name: /Movimientos/i }));
    expect(screen.getByLabelText('Buscar pieza o WIP')).toHaveValue('asa');
    expect(screen.getByLabelText('Buscar pieza o WIP')).toHaveAttribute('placeholder', 'Código, nombre, ubicación o referencia');
    await waitFor(() => expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'asa', ubicacion: 'PZ-A1', ordenar: 'RECIENTES', limite: 50 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledTimes(1);
  });

  it('consulta una sola vez el valor final tras escribir varias letras', async () => {
    renderView();
    const search = await screen.findByLabelText('Buscar pieza o WIP');
    await userEvent.type(search, 'asa');
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'asa' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    const searchedCalls = inventoryApi.explorarSaldosInventarioScm.mock.calls.filter(([params]) => params.q);
    expect(searchedCalls).toHaveLength(1);
  });

  it('debouncea 300 ms, aborta la lista obsoleta y conserva la consulta nueva', async () => {
    let resolveFirst;
    let rejectFirst;
    let resolveSecond;
    const first = new Promise((resolve, reject) => { resolveFirst = resolve; rejectFirst = reject; });
    const second = new Promise((resolve) => { resolveSecond = resolve; });
    inventoryApi.explorarSaldosInventarioScm
      .mockReset()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);

    renderView();
    const search = await screen.findByLabelText('Buscar pieza o WIP');
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledTimes(1));
    fireEvent.change(search, { target: { value: 'florero ' } });
    expect(search).toHaveValue('florero ');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledTimes(1);
    expect(search).toBeVisible();

    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledTimes(2), { timeout: 1000 });
    const firstOptions = inventoryApi.explorarSaldosInventarioScm.mock.calls[0][1];
    const secondOptions = inventoryApi.explorarSaldosInventarioScm.mock.calls[1][1];
    expect(firstOptions.signal).toBeInstanceOf(AbortSignal);
    expect(firstOptions.signal.aborted).toBe(true);
    expect(secondOptions.signal.aborted).toBe(false);

    resolveSecond(balancePage([{ id: 'fresh', articulo: { codigo: 'PZ-FRESH', nombre: 'Resultado nuevo' }, cantidad_fisica: '1', unidad: 'KG' }]));
    expect(await screen.findByText(/PZ-FRESH/)).toBeVisible();
    rejectFirst(new Error('respuesta obsoleta'));
    await Promise.resolve();
    expect(screen.queryByText(/No se pudo cargar el Inventario/i)).not.toBeInTheDocument();
    resolveFirst?.();
  });

  it('bloquea Actualizar y Excel mientras el texto libre aún está en debounce', async () => {
    renderView('/almacen/kardex-piezas?tab=movements');
    const search = await screen.findByLabelText('Buscar pieza o WIP');
    fireEvent.change(search, { target: { value: 'florero' } });
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Descargar movimientos en Excel' })).toBeDisabled();
    await new Promise((resolve) => setTimeout(resolve, 350));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar' })).not.toBeDisabled());
  });

  it('permite seleccionar varias identidades exactas desde el resumen y las combina con OR', async () => {
    warehouseApi.obtenerResumenInventarioScm.mockResolvedValue({
      articulos: [
        { id: 4, codigo: 'FLORERO-MELON', nombre: 'FLORERO ROMANO MELON PASTEL' },
        { id: 'WIP:3', codigo: 'WIP-3', nombre: 'Cuerpo WIP' },
      ],
      piezas: [{ id: 9, codigo: 'PZ-FLORERO', nombre: 'Florero romano' }],
      piezas_kg: [],
    });
    renderView();

    const search = await screen.findByLabelText('Buscar pieza o WIP');
    await userEvent.click(search);
    await userEvent.type(search, 'FLORERO');
    await waitFor(() => expect(warehouseApi.obtenerResumenInventarioScm).toHaveBeenCalled());
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0));
    const options = within(screen.getByRole('listbox'));
    expect(options.getByText('Pieza', { exact: true })).toBeVisible();
    expect(options.getByText('Pieza-color', { exact: true })).toBeVisible();
    expect(options.getByRole('option', { name: 'Florero romano Todos los colores' })).toBeVisible();
    await userEvent.click(options.getByRole('option', { name: 'FLORERO ROMANO MELON PASTEL FLORERO-MELON' }));
    await userEvent.click(search);
    await userEvent.type(search, 'WIP');
    await userEvent.click(await screen.findByRole('option', { name: 'Cuerpo WIP WIP-3' }));

    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenLastCalledWith(
      expect.objectContaining({ pieza_id: 'ARTICULO:4,WIP:3' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    expect(screen.getByRole('button', { name: /Selección: FLORERO ROMANO MELON PASTEL/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /Selección: Cuerpo WIP/i })).toBeVisible();
    expect(screen.queryByRole('alert', { name: /Filtro de pieza activo/i })).not.toBeInTheDocument();
  });

  it('envía el CSV de selecciones exactas a Excel y ofrece días civiles Lima outlined', async () => {
    warehouseApi.obtenerResumenInventarioScm.mockResolvedValue({
      articulos: [{ id: 4, codigo: 'FLORERO-MELON', nombre: 'FLORERO ROMANO MELON PASTEL', clase: 'PIEZA_COLOR' }],
      piezas_kg: [],
    });
    inventoryApi.exportarKardexPiezasScm.mockResolvedValue({ blob: new Blob(['xlsx']), filename: 'movimientos.xlsx' });
    renderView('/almacen/kardex-piezas?tab=movements');
    const search = await screen.findByLabelText('Buscar pieza o WIP');
    await userEvent.click(search);
    await userEvent.type(search, 'FLORERO');
    await userEvent.click(await screen.findByRole('option', { name: 'FLORERO ROMANO MELON PASTEL FLORERO-MELON' }));
    await userEvent.click(screen.getByRole('button', { name: /Descargar movimientos en Excel/i }));
    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledWith('ARTICULO:4', expect.objectContaining({
      params: expect.objectContaining({ pieza_id: 'ARTICULO:4' }),
    })));
    expect(screen.getByRole('button', { name: 'Hoy' })).toHaveAttribute('class', expect.stringContaining('MuiButton-outlined'));
    expect(screen.getByRole('button', { name: 'Ayer' })).toHaveAttribute('class', expect.stringContaining('MuiButton-outlined'));
    expect(screen.getByRole('button', { name: 'Anteayer' })).toHaveAttribute('class', expect.stringContaining('MuiButton-outlined'));
    expect(screen.getByRole('button', { name: 'Todas las fechas' })).toHaveAttribute('class', expect.stringContaining('MuiButton-outlined'));
  });

  it('expone fallo recuperable y vuelve a cargar con Reintentar', async () => {
    inventoryApi.explorarSaldosInventarioScm
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(balancePage());
    renderView();
    expect(await screen.findByText(/No se pudo cargar el Inventario/i)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Reintentar/i }));
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/No hay stock de piezas y WIP/i)).toBeVisible();
  });

  it('conserva la última respuesta al fallar Actualizar para la misma consulta y la marca desactualizada', async () => {
    const item = { id: 'saldo-stale', articulo: { codigo: 'PZ-STALE', nombre: 'Pieza conservada', clase: 'PIEZA_COLOR' }, ubicacion: { codigo: 'PZ-A1', nombre: 'Rack A1' }, cantidad_fisica: '2.000', cantidad_libre: '2.000', unidad: 'KG' };
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValueOnce(balancePage([item])).mockRejectedValueOnce(new Error('offline'));
    renderView();
    expect(await screen.findByText(/PZ-STALE/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(await screen.findByText(/última respuesta válida/i)).toBeVisible();
    expect(screen.getByText(/PZ-STALE/)).toBeVisible();
    expect(screen.queryByText('12.50 KG')).not.toBeInTheDocument();
  });

  it('mantiene los KPIs activos si falla el resumen auxiliar', async () => {
    renderView();
    expect(await screen.findByText('12.50 KG')).toBeVisible();
    warehouseApi.obtenerResumenInventarioScm.mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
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

  it('muestra el último movimiento del saldo y enlaza a los movimientos de la pieza', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue(balancePage([
      {
        id: 'saldo-pieza-color-1',
        pieza_id: '2',
        articulo: { codigo: 'PZ-ASA-AZ', nombre: 'Asa azul', clase: 'PIEZA_COLOR' },
        pieza_nombre: 'Asa',
        color_nombre: 'Azul',
        ubicacion: { codigo: 'PZ-A1', nombre: 'Rack A1' },
        cantidad_fisica: '12.000', cantidad_libre: '12.000', unidad: 'KG',
        ultimo_movimiento_at: '2026-11-30T15:00:00Z',
      },
      {
        id: 'saldo-wip-sin-movimientos',
        articulo_id: 'wip-article-1',
        articulo: { codigo: 'WIP-01', nombre: 'Cuerpo WIP', clase: 'SUBENSAMBLE_WIP' },
        pieza_nombre: 'Cuerpo WIP',
        ubicacion: { codigo: 'PZ-A2', nombre: 'Rack A2' },
        cantidad_fisica: '4.000', cantidad_libre: '4.000', unidad: 'KG',
        ultimo_movimiento_at: null,
      },
    ]));

    renderView('/almacen/kardex-piezas?q=previo&ubicacion=PZ-A1&fecha_desde=2026-11-01&limite=50');

    const movementLink = await screen.findByRole('link', { name: /Último movimiento.*Asa/i });
    expect(movementLink).toHaveAttribute('href', expect.stringContaining('tab=movements&pieza_label=Pieza%3A+Asa&pieza_id=2'));
    expect(movementLink).not.toHaveAttribute('href', expect.stringContaining('saldo_id='));
    expect(movementLink).toHaveTextContent('30/11/2026, 10:00');
    expect(screen.getByText('Sin movimientos')).toBeVisible();
    expect(within(screen.getByRole('table', { name: 'Stock registrado' })).queryByText('Actualizado')).not.toBeInTheDocument();
    expect(screen.queryByText('01/11/2026')).not.toBeInTheDocument();
    const zonesLink = screen.getAllByRole('link', { name: /Ver zonas de/ })
      .find((link) => link.getAttribute('href')?.includes('inventario_q=Asa'));
    expect(zonesLink).toHaveAccessibleName(/Ver zonas de Asa · Azul/);
    expect(zonesLink).toHaveAttribute('href', expect.stringContaining('vista=inventario'));
    expect(zonesLink).toHaveAttribute('href', expect.stringContaining('inventario_q=Asa+Azul'));
    expect(inventoryApi.obtenerInventarioPiezasScm).not.toHaveBeenCalled();
    await userEvent.click(zonesLink);
    expect(await screen.findByLabelText('Buscar manga, pieza u orden')).toHaveValue('Asa Azul');
    expect(await screen.findAllByText('Sin zona física registrada para «Asa Azul».')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Buscar manga, pieza u orden'), { target: { value: 'otra búsqueda' } });
    expect(await screen.findAllByText('No hay mangas que coincidan con los filtros.')).toHaveLength(2);
    const backLink = screen.getByRole('link', { name: 'Volver a Stock' });
    expect(backLink).toHaveAttribute('href', expect.stringContaining('/almacen/kardex-piezas'));
    expect(backLink).not.toHaveAttribute('href', expect.stringContaining('evil'));
    await userEvent.click(backLink);
    expect(await screen.findByLabelText('Buscar pieza o WIP')).toHaveValue('previo');
    expect(screen.getByRole('combobox', { name: 'Ubicación en Kardex' })).toHaveTextContent('PZ-A1');
    expect(inventoryApi.obtenerInventarioPiezasScm).toHaveBeenCalledTimes(1);
  });

  it('construye el filtro canónico WIP desde articulo_scm_id y conserva respaldo ARTICULO', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue(balancePage([
      {
        id: 'saldo-wip-1', articulo_scm_id: '77', pieza_clave: 'WIP:77',
        articulo: { codigo: 'WIP-77', nombre: 'Cuerpo WIP', clase: 'SUBENSAMBLE_WIP' },
        ubicacion: { codigo: 'WIP-A1', nombre: 'WIP A1' }, unidad: 'KG',
        ultimo_movimiento_at: '2026-11-30T15:00:00Z',
      },
      {
        id: 'saldo-articulo-historico', pieza_clave: 'ARTICULO:88',
        articulo: { codigo: 'WIP-88', nombre: 'Histórico WIP', clase: 'SUBENSAMBLE_WIP' },
        ubicacion: { codigo: 'WIP-A2', nombre: 'WIP A2' }, unidad: 'KG',
        ultimo_movimiento_at: '2026-11-30T15:00:00Z',
      },
    ]));
    renderView();

    expect(await screen.findByRole('link', { name: /Último movimiento de WIP: Cuerpo WIP/i })).toHaveAttribute(
      'href', expect.stringContaining('pieza_id=WIP%3A77'),
    );
    expect(screen.getByRole('link', { name: /Último movimiento de Artículo: Histórico WIP/i })).toHaveAttribute(
      'href', expect.stringContaining('pieza_id=ARTICULO%3A88'),
    );
  });

  it('al abrir movimientos por pieza limpia los filtros previos y conserva la navegación atrás', async () => {
    inventoryApi.explorarSaldosInventarioScm.mockResolvedValue(balancePage([{
      id: 'saldo-exacto',
      pieza_id: 'PIEZA:44',
      articulo: { codigo: 'PZ-EXACTA', nombre: 'Pieza exacta', clase: 'PIEZA_COLOR' },
      pieza_nombre: 'Pieza exacta',
      ubicacion: { codigo: 'PZ-A1', nombre: 'Rack A1' },
      cantidad_fisica: '5.000', cantidad_libre: '5.000', unidad: 'KG',
      ultimo_movimiento_at: '2026-11-30T15:00:00Z',
    }]));
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({ items: [] });

    renderView('/almacen/kardex-piezas?q=previo&ubicacion=PZ-A1&fecha_desde=2026-11-01&fecha_hasta=2026-11-30&limite=100&cursor=old', { probe: true });
    await userEvent.click(await screen.findByRole('link', { name: /Último movimiento.*Pieza exacta/i }));

    expect(screen.getByTestId('location-search')).toHaveTextContent('tab=movements&pieza_label=Pieza%3A+Pieza+exacta&pieza_id=PIEZA%3A44');
    expect(screen.getByLabelText('Buscar pieza o WIP')).toHaveValue('');
    expect(screen.getByLabelText('Desde')).toHaveValue('');
    expect(screen.getByLabelText('Hasta')).toHaveValue('');
    await waitFor(() => expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledWith(
      expect.objectContaining({ pieza_id: 'PIEZA:44', limite: 25, ordenar: 'RECIENTES' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalledWith(
      expect.not.objectContaining({ q: expect.anything(), ubicacion: expect.anything(), fecha_desde: expect.anything(), fecha_hasta: expect.anything(), cursor: expect.anything(), saldo_id: expect.anything() }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('expone y permite quitar el filtro de pieza, y lo usa para Excel', async () => {
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({ items: [] });
    inventoryApi.exportarKardexPiezasScm.mockResolvedValue({ blob: new Blob(['xlsx']), filename: 'movimientos.xlsx' });
    renderView('/almacen/kardex-piezas?tab=movements&pieza_id=PIEZA%3A2&pieza_label=Pieza%3A+Asa');

    expect(await screen.findByRole('button', { name: /Selección: Pieza: Asa/i })).toBeVisible();
    expect(screen.queryByText('PIEZA:2')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Descargar movimientos en Excel' }));
    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledWith('PIEZA:2', expect.objectContaining({
      params: expect.objectContaining({ tabla: 'movimientos', pieza_id: 'PIEZA:2' }),
    })));

    await userEvent.click(screen.getByLabelText('Buscar pieza o WIP'));
    await userEvent.keyboard('{Backspace}');
    expect(screen.queryByRole('button', { name: /Selección: Pieza: Asa/i })).not.toBeInTheDocument();
    await waitFor(() => expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ pieza_id: expect.anything() }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
  });

  it('muestra metadata explícita también en movimientos y mantiene la acción de exportación directa', async () => {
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

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Descargar .*Excel|Exportar a Excel/i })).toBeVisible();
  });

  it('descarga la tabla de movimientos con sus filtros activos', async () => {
    inventoryApi.exportarKardexPiezasScm.mockResolvedValue({ blob: new Blob(['xlsx']), filename: 'movimientos.xlsx' });
    renderView('/almacen/kardex-piezas?tab=movements&q=asa&ubicacion=PZ-A1');
    await screen.findByRole('tab', { name: /Movimientos de Kardex/i });
    await userEvent.click(screen.getByRole('button', { name: /Descargar .*Excel/i }));
    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledWith(undefined, expect.objectContaining({
      params: expect.objectContaining({ tabla: 'movimientos', q: 'asa', ubicacion: 'PZ-A1', kardex: 'PIEZAS_WIP', unidad: 'KG' }),
    })));
  });

  it('aplica un rango inclusivo de movimientos a la consulta, URL, paginación y Excel', async () => {
    inventoryApi.listarMovimientosInventarioScm.mockResolvedValue({
      items: [{
        id: 'mov-date', created_at: '2026-11-30T15:00:00Z', articulo_codigo: 'PZ-01',
        articulo_nombre: 'Pieza azul', ubicacion_codigo: 'PZ-A1', tipo: 'ENTRADA',
        cantidad_delta: '4.000', saldo_fisico_resultante: '14.000', motivo: 'Recepción', unidad: 'KG',
      }],
      page: { total: 1, has_more: false, next_cursor: null, limit: 25 },
    });
    inventoryApi.exportarKardexPiezasScm.mockResolvedValue({ blob: new Blob(['xlsx']), filename: 'movimientos.xlsx' });
    renderView('/almacen/kardex-piezas?tab=movements', { probe: true });

    await screen.findByText(/Pieza azul/);
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-11-30' } });

    await waitFor(() => expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenLastCalledWith(
      expect.objectContaining({ fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
    expect(screen.getByTestId('location-search')).toHaveTextContent('fecha_desde=2026-11-01');
    expect(screen.getByTestId('location-search')).toHaveTextContent('fecha_hasta=2026-11-30');
    await userEvent.click(screen.getByRole('button', { name: /Descargar movimientos en Excel/i }));
    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledWith(undefined, expect.objectContaining({
      params: expect.objectContaining({ tabla: 'movimientos', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30' }),
    })));
  });

  it('ofrece Hoy y Todas las fechas en hora Lima y no consulta rangos invertidos', async () => {
    renderView('/almacen/kardex-piezas?tab=movements&fecha_desde=2026-11-10&fecha_hasta=2026-11-01');

    expect(await screen.findByRole('alert', { name: /rango de fechas/i })).toHaveTextContent(/fecha inicial no puede ser posterior/i);
    expect(inventoryApi.listarMovimientosInventarioScm).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Descargar movimientos en Excel/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Go to next page/i })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Todas las fechas' }));
    await waitFor(() => expect(inventoryApi.listarMovimientosInventarioScm).toHaveBeenCalled());
    expect(screen.getByLabelText('Desde')).toHaveValue('');
    expect(screen.getByLabelText('Hasta')).toHaveValue('');

    await userEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    const todayParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const today = `${todayParts.find((part) => part.type === 'year').value}-${todayParts.find((part) => part.type === 'month').value}-${todayParts.find((part) => part.type === 'day').value}`;
    expect(screen.getByLabelText('Desde')).toHaveValue(today);
    expect(screen.getByLabelText('Hasta')).toHaveValue(today);
  });

  it('mantiene Saldos intactos al cambiar desde Movimientos con fechas', async () => {
    renderView('/almacen/kardex-piezas?tab=movements&fecha_desde=2026-11-01&fecha_hasta=2026-11-30');
    await screen.findByLabelText('Desde');
    await userEvent.click(screen.getByRole('tab', { name: /^Stock/ }));
    expect(screen.queryByRole('textbox', { name: 'Desde' })).not.toBeInTheDocument();
    await waitFor(() => expect(inventoryApi.explorarSaldosInventarioScm).toHaveBeenCalledWith(
      expect.not.objectContaining({ fecha_desde: expect.anything(), fecha_hasta: expect.anything() }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
  });

  it('filtra localmente la tabla integrada y exporta sólo la zona elegida', async () => {
    inventoryApi.obtenerInventarioPiezasScm.mockResolvedValue({ items: [
      { manga: 'M-Z1', zona_codigo: 'Z1', zona: 'Almacén general', neto_kg: '4', disponible_kg: '4', origen: 'Conteo C66', estado_nombre: 'Inventariada', custodia_nombre: 'Salida a Armado' },
      { manga: 'M-Z2', zona_codigo: 'Z2', zona: 'Tercer piso', neto_kg: '5', disponible_kg: '5', origen: 'Precarga histórica' },
    ], zonas: [{ codigo: 'Z1', nombre: 'Almacén general' }, { codigo: 'Z2', nombre: 'Tercer piso' }] });
    inventoryApi.exportarKardexPiezasScm.mockResolvedValue({ blob: new Blob(['xlsx']), filename: 'inventario.xlsx' });
    renderView('/almacen/kardex-piezas?vista=inventario');
    expect(await screen.findByText('M-Z1')).toBeVisible();
    expect(screen.getByText('Inventariada')).toBeVisible();
    expect(screen.getByText('Salida a Armado')).toBeVisible();
    await userEvent.click(screen.getByRole('combobox', { name: 'Zona física' }));
    await userEvent.click(screen.getByRole('option', { name: 'Tercer piso' }));
    expect(screen.queryByText('M-Z1')).not.toBeInTheDocument();
    expect(screen.getByText('M-Z2')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Descargar inventario en Excel/i }));
    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledWith(undefined, expect.objectContaining({
      params: expect.objectContaining({ tabla: 'inventario', zona: 'Z2' }),
    })));
  });

  it('reintenta inventario con la misma búsqueda después de un error', async () => {
    inventoryApi.obtenerInventarioPiezasScm.mockResolvedValue({ items: [{ manga: 'M-RETRY', zona_codigo: 'Z1', zona: 'Almacén general', neto_kg: '4', disponible_kg: '4' }], zonas: [{ codigo: 'Z1', nombre: 'Almacén general' }] });
    inventoryApi.exportarKardexPiezasScm.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ blob: new Blob(['xlsx']), filename: 'inventario.xlsx' });
    renderView('/almacen/kardex-piezas?vista=inventario');
    expect(await screen.findByText('M-RETRY')).toBeVisible();
    await userEvent.type(screen.getByRole('textbox', { name: 'Buscar manga, pieza u orden' }), 'M-RETRY');
    await userEvent.click(screen.getByRole('button', { name: /Descargar inventario en Excel/i }));
    expect(await screen.findByRole('alert', { name: /Error de exportación/i })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Reintentar exportación/i }));
    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledTimes(2));
    expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ params: expect.objectContaining({ tabla: 'inventario', q: 'M-RETRY' }) }));
  });

  it('descarga todas las piezas y WIP con un solo clic, sin filtros de consulta', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:excel');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    inventoryApi.exportarKardexPiezasScm.mockResolvedValue({ blob: new Blob(['xlsx']), filename: 'kardex.xlsx' });

    renderView('/almacen/kardex-piezas?q=asa&ubicacion=PZ-A1&disponibilidad=LIBRE&ordenar=LIBRE_DESC&limite=50');
    expect(await screen.findByRole('heading', { name: 'Inventario de piezas y WIP' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Descargar .*Excel|Exportar a Excel/i }));

    await waitFor(() => expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledWith(undefined, expect.objectContaining({ signal: expect.any(AbortSignal) })));
    expect(inventoryApi.exportarKardexPiezasScm).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Excel descargado: saldos.')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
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
    await userEvent.click(screen.getByRole('button', { name: /Descargar .*Excel|Exportar a Excel/i }));
    expect(await screen.findByRole('status')).toHaveTextContent('Preparando el Excel');
    expect(screen.getByRole('button', { name: /Generando/i })).toBeDisabled();
    rejectExport(new Error('offline'));
    expect(await screen.findByRole('alert', { name: /Error de exportación/i })).toHaveTextContent(/No se pudo descargar el Excel/i);
    expect(screen.getByRole('button', { name: /Descargar .*Excel|Exportar a Excel/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Reintentar exportación/i })).toBeEnabled();
  });

  it('aborta una exportación pendiente al desmontar el actor y no crea una descarga tardía', async () => {
    let resolveExport;
    inventoryApi.exportarKardexPiezasScm.mockReturnValue(new Promise((resolve) => { resolveExport = resolve; }));
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:stale');
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const view = renderView();
    expect(await screen.findByRole('heading', { name: 'Inventario de piezas y WIP' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Descargar .*Excel|Exportar a Excel/i }));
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
