import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DirectKgBatchWithdrawals from '../components/DirectKgBatchWithdrawals';

const api = vi.hoisted(() => ({ resolve: vi.fn(), batch: vi.fn(), create: vi.fn(), workers: vi.fn() }));
const actor = vi.hoisted(() => ({ id: 7 }));

vi.mock('../context/ScmActorContext', () => ({
  useScmActor: () => ({ actorId: actor.id, can: () => true }),
}));
vi.mock('../services/scmKgCustodyApi', () => ({
  resolveKgOutgoingUnit: api.resolve,
  validarSalidaLoteKg: api.batch,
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

const unit = (id, code) => ({
  id,
  codigo: code,
  version: 3,
  estado: 'ACTIVA',
  estado_logistico: 'DISPONIBLE_PRODUCCION',
  estado_calidad: 'LIBERADA',
  kg_verificados: '12.500',
  identidad: { m: `OF-${id}-OT-${id}-M-${id}` },
});

const draftKey = 'scm-kg-direct-batch:/api:7:draft';
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

describe('direct KG batch queue persistence integration', () => {
  beforeEach(() => {
    localStorage.clear();
    actor.id = 7;
    vi.resetAllMocks();
    api.workers.mockResolvedValue([{ id: 9, nombre_corto: 'Almacenera', activo: true }]);
    api.batch.mockImplementation(async (codes) => ({
      items: await Promise.all(codes.map(async (code) => {
        const result = await api.resolve(code);
        return { ok: true, unit: result?.unit || result };
      })),
    }));
    api.create.mockResolvedValue({ operation_id: 'not-used', cantidad_unidades: 0, total_kg: '0', retiros: [] });
  });

  afterEach(() => vi.restoreAllMocks());

  it('continues FIFO waiting/validating reads after reload without POST or duplicate candidates', async () => {
    const jsonQr = JSON.stringify({ v: 'LABEL_REF_V1', label_id: 'queue-reload' });
    localStorage.setItem(draftKey, JSON.stringify({
      context: 'ARMADO',
      reason: 'Guardado antes de recargar',
      holderId: 9,
      candidates: [{ code: 'OLD', unit: unit('old', 'OLD'), status: 'ready' }],
      pendingReads: [
        { id: 'scan-1', code: 'A', status: 'waiting' },
        { id: 'scan-2', code: jsonQr, status: 'validating' },
      ],
    }));
    const resolvedCodes = [];
    api.resolve.mockImplementation(async (code) => {
      resolvedCodes.push(code);
      return { unit: unit(code, code) };
    });

    const firstView = render(<DirectKgBatchWithdrawals />);
    await waitFor(() => expect(new Set(resolvedCodes)).toEqual(new Set(['OLD', 'A', jsonQr])));
    expect(api.create).not.toHaveBeenCalled();

    const saved = JSON.parse(localStorage.getItem(draftKey));
    expect(saved.candidates.map((candidate) => candidate.unit.id)).toEqual(['old', 'A', jsonQr]);
    expect(saved.candidates).toHaveLength(3);
    expect(saved.pendingReads).toBeUndefined();

    firstView.unmount();
    api.resolve.mockClear();
    api.resolve.mockImplementation(async (code) => ({ unit: unit(code, code) }));
    render(<DirectKgBatchWithdrawals />);
    // A reload may also revalidate the legacy ready candidates. The invariant
    // here is one GET per restored representation, never a POST or duplicate
    // selection; queue continuation is not allowed to create another row.
    await waitFor(() => expect(api.resolve.mock.calls.map(([code]) => code)).toEqual(expect.arrayContaining(['A', jsonQr])));
    const reloadCodes = api.resolve.mock.calls.map(([code]) => code);
    expect(new Set(reloadCodes).size).toBe(reloadCodes.length);
    expect(JSON.parse(localStorage.getItem(draftKey)).candidates).toHaveLength(3);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('checkpoints a new Enter before the resolver starts, then restores it after an immediate reload', async () => {
    const oldCandidate = { code: 'OLD', unit: unit('old', 'OLD'), status: 'ready' };
    localStorage.setItem(draftKey, JSON.stringify({
      context: 'ARMADO', reason: 'Guardado', holderId: 9, candidates: [oldCandidate],
    }));
    const firstResolution = deferred();
    api.resolve.mockReturnValue(firstResolution.promise);

    const firstView = render(<DirectKgBatchWithdrawals />);
    const input = await screen.findByLabelText('Escanear etiqueta de manga');
    fireEvent.change(input, { target: { value: 'NEW' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const checkpoint = JSON.parse(localStorage.getItem(draftKey));
    expect(checkpoint.candidates).toHaveLength(1);
    expect(checkpoint.candidates[0]).toMatchObject({ code: 'OLD', unit: oldCandidate.unit });
    expect(checkpoint.pendingReads).toEqual([
      expect.objectContaining({ code: 'NEW', status: expect.stringMatching(/waiting|validating/) }),
    ]);
    expect(api.resolve).toHaveBeenCalledTimes(1);

    firstView.unmount();
    api.resolve.mockResolvedValue({ unit: unit('new', 'NEW') });
    render(<DirectKgBatchWithdrawals />);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(draftKey)).candidates.map((candidate) => candidate.unit.id)).toEqual(['old', 'new']));
    expect(api.create).not.toHaveBeenCalled();
  });

  it('blocks the resolver on an Enter checkpoint quota failure and preserves previous candidates', async () => {
    const oldCandidate = { code: 'OLD', unit: unit('old', 'OLD'), status: 'ready' };
    localStorage.setItem(draftKey, JSON.stringify({
      context: 'ARMADO', reason: 'Guardado', holderId: 9, candidates: [oldCandidate],
    }));
    const before = localStorage.getItem(draftKey);
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
    try {
      render(<DirectKgBatchWithdrawals />);
      const input = await screen.findByLabelText('Escanear etiqueta de manga');
      // Ignore the permitted GET revalidation of the legacy ready candidate;
      // this scenario asserts that the new read never starts after quota fails.
      api.resolve.mockClear();
      fireEvent.change(input, { target: { value: 'NEW' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(screen.getByTestId('storage-error-inline')).toBeVisible());
      expect(api.resolve).not.toHaveBeenCalled();
      expect(localStorage.getItem(draftKey)).toBe(before);
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
  });

  it('turns a quota failure after GET into a recoverable row while retaining the validating journal', async () => {
    const resolution = deferred();
    api.resolve.mockReturnValue(resolution.promise);
    const view = render(<DirectKgBatchWithdrawals />);
    const input = await screen.findByLabelText('Escanear etiqueta de manga');
    fireEvent.change(input, { target: { value: 'GET-QUOTA' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.resolve).toHaveBeenCalledWith('GET-QUOTA'));
    const beforeResolution = localStorage.getItem(draftKey);
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
    try {
      resolution.resolve({ unit: unit('get-quota', 'GET-QUOTA') });
      await waitFor(() => expect(screen.getByRole('button', { name: /Reintentar/ })).toBeVisible());
      expect(screen.getAllByText(/No se pudo guardar esta lectura/).length).toBeGreaterThan(0);
      expect(localStorage.getItem(draftKey)).toBe(beforeResolution);
      expect(JSON.parse(localStorage.getItem(draftKey)).pendingReads).toEqual([
        expect.objectContaining({ code: 'GET-QUOTA', status: 'validating' }),
      ]);
      expect(JSON.parse(localStorage.getItem(draftKey)).candidates).toEqual([]);
      expect(api.create).not.toHaveBeenCalled();

      Storage.prototype.setItem = originalSetItem;
      api.resolve.mockImplementation(async (code) => ({ unit: unit(code, code) }));
      fireEvent.change(input, { target: { value: 'NEXT' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(JSON.parse(localStorage.getItem(draftKey)).pendingReads).toEqual([
        expect.objectContaining({ code: 'GET-QUOTA', status: 'waiting' }),
      ]));

      view.unmount();
      api.resolve.mockClear();
      const resumed = render(<DirectKgBatchWithdrawals />);
      await waitFor(() => expect(api.resolve.mock.calls.map(([code]) => code)).toEqual(expect.arrayContaining(['GET-QUOTA', 'NEXT'])));
      await waitFor(() => expect(JSON.parse(localStorage.getItem(draftKey)).candidates.map((candidate) => candidate.code)).toEqual(expect.arrayContaining(['GET-QUOTA', 'NEXT'])));
      resumed.unmount();
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
  });

  it('deduplicates a hydrated queue read resolving to a previously restored candidate identity', async () => {
    const jsonAlias = JSON.stringify({ v: 'LABEL_REF_V1', label_id: 'alias' });
    const oldCandidate = { code: 'OLD', unit: unit('canonical', 'OLD'), status: 'ready' };
    localStorage.setItem(draftKey, JSON.stringify({
      context: 'ARMADO', reason: 'Guardado', holderId: 9, candidates: [oldCandidate],
      pendingReads: [{ id: 'scan-alias', code: jsonAlias, status: 'validating' }],
    }));
    api.resolve.mockResolvedValue({ unit: unit('canonical', jsonAlias) });

    render(<DirectKgBatchWithdrawals />);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(draftKey)).pendingReads).toBeUndefined());
    const saved = JSON.parse(localStorage.getItem(draftKey));
    expect(saved.candidates).toHaveLength(1);
    expect(saved.candidates[0].unit.id).toBe('canonical');
    expect(api.create).not.toHaveBeenCalled();
  });

  it('does not reuse a restored read id for the next physical scan', async () => {
    localStorage.setItem(draftKey, JSON.stringify({
      context: 'ARMADO', reason: 'Guardado', holderId: 9, candidates: [],
      pendingReads: [{ id: 'scan-1', code: 'RESTORED', status: 'waiting' }],
    }));
    api.resolve.mockImplementation(async (code) => ({ unit: unit(code, code) }));

    const view = render(<DirectKgBatchWithdrawals />);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(draftKey)).pendingReads).toBeUndefined());
    const input = screen.getByLabelText('Escanear etiqueta de manga');
    fireEvent.change(input, { target: { value: 'NEXT' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(JSON.parse(localStorage.getItem(draftKey)).candidates).toHaveLength(2));
    const saved = JSON.parse(localStorage.getItem(draftKey));
    expect(saved.candidates.find((candidate) => candidate.code === 'RESTORED').scanId).toBeUndefined();
    expect(saved.candidates.find((candidate) => candidate.code === 'NEXT').scanId).toBeUndefined();
    view.unmount();
    render(<DirectKgBatchWithdrawals />);
    expect(await screen.findByText(/RESTORED/)).toBeVisible();
    expect(await screen.findByText(/NEXT/)).toBeVisible();
  });

  it('retries only the clicked restored conflict and leaves the other conflict untouched', async () => {
    localStorage.setItem(draftKey, JSON.stringify({
      context: 'ARMADO', reason: 'Guardado', holderId: 9,
      candidates: [
        { code: 'C1', unit: unit('c1', 'C1'), status: 'conflict', error: 'C1 inválida' },
        { code: 'C2', unit: unit('c2', 'C2'), status: 'conflict', error: 'C2 inválida' },
      ],
    }));
    api.resolve.mockResolvedValue({ unit: unit('c1', 'C1') });

    render(<DirectKgBatchWithdrawals />);
    const retryButtons = await screen.findAllByRole('button', { name: /Reintentar/ });
    fireEvent.click(retryButtons[0]);
    await waitFor(() => expect(api.resolve).toHaveBeenCalledTimes(1));
    expect(api.resolve).toHaveBeenCalledWith('C1');
    const saved = JSON.parse(localStorage.getItem(draftKey));
    expect(saved.candidates.find((candidate) => candidate.code === 'C1').status).toBe('ready');
    expect(saved.candidates.find((candidate) => candidate.code === 'C2').status).toBe('conflict');
  });
});
