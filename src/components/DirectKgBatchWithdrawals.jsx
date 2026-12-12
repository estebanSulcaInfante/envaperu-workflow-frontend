import { useOperationMessage } from "../utils/operationFeedbackState";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import SendIcon from '@mui/icons-material/Send';
import RestoreIcon from '@mui/icons-material/Restore';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import HomeIcon from '@mui/icons-material/Home';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useScmActor } from '../context/ScmActorContext';
import { listarTrabajadoresWorkspace } from '../services/workspaceAdminApi';
import { mensajeErrorScm } from '../services/scmEngineeringApi';
import * as kgApi from '../services/scmKgCustodyApi';
import { activateScanAudio, getScanAudioStatus, playScanFeedback, subscribeScanAudio } from '../services/scmScanAudio';
import { API_BASE_URL } from '../services/api';
import { createDirectKgBatchPersistence } from '../utils/directKgBatchPersistence';

const PREPARE_CAPABILITY = 'PICKING_PREPARAR';
const DISPATCH_CAPABILITY = 'PICKING_DESPACHAR';
const ELIGIBLE_STATES = new Set([
  'RECIBIDA_ALMACEN',
  'ALMACENADA_CONTROLADA',
  'DISPONIBLE_PRODUCCION',
]);
const ELIGIBLE_QUALITY = new Set(['LIBERADA', 'SIN_CONTROL']);
const SCAN_QUEUE_LIMIT = 32;
const BATCH_VALIDATION_LIMIT = 500;
const STATION_LINKS = {
  'estacion-1': [
    { label: 'Inicio', href: 'http://127.0.0.1:5050/?tab=scm-production&volver=lote' },
    { label: 'Ir a pesar', href: 'http://127.0.0.1:5050/retornos?volver=lote' },
  ],
  'estacion-2': [
    { label: 'Inicio', href: 'http://127.0.0.1:5196/?inicio=1&volver=lote' },
    { label: 'Ir a pesar', href: 'http://127.0.0.1:5196/retornos?volver=lote' },
  ],
};

const emptyDraft = { context: 'ARMADO', reason: '', holderId: '', holderName: '', documentType: '', documentId: '' };
const asWorkerName = (worker) => worker.nombre_corto || worker.nombre || [worker.nombres, worker.apellidos].filter(Boolean).join(' ') || `Trabajador ${worker.id}`;
const unitState = (unit) => unit?.estado_logistico || unit?.estado || '';
const unitKg = (unit) => unit?.kg_verificados ?? unit?.kg ?? unit?.peso_kg ?? null;
const unitVersion = (unit) => Number(unit?.version);
const isRawQrPayload = (value) => {
  const text = String(value || '').trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};
