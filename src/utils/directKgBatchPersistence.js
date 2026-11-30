/**
 * Durable, actor-scoped persistence for the direct KG withdrawal draft.
 *
 * The :draft and :pending keys are an existing browser contract. Keep their
 * names and their legacy payloads stable; new queue data is additive only.
 * Reads are deliberately side-effect free so hydration can never erase an
 * older candidate before the UI has had a chance to render it.
 */

const DIRECT_KG_BATCH_STORAGE_VERSION = 2;
const DIRECT_KG_BATCH_DRAFT_SUFFIX = ':draft';
const DIRECT_KG_BATCH_PENDING_SUFFIX = ':pending';

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const asActorKey = (value) => String(value ?? '');
const asCode = (value) => (typeof value === 'string' ? value : String(value ?? '')).trim();

const normalizeRead = (read, index) => {
  if (!isRecord(read)) return null;
  const code = asCode(read.code ?? read.rawCode ?? read.value);
  if (!code) return null;
  return {
    ...read,
    id: asCode(read.id) || `restored-scan-${index + 1}`,
    code,
    status: asCode(read.status) || 'waiting',
  };
};

const normalizeReads = (reads) => (Array.isArray(reads)
  ? reads.map(normalizeRead).filter(Boolean)
  : []);

const normalizeDraft = (value) => {
  if (!isRecord(value)) return null;
  const hasQueueField = value.pendingReads !== undefined
    || value.scanReads !== undefined
    || value.queue !== undefined;
  const reads = normalizeReads(value.pendingReads ?? value.scanReads ?? value.queue);
  const normalized = {
    ...value,
    candidates: Array.isArray(value.candidates) ? value.candidates.map((candidate) => {
      if (!isRecord(candidate)) return candidate;
      const legacyCandidate = { ...candidate };
      delete legacyCandidate.scanId;
      return legacyCandidate;
    }) : [],
  };

  // Keep the extra field absent for old drafts with no queue. This lets old
  // payloads round-trip byte-for-byte in all meaningful fields and avoids
  // making a hydration pass look like a mutation.
  if (reads.length) normalized.pendingReads = reads;
  else if (hasQueueField) delete normalized.pendingReads;
  return normalized;
};

const actorMatches = (payload, actorId) => (
  !isRecord(payload)
  || payload.actorId == null
  || asActorKey(payload.actorId) === asActorKey(actorId)
);

const safeGet = (storage, key) => {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

const safeRead = (storage, key) => {
  const raw = safeGet(storage, key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const safeWrite = (storage, key, value) => {
  try {
    if (!storage) return false;
    const serialized = JSON.stringify(value);
    storage.setItem(key, serialized);
    return storage.getItem(key) === serialized;
  } catch {
    return false;
  }
};

const safeRemove = (storage, key) => {
  try {
    storage?.removeItem(key);
    return true;
  } catch {
    // A failed cleanup must not make the caller discard the in-memory intent.
    return false;
  }
};

const defaultStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    // Accessing localStorage itself can throw in a blocked/opaque origin.
    return null;
  }
};

const serializeCandidates = (candidates) => (Array.isArray(candidates)
  ? candidates.map((candidate) => ({
    // Persist only the stable legacy candidate contract. scanId belongs to the
    // live scanner queue and must never be reused after a reload.
    code: asCode(candidate?.code),
    unit: candidate?.unit,
    status: candidate?.status,
    error: candidate?.error,
    resolvedAt: candidate?.resolvedAt,
  }))
  : []);

const serializeReads = (reads) => normalizeReads(reads)
  .filter((read) => read.status === 'waiting' || read.status === 'validating')
  .map((read) => ({
    ...read,
    code: read.code,
  }));

/**
 * Build the storage boundary used by DirectKgBatchWithdrawals.
 *
 * The optional storage argument makes quota, malformed data and actor-isolation
 * behavior testable without replacing the browser's localStorage globally.
 */
export function createDirectKgBatchPersistence({
  apiBaseUrl,
  actorId,
  storage,
} = {}) {
  const storageRef = storage === undefined ? defaultStorage() : storage;
  const namespace = `scm-kg-direct-batch:${String(apiBaseUrl ?? '')}:${asActorKey(actorId)}`;
  const draftKey = `${namespace}${DIRECT_KG_BATCH_DRAFT_SUFFIX}`;
  const pendingKey = `${namespace}${DIRECT_KG_BATCH_PENDING_SUFFIX}`;

  const readDraft = () => {
    const value = safeRead(storageRef, draftKey);
    if (!actorMatches(value, actorId)) return null;
    return normalizeDraft(value);
  };

  const readPending = () => {
    const value = safeRead(storageRef, pendingKey);
    if (!actorMatches(value, actorId)) return null;
    return isRecord(value) ? value : null;
  };

  const writeDraft = (draft = {}, candidates = [], scanReads) => {
    const base = isRecord(draft) ? { ...draft } : {};
    // Omitting the third argument is a candidate-only checkpoint. Preserve a
    // queue already on disk so a concurrent resolver cannot erase a read; an
    // explicit [] is the accepted/error checkpoint that closes the journal.
    const reads = scanReads === undefined
      ? normalizeReads(readDraft()?.pendingReads)
      : serializeReads(scanReads);
    const payload = {
      ...base,
      candidates: serializeCandidates(candidates),
      savedAt: new Date().toISOString(),
      storageVersion: DIRECT_KG_BATCH_STORAGE_VERSION,
    };
    if (reads.length) payload.pendingReads = reads;
    else delete payload.pendingReads;
    return safeWrite(storageRef, draftKey, payload);
  };

  const writePending = (intent) => {
    if (!isRecord(intent)) return false;
    // Idempotency payloads are an established contract. Do not add queue
    // metadata to this record; only the draft owns the additive journal.
    return safeWrite(storageRef, pendingKey, intent);
  };

  const removeDraft = () => safeRemove(storageRef, draftKey);
  const removePending = () => safeRemove(storageRef, pendingKey);
  const hydrate = () => ({ draft: readDraft(), pending: readPending() });

  return {
    actorId,
    namespace,
    draftKey,
    pendingKey,
    readDraft,
    readPending,
    writeDraft,
    writePending,
    removeDraft,
    removePending,
    hydrate,
    clear: () => ({ draft: removeDraft(), pending: removePending() }),
  };
}
