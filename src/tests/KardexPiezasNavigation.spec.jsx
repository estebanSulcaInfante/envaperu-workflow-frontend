import { createTheme, ThemeProvider } from '@mui/material';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import WorkspaceFeatureRoute from '../components/WorkspaceFeatureRoute';
import { BalanceGrid, MovementGrid } from '../components/inventoryKardexTables';
import {
  buildAreaNavigation,
  getFeatureByKey,
  getWorkspaceFeature,
} from '../config/workspaceRegistry';

let actorState;

vi.mock('../context/ScmActorContext', () => ({
  useScmActor: () => actorState,
}));

const renderFeature = (featureKey) => render(
  <ThemeProvider theme={createTheme()}>
    <MemoryRouter>
      <WorkspaceFeatureRoute featureKey={featureKey}>
        <div>Vista activa</div>
      </WorkspaceFeatureRoute>
    </MemoryRouter>
  </ThemeProvider>,
);

const renderAtNarrowViewport = (element) => {
  const originalMatchMedia = window.matchMedia;
  window.matchMedia = vi.fn((query) => ({
    matches: query.includes('899px'),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  const result = render(element);
  window.matchMedia = originalMatchMedia;
  return result;
};

describe('Inventario de piezas y WIP: registro y acceso', () => {
  it('renderiza la fila compacta de saldos', () => {
    renderAtNarrowViewport(<BalanceGrid items={[{ id: 1, articulo: { codigo: 'PZ-ASA-01', nombre: 'Asa' }, unidad: 'KG' }]} busy={false} compact />);
    expect(screen.getByText(/PZ-ASA-01/)).toBeVisible();
  });
  it('muestra zonas registradas y último inventariado en móvil', () => {
    renderAtNarrowViewport(<BalanceGrid
      items={[{
        id: 2,
        articulo: { codigo: 'PZ-MOVIL', nombre: 'Pieza móvil' },
        unidad: 'KG',
        zonas_registradas: ['Zona norte', 'Zona sur'],
        sin_zona_registrada: true,
        ultimo_inventariado: { tipo: 'CONTEO_C66', estado_sesion: 'EN_REVISION', clase_evidencia: 'NO_HABIDA', fecha: '2026-12-01T15:00:00Z' },
      }]}
      busy={false}
      compact
      showPieceMetadata
      showRegisteredZones
      showInventoryStatus
      locationLabel="Zonas registradas"
    />);
    expect(screen.getByText(/Zonas registradas: Zona norte · Zona sur · Sin zona registrada/)).toBeVisible();
    expect(screen.getByText(/Último inventariado · por manga: .*No habida · En revisión/)).toBeVisible();
  });
  it('mantiene tipo y fecha en la fila compacta de movimientos para tablet y móvil', () => {
    renderAtNarrowViewport(<MovementGrid items={[{ id: 2, created_at: '2026-11-30T15:00:00Z', tipo: 'RETIRO_ARMADO', articulo_codigo: 'WIP-01', articulo_nombre: 'Cuerpo WIP', ubicacion_codigo: 'PZ-A1', cantidad_delta: '-2', saldo_fisico_resultante: '8', unidad: 'KG' }]} busy={false} compact />);
    expect(screen.getByText('RETIRO ARMADO')).toBeVisible();
    expect(screen.getByText(/30\/11\/2026/)).toBeVisible();
  });
  it('registra la vista general como acceso bloqueado y la nueva como acceso activo', () => {
    expect(getFeatureByKey('warehouse.kardex')).toMatchObject({
      label: 'Kardex y existencias',
      path: '/almacen/kardex',
      placeholder: expect.objectContaining({
        returnPath: '/almacen/kardex-piezas',
        returnLabel: 'Abrir Inventario de piezas y WIP',
      }),
    });
    expect(getFeatureByKey('warehouse.kardexPieces')).toMatchObject({
      label: 'Inventario de piezas y WIP',
      path: '/almacen/kardex-piezas',
      requiredAny: ['INVENTARIO_VER'],
    });
    expect(getWorkspaceFeature('/produccion/kardex')?.key).toBe('warehouse.kardex');
    expect(getWorkspaceFeature('/almacen/kardex-piezas')?.key).toBe('warehouse.kardexPieces');
  });

  it('conserva el acceso de piezas para INVENTARIO_VER y el area abre la ruta nueva', () => {
    const warehouse = buildAreaNavigation({
      canAny: (required) => required.includes('INVENTARIO_VER'),
      runtimeFlags: { showLegacy: false, allowPrototype: false, allowOutOfPilot: false },
    }).find((area) => area.key === 'warehouse');

    expect(warehouse.path).toBe('/almacen/kardex-piezas');
    expect(warehouse.features.map((item) => item.key)).toEqual(expect.arrayContaining([
      'warehouse.kardex',
      'warehouse.kardexPieces',
    ]));
  });

  it('muestra candado y enlace al nuevo acceso sin montar la vista antigua', () => {
    actorState = {
      actor: { nombre_corto: 'Almacén' },
      canAny: (required) => required.includes('INVENTARIO_VER'),
      can: (capability) => capability === 'INVENTARIO_VER',
      error: '',
      loading: false,
      refreshActors: vi.fn(),
    };

    renderFeature('warehouse.kardex');

    expect(screen.queryByText('Vista activa')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kardex y existencias' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Abrir Inventario de piezas y WIP' }))
      .toHaveAttribute('href', '/almacen/kardex-piezas');
  });
});
