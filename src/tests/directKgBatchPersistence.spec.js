import { createDirectKgBatchPersistence } from '../utils/directKgBatchPersistence';
import { describe, expect, it } from 'vitest';

const unit = (id, code) => ({
  id,
  codigo: code,
  version: 3,
  estado: 'ACTIVA',
});

const storageFor = () => {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    raw: (key) => data.get(key) ?? null,
  };
};

describe('direct KG batch persistence boundary', () => {
  it('restores the legacy draft without writing or losing old candidates, including JSON codes', () => {
    const storage = storageFor();
    const persistence = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7, storage });
    const rawQr = JSON.stringify({ v: 'LABEL_REF_V1', label_id: 'legacy-label', codigo: 'OF-1-OT-1-M-1' });
    const legacy = {
      context: 'ARMADO',
      reason: 'Guardado',
      holderId: 9,
      candidates: [{ code: rawQr, unit: unit('u-1', rawQr), status: 'ready' }],
    };
    storage.setItem(persistence.draftKey, JSON.stringify(legacy));
    const before = storage.raw(persistence.draftKey);

    const restored = persistence.readDraft();

    expect(restored).toMatchObject(legacy);
    expect(restored.candidates).toHaveLength(1);
    expect(restored.candidates[0].code).toBe(rawQr);
    expect(storage.raw(persistence.draftKey)).toBe(before);
  });

  it('round-trips multiple waiting/validating reads in FIFO order without parsing QR JSON', () => {
    const storage = storageFor();
    const persistence = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7, storage });
    const jsonQr = JSON.stringify({ v: 'LABEL_REF_V1', label_id: 'queue-json' });
    const draft = { context: 'ARMADO', reason: 'Escaneo', holderId: 9 };
    const candidates = [{ code: 'OLD-CANDIDATE', unit: unit('old', 'OLD-CANDIDATE'), status: 'ready' }];
    const reads = [
      { id: 'scan-1', code: 'A', status: 'waiting' },
      { id: 'scan-2', code: jsonQr, status: 'validating' },
    ];

    expect(persistence.writeDraft(draft, candidates, reads)).toBe(true);
    const restored = persistence.readDraft();

    expect(restored.storageVersion).toBe(2);
    expect(restored.candidates).toEqual(candidates);
    expect(restored.pendingReads.map((read) => [read.id, read.code, read.status])).toEqual([
      ['scan-1', 'A', 'waiting'],
      ['scan-2', jsonQr, 'validating'],
    ]);
  });

  it('preserves an on-disk queue during a candidate-only checkpoint and clears it only explicitly', () => {
    const storage = storageFor();
    const persistence = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7, storage });
    persistence.writeDraft({ reason: 'Guardado' }, [], [{ id: 'scan-1', code: 'A', status: 'waiting' }]);
    persistence.writeDraft({ reason: 'Guardado actualizado' }, [{ code: 'OLD', unit: unit('old', 'OLD'), status: 'ready' }]);
    expect(persistence.readDraft().pendingReads).toEqual([
      expect.objectContaining({ id: 'scan-1', code: 'A', status: 'waiting' }),
    ]);
    persistence.writeDraft({ reason: 'Resuelto' }, [{ code: 'A', unit: unit('a', 'A'), status: 'ready' }], []);
    expect(persistence.readDraft().pendingReads).toBeUndefined();
  });

  it('does not persist live scan ids that could collide with a later scan after reload', () => {
    const storage = storageFor();
    const persistence = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7, storage });
    persistence.writeDraft({}, [{ code: 'A', unit: unit('a', 'A'), scanId: 'scan-1', status: 'ready' }]);
    expect(persistence.readDraft().candidates[0].scanId).toBeUndefined();
  });

  it('does not resurrect a pending request or draft across actors', () => {
    const storage = storageFor();
    const actor7 = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7, storage });
    const actor8 = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 8, storage });
    actor7.writeDraft({ reason: 'Actor 7' }, [{ code: 'A', unit: unit('a', 'A'), status: 'ready' }]);
    actor7.writePending({ key: 'operation-7', actorId: 7, body: { items: [] } });

    expect(actor8.readDraft()).toBeNull();
    expect(actor8.readPending()).toBeNull();
    expect(actor7.readDraft().candidates[0].code).toBe('A');
    expect(actor7.readPending().key).toBe('operation-7');
  });

  it('keeps old candidates when quota rejects a new draft write', () => {
    const storage = storageFor();
    const persistence = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7, storage });
    persistence.writeDraft({ reason: 'Original' }, [{ code: 'OLD', unit: unit('old', 'OLD'), status: 'ready' }]);
    const before = storage.raw(persistence.draftKey);
    storage.setItem = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };

    expect(persistence.writeDraft({ reason: 'New' }, [{ code: 'NEW', unit: unit('new', 'NEW'), status: 'ready' }])).toBe(false);
    expect(storage.raw(persistence.draftKey)).toBe(before);
  });

  it('degrades to a recoverable empty boundary when the browser blocks localStorage access', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => { throw new DOMException('Access denied', 'SecurityError'); },
    });

    try {
      const persistence = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7 });
      expect(persistence.readDraft()).toBeNull();
      expect(persistence.writeDraft({}, [{ code: 'NEW', status: 'ready' }])).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', descriptor);
    }
  });

  it('keeps the same pending idempotency intent across a failed replay write', () => {
    const storage = storageFor();
    const persistence = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7, storage });
    const intent = { key: 'same-key', operation_id: 'same-key', actorId: 7, body: { items: [{ unit_id: 'u-1', version: 3 }] } };

    expect(persistence.writePending(intent)).toBe(true);
    expect(persistence.readPending()).toMatchObject(intent);
    expect(persistence.readPending().key).toBe('same-key');
  });

  it('clears only the current actor session after reset/confirmation cleanup', () => {
    const storage = storageFor();
    const actor7 = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 7, storage });
    const actor8 = createDirectKgBatchPersistence({ apiBaseUrl: '/api', actorId: 8, storage });
    actor7.writeDraft({ reason: 'Actor 7' }, [{ code: 'A', unit: unit('a', 'A'), status: 'ready' }]);
    actor7.writePending({ key: 'operation-7', actorId: 7, body: { items: [] } });
    actor8.writeDraft({ reason: 'Actor 8' }, [{ code: 'B', unit: unit('b', 'B'), status: 'ready' }]);

    expect(actor7.clear()).toEqual({ draft: true, pending: true });
    expect(actor7.hydrate()).toEqual({ draft: null, pending: null });
    expect(actor8.readDraft().candidates[0].code).toBe('B');
  });
});
