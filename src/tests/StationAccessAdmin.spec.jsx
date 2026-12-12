import { createTheme, ThemeProvider } from '@mui/material';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StationAccessAdmin from '../components/StationAccessAdmin';

const api = vi.hoisted(() => ({
  listarAccesosEstaciones: vi.fn(),
  guardarAccesosEstacion: vi.fn(),
}));

vi.mock('../services/scmStationAccessApi', () => api);
vi.mock('../context/ScmActorContext', () => ({
  useScmActor: () => ({ can: () => true }),
}));

const stations = [
  {
    station_id: 'E1',
    revision: 3,
    features: {
      production_weighing: true,
      print_queue: true,
      inventory: true,
      assembly_returns: true,
      assembly_dispatch: false,
    },
    supported: ['production_weighing', 'print_queue', 'inventory', 'assembly_returns', 'assembly_dispatch'],
  },
  {
    station_id: 'E2',
    revision: 1,
    features: {
      production_weighing: false,
      print_queue: false,
      inventory: true,
      assembly_returns: true,
      assembly_dispatch: true,
    },
    supported: ['inventory', 'assembly_returns', 'assembly_dispatch'],
  },
];

const renderView = () => render(
  <ThemeProvider theme={createTheme()}><StationAccessAdmin /></ThemeProvider>,
);

describe('Administración de accesos por estación', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listarAccesosEstaciones.mockResolvedValue({ stations });
    api.guardarAccesosEstacion.mockImplementation(async (stationId, payload) => ({
      ...stations.find((item) => item.station_id === stationId),
      revision: payload.revision + 1,
      features: payload.features,
    }));
  });

  it('identifica cada puesto y sus tareas activas con switches accesibles', async () => {
    renderView();

    const e1 = await screen.findByRole('region', { name: 'Estación E1' });
    expect(within(e1).getByText('Pesaje de Producción')).toBeVisible();
    expect(within(e1).getByRole('checkbox', { name: 'Pesaje de Producción en Inicio y barra' })).toBeChecked();
    expect(within(e1).getByText('4 tareas activas')).toBeVisible();

    const e2 = screen.getByRole('region', { name: 'Estación E2' });
    expect(within(e2).getByRole('checkbox', { name: 'Inventario de mesa en Inicio y barra' })).toBeChecked();
    expect(within(e2).getByRole('checkbox', { name: 'Pesaje de Producción en Inicio y barra' })).toBeDisabled();
    expect(within(e2).getByText('3 tareas activas')).toBeVisible();
  });

  it('guarda por puesto y permite descartar cambios locales', async () => {
    renderView();
    const e1 = await screen.findByRole('region', { name: 'Estación E1' });
    const inventory = within(e1).getByRole('checkbox', { name: 'Inventario de mesa en Inicio y barra' });

    fireEvent.click(inventory);
    expect(inventory).not.toBeChecked();
    fireEvent.click(within(e1).getByRole('button', { name: 'Descartar cambios de E1' }));
    expect(inventory).toBeChecked();

    fireEvent.click(inventory);
    fireEvent.click(within(e1).getByRole('button', { name: 'Guardar estación E1' }));
    await waitFor(() => expect(api.guardarAccesosEstacion).toHaveBeenCalledWith('E1', {
      revision: 3,
      features: expect.objectContaining({ inventory: false }),
    }));
    expect(await within(e1).findByText(/Cambios guardados para E1/)).toBeVisible();
  });

  it('expone conflicto recuperable y recarga la revisión vigente', async () => {
    api.guardarAccesosEstacion.mockRejectedValueOnce({ response: { status: 409 } });
    renderView();
    const e1 = await screen.findByRole('region', { name: 'Estación E1' });
    fireEvent.click(within(e1).getByRole('checkbox', { name: 'Inventario de mesa en Inicio y barra' }));
    fireEvent.click(within(e1).getByRole('button', { name: 'Guardar estación E1' }));

    expect(await within(e1).findByText(/configuración cambió mientras editabas/i)).toBeVisible();
    fireEvent.click(within(e1).getByRole('button', { name: 'Recargar E1' }));
    await waitFor(() => expect(api.listarAccesosEstaciones).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Estación E1' })).getByRole('checkbox', { name: 'Inventario de mesa en Inicio y barra' })).toBeChecked());
  });
});