const isUuid = (value) => /^[\da-f]{8}-[\da-f]{4}-[1-5][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(String(value || '').trim());
const scanLabel = (value) => {
  const text = String(value || '').trim();
  return text && !isRawQrPayload(text) && !isUuid(text) ? text : 'Manga escaneada';
};
const sleeveCode = (unit) => {
  const productionCode = String(unit?.identidad?.m || '').trim();
  if (productionCode) return productionCode;
  const code = String(unit?.codigo || '').trim();
  return /^(?:INV|UNION|MESA)-(?:[A-Z0-9]+-)*[A-Z0-9]+$/.test(code) ? code : '';
};
const unitHumanLabel = (unit, fallback) => sleeveCode(unit) || scanLabel(unit?.codigo || fallback);
const outgoingEligibilityError = (unit, label) => {
  const humanLabel = unitHumanLabel(unit, label);
  if (!unit?.id) return `${humanLabel} no tiene una identidad KG válida.`;
  const state = unitState(unit);
  if (!ELIGIBLE_STATES.has(state)) return state === 'RETIRADA_ARMADO'
    ? `Ya salió a Armado: ${humanLabel}.`
    : `${humanLabel} ya no está disponible para salida.`;
  if (!Number.isInteger(unitVersion(unit)) || unitVersion(unit) <= 0) return `${humanLabel} no tiene una versión válida.`;
  if (!sleeveCode(unit)) return `${humanLabel} no tiene un código de manga reconocido.`;
  if (unit.estado && unit.estado !== 'ACTIVA') return `${humanLabel} no está activa para salida.`;
  const kg = Number(unitKg(unit));
  if (!Number.isFinite(kg) || kg <= 0) return `${humanLabel} no tiene KG verificados disponibles.`;
  if (unit.estado_calidad && !ELIGIBLE_QUALITY.has(unit.estado_calidad)) return `${humanLabel} no está liberada para salida.`;
  return '';
};
const isDefinitive4xx = (error) => {
  const status = error?.response?.status;
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
};

const isTransientNetworkError = (error) => {
  const status = error?.response?.status;
  const code = String(error?.code || error?.response?.data?.code || '').toUpperCase();
  const message = String(error?.message || '').toLowerCase();
  return status === 0 || status === 408 || status === 429 || status >= 500
    || code.includes('NETWORK') || code.includes('TIMEOUT')
    || message.includes('network error') || message.includes('failed to fetch')
    || message.includes('timeout') || message.includes('offline');
};

const isTransportFailure = (error) => {
  const status = error?.response?.status;
  const code = String(error?.code || error?.response?.data?.code || '').toUpperCase();
  const message = String(error?.message || '').toLowerCase();
  return status === 0 || status === 408
    || code.includes('NETWORK') || code.includes('TIMEOUT')
    || message.includes('network error') || message.includes('failed to fetch')
    || message.includes('timeout') || message.includes('offline');
};

const conciseRequestError = (error, fallback = 'No se pudo validar la manga.') => {
  if (isTransportFailure(error)) return 'Error de internet. Revisa la conexión y reintenta.';
  const status = error?.response?.status;
  if (status === 401) return 'La sesión venció. Vuelve a identificarte.';
  if (status === 403) return 'No tienes permiso para validar esta manga.';
  if (status === 429) return 'Servicio ocupado. Reintenta en unos segundos.';
  if (status >= 500) return 'El servidor no pudo validar la manga. Reintenta.';
  const payload = error?.response?.data || {};
  const code = String(payload?.error?.code || payload?.code || '').toUpperCase();
  if (['KG_LABEL_VERSION_CONFLICT', 'ETIQUETA_VERSION_CONFLICT', 'ETIQUETA_INVALIDADA', 'KG_LABEL_NOT_PRINTABLE'].some((labelCode) => code.includes(labelCode))) {
    return 'Etiqueta sin vigencia. Escanea la actual.';
  }
  if (code.includes('NOT_FOUND') || code.includes('UNKNOWN')) return 'Manga no encontrada.';
  if (code.includes('VERSION') || code.includes('STALE') || code.includes('CONFLICT')) return 'La manga cambió. Escanéala de nuevo.';
  if (code.includes('QUALITY') || code.includes('BLOCKED')) return 'La manga no está liberada para salida.';
  const message = String(error?.message || '').trim();
  if (!error?.response && message && !message.startsWith('{') && !message.startsWith('[')) return message;
  return fallback;
};

const conciseStoredError = (value) => {
  const text = String(value || '').trim();
  if (!text) return 'No se pudo validar la manga.';
  if (/network error|failed to fetch|timeout|offline/i.test(text)) return 'Error de internet. Revisa la conexión y reintenta.';
  if (/KG_LABEL_VERSION_CONFLICT|ETIQUETA_VERSION_CONFLICT|ETIQUETA_INVALIDADA|KG_LABEL_NOT_PRINTABLE/i.test(text)) return 'Etiqueta sin vigencia. Escanea la actual.';
  if (text.startsWith('{') || text.startsWith('[') || /^\d{3}\b/.test(text)) return 'No se pudo validar la manga.';
  return text.length > 140 ? `${text.slice(0, 137)}…` : text;
};

const normalizeRestoredCandidateStatus = (candidate) => {
  if (candidate?.status === 'withdrawn') return 'withdrawn';
  if (candidate?.status === 'needs_revalidation') return 'needs_revalidation';
  if (candidate?.status === 'conflict') {
    if (/no tiene una identidad humana OF-OT-M/i.test(String(candidate.error || ''))) return 'needs_revalidation';
    if (/ya fue retirada para armado|ya salió a armado/i.test(String(candidate.error || ''))) return 'withdrawn';
    return isTransientNetworkError(new Error(candidate.error || '')) ? 'needs_revalidation' : 'conflict';
  }
  return candidate?.unit?.id || isTransientNetworkError(new Error(candidate?.error || ''))
    ? 'needs_revalidation'
    : 'conflict';
};

const isAlreadyWithdrawn = (unit, error) => {
  const status = unitState(unit).toUpperCase();
  const code = String(error?.response?.data?.error?.code || error?.response?.data?.code || error?.code || '').toUpperCase();
  return status === 'RETIRADA_ARMADO' || code.includes('ALREADY_WITHDRAWN') || code.includes('ALREADY_RETIRED');
};

const chunkItems = (items, size) => {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
};

class MalformedBatchValidationError extends Error {
  constructor(message = 'La respuesta de validación por lote no es válida.') {
    super(message);
    this.name = 'MalformedBatchValidationError';
    this.isMalformedBatchValidation = true;
  }
}

const normalizeBatchValidationResponse = (payload, codes) => {
  if (!payload || !Array.isArray(payload.items) || payload.items.length !== codes.length) {
    throw new MalformedBatchValidationError();
  }
  return payload.items.map((item, index) => {
    if (!item || typeof item !== 'object' || typeof item.ok !== 'boolean') {
      throw new MalformedBatchValidationError();
    }
    if (item.ok) {
      const unit = item.unit || item.unidad;
      if (!unit || typeof unit !== 'object' || unit.id == null) throw new MalformedBatchValidationError();
      return { ok: true, unit };
    }
    if (!item.error || typeof item.error !== 'object' || !String(item.error.code || '').trim() || !String(item.error.message || '').trim()) {
      throw new MalformedBatchValidationError();
    }
    return { ok: false, error: item.error, code: codes[index] };
  });
};

const reviewFingerprint = (draft, candidates) => JSON.stringify({
  context: draft.context,
  reason: draft.reason.trim(),
  holderId: String(draft.holderId || ''),
  documentType: draft.documentType.trim(),
  documentId: draft.documentId.trim(),
  items: candidates
    .filter((candidate) => candidate.status === 'ready')
    .map((candidate) => ({ id: String(candidate.unit?.id || ''), version: unitVersion(candidate.unit), kg: Number(unitKg(candidate.unit)), code: candidate.code }))
    .sort((left, right) => left.id.localeCompare(right.id)),
});

const isUncertainOperationError = (error) => {
  const status = error?.response?.status;
  const payload = error?.response?.data || {};
  const code = String(payload?.error?.code || payload?.code || payload?.error || '').toUpperCase();
  return status === 403 || status === 404 || code.includes('IDEMPOTENCY') || code.includes('OPERATION_INCOMPLETE');
};

const isCompletedOperation = (payload) => (
  payload
  && payload.estado !== 'PENDIENTE'
  && Array.isArray(payload.retiros)
  && payload.cantidad_unidades !== undefined
  && payload.total_kg !== undefined
);

const normalizeWorkers = (payload) => (payload?.items || payload || [])
  .filter((worker) => worker?.activo !== false && worker?.id != null);

const candidateLabel = (candidate) => unitHumanLabel(candidate.unit, candidate.code);
const publicScanError = (rawCode, message, unit = null) => {
  const raw = String(rawCode || '').trim();
  const detail = String(message || 'No se pudo validar la manga.');
  const label = unitHumanLabel(unit, rawCode);
  const safeDetail = isRawQrPayload(detail) || detail === raw
    ? 'No se pudo validar la manga escaneada.'
    : detail.includes(raw) ? detail.split(raw).join(label) : detail;
  if (safeDetail.startsWith(`${label} `) || safeDetail.startsWith(`${label}:`)) return safeDetail;
  return `${label}: ${safeDetail}`;
};
const validColorHex = (value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value.trim());
const normalizeColorName = (value) => String(value || '').trim().replace(/\s+/g, ' ');
const isTransparentColor = (value) => /^transparente(?:\s+transparente)*$/i.test(normalizeColorName(value));
const outgoingIdentity = (unit) => {
  const identity = unit?.identidad || {};
  const piece = identity.pieza || {};
  const color = identity.color || {};
  return {
    m: sleeveCode(unit),
    pieceName: piece.nombre || unit?.articulo?.nombre || '',
    colorName: color.nombre || unit?.color || unit?.color_nombre || 'Color no informado',
    colorHex: color.hex || unit?.color_hex || null,
  };
};

const colorPresentation = (unit) => {
  const identity = outgoingIdentity(unit);
  const transparent = isTransparentColor(identity.colorName);
  const hasHex = validColorHex(identity.colorHex);
  return {
    ...identity,
    colorName: transparent ? 'Transparente' : identity.colorName,
    transparent,
    hasHex,
  };
};

const ColorDot = ({ colorName, colorHex, transparent, hasHex }) => (
  <Box
    aria-label={`Color ${colorName}`}
    sx={{
      width: 22,
      height: 22,
      flex: '0 0 auto',
      borderRadius: '50%',
      border: '1px solid',
      borderColor: 'divider',
      bgcolor: transparent || !hasHex ? 'grey.300' : colorHex,
      ...(transparent ? { backgroundImage: 'repeating-linear-gradient(45deg, rgba(0,0,0,.25) 0 2px, transparent 2px 5px)' } : {}),
    }}
  />
);

const ProgressChip = ({ label }) => (
  <Stack direction="row" spacing={0.75} alignItems="center" role="status" aria-live="polite" sx={{ color: 'text.secondary', fontSize: '0.8125rem', fontWeight: 650 }}>
    <CircularProgress size={14} thickness={5} color="inherit" disableShrink aria-hidden="true" />
    <span>{label}</span>
  </Stack>
);

const RowStatus = ({ status, error, retry, label, withdrawn = false }) => {
  if (status === 'waiting' && !error) return <ProgressChip label="En espera" />;
  if (status === 'validating' && !error) return <ProgressChip label="Validando" />;
  if (status === 'ready') return <Typography role="status" aria-live="polite" sx={{ color: 'success.dark', fontSize: '0.8125rem', fontWeight: 700 }}>Lista para enviar</Typography>;
  if (status === 'withdrawn' || withdrawn) return <Typography role="status" aria-live="polite" sx={{ color: 'error.dark', fontSize: '0.8125rem', fontWeight: 700 }}>Ya salió a Armado</Typography>;
  return <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" role="status" aria-live="polite">
    <Typography sx={{ color: 'error.dark', fontSize: '0.8125rem', fontWeight: 650, overflowWrap: 'anywhere' }}>{(() => {
      const message = conciseStoredError(error || 'No se pudo validar la manga.');
      const prefix = `${label || ''}:`;
      return label && message.toLocaleLowerCase().startsWith(prefix.toLocaleLowerCase()) ? message.slice(prefix.length).trim() : message;
    })()}</Typography>
    {retry}
  </Stack>;
};

/**
 * Outgoing direct batch flow. Scanning only resolves identities and builds a
 * draft. The only mutation is the explicit, single final confirmation.
 */
export default function DirectKgBatchWithdrawals({ readOnly = false }) {
  const { actorId, can } = useScmActor();
  const [draft, setDraft] = useState(emptyDraft);
  const [workers, setWorkers] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [scanReads, setScanReads] = useState([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingWorkers, setLoadingWorkers] = useState(false);
  const [error, setError, feedbackFallback_error] = useOperationMessage("components/DirectKgBatchWithdrawals.jsx:error", { severity: "error", initialValue: '' });
  const [notice, setNotice, feedbackFallback_notice, noticeSeverity] = useOperationMessage("components/DirectKgBatchWithdrawals.jsx:notice", { severity: "success", initialValue: '' });
  const [storageError, setStorageError] = useOperationMessage("components/DirectKgBatchWithdrawals.jsx:storageError", { severity: "error", initialValue: '' });
  const [pending, setPending] = useState(null);
  const [complete, setComplete] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reviewSnapshot, setReviewSnapshot] = useState(null);
  const [contextOpen, setContextOpen] = useState(true);
  const [revalidating, setRevalidating] = useState(false);
  const [revalidationTrigger, setRevalidationTrigger] = useState(0);
  const [audioStatus, setAudioStatus] = useState('unavailable');
  const [audioError, setAudioError] = useState('');
  const activeActorRef = useRef(actorId);
  const candidatesRef = useRef([]);
  const sessionGenerationRef = useRef(0);
  const requestRef = useRef(0);
  const confirmLockRef = useRef(false);
  const queueGenerationRef = useRef(0);
  const scanQueueRef = useRef([]);
  const scanReadsRef = useRef([]);
  const scanPendingCodesRef = useRef(new Set());
  const scanReadSeqRef = useRef(0);
  const scanWorkerRef = useRef(false);
  const codeRef = useRef(null);
  const revalidationInFlightRef = useRef(false);
  const reviewSummaryRef = useRef(null);

  const persistence = useMemo(() => createDirectKgBatchPersistence({ apiBaseUrl: API_BASE_URL, actorId }), [actorId]);
  const hasCapabilities = !readOnly && can(PREPARE_CAPABILITY) && can(DISPATCH_CAPABILITY);

  const safePlayFeedback = useCallback((kind) => {
    try {
      const played = playScanFeedback(kind);
      if (!played) {
        setAudioStatus('error');
        setAudioError('No se pudo reproducir el feedback sonoro. Continúa con la señal visual o prueba el sonido de nuevo.');
      } else {
        setAudioError('');
      }
      return played;
    } catch {
      setAudioStatus('error');
      setAudioError('No se pudo reproducir el feedback sonoro. Continúa con la señal visual o prueba el sonido de nuevo.');
      return false;
    }
  }, []);

  useEffect(() => subscribeScanAudio(setAudioStatus), []);

  useEffect(() => {
    activeActorRef.current = actorId;
    sessionGenerationRef.current += 1;
    confirmLockRef.current = false;
    setBusy(false);
    setConfirming(false);
    setReviewing(false);
    setReviewSnapshot(null);
    setStorageError('');
  }, [actorId, setStorageError]);

  useEffect(() => {
    requestRef.current += 1;
    queueGenerationRef.current += 1;
    scanQueueRef.current = [];
    scanWorkerRef.current = false;
    scanReadsRef.current = [];
    scanPendingCodesRef.current = new Set();
    setScanReads([]);
    const { draft: savedDraft, pending: savedPending } = persistence.hydrate();
    const savedCandidates = (savedDraft?.candidates || []).map((candidate) => ({
      ...candidate,
      status: normalizeRestoredCandidateStatus(candidate),
    }));
    const existingCodes = new Set(savedCandidates.map((candidate) => String(candidate.code || '')));
    const restoredReads = (savedDraft?.pendingReads || [])
      .filter((read) => (read.status === 'waiting' || read.status === 'validating') && !existingCodes.has(String(read.code || '')))
      .map((read) => ({
        code: read.code,
        unit: read.unit || null,
        status: 'needs_revalidation',
        error: read.error || 'Lectura pendiente de validación.',
      }));
    const restoredCandidates = [...savedCandidates, ...restoredReads];
    // Pending reads become revalidation candidates. Do not restore their scan
    // IDs: the next physical read must be free to start again at scan-1.
    scanReadsRef.current = [];
    scanPendingCodesRef.current = new Set();
    setScanReads([]);
    candidatesRef.current = restoredCandidates;
    setDraft({ ...emptyDraft, ...savedDraft });
    setContextOpen(!savedDraft?.reason?.trim() || !savedDraft?.holderId);
    setCandidates(restoredCandidates);
    setRevalidationTrigger(!savedPending && restoredCandidates.some((candidate) => candidate.status === 'needs_revalidation') ? 1 : 0);
    setCode('');
    setWorkers([]);
    setLoadingWorkers(false);
    setError('');
    setNotice('');
    setComplete(null);
    setPending(savedPending);
    setReviewing(false);
    setReviewSnapshot(null);
  }, [actorId, persistence, setError, setNotice]);

  useEffect(() => {
    const handleOnline = () => {
      if (candidatesRef.current.some((candidate) => candidate.status === 'needs_revalidation')) {
        setRevalidationTrigger((value) => value + 1);
        setNotice('Conexión recuperada. El sistema revalidará la selección antes de permitir confirmar.', { severity: 'info', persistent: true });
      }
    };
    globalThis.addEventListener?.('online', handleOnline);
    return () => globalThis.removeEventListener?.('online', handleOnline);
  }, [setNotice]);

  useEffect(() => {
    candidatesRef.current = candidates;
  }, [candidates]);

  useEffect(() => {
    if (!reviewing) return;
    requestAnimationFrame(() => {
      reviewSummaryRef.current?.scrollIntoView?.({ behavior: 'auto', block: 'start' });
      reviewSummaryRef.current?.focus?.();
    });
  }, [reviewing]);

  const persistDraft = useCallback((nextDraft, nextCandidates, nextReads) => {
    if (!persistence.writeDraft(nextDraft, nextCandidates, nextReads)) {
      setStorageError('No se pudo guardar el borrador local. Libera espacio o habilita almacenamiento antes de confirmar.');
      return false;
    }
    setStorageError('');
    return true;
  }, [persistence, setStorageError]);

  const updateDraft = (patch) => {
    setDraft((current) => {
      const next = { ...current, ...patch };
      persistDraft(next, candidates);
      return next;
    });
  };

  const activateAudio = useCallback(async ({ playTest = true } = {}) => {
    setAudioError('');
    const ready = await activateScanAudio();
    setAudioStatus(ready ? 'ready' : getScanAudioStatus());
    if (!ready) {
      setAudioError('No se pudo activar el sonido. Revisa el permiso del navegador y vuelve a probar.');
      return false;
    }
    if (!playTest) return true;
    return safePlayFeedback('accepted');
  }, [safePlayFeedback]);

  useEffect(() => {
    const recoverAudio = () => {
      if (audioStatus !== 'ready' || getScanAudioStatus() !== 'ready') void activateAudio({ playTest: false });
    };
    const onVisibilityChange = () => {
      if (globalThis.document?.visibilityState === 'visible') recoverAudio();
    };
    globalThis.addEventListener?.('focus', recoverAudio);
    globalThis.document?.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      globalThis.removeEventListener?.('focus', recoverAudio);
      globalThis.document?.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activateAudio, audioStatus]);

  const loadWorkers = useCallback(async () => {
    if (workers.length || loadingWorkers) return;
    const requestedActor = actorId;
    const requestedGeneration = sessionGenerationRef.current;
    setLoadingWorkers(true);
    try {
      const payload = await listarTrabajadoresWorkspace();
      if (activeActorRef.current === requestedActor && sessionGenerationRef.current === requestedGeneration) setWorkers(normalizeWorkers(payload));
    } catch (requestError) {
      if (activeActorRef.current === requestedActor && sessionGenerationRef.current === requestedGeneration) {
        setError(mensajeErrorScm(requestError, 'No se pudo cargar el catálogo de tenedores físicos.'));
      }
    } finally {
      if (activeActorRef.current === requestedActor && sessionGenerationRef.current === requestedGeneration) setLoadingWorkers(false);
    }
  }, [actorId, loadingWorkers, workers.length, setError]);

  const patchScanRead = useCallback((readId, patch) => {
    const next = scanReadsRef.current.map((read) => (read.id === readId ? { ...read, ...patch } : read));
    scanReadsRef.current = next;
    setScanReads(next);
    persistDraft(draft, candidatesRef.current, next);
  }, [draft, persistDraft]);

  const markReadStorageFailure = useCallback((readId) => {
    const message = 'No se pudo guardar esta lectura. Se conserva para reintentar cuando haya espacio disponible.';
    const next = scanReadsRef.current.map((read) => (read.id === readId
      // Keep it waiting in the journal: serializeReads intentionally drops
      // terminal rows, while this read must survive a later successful
      // checkpoint until the operator retries or removes it.
      ? { ...read, status: 'waiting', error: message }
      : read));
    scanReadsRef.current = next;
    setScanReads(next);
    setError(message);
    setNotice(message, { severity: 'warning', persistent: true });
  }, [setError, setNotice]);

  const removeScanRead = useCallback((readId) => {
    const next = scanReadsRef.current.filter((read) => read.id !== readId);
    scanReadsRef.current = next;
    setScanReads(next);
    persistDraft(draft, candidatesRef.current, next);
  }, [draft, persistDraft]);

  const clearScanReads = useCallback(() => {
    scanReadsRef.current = [];
    scanPendingCodesRef.current = new Set();
    setScanReads([]);
  }, []);

  const resolveCode = useCallback(async (rawCode, readId) => {
    const value = rawCode.trim();
    if (!value) return;
    patchScanRead(readId, { status: 'validating' });
    const requestedActor = actorId;
    const requestedGeneration = sessionGenerationRef.current;
    const requestId = ++requestRef.current;
    let resolvedUnit = null;
    try {
      const result = await kgApi.resolveKgOutgoingUnit(value);
      if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration || requestRef.current < requestId) return;
      const unit = result?.unit || result?.unidad || result;
      resolvedUnit = unit;
      if (!unit?.id) throw new Error('La respuesta no contiene una identidad KG.');
      const eligibilityError = outgoingEligibilityError(unit, value);
      if (eligibilityError) throw new Error(eligibilityError);
      const duplicateRead = scanReadsRef.current.find((read) => read.status === 'accepted' && String(read.unit?.id) === String(unit.id));
      if (duplicateRead) {
        setNotice(`${unitHumanLabel(unit, value)} ya está aceptada.`);
        setError('');
        safePlayFeedback('duplicate');
        removeScanRead(readId);
        return;
      }
      const duplicateCandidate = candidatesRef.current.some((candidate) => String(candidate.unit?.id) === String(unit.id));
      if (duplicateCandidate) {
        setNotice(`${unitHumanLabel(unit, value)} ya está aceptada.`);
        setError('');
        safePlayFeedback('duplicate');
        removeScanRead(readId);
        return;
      }
      const nextCandidates = [...candidatesRef.current, {
        code: value,
        unit,
        scanId: readId,
        status: 'ready',
        resolvedAt: new Date().toISOString(),
      }];
      // Durable candidate + validating journal first. If storage rejects the
      // write, the previous journal (including this code) remains intact and
      // no terminal accepted state is reflected in memory.
      if (!persistDraft(draft, nextCandidates, scanReadsRef.current)) {
        markReadStorageFailure(readId);
        return;
      }
      candidatesRef.current = nextCandidates;
      setCandidates(nextCandidates);
      patchScanRead(readId, { status: 'accepted', unit });
      safePlayFeedback('accepted');
      setError('');
    } catch (requestError) {
      if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return;
      const message = conciseRequestError(requestError, mensajeErrorScm(requestError, `No se pudo validar ${value}.`));
      const publicMessage = publicScanError(value, message, resolvedUnit);
      setError(publicMessage);
      safePlayFeedback('rejected');
      const persistedMessage = isRawQrPayload(value) ? publicMessage : message;
      const transient = isTransientNetworkError(requestError);
      const withdrawn = isAlreadyWithdrawn(resolvedUnit, requestError);
      const candidateStatus = withdrawn ? 'withdrawn' : transient ? 'needs_revalidation' : 'conflict';
      if (candidatesRef.current.some((candidate) => candidate.code === value && candidate.status === candidateStatus)) return;
      const nextCandidates = [...candidatesRef.current, { code: value, scanId: readId, status: candidateStatus, error: persistedMessage, unit: resolvedUnit }];
      if (!persistDraft(draft, nextCandidates, scanReadsRef.current)) {
        markReadStorageFailure(readId);
        return;
      }
      candidatesRef.current = nextCandidates;
      setCandidates(nextCandidates);
      patchScanRead(readId, { status: 'conflict', error: persistedMessage, unit: resolvedUnit });
    }
  }, [actorId, draft, markReadStorageFailure, patchScanRead, persistDraft, removeScanRead, safePlayFeedback, setNotice, setError]);

  const runScanQueue = useCallback(async () => {
    if (scanWorkerRef.current || revalidationInFlightRef.current) return;
    scanWorkerRef.current = true;
    setBusy(true);
    const generation = queueGenerationRef.current;
    const queue = scanQueueRef.current;
    while (queue.length && generation === queueGenerationRef.current) {
      const nextRead = queue.shift();
      patchScanRead(nextRead.id, { status: 'validating' });
      // Sequential resolution preserves every scanner input without dropping
      // characters while the previous identity request is in flight.
      await resolveCode(nextRead.code, nextRead.id);
      scanPendingCodesRef.current.delete(nextRead.code);
    }
    if (generation === queueGenerationRef.current) {
      scanWorkerRef.current = false;
      setBusy(false);
      requestAnimationFrame(() => codeRef.current?.focus());
    }
  }, [patchScanRead, resolveCode]);

  useEffect(() => {
    if (!revalidating && scanQueueRef.current.length && !scanWorkerRef.current) runScanQueue();
  }, [revalidating, runScanQueue]);

  const enqueueScan = (rawCode) => {
    const value = rawCode.trim();
    if (!value || pending || complete || confirming || confirmLockRef.current) return;
    const duplicateRead = scanReadsRef.current.some((read) => read.code === value);
    if (duplicateRead) {
      const existingRead = scanReadsRef.current.find((read) => read.code === value);
      if (existingRead?.status === 'conflict') {
        setNotice(`${scanLabel(value)} ya tiene un error pendiente. Usa Reintentar o Retirar.`, { severity: 'warning' });
        setError('');
      } else if (existingRead?.status === 'accepted') {
        setNotice(`${scanLabel(value)} ya está aceptada.`);
        setError('');
      } else {
        setNotice(`${scanLabel(value)} está pendiente de validación.`, { severity: 'info', persistent: true });
        setError('');
      }
      safePlayFeedback('duplicate');
      setCode('');
      return;
    }
    const pendingReads = scanReadsRef.current.filter((read) => read.status === 'waiting' || read.status === 'validating').length;
    if (scanPendingCodesRef.current.has(value)) {
      setNotice(`${scanLabel(value)} está pendiente de validación.`, { severity: 'info', persistent: true });
      setError('');
      safePlayFeedback('duplicate');
      setCode('');
      return;
    }
    if (pendingReads >= SCAN_QUEUE_LIMIT) {
      setNotice(`La cola esta llena (${SCAN_QUEUE_LIMIT}). Conserva la lectura en el campo y reintenta cuando avance.`, { severity: 'warning', persistent: true });
      setCode(value);
      requestAnimationFrame(() => codeRef.current?.focus());
      return;
    }
    const read = { id: `scan-${++scanReadSeqRef.current}`, code: value, status: 'waiting' };
    const nextReads = [...scanReadsRef.current, read];
    if (!persistDraft(draft, candidatesRef.current, nextReads)) {
      setCode(value);
      requestAnimationFrame(() => codeRef.current?.focus());
      return;
    }
    scanReadsRef.current = nextReads;
    setScanReads(nextReads);
    scanPendingCodesRef.current.add(value);
    setCode('');
    setNotice('');
    scanQueueRef.current.push(read);
    runScanQueue();
  };

  const retryScanRead = (read) => {
    if (!scanReadsRef.current.some((item) => item.id === read.id)) return;
    removeReadCandidate(read);
    enqueueScan(read.code);
  };

  const removeReadCandidate = (read) => {
    removeScanRead(read.id);
    scanPendingCodesRef.current.delete(read.code);
    const next = candidatesRef.current.filter((candidate) => candidate.scanId !== read.id && candidate.code !== read.code);
    candidatesRef.current = next;
    setCandidates(next);
    persistDraft(draft, next);
    requestAnimationFrame(() => codeRef.current?.focus());
  };

  const removeCandidate = (candidate) => {
    if (candidate.scanId) removeScanRead(candidate.scanId);
    const next = candidatesRef.current.filter((item) => item !== candidate);
    candidatesRef.current = next;
    setCandidates(next);
    persistDraft(draft, next);
    requestAnimationFrame(() => codeRef.current?.focus());
  };

  const buildBody = (items) => ({
    items: items.map((candidate) => ({ unit_id: candidate.unit.id, version: unitVersion(candidate.unit) })),
    motivo_operativo: draft.reason.trim(),
    tenedor_fisico_id: Number(draft.holderId),
    ...(draft.documentType.trim() ? { documento_destino_tipo: draft.documentType.trim() } : {}),
    ...(draft.documentId.trim() ? { documento_destino_id: draft.documentId.trim() } : {}),
  });

  const revalidateCandidates = useCallback(async ({ automatic = false, targetCode = '' } = {}) => {
    if (revalidationInFlightRef.current || scanWorkerRef.current) return null;
    revalidationInFlightRef.current = true;
    setRevalidating(true);
    setBusy(true);
    const requestedActor = actorId;
    const requestedGeneration = sessionGenerationRef.current;
    const currentCandidates = candidatesRef.current;
    const targetIndexes = currentCandidates
      .map((candidate, index) => ({ candidate, index }))
      .filter(({ candidate }) => {
        if (candidate.status === 'withdrawn') return false;
        if (targetCode) return candidate.code === targetCode;
        return candidate.status !== 'conflict';
      });
    const updates = new Map();
    const nextReadsById = new Map();
    const markRead = (candidate, status, patch = {}) => {
      if (candidate.scanId) nextReadsById.set(candidate.scanId, { status, ...patch });
    };
    const failAll = (message, status = 'needs_revalidation') => {
      targetIndexes.forEach(({ candidate, index }) => {
        updates.set(index, { ...candidate, status, error: publicScanError(candidate.code, message, candidate.unit) });
        markRead(candidate, 'conflict', { error: message, unit: candidate.unit });
      });
    };
    try {
      if (!targetIndexes.length) return currentCandidates;
      if (targetCode) {
        const { candidate, index } = targetIndexes[0];
        let currentUnit = candidate.unit;
        try {
          const result = await kgApi.resolveKgOutgoingUnit(candidate.code);
          if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) throw new Error('La identidad activa cambió.');
          currentUnit = result?.unit || result?.unidad || result;
          if (candidate.unit?.id && (String(currentUnit?.id) !== String(candidate.unit.id)
            || unitVersion(currentUnit) !== unitVersion(candidate.unit))) {
            throw new Error(`${candidateLabel(candidate)} cambió mientras se revisaba. Retíralo y escanéalo de nuevo.`);
          }
          const eligibilityError = outgoingEligibilityError(currentUnit, candidateLabel(candidate));
          if (eligibilityError) throw new Error(eligibilityError);
          updates.set(index, { ...candidate, unit: currentUnit, status: 'ready', error: '' });
          markRead(candidate, 'accepted', { unit: currentUnit, error: '' });
        } catch (candidateError) {
          const status = isAlreadyWithdrawn(currentUnit, candidateError) ? 'withdrawn' : isTransientNetworkError(candidateError) ? 'needs_revalidation' : 'conflict';
          const displayUnit = status === 'withdrawn' ? (currentUnit || candidate.unit) : candidate.unit;
          const failed = { ...candidate, unit: displayUnit, status, error: publicScanError(candidate.code, conciseRequestError(candidateError, 'No se pudo revalidar.'), displayUnit) };
          updates.set(index, failed);
          markRead(candidate, 'conflict', { unit: displayUnit, error: failed.error });
          if (status !== 'needs_revalidation') safePlayFeedback('rejected');
        }
      } else {
        // Validate a draft in chunks so a very large restored draft never
        // loses rows and the API's 500-code contract is respected.
        for (const chunk of chunkItems(targetIndexes, BATCH_VALIDATION_LIMIT)) {
          const codes = chunk.map(({ candidate }) => candidate.code);
          let results;
          try {
            results = normalizeBatchValidationResponse(await kgApi.validarSalidaLoteKg(codes), codes);
          } catch (batchError) {
            const message = batchError?.isMalformedBatchValidation
              ? 'La respuesta de validación está incompleta. No se enviará la salida; reintenta la validación.'
              : conciseRequestError(batchError, 'No se pudo validar todo el lote. Revisa la conexión y reintenta.');
            failAll(message, 'needs_revalidation');
            break;
          }
          chunk.forEach(({ candidate, index }, resultIndex) => {
            const validation = results[resultIndex];
            if (!validation.ok) {
              const message = String(validation.error.message || 'No se pudo validar la manga.');
              const status = isAlreadyWithdrawn(candidate.unit, validation.error) ? 'withdrawn' : 'conflict';
              const failed = { ...candidate, status, error: publicScanError(candidate.code, message, candidate.unit) };
              updates.set(index, failed);
              markRead(candidate, 'conflict', { unit: candidate.unit, error: failed.error });
              safePlayFeedback('rejected');
              return;
            }
            const currentUnit = validation.unit;
            if ((!candidate.unit?.id || String(currentUnit.id) === String(candidate.unit.id)) && isAlreadyWithdrawn(currentUnit)) {
              const error = outgoingEligibilityError(currentUnit, candidateLabel(candidate));
              updates.set(index, { ...candidate, unit: currentUnit, status: 'withdrawn', error });
              markRead(candidate, 'conflict', { unit: currentUnit, error });
              safePlayFeedback('rejected');
              return;
            }
            if (candidate.unit?.id && (String(currentUnit.id) !== String(candidate.unit.id)
              || unitVersion(currentUnit) !== unitVersion(candidate.unit))) {
              const failed = { ...candidate, status: 'conflict', error: publicScanError(candidate.code, `${candidateLabel(candidate)} cambió mientras se revisaba. Retíralo y escanéalo de nuevo.`, candidate.unit) };
              updates.set(index, failed);
              markRead(candidate, 'conflict', { unit: candidate.unit, error: failed.error });
              safePlayFeedback('rejected');
              return;
            }
            const eligibilityError = outgoingEligibilityError(currentUnit, candidateLabel(candidate));
            if (eligibilityError) {
              const failed = { ...candidate, status: 'conflict', error: publicScanError(candidate.code, eligibilityError, currentUnit) };
              updates.set(index, failed);
              markRead(candidate, 'conflict', { unit: currentUnit, error: failed.error });
              safePlayFeedback('rejected');
              return;
            }
            updates.set(index, { ...candidate, unit: currentUnit, status: 'ready', error: '' });
            markRead(candidate, 'accepted', { unit: currentUnit, error: '' });
          });
        }
      }
      if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return null;
      const seenUnits = new Set();
      const aliasReads = new Set();
      const checked = currentCandidates.map((candidate, index) => updates.get(index) || candidate).filter((candidate) => {
        if (candidate.status !== 'ready') return true;
        const unitId = String(candidate.unit.id);
        if (seenUnits.has(unitId)) {
          if (candidate.scanId) aliasReads.add(candidate.scanId);
          return false;
        }
        seenUnits.add(unitId);
        return true;
      });
      const nextReads = scanReadsRef.current.filter((read) => !aliasReads.has(read.id)).map((read) => {
        const patch = nextReadsById.get(read.id);
        return patch ? { ...read, ...patch } : read;
      });
      candidatesRef.current = checked;
      scanReadsRef.current = nextReads;
      setCandidates(checked);
      setScanReads(nextReads);
      // One checkpoint for the complete response avoids 88 writes while the
      // rows are updated together.
      if (!persistDraft(draft, checked, nextReads)) {
        setReviewing(false);
        setReviewSnapshot(null);
        return null;
      }
      if (checked.some((candidate) => candidate.status === 'needs_revalidation')) {
        setNotice(automatic
          ? 'No se pudo completar la revalidación por conectividad. Puedes reintentar; la salida sigue sin enviarse.'
          : 'La revalidación sigue pendiente. Revisa la conexión y reintenta antes de confirmar.', { severity: 'warning', persistent: true });
      }
      return checked;
    } finally {
      revalidationInFlightRef.current = false;
      setRevalidating(false);
      if (!confirmLockRef.current) setBusy(false);
    }
  }, [actorId, draft, persistDraft, safePlayFeedback, setNotice]);

  useEffect(() => {
    if (!revalidationTrigger || revalidating || !candidates.some((candidate) => candidate.status === 'needs_revalidation')) return;
    setRevalidationTrigger(0);
    void revalidateCandidates({ automatic: true }).catch(() => {});
  }, [candidates, revalidationTrigger, revalidating, revalidateCandidates]);

  const ensureHolderIsCurrent = async ({ refresh = false } = {}) => {
    const known = workers.find((worker) => String(worker.id) === String(draft.holderId));
    if (known && !refresh) return true;
    const requestedActor = actorId;
    const requestedGeneration = sessionGenerationRef.current;
    const payload = await listarTrabajadoresWorkspace();
    if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return false;
    const nextWorkers = normalizeWorkers(payload);
    setWorkers(nextWorkers);
    return nextWorkers.some((worker) => String(worker.id) === String(draft.holderId));
  };

  const sendPending = async (intent, recovery = false) => {
    if (readOnly) {
      setError('Esta vista es de solo lectura.');
      return;
    }
    if (!hasCapabilities) {
      setError('Se requieren las capacidades PICKING_PREPARAR y PICKING_DESPACHAR para confirmar.');
      return;
    }
    const requestedActor = actorId;
    const requestedGeneration = sessionGenerationRef.current;
    if (globalThis.navigator && globalThis.navigator.onLine === false) {
      setError('Sin conexión. La salida sigue sin confirmar y no se enviará automáticamente.');
      return;
    }
    setBusy(true);
    setError('');
    let recoveryLookup = false;
    try {
      if (recovery && intent.operation_id) {
        recoveryLookup = true;
        try {
          const recovered = await kgApi.obtenerOperacionRetiroArmadoKgLote(intent.operation_id);
          if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return;
          if (!isCompletedOperation(recovered)) {
            throw new Error('La operación recuperada aún no está completa. Conserva la misma solicitud.');
          }
          persistence.removePending();
          setPending(null);
          setComplete(recovered);
          safePlayFeedback('confirmed');
          setCandidates([]);
          clearScanReads();
          persistence.removeDraft();
          setNotice('');
          return;
        } catch (recoveryError) {
          if (recoveryError?.response?.status !== 404) throw recoveryError;
          recoveryLookup = false;
          // 404 means the operation id is unknown; replay the immutable body
          // with the same key instead of creating a new intent.
        }
      }
      if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return;
      const response = await kgApi.crearRetiroArmadoKgLote(intent.body, intent.key);
      if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return;
      if (!isCompletedOperation(response)) throw new Error('La respuesta no confirma la salida completa. Conserva la misma solicitud.');
      persistence.removePending();
      setPending(null);
      setComplete(response);
      safePlayFeedback('confirmed');
      setCandidates([]);
      clearScanReads();
      persistence.removeDraft();
      setNotice('');
    } catch (requestError) {
      if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return;
      const operationId = requestError?.response?.data?.operation_id;
      const nextIntent = operationId ? { ...intent, operation_id: operationId } : intent;
      if (persistence.writePending(nextIntent)) setPending(nextIntent);
      else setStorageError('No se pudo conservar la solicitud pendiente. No se puede continuar sin recuperación local.');
      setError(mensajeErrorScm(requestError, 'No se confirmó la salida. Conserve la misma solicitud y recupérela.'));
      if (isDefinitive4xx(requestError) && !recoveryLookup && !isUncertainOperationError(requestError)) {
        persistence.removePending();
        setPending(null);
      }
    } finally {
      if (activeActorRef.current === requestedActor && sessionGenerationRef.current === requestedGeneration) setBusy(false);
    }
  };

  const confirm = async () => {
    if (readOnly || confirmLockRef.current) return;
    confirmLockRef.current = true;
    setConfirming(true);
    setBusy(true);
    const requestedActor = actorId;
    const requestedGeneration = sessionGenerationRef.current;
    try {
    if ((!reviewing && busy) || pending || complete || scanReadsRef.current.some((read) => read.status === 'waiting' || read.status === 'validating')) return;
    if (!draft.reason.trim() || !draft.holderId) {
      setError('Completa motivo operativo y tenedor físico antes de revisar.');
      return;
    }
    if ((draft.documentType.trim() && !draft.documentId.trim())
      || (!draft.documentType.trim() && draft.documentId.trim())) {
      setError('Completa tipo e ID del documento destino, o deja ambos vacíos.');
      return;
    }
    if (!hasCapabilities) {
      setError('Se requieren las capacidades PICKING_PREPARAR y PICKING_DESPACHAR para confirmar.');
      return;
    }
    if (globalThis.navigator && globalThis.navigator.onLine === false) {
      setError('Sin conexión. La selección queda en revisión; reconecta antes de confirmar.');
      return;
    }
    if (candidates.length === 0 || candidates.some((candidate) => candidate.status === 'conflict' || candidate.status === 'withdrawn')) {
      setError('Retira cada candidato en conflicto o ya retirado antes de confirmar.');
      return;
    }
    if (reviewing) {
      const holderIsCurrent = await ensureHolderIsCurrent({ refresh: true }).catch((requestError) => {
        setError(mensajeErrorScm(requestError, 'No se pudo comprobar el tenedor. Revisa la conexión y reintenta.'));
        return null;
      });
      if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return;
      if (holderIsCurrent === null) {
        requestAnimationFrame(() => codeRef.current?.focus());
        return;
      }
      if (!holderIsCurrent) {
        setReviewing(false);
        setReviewSnapshot(null);
        setError('Selecciona un tenedor físico vigente para Armado.');
        requestAnimationFrame(() => codeRef.current?.focus());
        return;
      }
    }
    // Opening the review is a local presentation step. Scanned rows were
    // already resolved with their individual GET; the single batch read is
    // reserved for the explicit final confirmation.
    let checked = candidatesRef.current;
    if (reviewing) {
      checked = await revalidateCandidates().catch((requestError) => {
        if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return null;
        setError(requestError.message || 'La selección cambió. Revisa la lista antes de confirmar.');
        setCandidates((current) => {
          const next = current.map((candidate) => ({
            ...candidate,
            status: candidate.unit ? (isAlreadyWithdrawn(candidate.unit, requestError) ? 'withdrawn' : 'conflict') : candidate.status,
            error: candidate.unit ? requestError.message : candidate.error,
          }));
          persistDraft(draft, next);
          return next;
        });
        return null;
      });
    }
    if (activeActorRef.current !== requestedActor || sessionGenerationRef.current !== requestedGeneration) return;
    if (!checked?.length) return;
    if (checked.length !== candidates.length) {
      setReviewing(false);
      setReviewSnapshot(null);
      setNotice('Dos etiquetas corresponden a la misma manga. Revisa el lote actualizado.');
      return;
    }
    if (checked.some((candidate) => candidate.status !== 'ready')) {
      setReviewing(false);
      setReviewSnapshot(null);
      setCandidates(checked);
      setError('Retira o resuelve los candidatos bloqueados antes de confirmar.');
      requestAnimationFrame(() => codeRef.current?.focus());
      return;
    }
    if (!reviewing) {
      setReviewSnapshot({
        actorId,
        generation: requestedGeneration,
        fingerprint: reviewFingerprint(draft, checked),
        candidates: checked.map((candidate) => ({
          code: candidate.code,
          id: String(candidate.unit.id),
          version: unitVersion(candidate.unit),
          kg: Number(unitKg(candidate.unit)),
          label: unitHumanLabel(candidate.unit, candidate.code),
        })),
      });
      setReviewing(true);
      return;
    }
    if (!reviewSnapshot
      || reviewSnapshot.actorId !== actorId
      || reviewSnapshot.generation !== requestedGeneration
      || reviewSnapshot.fingerprint !== reviewFingerprint(draft, checked)) {
      setReviewing(false);
      setReviewSnapshot(null);
      setError('La revisión quedó obsoleta. Revisa nuevamente la selección antes de confirmar.');
      requestAnimationFrame(() => codeRef.current?.focus());
      return;
    }
    const body = buildBody(checked);
    const key = crypto.randomUUID();
    const intent = { key, operation_id: key, body, actorId, createdAt: new Date().toISOString() };
    if (!persistence.writePending(intent)) {
      setStorageError('No se pudo guardar la solicitud pendiente. La salida está bloqueada hasta recuperar almacenamiento local.');
      return;
    }
    setPending(intent);
    await sendPending(intent);
    } finally {
      if (activeActorRef.current === requestedActor && sessionGenerationRef.current === requestedGeneration) {
        confirmLockRef.current = false;
        setConfirming(false);
        if (!pending) setBusy(false);
      }
    }
  };

  const selectedKg = candidates
    .filter((candidate) => candidate.status === 'ready')
    .reduce((sum, candidate) => sum + Number(unitKg(candidate.unit) || 0), 0);
  const hasConflict = candidates.some((candidate) => candidate.status === 'conflict');
  const hasWithdrawn = candidates.some((candidate) => candidate.status === 'withdrawn');
  const hasNeedsRevalidation = candidates.some((candidate) => candidate.status === 'needs_revalidation');
  const pendingScanCount = scanReads.filter((read) => read.status === 'waiting' || read.status === 'validating').length;
  const needsRevalidationCount = candidates.filter((candidate) => candidate.status === 'needs_revalidation').length;
  const contextIncomplete = !draft.reason.trim() || !draft.holderId;
  const originParams = new URLSearchParams(globalThis.window?.location?.search || '');
  const stationOrigin = globalThis.window?.location?.pathname === '/almacen/salidas-retornos'
    && originParams.getAll('origen').length === 1
    && ['estacion-1', 'estacion-2'].includes(originParams.get('origen'));
  const stationOriginId = stationOrigin ? originParams.get('origen') : null;
  const stationLinks = STATION_LINKS[stationOriginId] || [];
  const hideReturnWeighing = originParams.get('retornos') === '0';
  const homeNavigationBlocked = stationOrigin && (
    confirming
    || revalidating
    || !!pending
    || pendingScanCount > 0
    || (!!storageError && (candidates.length > 0 || scanReads.length > 0 || !!code.trim()))
  );
  const displayRows = useMemo(() => {
    const rows = [];
    const seenReads = new Set();
    const pushRow = (candidate, read, candidateIndex = -1) => {
      // A stored candidate may lack a scanId after recovery from an older client.
      const key = candidate?.scanId || read?.id || (candidate ? `candidate:${candidateIndex}` : `read:${read?.id || ''}`);
      if (seenReads.has(key)) return;
      seenReads.add(key);
      const loading = read && (read.status === 'waiting' || read.status === 'validating');
      rows.push({
        candidate,
        read,
        key,
        status: loading ? read.status : candidate?.status || read?.status || 'conflict',
        code: candidate?.code || read?.code || '',
        unit: candidate?.unit || read?.unit || null,
        error: candidate?.error || read?.error || '',
      });
    };
    scanReads.forEach((read) => {
      const candidateIndex = candidates.findIndex((candidate) => candidate.scanId === read.id || candidate.code === read.code);
      pushRow(candidateIndex >= 0 ? candidates[candidateIndex] : null, read, candidateIndex);
    });
    candidates.forEach((candidate, index) => pushRow(candidate, null, index));
    return rows;
  }, [candidates, scanReads]);

  const handleHomeNavigation = (event) => {
    if (!homeNavigationBlocked) return;
    event.preventDefault();
    if (storageError) {
      setNotice('No se guardó el borrador. Recupera el almacenamiento antes de salir de esta vista.', { severity: 'warning', persistent: true });
      return;
    }
    setNotice('Hay lecturas o un envío activo. Espera a que termine y reintenta. Si aparece una solicitud pendiente, usa Recuperar.', { severity: 'warning', persistent: true });
  };

  const startNew = () => {
    setComplete(null);
    setPending(null);
    setReviewing(false);
    setReviewSnapshot(null);
    setDraft(emptyDraft);
    setCandidates([]);
    clearScanReads();
    setCode('');
    setError('');
    setNotice('');
    setStorageError('');
    setContextOpen(true);
    persistence.removeDraft();
    requestAnimationFrame(() => codeRef.current?.focus());
  };

  return <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2, md: 3 }, borderRadius: { xs: 1.5, md: 2 } }} aria-label="Salida directa de KG a Armado">
    <Stack spacing={{ xs: 1.5, md: 2 }}>
      <Box sx={{ display: 'flex', alignItems: { xs: 'flex-start', sm: 'center' }, justifyContent: 'space-between', gap: 1.5 }}>
        <Box>
          <Typography variant="h5" fontWeight={800} sx={{ letterSpacing: '-0.02em' }}>Salida directa a Armado</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.35 }}>Escanea cada manga, revisa el lote y confirma la salida.</Typography>
        </Box>
        {stationOrigin && (
          <Stack component="nav" aria-label={`Estación ${stationOriginId?.replace('estacion-', '')}`} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {stationLinks.filter(({ label }) => !(hideReturnWeighing && label === 'Ir a pesar')).map(({ label, href }, index) => (
              <Button key={href} component={homeNavigationBlocked ? 'button' : 'a'} role="link"
                href={homeNavigationBlocked ? undefined : href} variant="outlined" size="small"
                startIcon={index === 0 ? <HomeIcon aria-hidden="true" /> : undefined}
                onClick={handleHomeNavigation} aria-disabled={homeNavigationBlocked || undefined}
                sx={{ minHeight: 40, whiteSpace: 'nowrap' }}>
                {label}
              </Button>
            ))}
          </Stack>
        )}
      </Box>
      {!hasCapabilities && <Alert severity="warning">Para confirmar se necesitan PICKING_PREPARAR y PICKING_DESPACHAR. Puedes revisar la selección mientras se habilitan ambas capacidades.</Alert>}
      {storageError && (
        <Alert severity="error" role="alert" data-testid="storage-error-inline">
          {storageError} La confirmación permanece bloqueada hasta recuperar el almacenamiento local.
        </Alert>
      )}
      {error && <>{feedbackFallback_error && !displayRows.some((row) => row.status === 'conflict' || row.status === 'needs_revalidation') && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}</>}
      {notice && <>{feedbackFallback_notice && <Alert severity={noticeSeverity} onClose={() => setNotice('')}>{notice}</Alert>}</>}
      {complete && <Alert severity="success" action={<Button sx={{ minWidth: 44, minHeight: 44 }} onClick={startNew} disabled={readOnly}>Nueva salida</Button>}>Salida <strong>{complete.operation_id}</strong> confirmada: {complete.cantidad_unidades ?? complete.retiros?.length ?? 0} unidad(es), {complete.total_kg ?? '-'} KG.</Alert>}
      {pending && <Alert severity="warning" action={<Button sx={{ minWidth: 44, minHeight: 44 }} startIcon={<RestoreIcon />} onClick={() => sendPending(pending, true)} disabled={busy}>Recuperar</Button>}>
        Hay una solicitud sin resultado confirmado. Puedes reintentar la misma salida desde aquí.
      </Alert>}
      {revalidating && <Alert severity="info" role="status">Verificando la disponibilidad de las mangas del lote… La salida no se enviará hasta resolver todas las lecturas.</Alert>}
      {reviewing && reviewSnapshot && <Paper ref={reviewSummaryRef} tabIndex={-1} component="section" role="region" aria-label="Resumen de salida" variant="outlined" sx={{ p: { xs: 1.5, md: 2 }, borderColor: 'primary.main', backgroundColor: 'primary.50' }}>
        <Stack spacing={1.25}>
          <Typography variant="h6" fontWeight={800}>Revisa la salida antes de confirmar</Typography>
          <Typography variant="body1" fontWeight={750}>Total: {reviewSnapshot.candidates.reduce((sum, item) => sum + item.kg, 0).toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KG</Typography>
          <Typography variant="body2"><strong>Destinatario:</strong> {draft.holderName || `Tenedor seleccionado #${draft.holderId}`}</Typography>
          <Typography variant="body2"><strong>Motivo:</strong> {draft.reason}</Typography>
          <Stack component="ul" role="list" aria-label="Mangas del resumen" tabIndex={0} spacing={0.5} sx={{ m: 0, pl: 2, maxHeight: 240, overflowY: 'auto', pr: 1 }}>
            {reviewSnapshot.candidates.map((item) => <Typography component="li" key={`${item.id}-${item.version}`} variant="body2">{item.label} · {item.kg.toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KG</Typography>)}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <Button variant="outlined" onClick={() => { setReviewing(false); setReviewSnapshot(null); setNotice(''); requestAnimationFrame(() => codeRef.current?.focus()); }} disabled={busy || confirming}>Volver a editar</Button>
            <Button variant="contained" color="success" onClick={() => void confirm()} disabled={readOnly || confirming || revalidating || !!pending || !!complete || !!storageError || !hasCapabilities}>Confirmar salida a Armado</Button>
          </Stack>
        </Stack>
      </Paper>}
      {!revalidating && hasNeedsRevalidation && candidates.some((candidate) => !candidate.scanId) && <Alert severity="warning" role="status" action={<Button sx={{ minWidth: 44, minHeight: 44 }} onClick={() => void revalidateCandidates()} disabled={busy || !!pending || !!complete}>Reintentar validación</Button>}>
        {needsRevalidationCount} manga(s) necesitan revalidación. Las mangas siguen en la selección; se revisarán al recuperar la conexión. La salida permanece bloqueada y no se envía parcialmente.
      </Alert>}
      {audioStatus === 'suspended' && <Alert severity="warning" role="status" action={<Button sx={{ minWidth: 44, minHeight: 44 }} onClick={() => activateAudio()}>Activar y probar sonido</Button>}>El sonido de lectura está suspendido. Puedes activarlo para recibir feedback.</Alert>}
      {audioStatus === 'unavailable' && <Alert severity="info" role="status">Sonido no disponible; puedes continuar con feedback visual.</Alert>}
      {audioStatus === 'error' && <Alert severity="warning" role="status" action={<Button sx={{ minWidth: 44, minHeight: 44 }} onClick={() => activateAudio()}>Activar y probar sonido</Button>}>{audioError || 'No se pudo reproducir el feedback sonoro.'}</Alert>}

      <Box sx={{ display: reviewing ? 'none' : 'block' }}>
      <Box component="details" open={contextOpen || contextIncomplete} onToggle={(event) => setContextOpen(event.currentTarget.open)} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1.5, mb: { xs: 1.5, md: 2 }, '& > summary': { cursor: 'pointer', listStyle: 'none', p: { xs: 1.25, md: 1.75 }, '&::-webkit-details-marker': { display: 'none' } } }}>
        <summary>
          <Stack direction="row" spacing={{ xs: 1.25, sm: 3 }} alignItems="center" sx={{ pr: 1, minWidth: 0 }}>
            <Box sx={{ minWidth: 0, flex: '0 1 120px' }}><Typography variant="caption" color="text.secondary" noWrap>Destino operativo</Typography><Typography fontWeight={750} noWrap>Armado</Typography></Box>
            <Box sx={{ minWidth: 0, flex: '1 1 170px' }}><Typography variant="caption" color="text.secondary" noWrap>Quién recibe</Typography><Typography fontWeight={750} noWrap>{draft.holderName || 'Selecciona un tenedor'}</Typography></Box>
            <Box sx={{ minWidth: 0, flex: '1 1 160px', display: { xs: 'none', sm: 'block' } }}><Typography variant="caption" color="text.secondary" noWrap>Motivo operativo</Typography><Typography fontWeight={750} noWrap>{draft.reason || 'Pendiente'}</Typography></Box>
            <Typography sx={{ ml: 'auto', flex: '0 0 auto', color: 'primary.main', fontWeight: 700 }}>{contextIncomplete ? 'Completar' : 'Editar'}</Typography>
          </Stack>
        </summary>
        <Box sx={{ borderTop: '1px solid', borderColor: 'divider', p: { xs: 1.25, md: 1.75 } }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
            <FormControl fullWidth>
              <InputLabel id="direct-kg-context-label">Destino operativo</InputLabel>
              <Select labelId="direct-kg-context-label" label="Destino operativo" value={draft.context} disabled={readOnly || busy || reviewing || !!pending || !!complete} onChange={(event) => updateDraft({ context: event.target.value })}>
                <MenuItem value="ARMADO">Armado</MenuItem>
              </Select>
            </FormControl>
            <FormControl fullWidth>
              <InputLabel id="direct-kg-holder-label">Quién recibe en Armado</InputLabel>
              <Select labelId="direct-kg-holder-label" label="Quién recibe en Armado" value={draft.holderId} disabled={readOnly || busy || reviewing || !!pending || !!complete || loadingWorkers} onOpen={loadWorkers} onChange={(event) => {
                const worker = workers.find((item) => String(item.id) === String(event.target.value));
                updateDraft({ holderId: event.target.value, holderName: worker ? asWorkerName(worker) : draft.holderName });
              }}>
                {draft.holderId && !workers.some((worker) => String(worker.id) === String(draft.holderId)) && <MenuItem value={draft.holderId}>{draft.holderName || `Tenedor seleccionado #${draft.holderId}`}</MenuItem>}
                {workers.map((worker) => <MenuItem key={worker.id} value={worker.id}>{asWorkerName(worker)}</MenuItem>)}
              </Select>
            </FormControl>
            <TextField fullWidth label="Motivo operativo" value={draft.reason} disabled={readOnly || busy || reviewing || !!pending || !!complete} onChange={(event) => updateDraft({ reason: event.target.value })} />
          </Stack>
          <details>
            <summary style={{ cursor: 'pointer', marginTop: 14 }}>Agregar documento destino (opcional)</summary>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ mt: 1.5 }}>
              <TextField fullWidth label="Documento destino (tipo)" value={draft.documentType} disabled={readOnly || busy || reviewing || !!pending || !!complete} onChange={(event) => updateDraft({ documentType: event.target.value })} />
              <TextField fullWidth label="Documento destino (ID)" value={draft.documentId} disabled={readOnly || busy || reviewing || !!pending || !!complete} onChange={(event) => updateDraft({ documentId: event.target.value })} />
            </Stack>
          </details>
        </Box>
      </Box>

      <Paper variant="outlined" sx={{ p: { xs: 1.5, md: 2 }, mb: { xs: 1.5, md: 2 }, borderRadius: 1.5 }}>
      <Stack component="form" direction="row" spacing={1} alignItems="flex-start" onSubmit={(event) => { event.preventDefault(); enqueueScan(code); }}>
        <TextField
          inputRef={codeRef}
          fullWidth
          sx={{ minWidth: 0, flex: 1 }}
          autoFocus
          label="Escanear etiqueta de manga"
          helperText="Pulsa Enter para agregar. El stock cambia al confirmar la salida."
          value={code}
          disabled={readOnly || reviewing || confirming || revalidating || !!pending || !!complete}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (audioStatus !== 'ready') void activateAudio({ playTest: false });
              enqueueScan(event.target.value || code);
            }
          }}
        />
        <Button type="submit" variant="outlined" startIcon={<QrCodeScannerIcon />} sx={{ minWidth: { xs: 44, sm: 130 }, minHeight: 44, px: { xs: 1, sm: 1.5 }, '& .MuiButton-startIcon': { mr: { xs: 0.25, sm: 0.75 } } }} disabled={readOnly || reviewing || confirming || revalidating || !!pending || !!complete || !code.trim()}><Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>Agregar manga</Box><Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }} aria-hidden="true">+</Box><Box component="span" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Agregar manga</Box></Button>
      </Stack>
      </Paper>

      <Paper component="section" aria-labelledby="direct-kg-batch-title" variant="outlined" sx={{ overflow: 'hidden', borderRadius: 1.5, pb: { xs: 10, md: 0 } }}>
        <Typography id="direct-kg-batch-title" variant="h6" fontWeight={800} sx={{ px: { xs: 1.5, md: 2.25 }, py: { xs: 1.25, md: 1.75 } }}>Mangas del lote</Typography>
        <Box sx={{ display: { xs: 'none', md: 'grid' }, gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, .9fr) minmax(0, .6fr) minmax(0, .95fr) 48px', gap: 1.5, px: 2.25, py: 1, bgcolor: 'grey.50', borderBlock: '1px solid', borderColor: 'divider', color: 'text.secondary', fontSize: '0.75rem', fontWeight: 700 }}>
          <span>Manga</span><span>Pieza</span><span>Color</span><span style={{ textAlign: 'right' }}>Peso neto</span><span>Estado</span><span />
        </Box>
        <Stack component="ul" role="list" aria-labelledby="direct-kg-batch-title" spacing={0} sx={{ p: 0, m: 0, listStyle: 'none' }}>
          {displayRows.length === 0 && <Box component="li" role="listitem" sx={{ px: { xs: 1.5, md: 2.25 }, py: 2, color: 'text.secondary' }}>Escanea la primera manga para armar el lote.</Box>}
          {displayRows.map((row) => {
            const identity = colorPresentation(row.unit);
            const label = identity.m || unitHumanLabel(row.unit, row.code);
            const actionLabel = label;
            const pieceName = identity.pieceName || 'Pieza no informada';
            const canRetry = row.status !== 'withdrawn' && unitState(row.unit) !== 'RETIRADA_ARMADO'
              && (row.status === 'conflict' || row.status === 'needs_revalidation' || (row.read && row.status === 'waiting' && row.error));
            const retry = canRetry
              ? <Button size="small" sx={{ minWidth: 44, minHeight: 40, px: 0.75 }} disabled={readOnly || busy || confirming || !!pending || !!complete} onClick={() => row.read ? retryScanRead(row.read) : void revalidateCandidates({ targetCode: row.code })} aria-label={`Reintentar ${actionLabel}`}>Reintentar</Button>
              : null;
            const onRemove = row.candidate ? () => removeCandidate(row.candidate) : () => removeReadCandidate(row.read);
            return <Box component="li" role="listitem" key={row.key} sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr) auto 44px', md: 'minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, .9fr) minmax(0, .6fr) minmax(0, .95fr) 48px' }, gap: { xs: 0.4, md: 1.5 }, alignItems: 'center', px: { xs: 1.5, md: 2.25 }, py: { xs: 1.25, md: 1.5 }, borderBottom: '1px solid', borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}>
              <Typography fontWeight={750} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{label}</Typography>
              <Typography variant="body2" sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, overflowWrap: 'anywhere' }}>{row.status === 'waiting' || row.status === 'validating' ? '—' : pieceName}</Typography>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, minWidth: 0 }}>
                {row.status === 'waiting' || row.status === 'validating' ? <Typography variant="body2" color="text.secondary">—</Typography> : <><ColorDot {...identity} /><Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{identity.colorName}</Typography></>}
              </Stack>
              <Typography sx={{ gridColumn: { xs: '2', md: 'auto' }, gridRow: { xs: '1', md: 'auto' }, textAlign: { md: 'right' }, fontVariantNumeric: 'tabular-nums', fontWeight: 700, whiteSpace: 'nowrap' }}>{row.status === 'ready' ? `${Number(unitKg(row.unit)).toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KG` : '—'}</Typography>
              <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, minWidth: 0, mt: { xs: 0.25, md: 0 } }}><RowStatus status={row.status} error={row.error} label={label} retry={retry} /></Box>
              <Button aria-label={`Quitar del lote ${actionLabel}`} size="small" color="error" sx={{ gridColumn: { xs: '3', md: 'auto' }, gridRow: { xs: '1', md: 'auto' }, minWidth: 44, minHeight: 44, px: { xs: 0.5, md: 1 }, justifySelf: 'end' }} onClick={onRemove} disabled={readOnly || busy || !!pending || !!complete}><DeleteOutlineIcon fontSize="small" aria-hidden="true" /><Box component="span" sx={{ display: { xs: 'none', md: 'inline' }, ml: 0.5 }}>Quitar</Box></Button>
            </Box>;
          })}
        </Stack>
        <Box component="footer" sx={{ position: { xs: 'fixed', md: 'static' }, left: { xs: 0, md: 'auto' }, right: { xs: 0, md: 'auto' }, bottom: { xs: (notice || (error && feedbackFallback_error)) ? 88 : 0, md: 0 }, zIndex: 12, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'center', justifyContent: 'space-between', gap: 1, px: { xs: 1.5, md: 2.25 }, py: { xs: 1.25, md: 1.5 }, bgcolor: { xs: 'background.paper', md: 'success.50' }, borderTop: '1px solid', borderColor: 'divider', boxShadow: { xs: 4, md: 'none' } }}>
          <Box sx={{ textAlign: { xs: 'center', sm: 'left' } }}><Typography fontWeight={750}>{candidates.filter((candidate) => candidate.status === 'ready').length} {candidates.filter((candidate) => candidate.status === 'ready').length === 1 ? 'manga lista' : 'mangas listas'} · {selectedKg.toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KG</Typography><Typography variant="caption" color="text.secondary">Solo las mangas listas suman kilos.</Typography></Box>
          {!reviewing && <Button variant="contained" color="success" size="large" startIcon={<SendIcon />} sx={{ minWidth: { xs: '100%', sm: 180 }, minHeight: 44 }} onClick={confirm} disabled={readOnly || busy || revalidating || pendingScanCount > 0 || !!pending || !!complete || !!storageError || !candidates.length || hasConflict || hasWithdrawn || !draft.reason.trim() || !draft.holderId || !hasCapabilities}>
            {confirming ? 'Validando lecturas…' : pendingScanCount > 0 ? 'Validando lecturas…' : `Revisar lote (${candidates.filter((candidate) => candidate.status === 'ready').length})`}
          </Button>}
        </Box>
      </Paper>
      </Box>
    </Stack>
  </Paper>;
}
