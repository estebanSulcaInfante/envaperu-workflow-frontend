import { createTheme, ThemeProvider } from '@mui/material';
import {
  render, screen, waitFor, within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RolesCapabilitiesAdmin from '../components/RolesCapabilitiesAdmin';
import { FeedbackProvider } from '../context/FeedbackContext';
import {
  actualizarRolWorkspace,
  actualizarTrabajadorWorkspace,
  definirRolPrincipalWorkspace,
  listarCapacidadesWorkspace,
  listarRolesWorkspace,
  listarTrabajadoresWorkspace,
} from '../services/workspaceAdminApi';

vi.mock('../services/workspaceAdminApi', () => ({
  actualizarRolWorkspace: vi.fn(),
  actualizarTrabajadorWorkspace: vi.fn(),
  crearRolWorkspace: vi.fn(),
  definirRolPrincipalWorkspace: vi.fn(),
  listarCapacidadesWorkspace: vi.fn(),
  listarRolesWorkspace: vi.fn(),
  listarTrabajadoresWorkspace: vi.fn(),
}));

const auditorRole = {
  id: 7,
  codigo: 'AUDITOR_INVENTARIO',
  nombre: 'Auditor de inventario',
  activo: true,
  capacidad_codigos: ['INVENTARIO_VER'],
  workspace_focus: 'Revisar existencias y movimientos trazables.',
  workspace_start_feature: 'warehouse.kardex',
  workspace_preferencias: [
    { feature_key: 'warehouse.kardex', prioridad: 10, fijada: true },
    { feature_key: 'production.fabrication', prioridad: 20, fijada: true },
  ],
  version: 2,
};

const setupResponses = () => {
  listarRolesWorkspace.mockResolvedValue([
    auditorRole,
    {
      id: 8,
      codigo: 'JEFE_PRODUCCION',
      nombre: 'Jefe de producci\u00f3n',
      activo: true,
      capacidad_codigos: ['OF_VER'],
      workspace_preferencias: [],
      version: 1,
    },
  ]);
  listarCapacidadesWorkspace.mockResolvedValue([
    { id: 1, codigo: 'INVENTARIO_VER', nombre: 'Consultar inventario', activo: true },
    { id: 2, codigo: 'OF_VER', nombre: 'Consultar fabricación', activo: true },
  ]);
  listarTrabajadoresWorkspace.mockResolvedValue([
    {
      id: 15,
      nombre_completo: 'Persona multirrol',
      activo: true,
      roles: [
        { id: 7, nombre: 'Auditor de inventario', activo: true },
        { id: 8, nombre: 'Jefe de producción', activo: true },
      ],
      rol_principal: null,
    },
    {
      id: 16,
      nombres: 'Persona',
      apellidos: 'Operativa',
      nombre_corto: 'Persona con un rol',
      nombre_completo: 'Persona con un rol',
      activo: true,
      roles: [{ id: 7, nombre: 'Auditor de inventario', activo: true }],
      rol_principal: null,
    },
  ]);
};

const renderAdmin = () => render(
  <ThemeProvider theme={createTheme()}>
    <RolesCapabilitiesAdmin />
  </ThemeProvider>,
);

describe('TS-010N2: administración de roles y capacidades', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupResponses();
  });

  it('vincula la validación de roles, principal e identidad a sus controles dentro del modal', async () => {
    const user = userEvent.setup();
    render(<ThemeProvider theme={createTheme()}><FeedbackProvider><RolesCapabilitiesAdmin /></FeedbackProvider></ThemeProvider>);
    await screen.findAllByText('Persona multirrol');
    await user.click(screen.getByRole('button', { name: 'Administrar roles de Persona multirrol' }));
    const dialog = screen.getByRole('dialog');
    const group = within(dialog).getByRole('group', { name: 'Roles asignados' });
    await user.click(within(group).getByLabelText('Auditor de inventario'));
    await user.click(within(group).getByLabelText('Jefe de producción'));
    const save = within(dialog).getByRole('button', { name: 'Guardar asignación' });
    await user.click(save);
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group).toHaveAccessibleDescription('Selecciona al menos un rol activo.');
    await user.click(within(group).getByLabelText('Auditor de inventario'));
    await user.click(save);
    expect(within(dialog).getByRole('combobox', { name: /Rol principal/ })).toHaveAccessibleDescription('Elige como principal uno de los roles asignados.');
    await user.click(within(dialog).getByRole('combobox', { name: /Rol principal/ }));
    await user.click(screen.getByRole('option', { name: 'Auditor de inventario' }));
    await user.click(save);
    expect(within(dialog).getByRole('textbox', { name: /^Nombres/ })).toHaveAccessibleDescription('Ingresa los nombres.');
    expect(within(dialog).getByRole('textbox', { name: /^Apellidos/ })).toHaveAccessibleDescription('Ingresa los apellidos.');
    expect(await screen.findByRole('alert', { name: 'Nombres y apellidos son obligatorios.' })).toBeVisible();
    expect(actualizarTrabajadorWorkspace).not.toHaveBeenCalled();
  });

  it('previsualiza con la proyección pura sin cambiar la identidad activa', async () => {
    renderAdmin();

    expect(await screen.findByRole('heading', { name: 'Roles y capacidades' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Así verá este rol' })).toBeVisible();
    expect(screen.getByText(/Acceso principal:/)).toHaveTextContent('Inventario de piezas y WIP');
    expect(screen.getAllByText(/Fabricación · OF.*no está disponible/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Persona multirrol').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Persona con un rol').length).toBeGreaterThan(0);
    expect(screen.getByRole('spinbutton', { name: 'Prioridad de Inventario de piezas y WIP' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Cambiar perfil' })).not.toBeInTheDocument();
  });

  it('envía capacidades, preferencias y versión esperada al actualizar', async () => {
    actualizarRolWorkspace.mockResolvedValue({ ...auditorRole, id: 7, version: 3 });
    const user = userEvent.setup();
    renderAdmin();
    await screen.findByDisplayValue('Auditor de inventario');

    const focus = screen.getByLabelText('Foco del rol');
    await user.clear(focus);
    await user.type(focus, 'Auditar movimientos de inventario.');
    await user.click(screen.getByRole('button', { name: 'Retirar preferencia Fabricación · OF' }));
    expect(screen.queryByText(/Fabricación · OF.*no está disponible/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar rol' }));

    await waitFor(() => expect(actualizarRolWorkspace).toHaveBeenCalledWith(7, expect.objectContaining({
      codigo: 'AUDITOR_INVENTARIO',
      capacidad_codigos: ['INVENTARIO_VER'],
      workspace_focus: 'Auditar movimientos de inventario.',
      workspace_start_feature: 'warehouse.kardexPieces',
      workspace_preferencias: [
        { feature_key: 'warehouse.kardexPieces', prioridad: 10, fijada: true },
      ],
      expected_version: 2,
    })));
  });

  it('explica un conflicto de versión sin sobrescribir cambios concurrentes', async () => {
    actualizarRolWorkspace.mockRejectedValue({ response: { data: { code: 'VERSION_CONFLICT' } } });
    const user = userEvent.setup();
    renderAdmin();
    await screen.findByDisplayValue('Auditor de inventario');

    await user.click(screen.getByRole('button', { name: 'Guardar rol' }));

    expect(await screen.findByText(/El rol cambió en otra sesión/i)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Guardar rol' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Guardando…' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Foco del rol')).toHaveValue(auditorRole.workspace_focus);
  });

  it.each([null, undefined])('guarda permisos con foco opcional %s sin dejar el formulario bloqueado', async (focus) => {
    const gerente = {
      id: 15,
      codigo: 'GERENTE_GENERAL',
      nombre: 'Gerente General',
      activo: true,
      capacidad_codigos: ['INVENTARIO_VER', 'MANGA_FINALIZAR_PARCIAL'],
      workspace_focus: focus,
      workspace_start_feature: null,
      workspace_preferencias: [],
      version: 1,
    };
    const savedRole = {
      ...gerente,
      capacidad_codigos: ['INVENTARIO_VER', 'FORMULACION_PUBLICAR_DIRECTO'],
      workspace_focus: null,
      version: 2,
    };
    listarRolesWorkspace.mockResolvedValueOnce([gerente]).mockResolvedValue([savedRole]);
    listarCapacidadesWorkspace.mockResolvedValue([
      { codigo: 'INVENTARIO_VER', nombre: 'Consultar inventario', activo: true },
      { codigo: 'MANGA_FINALIZAR_PARCIAL', nombre: 'Finalizar manga parcial', activo: false },
      { codigo: 'FORMULACION_PUBLICAR_DIRECTO', nombre: 'Aprobar receta', activo: true },
    ]);
    let finishSave;
    actualizarRolWorkspace.mockImplementation(() => new Promise((resolve) => { finishSave = resolve; }));
    const user = userEvent.setup();
    renderAdmin();
    await screen.findByDisplayValue('Gerente General');
    expect(screen.getByLabelText('Foco del rol')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Guardar rol' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /Finalizar manga parcial/ }));
    await user.click(screen.getByRole('checkbox', { name: /Aprobar receta/ }));
    await user.click(screen.getByRole('button', { name: 'Guardar rol' }));

    await waitFor(() => expect(actualizarRolWorkspace).toHaveBeenCalledWith(15, {
      codigo: 'GERENTE_GENERAL',
      nombre: 'Gerente General',
      activo: true,
      capacidad_codigos: ['INVENTARIO_VER', 'FORMULACION_PUBLICAR_DIRECTO'],
      workspace_focus: null,
      workspace_start_feature: null,
      workspace_preferencias: [],
      expected_version: 1,
    }));
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
    finishSave(savedRole);
    expect(await screen.findByText(/Rol y experiencia actualizados/)).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar rol' })).toBeEnabled());
    expect(screen.getByRole('checkbox', { name: /Aprobar receta/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Finalizar manga parcial/ })).not.toBeChecked();
    expect(actualizarRolWorkspace).toHaveBeenCalledTimes(1);
  });

  it('permite definir el principal de una persona multirrol', async () => {
    definirRolPrincipalWorkspace.mockResolvedValue({ id: 15, rol_principal: { id: 7 } });
    const user = userEvent.setup();
    renderAdmin();
    await screen.findAllByText('Persona multirrol');

    await user.click(screen.getByLabelText('Rol principal de Persona multirrol'));
    await user.click(await screen.findByRole('option', { name: 'Auditor de inventario' }));
    await user.click(screen.getByRole('button', { name: 'Definir principal de Persona multirrol' }));

    await waitFor(() => expect(definirRolPrincipalWorkspace).toHaveBeenCalledWith(15, 7));
  });

  it('administra todos los roles de una persona desde Administraci\u00f3n', async () => {
    actualizarTrabajadorWorkspace.mockResolvedValue({ id: 16 });
    definirRolPrincipalWorkspace.mockResolvedValue({ id: 16, rol_principal: { id: 8 } });
    const user = userEvent.setup();
    renderAdmin();
    await screen.findAllByText('Persona con un rol');

    await user.click(screen.getByRole('button', { name: 'Administrar roles de Persona con un rol' }));
    const dialog = screen.getByRole('dialog', { name: 'Roles de Persona con un rol' });
    await user.clear(within(dialog).getByLabelText('Nombre visible'));
    await user.type(within(dialog).getByLabelText('Nombre visible'), 'Asistente de producci\u00f3n');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Jefe de producci\u00f3n' }));
    await user.click(within(dialog).getByRole('combobox', { name: /Rol principal/ }));
    await user.click(await screen.findByRole('option', { name: 'Jefe de producci\u00f3n' }));
    await user.click(within(dialog).getByRole('button', { name: 'Guardar asignaci\u00f3n' }));

    await waitFor(() => expect(actualizarTrabajadorWorkspace).toHaveBeenCalledWith(16, {
      nombres: 'Persona',
      apellidos: 'Operativa',
      nombre_corto: 'Asistente de producci\u00f3n',
      roles_ids: [7, 8],
    }));
    expect(definirRolPrincipalWorkspace).toHaveBeenCalledWith(16, 8);
  });

  it('conserva visible un acceso inicial inelegible hasta que el administrador lo corrija', async () => {
    listarRolesWorkspace.mockResolvedValue([{
      ...auditorRole,
      workspace_start_feature: 'production.fabrication',
    }]);

    renderAdmin();

    expect(await screen.findByText('No disponible: production.fabrication')).toBeVisible();
    expect(screen.getByText(/acceso principal.*Fabricación · OF.*no está disponible/i)).toBeVisible();
  });

  it('previsualiza un rol inactivo sin sus capacidades ni preferencias', async () => {
    const user = userEvent.setup();
    renderAdmin();
    await screen.findByDisplayValue('Auditor de inventario');

    await user.click(screen.getByRole('switch', { name: 'Activo' }));

    const preview = screen.getByRole('region', { name: 'Así verá este rol' });
    expect(within(preview).getByText(/Un rol inactivo no aporta capacidades/i)).toBeVisible();
    expect(within(preview).queryByText('Kardex y existencias')).not.toBeInTheDocument();
  });

  it('normaliza la preferencia histórica de Reservas y staging al cargar el rol', async () => {
    listarRolesWorkspace.mockResolvedValue([{
      ...auditorRole,
      capacidad_codigos: ['ABASTECIMIENTO_VER'],
      workspace_start_feature: 'warehouse.reservationInbox',
      workspace_preferencias: [
        { feature_key: 'warehouse.reservationInbox', prioridad: 1, fijada: true },
      ],
    }]);
    listarCapacidadesWorkspace.mockResolvedValue([
      { id: 1, codigo: 'ABASTECIMIENTO_VER', nombre: 'Consultar abastecimiento', activo: true },
    ]);

    renderAdmin();

    expect(await screen.findByText(/Acceso principal:/)).toHaveTextContent('Abastecimiento interno');
    expect(screen.queryByText('Preferencias no disponibles')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Fijar Abastecimiento interno')).toBeChecked();
  });

  it('deduplica alias y clave canónica, conservando la entrada canónica en el payload', async () => {
    listarRolesWorkspace.mockResolvedValue([{
      ...auditorRole,
      capacidad_codigos: ['ABASTECIMIENTO_VER'],
      workspace_start_feature: 'warehouse.reservationInbox',
      workspace_preferencias: [
        { feature_key: 'warehouse.reservationInbox', prioridad: 2, fijada: false },
        { feature_key: 'materials.internalSupply', prioridad: 7, fijada: true },
      ],
    }]);
    listarCapacidadesWorkspace.mockResolvedValue([
      { id: 1, codigo: 'ABASTECIMIENTO_VER', nombre: 'Consultar abastecimiento', activo: true },
    ]);
    actualizarRolWorkspace.mockResolvedValue({ ...auditorRole, version: 3 });

    const user = userEvent.setup();
    renderAdmin();
    expect(await screen.findByLabelText('Fijar Abastecimiento interno')).toBeChecked();
    expect(screen.getAllByLabelText('Fijar Abastecimiento interno')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Guardar rol' }));

    await waitFor(() => expect(actualizarRolWorkspace).toHaveBeenCalledWith(7, expect.objectContaining({
      workspace_preferencias: [
        { feature_key: 'materials.internalSupply', prioridad: 7, fijada: true },
      ],
    })));
  });
});
