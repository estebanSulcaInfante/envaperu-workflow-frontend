import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DirectKgBatchWithdrawals from '../components/DirectKgBatchWithdrawals';

const api = vi.hoisted(() => ({ batch: vi.fn(), resolve: vi.fn(), workers: vi.fn(), create: vi.fn() }));
const actor = vi.hoisted(() => ({ id: 88 }));

vi.mock('../context/ScmActorContext', () => ({ useScmActor: () => ({ actorId: actor.id, can: () => true }) }));
vi.mock('../services/scmKgCustodyApi', () => ({
  validarSalidaLoteKg: api.batch,
  resolveKgOutgoingUnit: api.resolve,
  crearRetiroArmadoKgLote: api.create,
  obtenerOperacionRetiroArmadoKgLote: vi.fn(),
}));
vi.mock('../services/workspaceAdminApi', () => ({ listarTrabajadoresWorkspace: api.workers }));
vi.mock('../services/scmEngineeringApi', () => ({ mensajeErrorScm: (error) => error.message }));
vi.mock('../services/scmScanAudio', () => ({
  activateScanAudio: vi.fn().mockResolvedValue(true),
  getScanAudioStatus: () => 'ready',
  subscribeScanAudio: (listener) => { listener('ready'); return () => {}; },
  playScanFeedback: vi.fn().mockReturnValue(true),
}));

const unit = (id, code, version = 3) => ({
  id, codigo: code, version, estado: 'ACTIVA', estado_logistico: 'DISPONIBLE_PRODUCCION',
  estado_calidad: 'LIBERADA', kg_verificados: '12.500', identidad: { m: `OF-${code}-OT-${code}-M-${code}` },
});
const draftKey = 'scm-kg-direct-batch:/api:88:draft';

const renderRestored = (count = 88) => {
  const candidates = Array.from({ length: count }, (_, index) => {
    const code = `B-${index + 1}`;
    return { code, unit: unit(`unit-${index + 1}`, code), status: 'ready' };
  });
  localStorage.setItem(draftKey, JSON.stringify({ context: 'ARMADO', reason: 'Ensayo 88', holderId: 9, holderName: 'Almacenera', candidates }));
  return render(<DirectKgBatchWithdrawals />);
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.workers.mockResolvedValue([{ id: 9, nombre_corto: 'Almacenera', activo: true }]);
  api.resolve.mockImplementation(async (code) => ({ unit: unit(`resolved-${code}`, code) }));
  api.create.mockResolvedValue({ operation_id: 'op-88', cantidad_unidades: 88, total_kg: '1100.000', retiros: [] });
});

describe('validación por lote de borradores KG', () => {
  it('no valida por lote al abrir el resumen y valida una vez al confirmar', async () => {
    api.resolve.mockImplementation(async (code) => ({ unit: unit(`resolved-${code}`, code) }));
    api.batch.mockImplementation(async (codes) => ({ items: codes.map((code) => ({ ok: true, unit: unit(`resolved-${code}`, code) })) }));
    render(<DirectKgBatchWithdrawals />);
    const input = screen.getByLabelText('Escanear etiqueta de manga');
    for (const code of ['A', 'B']) {
      fireEvent.change(input, { target: { value: code } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(screen.getByText(code)).toBeVisible());
    }
    fireEvent.change(screen.getByLabelText('Motivo operativo'), { target: { value: 'Ensayo' } });
    fireEvent.mouseDown(screen.getByLabelText('Quién recibe en Armado'));
    fireEvent.click(await screen.findByText('Almacenera'));
    fireEvent.click(screen.getByRole('button', { name: /Revisar lote/ }));
    await screen.findByRole('button', { name: 'Confirmar salida a Armado' });
    expect(api.batch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar salida a Armado' }));
    await waitFor(() => expect(api.batch).toHaveBeenCalledTimes(1));
  });

  it('valida 88 filas en una sola consulta, sin GET por fila ni POST de escritura', async () => {
    api.batch.mockImplementation(async (codes) => ({ items: codes.map((code) => ({ ok: true, unit: unit(`unit-${code.split('-')[1]}`, code) })) }));
    renderRestored();

    await waitFor(() => expect(api.batch).toHaveBeenCalledTimes(1));
    expect(api.batch.mock.calls[0][0]).toHaveLength(88);
    expect(api.resolve).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(draftKey)).candidates).toHaveLength(88));
    expect(within(screen.getByRole('list', { name: 'Mangas del lote' })).getAllByRole('listitem')).toHaveLength(88);
  });

  it('bloquea todo el lote ante respuesta malformada y conserva las filas', async () => {
    api.batch.mockResolvedValue({ items: [{ ok: true, unit: unit('resolved-B-1', 'B-1') }] });
    renderRestored(2);

    await screen.findAllByText(/respuesta de validación está incompleta/i);
    expect(api.create).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(draftKey)).candidates).toHaveLength(2);
    expect(within(screen.getByRole('list', { name: 'Mangas del lote' })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('resuelve resultados por fila sin perder la fila con error ni habilitar un envío parcial', async () => {
    api.batch.mockResolvedValue({ items: [
      { ok: true, unit: unit('unit-1', 'B-1') },
      { ok: false, error: { code: 'KG_NOT_AVAILABLE', message: 'La manga no está disponible.' } },
    ] });
    renderRestored(2);

    await screen.findAllByText(/no está disponible/i);
    const list = screen.getByRole('list', { name: 'Mangas del lote' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(api.create).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(draftKey)).candidates.map((candidate) => candidate.status)).toEqual(['ready', 'conflict']);
  });

  it('clasifica una retirada concurrente antes de comparar su versión', async () => {
    const retired = { ...unit('unit-1', 'B-1', 4), estado_logistico: 'RETIRADA_ARMADO' };
    api.batch.mockResolvedValue({ items: [
      { ok: true, unit: retired },
      { ok: true, unit: unit('unit-2', 'B-2', 3) },
    ] });
    renderRestored(2);

    await screen.findByText('Ya salió a Armado');
    expect(api.batch).toHaveBeenCalledTimes(1);
    expect(api.create).not.toHaveBeenCalled();
    const saved = JSON.parse(localStorage.getItem(draftKey));
    expect(saved.candidates.map((candidate) => candidate.status)).toEqual(['withdrawn', 'ready']);
    expect(within(screen.getByRole('list', { name: 'Mangas del lote' })).getByRole('button', { name: /Quitar del lote OF-B-1-OT-B-1-M-B-1/ })).toBeVisible();
  });
});
