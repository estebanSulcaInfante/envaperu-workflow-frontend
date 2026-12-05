import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Alert, AlertTitle, Autocomplete, Box, Button, Card, CardActionArea, Checkbox, Chip, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControl,
  FormControlLabel, FormHelperText, InputLabel, MenuItem, Pagination, Paper, Select, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup,
  Typography, useMediaQuery,
} from '@mui/material';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { getTrabajadores, obtenerMaquinas, obtenerMoldes } from '../services/api';
import {
  agregarMangasTrabajoColorScm,
  anularMangaScm,
  anularPesajeScm,
  aprobarMangaExtraScm,
  aprobarCorreccionPesajeScm,
  cambiarEstadoTrabajoColorScm,
  cambiarEstadoOtScm,
  crearOtFabricacionScm,
  crearTrabajoColorScm,
  generarEtiquetasPrepesaje,
  listarJornadasPlantaScm,
  listarOtScm,
  obtenerOtScm,
  listarContinuidadesMangaPendientesScm,
  listarSolicitudesMangaExtraScm,
  listarOrdenesFabricacionScm,
  obtenerPesajeMangaScm,
  previsualizarCorreccionAsignacionMangaScm,
  corregirAsignacionTrabajoMangaScm,
  obtenerPlanMangas,
  recalcularPlanMangas,
  reabrirMangaScm,
  reasignarMangasTrabajoColorScm,
  reemplazarEtiquetaScm,
  solicitarMangaExtraScm,
  solicitarCorreccionPesajeScm,
} from '../services/scmOtApi';
import {
  listarCentrosTrabajoScm,
  mensajeErrorScm,
} from '../services/scmEngineeringApi';
import PageHeader from './ui/PageHeader';
import ProductionColorLabel from './ui/ProductionColorLabel';
import CloseKgControlAction from './CloseKgControlAction';
import PlantJourneysOverview from './PlantJourneysOverview';
import OtGlobalIndex from './OtGlobalIndex';
import { OtCreationReview, OtAnnulmentAction } from './OtHeaderSafety';
import PostWeighingLabelVisualization from './ui/PostWeighingLabelVisualization';
import { selectCurrentPostLabel } from './ui/postWeighingReprintModel';
import WorkKgAllocation from './WorkKgAllocation';
import { buildKgAssignment } from '../utils/workKgAssignment';
import { useScmActor } from '../context/ScmActorContext';
import { useFeedback } from '../context/FeedbackContext';
import { todayInLima } from '../utils/limaDate';
import {
  buildScmPrelabelPreviewUrl,
  loadLastPendingPrintJob,
  storeLastPendingPrintJob,
} from '../utils/scmPrintPreview';

const today = todayInLima;
// The central API exposes machine/catalog state but no turn-level scheduling
// decision. Never infer “No trabajará” from a catalog until that contract exists.
const noTurnAvailability = () => false;
const journeyContextFromSearch = (searchParams) => {
  const requestedDate = searchParams.get('fecha') || '';
  const requestedShift = String(searchParams.get('turno') || '').toUpperCase();
  const requestedMode = String(searchParams.get('modo') || '').toLowerCase();
  return {
    fecha_operativa: /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : today(),
    turno: ['DIA', 'NOCHE', 'EXTRA'].includes(requestedShift) ? requestedShift : 'DIA',
    perspective: requestedMode === 'armado' ? 'ENSAMBLE' : 'FABRICACION',
    maquina_id: searchParams.get('maquina_id') || '',
    ot: searchParams.get('ot') || '',
    trabajo: searchParams.get('trabajo') || '',
    manga: searchParams.get('manga') || '',
  };
};
const stateLabel = (value) => String(value || '').replaceAll('_', ' ');
const DAILY_BOARD_FILTERS = new Set(['TODOS', 'CON_OT', 'EN_EJECUCION', 'SIN_OT', 'NO_TRABAJARA']);
const normalizeDailyBoardFilter = (value) => (
  DAILY_BOARD_FILTERS.has(value) ? value : 'TODOS'
);
const GLOBAL_QUERY_KEYS = ['gq', 'gestado', 'gtipo', 'gturno', 'gfrom', 'gto', 'gmaquina'];
const copyGlobalQuery = (source, target) => {
  GLOBAL_QUERY_KEYS.forEach((key) => {
    const value = source.get(key);
    if (value) target.set(key, value);
    else target.delete(key);
  });
};
const safePlantReturn = (value) => {
  if (!value) return '';
  try {
    const parsed = new URL(value, window.location.origin);
    if (parsed.origin !== window.location.origin
      || parsed.pathname !== '/produccion/ots-planta') return '';
    parsed.searchParams.delete('return_to');
    parsed.searchParams.delete('retorno');
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return '';
  }
};
const compactQuantity = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? new Intl.NumberFormat('es-PE').format(parsed) : '0';
};
const printJobId = (job) => String(job?.print_job_id || '').trim();
const mergePrintJobs = (current, incoming) => {
  const seen = new Set(current.map((job) => printJobId(job)).filter(Boolean));
  return [...current, ...incoming.filter((job) => {
    const id = printJobId(job);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  })];
};

const PRODUCTION_CLOSED_MANGA_STATES = new Set([
  'PESADA', 'ETIQUETADA_FINAL', 'PENDIENTE_RECEPCION_ALMACEN', 'RECIBIDA',
]);
const PRODUCTION_OPEN_MANGA_STATES = new Set([
  'ABIERTA', 'INCOMPLETA', 'PESAJE_PARCIAL',
  'CONTINUIDAD_PENDIENTE', 'EN_LLENADO',
]);
const PRELABELED_MANGA_STATES = new Set(['PREETIQUETADA']);
const PRINTED_LABEL_STATES = new Set(['IMPRESA']);
const GENERATED_LABEL_STATES = new Set(['GENERADA', 'PENDIENTE_IMPRESION']);
const DISCARDED_MANGA_STATES = new Set(['ANULADA', 'BORRADA']);
const UNKNOWN_PRODUCTION_COLOR = 'Color no informado en la OF';

const postLabelForWeighing = selectCurrentPostLabel;

const packagingBlockerFromError = (requestError) => {
  const apiError = requestError?.response?.data?.error;
  const details = apiError?.details;
  if (apiError?.code !== 'PACKAGING_RULE_MISSING' || !details?.articulo?.codigo) {
    return null;
  }
  return {
    article: details.articulo,
    profiles: details.perfiles || {},
    rules: details.reglas || {},
    action: details.accion || {},
  };
};

function PackagingConfigurationBlocker({ blocker, onClose }) {
  const assignedProfiles = Number(blocker.profiles.asignados || 0);
  const activeProfiles = Number(blocker.profiles.activos || 0);
  const defaultProfiles = Number(blocker.profiles.predeterminados_activos || 0);
  const approvedRules = Number(
    blocker.rules.manga_aprobadas_para_perfiles_activos || 0,
  );
  const articleCode = blocker.article.codigo;
  const actionPath = blocker.action.ruta
    || `/datos-maestros/ingenieria-scm?tab=empaque&articulo=${blocker.article.id}`;
  const actionLabel = blocker.action.etiqueta || `Revisar empaque de ${articleCode}`;
  return (
    <Alert severity="warning" onClose={onClose}>
      <AlertTitle component="h2">
        Falta validar el empaque de {articleCode}
      </AlertTitle>
      <Typography variant="body2">
        {blocker.article.nombre} · {assignedProfiles} perfiles asignados ·{' '}
        {activeProfiles} activos · {defaultProfiles} predeterminados.
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.5 }}>
        {approvedRules} reglas MANGA aprobadas para sus perfiles activos.
      </Typography>
      <Typography variant="body2" sx={{ mt: 1 }}>
        El perfil describe la geometría, no la identidad comercial: puede compartirse con un
        producto terminado si ambos conservan la misma estructura física. Antes de asociarlo,
        un supervisor debe validar físicamente el acomodo, la cantidad máxima, la tara y los
        límites de peso; no copies una asociación solo por similitud del nombre.
      </Typography>
      <Button
        component={RouterLink}
        to={actionPath}
        size="small"
        variant="outlined"
        sx={{ mt: 1.25 }}
      >
        {actionLabel}
      </Button>
    </Alert>
  );
}

const productionColorName = (run, planLines = []) => {
  if (!run) return 'Color pendiente de configurar';
  const directColor = typeof run.color === 'string' ? run.color : run.color?.nombre;
  const matchingLine = planLines.find(
    (line) => String(line.corrida_fabricacion_id) === String(run.id),
  );
  return run.color_nombre
    || run.color_identidad?.nombre
    || directColor
    || run.pieza_color?.color_nombre
    || run.pieza_color?.color?.nombre
    || matchingLine?.color_nombre
    || matchingLine?.color?.nombre
    || matchingLine?.articulo?.color_nombre
    || UNKNOWN_PRODUCTION_COLOR;
};

const productionRunArticleNames = (run, planLines = []) => {
  const outputNames = (run?.salidas || [])
    .map((output) => output.articulo_nombre || output.articulo?.nombre)
    .filter(Boolean);
  const planNames = planLines
    .filter((line) => String(line.corrida_fabricacion_id) === String(run?.id))
    .map((line) => line.articulo_nombre || line.articulo?.nombre)
    .filter(Boolean);
  return [...new Set([...outputNames, ...planNames])];
};

// The swatch belongs to this exact released color, never a name-based guess.
const productionColorHex = (run) => run?.color_identidad?.hex ?? run?.color_hex ?? null;

const productionRunOptionLabel = (run, order, planLines, index) => {
  const articleNames = productionRunArticleNames(run, planLines);
  return [
    productionColorName(run, planLines),
    articleNames.join(', ') || 'Artículo no informado en la OF',
    order?.codigo || 'OF',
    `secuencia ${run.secuencia || index + 1}`,
  ].join(' · ');
};

const fabricationOrderMoldLabel = (order) => {
  const mold = order?.molde;
  return mold?.nombre
    || mold?.codigo
    || order?.molde_nombre
    || order?.molde_id
    || '';
};

const fabricationOrderLabel = (order) => {
  const code = order?.codigo || '';
  const mold = fabricationOrderMoldLabel(order);
  return mold ? `${mold} · ${code}` : code;
};

const machineNameFromOt = (ot) => {
  const machine = ot?.maquina;
  return ot?.maquina_nombre
    || (typeof machine === 'object' ? machine?.nombre : machine)
    || ot?.maquina_codigo
    || (ot?.maquina_id ? `Máquina ${ot.maquina_id}` : 'Máquina no informada');
};

const machineCodeFromOt = (ot) => {
  const machine = ot?.maquina;
  return ot?.maquina_codigo
    || (typeof machine === 'object' ? machine?.codigo : '')
    || '';
};

const colorWorkBlockReason = ({
  busy,
  continuityBusy,
  draftPlan,
  fabricationOrderInputDirty,
  hasRunLines,
  hasWorkAllocation,
  hasPendingKg,
  initialWorkWorker,
  planBusy,
  planConsulted,
  planLoadError,
  planReady,
  selectedOrder,
  selectedRun,
  selectedRunHasColor,
  validWorkQuantities,
}) => {
  if (busy) return 'Guardando el trabajo…';
  if (fabricationOrderInputDirty) {
    return 'Selecciona una OF de los resultados para confirmar la búsqueda';
  }
  if (!selectedOrder) return 'Selecciona una OF liberada para continuar.';
  if (planBusy) return 'Preparando la propuesta de mangas…';
  if (planLoadError) return 'Reintenta la consulta de mangas antes de agregar.';
  if (!planConsulted || !planReady || !draftPlan) {
    return 'Calcula la propuesta de mangas antes de agregar.';
  }
  if (!selectedRun) return 'Selecciona un color a fabricar.';
  if (!selectedRunHasColor) return 'La OF no tiene un color liberado para fabricar.';
  if (!hasRunLines) return 'La propuesta no tiene salidas para este color.';
  if (!initialWorkWorker) return 'Selecciona un maquinista inicial.';
  if (continuityBusy) return 'Buscando mangas abiertas compatibles…';
  if (!validWorkQuantities) return 'Corrige las cantidades teóricas de las salidas.';
  if (!hasWorkAllocation) {
    if (!hasPendingKg && !continuityBusy) {
      return 'Esta OF y color no tienen saldo planificable; revisa otra salida o continuidad.';
    }
    return 'Asigna una cantidad mayor que cero o selecciona una manga abierta compatible.';
  }
  return '';
};

const currentWorkerName = (work, ot, workers) => {
  const activeAssignment = work?.asignacion_activa
    || work?.asignacion_vigente
    || [...(work?.asignaciones_personal || [])].reverse().find(
      (item) => ['ACTIVA', 'PREVISTA'].includes(item.estado),
    );
  if (activeAssignment?.trabajador) return activeAssignment.trabajador;
  if (activeAssignment?.trabajador_nombre) return activeAssignment.trabajador_nombre;
  const plannedWorker = ot?.maquinista_predeterminado ?? ot?.maquinista_previsto;
  if (plannedWorker?.nombre_completo) {
    return plannedWorker.nombre_completo;
  }
  if (typeof plannedWorker === 'string') {
    return plannedWorker;
  }
  const plannedWorkerId = ot?.maquinista_predeterminado_id ?? ot?.maquinista_previsto_id;
  const defaultWorker = workers.find(
    (item) => String(item.id) === String(plannedWorkerId),
  );
  return defaultWorker?.nombre_completo || 'Responsable por asignar';
};

const machineIdFromOt = (ot) => ot?.maquina_id ?? ot?.maquina?.id;
const isOperationalMachine = (machine) => machine?.activo !== false
  && !['INACTIVA', 'FUERA_SERVICIO', 'BAJA'].includes(
    String(machine?.estado || '').toUpperCase(),
  );

const machineBoardModel = (machine, allOts, workers, orders, selectedOtId) => {
  const machineOts = allOts
    .filter((ot) => String(machineIdFromOt(ot)) === String(machine.id))
    .sort((left, right) => {
      const priority = { EN_EJECUCION: 0, PLANIFICADA: 1, PAUSADA: 2, CERRADA: 3 };
      return (priority[left.estado] ?? 9) - (priority[right.estado] ?? 9);
    });
  const machineRunning = machineOts.some(
    (item) => (item.trabajos_color || []).some(
      (work) => work.estado === 'EN_EJECUCION',
    ),
  );
  const ot = machineOts.find((item) => item.public_id === selectedOtId)
    || machineOts[0]
    || null;
  const works = ot?.trabajos_color || [];
  const activeWork = works.find((work) => work.estado === 'EN_EJECUCION')
    || works.find((work) => work.estado === 'PAUSADO')
    || works.find((work) => work.estado === 'PLANIFICADO')
    || [...works]
      .sort((left, right) => Number(right.secuencia || 0) - Number(left.secuencia || 0))
      .find((work) => work.estado !== 'ANULADO')
    || null;
  const nextWork = works
    .filter((work) => work.id !== activeWork?.id)
    .filter((work) => ['PLANIFICADO', 'PAUSADO'].includes(work.estado))
    .sort((left, right) => Number(left.secuencia || 0) - Number(right.secuencia || 0))[0]
    || null;
  const mangaSummary = activeWork?.mangas_resumen || ot?.mangas_resumen;
  const mangas = activeWork ? (activeWork.mangas || []) : (ot?.mangas || []);
  const mangaCounts = mangaSummary
    ? {
      closed: Number(mangaSummary.cerradas || 0),
      open: Number(mangaSummary.abiertas || 0),
      labelsGenerated: Number(mangaSummary.etiqueta_generada || 0),
      labelsPrinted: Number(mangaSummary.etiqueta_impresa || 0),
      prelabeledUnknown: Number(mangaSummary.preetiqueta_sin_estado || 0),
      pending: Number(mangaSummary.pendientes || 0),
    }
    : mangas.reduce((counts, manga) => {
    if (DISCARDED_MANGA_STATES.has(manga.estado)) return counts;
    if (PRODUCTION_CLOSED_MANGA_STATES.has(manga.estado)) counts.closed += 1;
    else if (PRODUCTION_OPEN_MANGA_STATES.has(manga.estado)) counts.open += 1;
    else if (PRELABELED_MANGA_STATES.has(manga.estado)) {
      const labelState = String(manga.etiqueta_vigente?.estado || '').toUpperCase();
      if (PRINTED_LABEL_STATES.has(labelState)) counts.labelsPrinted += 1;
      else if (GENERATED_LABEL_STATES.has(labelState)) counts.labelsGenerated += 1;
      else counts.prelabeledUnknown += 1;
    }
    else counts.pending += 1;
    return counts;
      }, {
        closed: 0,
        open: 0,
        labelsGenerated: 0,
        labelsPrinted: 0,
        prelabeledUnknown: 0,
        pending: 0,
      });
  const order = orders.find(
    (item) => String(item.id) === String(activeWork?.orden_fabricacion_id),
  );
  const run = order?.corridas?.find(
    (item) => String(item.id) === String(activeWork?.corrida_fabricacion_id),
  );
  const orderOutputNames = (run?.salidas || [])
    .map((output) => output.articulo_nombre || output.articulo?.nombre)
    .filter(Boolean);
  const workOutputNames = (activeWork?.articulos_salida || [])
    .map((article) => [article.codigo, article.nombre].filter(Boolean).join(' · '))
    .filter(Boolean);
  const articleName = workOutputNames.join(', ')
    || activeWork?.articulo_nombre
    || activeWork?.mangas?.[0]?.articulo_nombre
    || activeWork?.salidas?.[0]?.articulo_nombre
    || activeWork?.salidas?.[0]?.articulo?.nombre
    || orderOutputNames.join(', ')
    || 'Artículo no informado';

  return {
    machine,
    ot,
    activeWork,
    nextWork,
    articleName,
    workerName: currentWorkerName(activeWork, ot, workers),
    mangaCounts,
    // Annulled headers remain selectable history, not coincident journeys.
    concurrentOtCount: machineOts.filter((item) => item.estado !== 'ANULADA').length,
    otIds: machineOts.map((item) => item.public_id),
    machineRunning,
  };
};

function DailyMachineBoard({
  machines, ots, workers, orders, selectedOtId, canCreateOt, onOpen, machineFilter = '',
  stateFilter = 'TODOS', onResetFilters, hideSummary = false, isOff, setOff, canEdit = false,
}) {
  const cards = machines.map(
    (machine) => machineBoardModel(machine, ots, workers, orders, selectedOtId),
  );
  const machinesWithOt = cards.filter((card) => card.ot).length;
  const machinesRunning = cards.filter(
    (card) => card.machineRunning,
  ).length;
  const visibleCards = cards.filter((card) => {
    const machineMatches = !machineFilter || String(card.machine.id) === String(machineFilter);
    const stateMatches = stateFilter === 'TODOS'
      || (stateFilter === 'CON_OT' && Boolean(card.ot))
      || (stateFilter === 'EN_EJECUCION' && card.machineRunning)
      || (stateFilter === 'SIN_OT' && !card.ot && !isOff(card.machine.id))
      || (stateFilter === 'NO_TRABAJARA' && !card.ot && isOff(card.machine.id));
    return machineMatches && stateMatches;
  });
  return (
    <Stack spacing={1.5}>
      {!hideSummary && <Box
        data-testid="plant-day-summary"
        role="status"
        aria-live="polite"
        aria-label="Resumen de planta para el turno"
        component="dl"
        sx={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 0,
          m: 0,
          borderTop: 1,
          borderBottom: 1,
          borderColor: 'divider',
          '& > div + div': { borderLeft: 1, borderColor: 'divider' },
          '@media (max-width: 599px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
        }}
      >
        <Box component="div" sx={{ px: 1, py: 0.75, minWidth: 0 }}>
          <Typography component="dt" variant="body2" fontWeight={800} sx={{ fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
            Máquinas <Box component="span" sx={{ fontSize: { xs: '1.2rem', md: '1.4rem' }, fontWeight: 900 }}>{cards.length}</Box>
          </Typography>
          <Typography component="dd" variant="caption" color="text.secondary" sx={{ m: 0 }}>
            disponibles
          </Typography>
        </Box>
        <Box component="div" sx={{ px: 1, py: 0.75, minWidth: 0 }}>
          <Typography component="dt" variant="body2" fontWeight={800} sx={{ fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
            Con OT <Box component="span" sx={{ fontSize: { xs: '1.2rem', md: '1.4rem' }, fontWeight: 900 }}>{machinesWithOt}</Box>
          </Typography>
          <Typography component="dd" variant="caption" color="text.secondary" sx={{ m: 0 }}>
            jornada consultable
          </Typography>
        </Box>
        <Box component="div" sx={{ px: 1, py: 0.75, minWidth: 0 }}>
          <Typography component="dt" variant="body2" fontWeight={800} color={machinesRunning ? 'success.dark' : 'text.primary'} sx={{ fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
            En ejecución <Box component="span" sx={{ fontSize: { xs: '1.2rem', md: '1.4rem' }, fontWeight: 900 }}>{machinesRunning}</Box>
          </Typography>
          <Typography component="dd" variant="caption" color="text.secondary" sx={{ m: 0 }}>
            trabajos activos
          </Typography>
        </Box>
        <Box component="div" sx={{ px: 1, py: 0.75, minWidth: 0 }}>
          <Typography component="dt" variant="body2" fontWeight={800} color={cards.length - machinesWithOt ? 'warning.dark' : 'text.primary'} sx={{ fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
            Sin OT <Box component="span" sx={{ fontSize: { xs: '1.2rem', md: '1.4rem' }, fontWeight: 900 }}>{cards.length - machinesWithOt}</Box>
          </Typography>
          <Typography component="dd" variant="caption" color="text.secondary" sx={{ m: 0 }}>
            por preparar
          </Typography>
        </Box>
      </Box>}
      <Box
        data-testid="daily-machine-board"
        sx={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
          gap: 1,
          justifyContent: 'start',
          '& > *': { minWidth: 0 },
          ...(visibleCards.length <= 2 ? { '& > *': { minWidth: 0, maxWidth: 320 } } : {}),
        }}
      >
      {visibleCards.map((card) => {
        const selected = card.otIds.includes(selectedOtId);
        const machineOff = !card.ot && isOff(card.machine.id);
        const running = card.activeWork?.estado === 'EN_EJECUCION';
        const actionable = Boolean(card.ot || (canCreateOt && !machineOff));
        const CardSurface = actionable ? CardActionArea : Box;
        const operationalState = machineOff
          ? { label: 'No trabajará', color: 'default' }
          : !card.ot
          ? { label: 'Sin OT', color: 'default' }
          : (running
            ? { label: 'Produciendo', color: 'success' }
            : (card.activeWork?.estado === 'PAUSADO'
              ? { label: 'Pausada', color: 'warning' }
              : (card.activeWork?.estado === 'PLANIFICADO'
                ? { label: 'Lista', color: 'info' }
                : { label: 'Sin trabajo activo', color: 'default' })));
        return (
          <Card
            key={card.machine.id}
            data-testid="machine-day-card"
            variant="outlined"
            sx={{
              minHeight: 190,
              borderColor: selected ? 'primary.main' : (running ? 'success.main' : 'divider'),
              borderWidth: selected ? 2 : 1,
              bgcolor: machineOff
                ? 'action.disabledBackground'
                : card.machine.boardUnavailable
                ? 'rgba(237, 108, 2, 0.06)'
                : (card.ot ? 'background.paper' : 'grey.50'),
            }}
          >
            <CardSurface
              role={actionable ? undefined : 'group'}
              aria-label={card.ot
                ? `Abrir jornada de ${card.machine.codigo}: ver detalle y gestionar`
                : `${card.machine.codigo} sin OT`}
              aria-current={selected ? 'true' : undefined}
              onClick={actionable ? () => onOpen(card) : undefined}
              sx={{ p: 2, alignItems: 'stretch' }}
            >
              <Stack spacing={0.75} sx={{ height: '100%' }}>
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1} useFlexGap flexWrap="wrap">
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography component="h3" variant="subtitle1" fontWeight={900}>
                      {card.machine.nombre || card.machine.codigo}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap>
                      {`ID: ${card.machine.codigo}`}
                    </Typography>
                  </Box>
                  <Chip
                    size="small"
                    color={operationalState.color}
                    label={operationalState.label}
                    sx={{ maxWidth: '100%', flexShrink: 0 }}
                  />
                </Stack>

                {card.machine.boardUnavailable && (
                  <Alert severity="warning" icon={false} sx={{ py: 0.25 }}>
                    Máquina inactiva o no disponible
                  </Alert>
                )}

                {!card.ot ? (
                  <Box sx={{ flex: 1, display: 'grid', alignContent: 'center' }}>
                    <Typography variant="body2" fontWeight={800}>{machineOff ? 'Máquina inhabilitada para este turno' : canCreateOt ? 'Sin jornada para este turno' : 'No hay jornada registrada para este turno.'}</Typography>
                    {canCreateOt && !machineOff && (
                      <Typography variant="caption" color="primary.main" fontWeight={900}>Preparar OT →</Typography>
                    )}
                    {!canCreateOt && (
                      <Typography variant="caption" color="text.secondary" sx={{ mt: 0.25 }}>
                        Sin acciones disponibles para tu perfil.
                      </Typography>
                    )}
                  </Box>
                ) : (
                  <>
                    <Box>
                      <Typography variant="body2" fontWeight={900}>{card.ot.codigo_ot}</Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Maquinista: {card.workerName}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Estado OT: {stateLabel(card.ot.estado)}
                      </Typography>
                    </Box>
                    {card.activeWork ? (
                      <Box sx={{ flex: 1 }}>
                        <Typography variant="caption" color="text.secondary">
                          {running
                            ? 'Trabajo activo'
                            : (card.activeWork.estado === 'PAUSADO'
                              ? 'Trabajo pausado'
                              : (card.activeWork.estado === 'PLANIFICADO'
                                ? 'Próximo trabajo'
                                : 'Último trabajo'))}
                        </Typography>
                        <Typography variant="body2" fontWeight={900}>{card.activeWork.color || 'Color por confirmar'}</Typography>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {card.articleName} · {card.activeWork.orden_fabricacion_codigo || 'OF por confirmar'}
                        </Typography>
                      </Box>
                    ) : (
                      <Alert severity="warning" icon={false} sx={{ py: 0.5 }}>
                        OT sin trabajo de color
                      </Alert>
                    )}
                    <Stack direction="row" spacing={0.35} useFlexGap flexWrap="wrap">
                      <Chip size="small" label={`Cerradas ${card.mangaCounts.closed}`} />
                      {card.mangaCounts.open > 0 && (
                        <Chip
                          size="small"
                          color="warning"
                          label={`Abiertas ${card.mangaCounts.open}`}
                        />
                      )}
                      {card.mangaCounts.labelsGenerated > 0 && (
                        <Chip
                          size="small"
                          color="info"
                          label={`Etiqueta generada ${card.mangaCounts.labelsGenerated}`}
                        />
                      )}
                      {card.mangaCounts.labelsPrinted > 0 && (
                        <Chip
                          size="small"
                          color="success"
                          label={`Etiqueta impresa ${card.mangaCounts.labelsPrinted}`}
                        />
                      )}
                      {card.mangaCounts.prelabeledUnknown > 0 && (
                        <Chip
                          size="small"
                          variant="outlined"
                          label={`Preetiqueta sin estado ${card.mangaCounts.prelabeledUnknown}`}
                        />
                      )}
                      <Chip size="small" label={`Pendientes ${card.mangaCounts.pending}`} />
                    </Stack>
                    {card.nextWork && (
                      <Typography variant="caption" color="text.secondary">
                        Siguiente: {card.nextWork.color || 'Color por confirmar'} · {card.nextWork.orden_fabricacion_codigo || 'OF por confirmar'}
                      </Typography>
                    )}
                    {card.concurrentOtCount > 1 && (
                      <Typography variant="caption" color="warning.main">
                        Atención: {card.concurrentOtCount} OT coinciden en esta máquina.
                      </Typography>
                    )}
                    <Box
                      sx={{
                        mt: 'auto',
                        pt: 1.25,
                        borderTop: 1,
                        borderColor: 'divider',
                      }}
                    >
                      <Stack direction="row" alignItems="center" justifyContent="space-between">
                        <Typography variant="caption" color="text.secondary">
                          Trabajos, mangas y responsables
                        </Typography>
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                            <Typography variant="caption" color="primary.main" fontWeight={900}>
                            Ver detalle y gestionar
                          </Typography>
                          <ArrowForwardIcon color="primary" fontSize="small" />
                        </Stack>
                      </Stack>
                    </Box>
                  </>
                )}
              </Stack>
            </CardSurface>
            {!card.ot && canCreateOt && canEdit && (
              <Button size="small" sx={{ mx: 2, mb: 1 }} onClick={() => setOff(card.machine.id, !machineOff)}>
                {machineOff ? 'Reactivar máquina' : 'No trabajará hoy'}
              </Button>
            )}
          </Card>
        );
      })}
      {!visibleCards.length && (
        <Alert
          severity="info"
          action={<Button size="small" onClick={onResetFilters}>Restablecer filtros</Button>}
          sx={{ gridColumn: '1 / -1' }}
        >
          No hay máquinas para este filtro. Restablece los filtros para volver a ver el tablero.
        </Alert>
      )}
      </Box>
      <Typography variant="caption" color="text.secondary" data-testid="daily-board-visible-count">
        Mostrando {visibleCards.length} de {cards.length} máquinas
      </Typography>
    </Stack>
  );
}

const legacyWork = (ot) => ({
  id: `legacy-${ot.public_id}`,
  codigo: `${ot.codigo_ot} · compatibilidad`,
  secuencia: 1,
  estado: ot.estado === 'CERRADA' ? 'COMPLETADO' : ot.estado,
  version: ot.version,
  orden_fabricacion_id: ot.orden_operacion_id,
  orden_fabricacion_codigo: ot.orden_fabricacion?.codigo || 'OF legacy',
  corrida_fabricacion_id: ot.corrida_fabricacion_id,
  corrida_codigo: null,
  color: ot.mangas?.[0]?.color || 'Contexto anterior',
  cantidad_objetivo_un: ot.mangas?.reduce(
    (total, item) => total + Number(item.cantidad_asignada_un || 0), 0,
  ) || 0,
  cantidad_confirmada_un: 0,
  asignaciones_personal: [],
  asignacion_activa: null,
  mangas: ot.mangas || [],
  legacy: true,
});

const normalizeOt = (ot) => ({
  ...ot,
  trabajos_color: Array.isArray(ot.trabajos_color)
    ? ot.trabajos_color
    : (Array.isArray(ot.trabajos_color_resumen) ? ot.trabajos_color_resumen : null)
      || (ot.corrida_fabricacion_id ? [legacyWork(ot)] : []),
});

const workWeighingRows = (work) => [
  ...(work?.mangas || []),
  ...(work?.mangas_regularizadas || []),
];

const canGeneratePrelabel = (manga) => (
  !manga.regularizado && manga.estado === 'PLANIFICADA' && !manga.etiqueta_vigente
);

function ColorWorkQueue({ works, selectedWorkId, onSelect, compact = false }) {
  if (!works.length) {
    return (
      <Alert severity="info">
        Esta OT todavía no tiene trabajos. Agrega el primer color desde la OF liberada.
      </Alert>
    );
  }
  return (
    <Stack direction="row" spacing={0.75} data-testid="color-work-queue"
      sx={{
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        overflowX: 'auto',
        pb: 0.5,
        scrollSnapType: 'x proximity',
        '& > *': {
          flex: compact ? '1 1 100%' : '0 0 min(260px, 82vw)',
          minWidth: 0,
          maxWidth: '100%',
        },
      }}>
      {works.map((work) => {
        const selected = work.id === selectedWorkId;
        const running = work.estado === 'EN_EJECUCION';
        return (
          <Card
            key={work.id}
            variant="outlined"
            sx={{
              borderColor: selected ? 'primary.main' : (running ? 'success.main' : 'divider'),
              borderWidth: selected ? 2 : 1,
              scrollSnapAlign: 'start',
            }}
          >
            <CardActionArea
              aria-label={`Ver mangas de ${work.color || work.codigo}`}
              aria-pressed={selected}
              onClick={() => onSelect(work.id)}
              sx={{ p: 1.25, height: '100%' }}
            >
              <Stack
                direction={compact ? 'row' : 'column'}
                spacing={compact ? 1 : 1}
                alignItems={compact ? 'center' : 'stretch'}
                useFlexGap
                sx={{ minWidth: 0 }}
              >
                {compact ? (
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography fontWeight={850} sx={{ overflowWrap: 'anywhere' }}>
                      {work.color || 'Sin color informado'}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                      {work.orden_fabricacion_codigo || 'Sin OF'}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                      {work.codigo || `Trabajo ${work.secuencia}`}{selected ? '\u200b' : ''}
                    </Typography>
                  </Box>
                ) : (
                  <>
                    <Box sx={{ minWidth: 38 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                        {work.codigo || `Trabajo ${work.secuencia}`}{selected ? '\u200b' : ''}
                      </Typography>
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography fontWeight={850} sx={{ overflowWrap: 'anywhere' }}>
                        {work.color || 'Sin color informado'}
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                        {work.orden_fabricacion_codigo || 'Sin OF'}
                      </Typography>
                    </Box>
                  </>
                )}
                <Box sx={{ flexShrink: 0 }}>
                  <Chip
                    size="small"
                    label={stateLabel(work.estado)}
                    color={running ? 'success' : (work.estado === 'PAUSADO' ? 'warning' : 'default')}
                  />
                  {!compact && <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
                    {workWeighingRows(work).some((manga) => manga.regularizado || manga.unidad_inventario === 'KG')
                      ? `Plan: ${compactQuantity(work.cantidad_objetivo_un)} un de referencia`
                      : `${compactQuantity(work.cantidad_confirmada_un)} / ${compactQuantity(work.cantidad_objetivo_un)} un`}
                  </Typography>}
                </Box>
              </Stack>
            </CardActionArea>
          </Card>
        );
      })}
    </Stack>
  );
}

function RegularizedWeighingAction({ manga, weighingBusy, onWeighing }) {
  return (
    <Button
      size="small"
      aria-label={`Ver pesaje de ${manga.codigo}`}
      disabled={weighingBusy}
      onClick={(event) => onWeighing(manga, event.currentTarget)}
    >
      Ver pesaje
    </Button>
  );
}

function MangaTable({
  work,
  canPrelabel,
  canAnnulManga,
  canReplaceLabel,
  canViewWeighing,
  canReattributeManga,
  canCloseControl,
  onControlClosed,
  selectedLabels,
  onToggleLabel,
  onAnnul,
  onReplace,
  onWeighing,
  weighingBusy,
}) {
  const mangas = workWeighingRows(work);
  const compact = useMediaQuery('(max-width:899px)');
  if (!mangas.length) return <Alert severity="info">Este trabajo todavía no tiene mangas.</Alert>;
  return (
    <>
    {compact && <Box
      data-testid="manga-mobile-list"
      sx={{ display: 'block' }}
    >
      <Stack spacing={1}>
        {mangas.map((manga) => {
          if (manga.regularizado) {
            return (
              <Card key={manga.public_id} variant="outlined" data-testid="manga-mobile-card">
                <Stack spacing={0.75} sx={{ p: 1.25 }}>
                  <Typography fontWeight={850}>{manga.codigo}</Typography>
                  <Typography variant="body2">{manga.articulo_nombre}</Typography>
                  <Typography variant="body2">{manga.kg_medido} kg netos · Entregada a Armado</Typography>
                  {canViewWeighing && (
                    <Box><RegularizedWeighingAction {...{ manga, weighingBusy, onWeighing }} /></Box>
                  )}
                </Stack>
              </Card>
            );
          }
          const labelChecked = selectedLabels.includes(manga.public_id);
          const labelEligible = canGeneratePrelabel(manga);
          const weighable = [
            'PESADA', 'ETIQUETADA_FINAL', 'PENDIENTE_RECEPCION_ALMACEN', 'ANULADA',
          ].includes(manga.estado) || (canReattributeManga && manga.continuidad?.ultimo_control);
          return (
            <Card key={manga.public_id} variant="outlined" data-testid="manga-mobile-card">
              <Stack spacing={1} sx={{ p: 1.25 }}>
                <Stack direction="row" justifyContent="space-between" spacing={1} alignItems="flex-start">
                  <Box sx={{ minWidth: 0 }}>
                    <Typography fontWeight={850}>{manga.codigo}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {manga.articulo_nombre || 'Salida no informada'} · {manga.color || 'Color no informado'}
                    </Typography>
                  </Box>
                  <Chip size="small" label={stateLabel(manga.estado)} />
                </Stack>
                <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                  <Typography variant="body2"><strong>Responsable:</strong> {manga.maquinista_actual || manga.maquinista || 'Por asignar'}</Typography>
                  <Typography variant="body2"><strong>Cantidad:</strong> {manga.unidad_inventario === 'KG' ? `${manga.kg_medido ?? '—'} kg` : compactQuantity(manga.cantidad_asignada_un)}</Typography>
                </Stack>
                {manga.heredada_de_ot_anterior && (
                  <Typography variant="caption" color="warning.dark">Heredada de OT anterior · QR conservado</Typography>
                )}
                <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
                  <FormControlLabel
                    control={<Checkbox
                      size="small"
                      inputProps={{ 'aria-label': `Imprimir manga ${manga.codigo}` }}
                      checked={labelChecked}
                      disabled={!canPrelabel || !labelEligible}
                      onChange={() => onToggleLabel(manga.public_id)}
                    />}
                    label="Imprimir"
                  />
                </Stack>
                <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap">
                  {canAnnulManga && <Button size="small" color="error" disabled={!['PLANIFICADA', 'PREETIQUETADA'].includes(manga.estado)} onClick={() => onAnnul(manga)}>Anular manga</Button>}
                  {canReplaceLabel && <Button size="small" disabled={
                    !manga.etiqueta_vigente || manga.estado === 'ANULADA'
                    || (
                      manga.etiqueta_vigente?.tipo === 'PREPESAJE'
                      && !['PLANIFICADA', 'PREETIQUETADA'].includes(manga.estado)
                    )
                  } onClick={() => onReplace(manga)}>Reemplazar etiqueta</Button>}
                  {canCloseControl && manga.unidad_inventario === 'KG' && manga.estado === 'EN_LLENADO' && manga.continuidad?.ultimo_control && <CloseKgControlAction manga={manga} onClosed={onControlClosed} />}
                  {canViewWeighing && <Button size="small" aria-label={`Ver pesaje de ${manga.codigo}`} disabled={weighingBusy || !weighable} onClick={(event) => onWeighing(manga, event.currentTarget)}>Ver pesaje</Button>}
                </Stack>
              </Stack>
            </Card>
          );
        })}
      </Stack>
    </Box>}
    {!compact && <TableContainer sx={{ display: 'block', maxWidth: '100%', overflowX: 'auto' }}>
      <Table size="small" sx={{ minWidth: 760 }}>
        <TableHead>
          <TableRow>
            <TableCell padding="checkbox">Imprimir</TableCell>
            <TableCell>Manga y salida</TableCell>
            <TableCell>Responsable</TableCell>
            <TableCell align="right">Cantidad</TableCell>
            <TableCell>Estado</TableCell>
            <TableCell>Acciones</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {mangas.map((manga) => {
            if (manga.regularizado) {
              return (
                <TableRow key={manga.public_id}>
                  <TableCell padding="checkbox" />
                  <TableCell>
                    <Typography fontWeight={800}>{manga.codigo}</Typography>
                    <Typography variant="body2">{manga.articulo_nombre}</Typography>
                  </TableCell>
                  <TableCell>—</TableCell>
                  <TableCell align="right">{manga.kg_medido} kg netos</TableCell>
                  <TableCell><Chip size="small" label="Entregada a Armado" /></TableCell>
                  <TableCell>
                    {canViewWeighing && (
                      <RegularizedWeighingAction {...{ manga, weighingBusy, onWeighing }} />
                    )}
                  </TableCell>
                </TableRow>
              );
            }
            const labelChecked = selectedLabels.includes(manga.public_id);
            const labelEligible = canGeneratePrelabel(manga);
            return (
              <TableRow key={manga.public_id} selected={labelChecked}>
                <TableCell padding="checkbox">
                  <Stack spacing={0.25}>
                    <Checkbox
                      size="small"
                      inputProps={{ 'aria-label': `Imprimir manga ${manga.codigo}` }}
                      checked={labelChecked}
                      disabled={!canPrelabel || !labelEligible}
                      onChange={() => onToggleLabel(manga.public_id)}
                    />
                  </Stack>
                </TableCell>
                <TableCell>
                  <Stack spacing={0.25}>
                    <Typography fontWeight={800}>{manga.codigo}</Typography>
                    <Typography variant="body2">{manga.articulo_nombre || 'Salida no informada'}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {manga.color || 'Color no informado'} · {manga.tipo_manga || manga.tipo}
                    </Typography>
                    {manga.heredada_de_ot_anterior && (
                      <Typography display="block" variant="caption" color="warning.dark">
                        Heredada de {manga.continuidad?.tramos?.[0]?.ot_codigo || 'OT anterior'} · QR conservado
                      </Typography>
                    )}
                  </Stack>
                </TableCell>
                <TableCell>
                  {manga.maquinista_actual || manga.maquinista || 'Por asignar'}
                  {manga.maquinista_actual && manga.maquinista_actual !== manga.maquinista && (
                    <Typography display="block" variant="caption" color="text.secondary">
                      Inicial: {manga.maquinista}
                    </Typography>
                  )}
                </TableCell>
                <TableCell align="right">{manga.unidad_inventario === 'KG' ? `${manga.kg_medido ?? '—'} kg medidos` : compactQuantity(manga.cantidad_asignada_un)}</TableCell>
                <TableCell>
                  <Chip size="small" label={stateLabel(manga.estado)} />
                  {manga.continuidad?.ultimo_control && (
                    <Typography display="block" variant="caption">
                      {manga.unidad_inventario === 'KG'
                        ? 'Control registrado · continuidad con el mismo QR'
                        : `Corte ${compactQuantity(manga.continuidad.conteo_acumulado_un)} · faltan ${compactQuantity(manga.continuidad.cantidad_pendiente_un)}`}
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  <Stack direction={{ xs: 'column', xl: 'row' }} spacing={0.5}>
                    {canAnnulManga && (
                      <Button
                        size="small"
                        color="error"
                        disabled={!['PLANIFICADA', 'PREETIQUETADA'].includes(manga.estado)}
                        onClick={() => onAnnul(manga)}
                      >
                        Anular manga
                      </Button>
                    )}
                    {canReplaceLabel && (
                      <Button
                        size="small"
                        disabled={
                          !manga.etiqueta_vigente || manga.estado === 'ANULADA'
                          || (
                            manga.etiqueta_vigente?.tipo === 'PREPESAJE'
                            && !['PLANIFICADA', 'PREETIQUETADA'].includes(manga.estado)
                          )
                        }
                        onClick={() => onReplace(manga)}
                      >
                        Reemplazar etiqueta
                      </Button>
                    )}
                    {canCloseControl && manga.unidad_inventario === 'KG' && manga.estado === 'EN_LLENADO' && manga.continuidad?.ultimo_control && <CloseKgControlAction manga={manga} onClosed={onControlClosed} />}
                    {canViewWeighing && (
                      <Button
                        size="small"
                        aria-label={`Ver pesaje de ${manga.codigo}`}
                        disabled={
                          weighingBusy || !(
                            [
                              'PESADA', 'ETIQUETADA_FINAL', 'PENDIENTE_RECEPCION_ALMACEN',
                              'ANULADA',
                            ].includes(manga.estado)
                            || (canReattributeManga && manga.continuidad?.ultimo_control)
                          )
                        }
                        onClick={(event) => onWeighing(manga, event.currentTarget)}
                      >
                        Ver pesaje
                      </Button>
                    )}
                  </Stack>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>}
    </>
  );
}

export default function OtMangasScm({ view = 'all' }) {
  const navigate = useNavigate();
  const isLanding = view === 'landing';
  const isDetail = view === 'detail';
  const { actorId, can, canAny, experience } = useScmActor();
  const { notify, dismissByKey } = useFeedback();
  const [searchParams, setSearchParams] = useSearchParams();
  const isGlobalView = !isDetail && searchParams.get('vista') === 'todas';
  const initialJourneyContextRef = useRef(null);
  if (initialJourneyContextRef.current === null) {
    initialJourneyContextRef.current = journeyContextFromSearch(searchParams);
  }
  const initialJourneyContext = initialJourneyContextRef.current;
  const explicitJourneyIdentityRef = useRef(initialJourneyContext.ot || '');
  const canManagePlan = can('PLAN_MANGA_ADMINISTRAR');
  const canViewFabricationOrders = can('OF_VER');
  const canCreateOt = can('OT_CREAR');
  const canStartWork = can('OT_INICIAR');
  const canCloseWork = can('OT_CERRAR');
  const canPlanMangas = can('MANGA_PLANIFICAR');
  const canRequestExtra = can('MANGA_EXTRA_SOLICITAR');
  const canApproveExtra = can('MANGA_EXTRA_APROBAR');
  const canPrelabel = can('MANGA_ETIQUETA_PRE_GENERAR');
  const canAnnulManga = can('MANGA_ANULAR');
  const canReplaceLabel = can('MANGA_ETIQUETA_REEMPLAZAR_APROBAR');
  const canViewWeighing = can('MANGA_PESAJE_VER');
  const canRequestCorrection = can('PESAJE_CORRECCION_SOLICITAR');
  const canApproveCorrection = can('PESAJE_CORRECCION_APROBAR');
  const canAnnulWeighing = can('ANULAR_PESAJE');
  const canReopenManga = can('MANGA_REABRIR');
  const canReattributeManga = can('MANGA_REATRIBUIR_TRABAJO');
  const canReprintPost = can('MANGA_ETIQUETA_POST_REIMPRIMIR');
  const hasOperationalActions = canAny([
    'PLAN_MANGA_ADMINISTRAR', 'OT_CREAR', 'OT_INICIAR', 'OT_CERRAR',
    'MANGA_PLANIFICAR', 'MANGA_EXTRA_SOLICITAR', 'MANGA_EXTRA_APROBAR',
    'MANGA_ETIQUETA_PRE_GENERAR', 'MANGA_ANULAR',
    'MANGA_ETIQUETA_REEMPLAZAR_APROBAR', 'PESAJE_CORRECCION_SOLICITAR',
    'PESAJE_CORRECCION_APROBAR', 'ANULAR_PESAJE', 'MANGA_REABRIR',
    'MANGA_REATRIBUIR_TRABAJO', 'MANGA_ETIQUETA_POST_REIMPRIMIR',
  ]);

  const [catalogs, setCatalogs] = useState({
    orders: [], machines: [], allMachines: [], workers: [], molds: [],
  });
  const [globalCatalogState, setGlobalCatalogState] = useState('idle');
  const [globalCatalogError, setGlobalCatalogError] = useState('');
  const [globalWorkerWarning, setGlobalWorkerWarning] = useState('');
  const [moldCatalogWarning, setMoldCatalogWarning] = useState('');
  const [fabricationOrderPickerQuery, setFabricationOrderPickerQuery] = useState('');
  const [fabricationOrderPickerPage, setFabricationOrderPickerPage] = useState(1);
  const [fabricationOrderPickerPagination, setFabricationOrderPickerPagination] = useState({
    page: 1, page_size: 25, total: 0, total_pages: 1,
  });
  const [fabricationOrderPickerState, setFabricationOrderPickerState] = useState('idle');
  const [fabricationOrderPickerError, setFabricationOrderPickerError] = useState('');
  const fabricationOrderPickerRequestRef = useRef(0);
  const [selectedFabricationOrderSnapshot, setSelectedFabricationOrderSnapshot] = useState(null);
  const [ots, setOts] = useState([]);
  const [assemblyOts, setAssemblyOts] = useState([]);
  const [assemblyCenters, setAssemblyCenters] = useState([]);
  const [centerCatalogWarning, setCenterCatalogWarning] = useState('');
  const [journeyWarnings, setJourneyWarnings] = useState({
    FABRICACION: '', ENSAMBLE: '',
  });
  const journeyRequestRef = useRef(0);
  const journeyContextRef = useRef('');
  const journeySnapshotRef = useRef(false);
  const otDetailRequestRef = useRef(0);
  const otDetailContextRef = useRef('');
  const [selectedOtDetail, setSelectedOtDetail] = useState(null);
  const [selectedOtDetailState, setSelectedOtDetailState] = useState('idle');
  const [selectedOtDetailError, setSelectedOtDetailError] = useState('');
  const [otDetailReload, setOtDetailReload] = useState(0);
  const suppressMachineAutoSelectionRef = useRef('');
  const [perspective, setPerspective] = useState(initialJourneyContext.perspective);
  const [dailyBoardFilter, setDailyBoardFilter] = useState(() => normalizeDailyBoardFilter(
    searchParams.get('ot_estado'),
  ));
  const [selectedOtId, setSelectedOtId] = useState(
    initialJourneyContext.perspective === 'FABRICACION' ? initialJourneyContext.ot : '',
  );
  const [assemblyContextOtId, setAssemblyContextOtId] = useState(
    initialJourneyContext.perspective === 'ENSAMBLE' ? initialJourneyContext.ot : '',
  );
  // Keep explicit URL identities while the response is loading. An URL that
  // names a missing OT/work is an error, never a reason to select another row.
  const [selectedWorkId, setSelectedWorkId] = useState(initialJourneyContext.trabajo);
  const [selectedMangaId, setSelectedMangaId] = useState(initialJourneyContext.manga);
  const [identityError, setIdentityError] = useState('');
  const mangaOpenRequestedRef = useRef(false);
  const identityNavigationRef = useRef(false);
  const [workCreateOpen, setWorkCreateOpen] = useState(false);
  const [creationOpen, setCreationOpen] = useState(false);
  const [globalReloadSignal, setGlobalReloadSignal] = useState(0);
  const workDetailRef = useRef(null);
  const selectedWorkIdRef = useRef('');
  const selectedOtIdRef = useRef('');
  const detailRef = useRef(null);
  const compactCreation = useMediaQuery('(max-width:599px)');
  const [listFilters, setListFilters] = useState({
    fecha_operativa: initialJourneyContext.fecha_operativa,
    turno: initialJourneyContext.turno,
    maquina_id: initialJourneyContext.maquina_id,
  });
  const [headerForm, setHeaderForm] = useState({
    fecha_operativa: initialJourneyContext.fecha_operativa,
    maquina_id: '', turno: initialJourneyContext.turno,
    maquinista_predeterminado_id: '',
  });
  const isHeaderMachineOff = noTurnAvailability;
  const [workForm, setWorkForm] = useState({
    orderId: '', runId: '', quantities: {}, kgEdits: {},
  });
  const [fabricationOrderInputDirty, setFabricationOrderInputDirty] = useState(false);
  const [fabricationOrderPickerInputValue, setFabricationOrderPickerInputValue] = useState('');
  const [workWorkerOverride, setWorkWorkerOverride] = useState(null);
  useEffect(() => {
    setWorkCreateOpen(false);
    setWorkForm((current) => ({ ...current, kgEdits: {} }));
  }, [selectedOtId]);
  const [draftPlan, setDraftPlan] = useState(null);
  const [planLoadedFor, setPlanLoadedFor] = useState('');
  const [planLoadError, setPlanLoadError] = useState('');
  const [planReload, setPlanReload] = useState(0);
  const planRequestRef = useRef(0);
  const [continuityCandidates, setContinuityCandidates] = useState([]);
  const [continuityError, setContinuityError] = useState('');
  const [continuityReload, setContinuityReload] = useState(0);
  const [selectedContinuities, setSelectedContinuities] = useState([]);
  const [continuityBusy, setContinuityBusy] = useState(false);
  const [selectedWorkPlan, setSelectedWorkPlan] = useState(null);
  const [selectedWorkPlanError, setSelectedWorkPlanError] = useState('');
  const [selectedWorkPlanReload, setSelectedWorkPlanReload] = useState(0);
  const selectedWorkPlanKeyRef = useRef('');
  const [extraRequests, setExtraRequests] = useState([]);
  const [extraRequestsError, setExtraRequestsError] = useState('');
  const [mangaAllocation, setMangaAllocation] = useState({
    plan_linea_id: '', cantidad_un: '', motivo: '',
  });
  const [selectedLabelIds, setSelectedLabels] = useState([]);
  const prelabelRequest = useRef(null);
  const [selectedRelief, setSelectedRelief] = useState([]);
  const [reliefDialogOpen, setReliefDialogOpen] = useState(false);
  const [reliefError, setReliefError] = useState('');
  const reliefRequestRef = useRef(0);
  const reliefPendingRef = useRef(false);
  const actorIdRef = useRef(actorId);
  const [reliefRecoveryJobs, setReliefRecoveryJobs] = useState([]);
  const [reliefRecoveryMessages, setReliefRecoveryMessages] = useState([]);
  const replacementPrintJobsRef = useRef([]);
  const [reliefNotice, setReliefNotice] = useState(null);
  const [reliefForm, setReliefForm] = useState({
    workerId: '', reason: '', confirmEmptyStickers: false,
  });
  const [otherActionBusy, setBusy] = useState(true);
  const [generatingPrelabels, setGeneratingPrelabels] = useState(false);
  const busy = otherActionBusy || generatingPrelabels;
  const [planBusy, setPlanBusy] = useState(false);
  const [error, setError] = useState('');
  const [packagingBlocker, setPackagingBlocker] = useState(null);
  const [notice, setNotice] = useState('');
  const noticeOptionsRef = useRef(new Map());
  const feedbackRetryRefs = useRef({ refresh: () => {}, moldCatalog: () => {} });
  const setPersistentNotice = (message) => {
    noticeOptionsRef.current.set(message, { severity: 'warning', persistent: true });
    setNotice(message);
  };
  const feedbackRef = useRef({ error: '', relief: '', notice: '' });
  useEffect(() => {
    const keySuffix = selectedOtId || 'ot-index';
    if (error && error !== feedbackRef.current.error) {
      const uncertain = /no sabemos|no confirmó|confirmado.*actualiza|aplicado, pero no actualizado|consulta el estado/i.test(error);
      const key = `ot-event:${keySuffix}:${error}`;
      notify({ message: error, severity: uncertain ? 'warning' : 'error', key });
      feedbackRef.current.error = error;
      feedbackRef.current.errorKey = key;
    } else if (!error) {
      dismissByKey(feedbackRef.current.errorKey);
      feedbackRef.current.error = '';
      feedbackRef.current.errorKey = '';
    }
    if (reliefError && reliefError !== feedbackRef.current.relief) {
      const key = `ot-relief:${keySuffix}:${reliefError}`;
      notify({ message: reliefError, severity: 'error', key });
      feedbackRef.current.relief = reliefError;
      feedbackRef.current.reliefKey = key;
    } else if (!reliefError) {
      dismissByKey(feedbackRef.current.reliefKey);
      feedbackRef.current.relief = '';
      feedbackRef.current.reliefKey = '';
    }
    if (notice && notice !== feedbackRef.current.notice) {
      const explicitOptions = noticeOptionsRef.current.get(notice);
      const partial = explicitOptions?.persistent
        || /aplicado, pero no actualizado|resultado no confirmado|revisa|consulta el estado/i.test(notice);
      const key = `ot-success:${keySuffix}:${notice}`;
      notify({
        message: notice,
        severity: explicitOptions?.severity || (partial ? 'warning' : 'success'),
        persistent: partial,
        key,
      });
      feedbackRef.current.notice = notice;
      feedbackRef.current.noticeKey = key;
    } else if (!notice) {
      dismissByKey(feedbackRef.current.noticeKey);
      feedbackRef.current.notice = '';
      feedbackRef.current.noticeKey = '';
      noticeOptionsRef.current.clear();
    }
    const eventErrors = [
      ['global-catalog', globalCatalogError, 'error'],
      ['fabrication-order-search', fabricationOrderPickerError, 'error'],
      ['ot-detail', selectedOtDetailError, 'error'],
      ['plan-mangas', planLoadError, 'error'],
      ['continuity', continuityError, 'error'],
      ['work-plan', selectedWorkPlanError, 'error'],
      ['extra-requests', extraRequestsError, 'error'],
      ['identity', identityError, 'error'],
      ['global-worker-warning', globalWorkerWarning, 'warning'],
      ['mold-catalog-warning', moldCatalogWarning, 'warning'],
      ['center-catalog-warning', centerCatalogWarning, 'warning'],
      ['journey-fabricacion-warning', journeyWarnings.FABRICACION, 'warning'],
      ['journey-ensamble-warning', journeyWarnings.ENSAMBLE, 'warning'],
    ];
    eventErrors.forEach(([slot, message, severity]) => {
      if (message && message !== feedbackRef.current[slot]) {
        const retryAction = {
          'global-catalog': <Button color="inherit" size="small" onClick={() => setGlobalReloadSignal((value) => value + 1)}>Reintentar</Button>,
          'ot-detail': <Button color="inherit" size="small" onClick={() => setOtDetailReload((value) => value + 1)}>Reintentar</Button>,
          'plan-mangas': <Button color="inherit" size="small" onClick={() => setPlanReload((value) => value + 1)}>Reintentar</Button>,
          continuity: <Button color="inherit" size="small" onClick={() => setContinuityReload((value) => value + 1)}>Reintentar</Button>,
          'work-plan': <Button color="inherit" size="small" onClick={() => setSelectedWorkPlanReload((value) => value + 1)}>Reintentar</Button>,
          'global-worker-warning': <Button color="inherit" size="small" onClick={() => feedbackRetryRefs.current.refresh()}>Reintentar</Button>,
          'mold-catalog-warning': <Button color="inherit" size="small" onClick={() => feedbackRetryRefs.current.moldCatalog()}>Reintentar moldes</Button>,
          'center-catalog-warning': <Button color="inherit" size="small" onClick={() => feedbackRetryRefs.current.refresh()}>Reintentar</Button>,
          'journey-fabricacion-warning': <Button color="inherit" size="small" onClick={() => feedbackRetryRefs.current.refresh()}>Reintentar</Button>,
          'journey-ensamble-warning': <Button color="inherit" size="small" onClick={() => feedbackRetryRefs.current.refresh()}>Reintentar</Button>,
        }[slot];
        const key = `ot-${slot}:${keySuffix}:${message}`;
        notify({ message, severity, persistent: true, key, action: retryAction });
        feedbackRef.current[slot] = message;
        feedbackRef.current[`${slot}Key`] = key;
      } else if (!message) {
        dismissByKey(feedbackRef.current[`${slot}Key`]);
        feedbackRef.current[slot] = '';
        feedbackRef.current[`${slot}Key`] = '';
      }
    });
  }, [centerCatalogWarning, continuityError, error, extraRequestsError, fabricationOrderPickerError,
    globalCatalogError, globalWorkerWarning, identityError, journeyWarnings, moldCatalogWarning,
    notice, notify, planLoadError, reliefError, selectedOtDetailError, selectedOtId,
    selectedWorkPlanError, dismissByKey]);
  const [printJob, setPrintJob] = useState(loadLastPendingPrintJob);
  const [replacementPrintJobs, setReplacementPrintJobs] = useState([]);
  const [mangaActionDialog, setMangaActionDialog] = useState(null);
  const [mangaActionReason, setMangaActionReason] = useState('');
  const [workActionDialog, setWorkActionDialog] = useState(null);
  const [workActionReason, setWorkActionReason] = useState('');
  const [weighingDialog, setWeighingDialog] = useState(null);
  const weighingInvokerRef = useRef(null);
  const weighingDocumentRef = useRef(null);
  const mangaDocumentSlotRef = useRef(null);
  const focusAfterWeighingRef = useRef(null);
  const compactWeighing = useMediaQuery('(max-width:599px)');
  const [weighingBusy, setWeighingBusy] = useState(false);
  const [correctionForm, setCorrectionForm] = useState({
    peso_bruto_kg: '', tara_kg: '', cantidad_confirmada: '', motivo: '',
  });
  const [annulmentForm, setAnnulmentForm] = useState({ motivo: '', evidencia: '' });
  const [reopeningForm, setReopeningForm] = useState({
    tipo_reapertura: '', motivo: '', evidencia: '',
  });
  const [assignmentCorrectionForm, setAssignmentCorrectionForm] = useState({
    destinoTrabajoId: '', destinoAsignacionId: '', motivo: '', operationId: '',
  });
  const [assignmentCorrectionPreview, setAssignmentCorrectionPreview] = useState(null);
  const [touchedFields, setTouchedFields] = useState({});
  const touchField = (field) => setTouchedFields((current) => ({ ...current, [field]: true }));

  const selectedOtSummary = useMemo(
    () => {
      const item = ots.find((candidate) => candidate.public_id === selectedOtId) || null;
      if (item && listFilters.maquina_id
        && String(machineIdFromOt(item)) !== String(listFilters.maquina_id)) {
        return null;
      }
      return item;
    },
    [listFilters.maquina_id, ots, selectedOtId],
  );
  useEffect(() => {
    const requestId = otDetailRequestRef.current + 1;
    otDetailRequestRef.current = requestId;
    const requestActorId = actorId;
    const requestContext = `${actorId}|${listFilters.fecha_operativa}|${listFilters.turno}|${selectedOtId}`;
    otDetailContextRef.current = requestContext;
    setSelectedOtDetail(null);
    setSelectedOtDetailError('');
    if (!selectedOtId || !selectedOtSummary || isGlobalView || typeof obtenerOtScm !== 'function') {
      setSelectedOtDetailState('idle');
      return undefined;
    }
    setSelectedOtDetailState('loading');
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let active = true;
    const detailRequest = obtenerOtScm(
      selectedOtId, controller ? { signal: controller.signal } : {},
    );
    if (!detailRequest || typeof detailRequest.then !== 'function') {
      setSelectedOtDetailState('error');
      setSelectedOtDetailError('No se pudo iniciar la lectura del detalle de la OT.');
      return () => {
        active = false;
        otDetailRequestRef.current += 1;
        if (controller) controller.abort();
      };
    }
    detailRequest
      .then((payload) => {
        if (!active || requestId !== otDetailRequestRef.current
          || requestActorId !== actorIdRef.current
          || requestContext !== otDetailContextRef.current) return;
        const detail = payload?.ot || payload;
        if (!detail || detail.public_id !== selectedOtId) {
          throw new Error('La respuesta de detalle no corresponde a la OT seleccionada.');
        }
        setSelectedOtDetail(normalizeOt(detail));
        setSelectedOtDetailState('ready');
      })
      .catch((requestError) => {
        if (!active || requestId !== otDetailRequestRef.current
          || requestActorId !== actorIdRef.current
          || requestContext !== otDetailContextRef.current) return;
        if (requestError?.name === 'CanceledError' || requestError?.name === 'AbortError') return;
        setSelectedOtDetailState('error');
        setSelectedOtDetailError(mensajeErrorScm(
          requestError,
          'No se pudo consultar el detalle de la OT seleccionada. Reintenta la lectura.',
        ));
      });
    return () => {
      active = false;
      otDetailRequestRef.current += 1;
      if (controller) controller.abort();
    };
  }, [
    actorId,
    isGlobalView,
    listFilters.fecha_operativa,
    listFilters.turno,
    selectedOtId,
    selectedOtSummary,
    otDetailReload,
  ]);
  const selectedOt = selectedOtDetail;
  const works = useMemo(() => selectedOt?.trabajos_color || [], [selectedOt]);
  const defaultWorkWorker = catalogs.workers.find((worker) => String(worker.id) === String(
    selectedOt?.maquinista_predeterminado_id ?? selectedOt?.maquinista_previsto_id,
  ));
  const editingWorkWorker = Boolean(selectedOt && workWorkerOverride?.otId === selectedOt.public_id);
  const initialWorkWorker = editingWorkWorker
    ? catalogs.workers.find((worker) => String(worker.id) === String(workWorkerOverride.workerId))
    : defaultWorkWorker;
  useEffect(() => {
    setWorkWorkerOverride(null);
  }, [selectedOtId]);
  const selectedWork = useMemo(
    () => works.find((item) => item.id === selectedWorkId) || null,
    [works, selectedWorkId],
  );
  const eligibleLabelIds = useMemo(() => (selectedWork?.mangas || [])
    .filter(canGeneratePrelabel).map((manga) => manga.public_id), [selectedWork]);
  const selectedLabels = useMemo(() => {
    const selected = new Set(selectedLabelIds);
    return eligibleLabelIds.filter((id) => selected.has(id));
  }, [eligibleLabelIds, selectedLabelIds]);
  const [assignmentCorrectionTargets, setAssignmentCorrectionTargets] = useState([]);
  const ordersWithMoldCatalog = useMemo(() => {
    const moldsByCode = new Map(catalogs.molds.map((mold) => [
      String(mold.codigo), mold,
    ]));
    return catalogs.orders.map((order) => {
      if (order?.molde?.nombre) return order;
      const moldCode = order?.molde_id || order?.molde?.codigo;
      const mold = moldsByCode.get(String(moldCode || ''));
      if (!mold) return order;
      return {
        ...order,
        molde: { ...(order.molde || {}), codigo: mold.codigo, nombre: mold.nombre },
      };
    });
  }, [catalogs.molds, catalogs.orders]);
  const selectedOrder = useMemo(
    () => ordersWithMoldCatalog.find((item) => item.id === workForm.orderId)
      || (String(selectedFabricationOrderSnapshot?.id || '') === String(workForm.orderId || '')
        ? selectedFabricationOrderSnapshot
        : null),
    [ordersWithMoldCatalog, selectedFabricationOrderSnapshot, workForm.orderId],
  );
  const selectedFabricationOrderInputIdRef = useRef('');
  useEffect(() => {
    const selectedId = String(selectedOrder?.id || '');
    if (selectedId === selectedFabricationOrderInputIdRef.current) return;
    selectedFabricationOrderInputIdRef.current = selectedId;
    if (!fabricationOrderInputDirty && selectedOrder) {
      setFabricationOrderPickerInputValue(fabricationOrderLabel(selectedOrder));
    }
  }, [fabricationOrderInputDirty, selectedOrder]);
  const eligibleOrders = useMemo(
    () => {
      const pageOrders = ordersWithMoldCatalog.filter(
        (item) => ['LIBERADA', 'PROGRAMADA', 'EN_EJECUCION'].includes(item.estado),
      );
      // Keep the selected value in state when paging/searching, but do not
      // inject it into a server-filtered option page: an empty search must
      // still communicate that the current query has no matches.
      if (fabricationOrderPickerQuery.trim()) return pageOrders;
      if (!selectedFabricationOrderSnapshot
        || !['LIBERADA', 'PROGRAMADA', 'EN_EJECUCION'].includes(
          selectedFabricationOrderSnapshot.estado,
        )
        || pageOrders.some((item) => String(item.id) === String(selectedFabricationOrderSnapshot.id))) {
        return pageOrders;
      }
      return [selectedFabricationOrderSnapshot, ...pageOrders];
    },
    [fabricationOrderPickerQuery, ordersWithMoldCatalog, selectedFabricationOrderSnapshot],
  );
  const boardMachines = useMemo(() => {
    const resources = new Map(
      catalogs.machines.map((machine) => [String(machine.id), machine]),
    );
    ots.forEach((ot) => {
      const machineId = machineIdFromOt(ot);
      if (machineId == null || resources.has(String(machineId))) return;
      const knownMachine = catalogs.allMachines.find(
        (machine) => String(machine.id) === String(machineId),
      );
      resources.set(String(machineId), {
        ...(knownMachine || {}),
        id: knownMachine?.id ?? machineId,
        codigo: knownMachine?.codigo || ot.maquina_codigo || `Máquina ${machineId}`,
        nombre: knownMachine?.nombre || ot.maquina_nombre || ot.maquina || 'Recurso no disponible',
        boardUnavailable: true,
      });
    });
    return [...resources.values()];
  }, [catalogs.allMachines, catalogs.machines, ots]);
  const boardCards = useMemo(
    () => boardMachines.map((machine) => machineBoardModel(
      machine, ots, catalogs.workers, catalogs.orders, selectedOtId,
    )),
    [boardMachines, catalogs.orders, catalogs.workers, ots, selectedOtId],
  );
  const isBoardMachineOff = noTurnAvailability;
  const setBoardMachineOff = undefined;
  const canEditMachineAvailability = false;
  const boardStatusCounts = useMemo(() => ({
    all: boardCards.length,
    withOt: boardCards.filter((card) => Boolean(card.ot)).length,
    running: boardCards.filter((card) => card.machineRunning).length,
    withoutOt: boardCards.filter((card) => !card.ot && !isBoardMachineOff(card.machine.id)).length,
    off: boardCards.filter((card) => !card.ot && isBoardMachineOff(card.machine.id)).length,
  }), [boardCards, isBoardMachineOff]);
  const selectedRun = useMemo(
    () => selectedOrder?.corridas?.find((item) => item.id === workForm.runId) || null,
    [selectedOrder, workForm.runId],
  );
  const selectedRunHasColor = selectedRun
    && productionColorName(selectedRun, draftPlan?.lineas) !== UNKNOWN_PRODUCTION_COLOR;
  const availableRuns = useMemo(
    () => (selectedOrder?.corridas || []).filter(
      (item) => ['LIBERADA', 'EN_EJECUCION'].includes(item.estado),
    ),
    [selectedOrder],
  );
  const filteredOts = useMemo(
    () => (listFilters.maquina_id
      ? ots.filter(
        (item) => String(machineIdFromOt(item)) === String(listFilters.maquina_id),
      )
      : ots),
    [listFilters.maquina_id, ots],
  );
  const selectedFilteredOtId = filteredOts.some(
    (item) => item.public_id === selectedOtId,
  ) ? selectedOtId : '';
  const assemblyCenterCount = useMemo(() => {
    const keys = new Set(assemblyCenters.map((center) => String(
      center.id || center.codigo || center.nombre || 'sin-centro',
    )));
    assemblyOts.forEach((item) => keys.add(String(
      item.centro_trabajo?.id
      || item.centro_trabajo?.codigo
      || item.centro_trabajo?.nombre
      || 'sin-centro',
    )));
    return keys.size;
  }, [assemblyCenters, assemblyOts]);
  const runningJourneyCount = [...ots, ...assemblyOts].filter(
    (item) => item.estado === 'EN_EJECUCION',
  ).length;
  const draftRunLines = useMemo(
    () => (planLoadedFor === workForm.orderId ? (draftPlan?.lineas || []) : []).filter(
      (line) => line.corrida_fabricacion_id === workForm.runId,
    ),
    [draftPlan, planLoadedFor, workForm.orderId, workForm.runId],
  );
  const planConsulted = Boolean(workForm.orderId && planLoadedFor === workForm.orderId);
  const planReady = planConsulted && Boolean(draftPlan) && !planLoadError && !planBusy;
  const kgAssignments = draftRunLines.map((line) => ({
    line,
    model: buildKgAssignment({ line, run: selectedRun,
      initialUnits: workForm.quantities[line.id], edit: workForm.kgEdits[line.id] }),
  }));
  const validWorkQuantities = kgAssignments.every(({ model }) => model.valid);
  const hasPendingKg = kgAssignments.some(({ model }) => Number(model.pendingKg) > 0);
  const hasWorkAllocation = kgAssignments.some(({ model }) => model.valid && model.units > 0)
    || selectedContinuities.length > 0;
  const canAddColorWork = planReady && validWorkQuantities && hasWorkAllocation
    && !busy && !continuityBusy && !fabricationOrderInputDirty
    && selectedRun && selectedRunHasColor && initialWorkWorker;
  const colorWorkBlocker = colorWorkBlockReason({
    busy,
    continuityBusy,
    draftPlan,
    fabricationOrderInputDirty,
    hasRunLines: draftRunLines.length > 0,
    hasPendingKg,
    hasWorkAllocation,
    initialWorkWorker,
    planBusy,
    planConsulted,
    planLoadError,
    planReady,
    selectedOrder,
    selectedRun,
    selectedRunHasColor,
    validWorkQuantities,
  });
  const selectedWorkLines = useMemo(
    () => (selectedWorkPlan?.lineas || []).filter(
      (line) => line.corrida_fabricacion_id === selectedWork?.corrida_fabricacion_id,
    ),
    [selectedWorkPlan, selectedWork?.corrida_fabricacion_id],
  );
  const runningWork = works.find((item) => item.estado === 'EN_EJECUCION') || null;
  const pendingWorkMangas = (selectedWork?.mangas || []).filter(
    (item) => !item.resuelta_para_trabajo && ![
      'PESADA', 'ETIQUETADA_FINAL', 'PENDIENTE_RECEPCION_ALMACEN',
      'RECIBIDA', 'ANULADA',
    ].includes(item.estado),
  );
  const currentWorker = selectedWork?.asignacion_activa
    || [...(selectedWork?.asignaciones_personal || [])].reverse().find(
      (item) => ['ACTIVA', 'PREVISTA'].includes(item.estado),
    ) || null;
  const pendingReliefIds = (selectedWork?.mangas || [])
    .filter((manga) => ['PLANIFICADA', 'PREETIQUETADA'].includes(manga.estado))
    .map((manga) => manga.public_id);
  const allPendingReliefSelected = pendingReliefIds.length > 0
    && pendingReliefIds.every((id) => selectedRelief.includes(id));
  const reliefEligibleMangas = (selectedWork?.mangas || []).filter((manga) => [
    'PLANIFICADA', 'PREETIQUETADA', 'CONTINUIDAD_PENDIENTE',
  ].includes(manga.estado));
  const openReliefIds = (selectedWork?.mangas || [])
    .filter((manga) => manga.estado === 'CONTINUIDAD_PENDIENTE')
    .map((manga) => manga.public_id);
  const selectedOpenRelief = (selectedWork?.mangas || []).some(
    (manga) => selectedRelief.includes(manga.public_id)
      && manga.estado === 'CONTINUIDAD_PENDIENTE',
  );
  const excludedReliefWorkerIds = new Set(
    selectedRelief.length
      ? (selectedWork?.mangas || [])
        .filter((manga) => selectedRelief.includes(manga.public_id))
        .map((manga) => String(
          manga.maquinista_actual_id || manga.maquinista_previsto_id,
        ))
      : [String(currentWorker?.trabajador_id || '')],
  );
  const reliefWorkers = catalogs.workers.filter(
    (worker) => !excludedReliefWorkerIds.has(String(worker.id)),
  );

  const loadExtraRequests = useCallback(async (orderId, workId) => {
    if (!orderId || !workId) {
      setExtraRequests([]);
      setExtraRequestsError('');
      return;
    }
    try {
      const payload = await listarSolicitudesMangaExtraScm(orderId, 'PENDIENTE');
      if (selectedWorkIdRef.current === workId) {
        setExtraRequests((payload.items || []).filter(
          (item) => item.trabajo_color_id === workId,
        ));
        setExtraRequestsError('');
      }
    } catch (requestError) {
      if (selectedWorkIdRef.current === workId) {
        setExtraRequestsError(mensajeErrorScm(
          requestError, 'No se pudieron consultar las solicitudes EXTRA. La lectura anterior sigue visible.',
        ));
      }
      throw requestError;
    }
  }, []);

  const applyOtPayload = useCallback((
    items,
    preferredOtId,
    preferredWorkId,
    { autoSelectFirst = true } = {},
  ) => {
    const normalized = (items || []).map(normalizeOt);
    setOts(normalized);
    const explicitOt = Boolean(preferredOtId);
    const nextOt = normalized.find((item) => item.public_id === preferredOtId)
      || (explicitOt ? null : (autoSelectFirst ? normalized[0] : null))
      || null;
    const nextWorks = nextOt?.trabajos_color || [];
    const nextWork = nextWorks.find((item) => item.id === preferredWorkId)
      || (preferredWorkId ? null : nextWorks[0])
      || null;
    setSelectedOtId(nextOt?.public_id || (explicitOt ? preferredOtId : ''));
    setSelectedWorkId(nextWork?.id || (preferredWorkId && nextOt ? preferredWorkId : ''));
    setIdentityError(explicitOt && !nextOt
      ? `La OT solicitada (${preferredOtId}) no está disponible para la fecha y turno consultados.`
      : (preferredWorkId && nextOt && !nextWork
        ? `El Trabajo solicitado (${preferredWorkId}) no pertenece a la OT ${nextOt.codigo_ot || preferredOtId}.`
        : ''));
  }, []);

  const applyJourneyPayload = useCallback((
    payload, preferredOtId, preferredWorkId, options,
  ) => {
    journeySnapshotRef.current = true;
    setOtDetailReload((current) => current + 1);
    const machines = payload.maquinas || [];
    const operationalMachines = machines.filter(isOperationalMachine);
    setCatalogs((current) => ({
      ...current,
      machines: operationalMachines,
      allMachines: machines,
    }));
    setAssemblyCenters((payload.centros_trabajo || []).filter((center) => (
      center.activo !== false
      && ['PREARMADO', 'ENSAMBLE', 'ACABADO', 'EMPAQUE'].includes(center.tipo)
    )));
    setCenterCatalogWarning('');
    setHeaderForm((current) => ({
      ...current,
      // Keep the creation form explicit. A machine is only preselected when
      // the operator entered from that machine's card.
      maquina_id: current.maquina_id || '',
    }));
    applyOtPayload(
      payload.ots_fabricacion || [],
      preferredOtId,
      preferredWorkId,
      options,
    );
    setAssemblyOts(payload.ots_armado || []);
    setJourneyWarnings({ FABRICACION: '', ENSAMBLE: '' });
  }, [applyOtPayload]);

  const fetchJourneys = useCallback(async (
    preferredOtId, preferredWorkId, filters, options,
  ) => {
    const requestId = journeyRequestRef.current + 1;
    journeyRequestRef.current = requestId;
    const requestActorId = actorId;
    const requestContext = `${actorId}|${filters.fecha_operativa}|${filters.turno}|${filters.maquina_id || ''}|${preferredOtId || ''}`;
    journeyContextRef.current = requestContext;
    const query = {
      fecha_operativa: filters.fecha_operativa,
      turno: filters.turno,
      ...(filters.maquina_id ? { maquina_id: filters.maquina_id } : {}),
      vista: 'resumen',
    };
    try {
      let payload;
      let consolidatedError;
      try {
        payload = await listarJornadasPlantaScm(query);
      } catch (requestError) {
        consolidatedError = requestError;
      }
      if (!payload) {
        if (
          typeof listarOtScm !== 'function'
          || typeof obtenerMaquinas !== 'function'
          || typeof listarCentrosTrabajoScm !== 'function'
        ) {
          throw consolidatedError;
        }
        const [fabrication, assembly, machines, centers] = await Promise.all([
          listarOtScm(undefined, 'FABRICACION', query),
          listarOtScm(undefined, 'ENSAMBLE', query),
          obtenerMaquinas(),
          listarCentrosTrabajoScm(),
        ]);
        payload = {
          fecha_operativa: query.fecha_operativa,
          turno: query.turno,
          maquinas: machines || [],
          centros_trabajo: centers || [],
          ots_fabricacion: fabrication.items || [],
          ots_armado: assembly.items || [],
        };
      }
      // A slow response from an older URL/filter must not replace the newer
      // context with a false empty board or a stale OT identity.
      if (requestId !== journeyRequestRef.current
        || requestActorId !== actorIdRef.current
        || requestContext !== journeyContextRef.current) return { stale: true };
      applyJourneyPayload(payload, preferredOtId, preferredWorkId, options);
      if (consolidatedError) {
        setJourneyWarnings({
          FABRICACION: 'No se pudo actualizar la jornada. Se muestran los datos disponibles. Actualiza para reintentar.',
          ENSAMBLE: '',
        });
      }
      return { stale: false };
    } catch (requestError) {
      if (requestId !== journeyRequestRef.current
        || requestActorId !== actorIdRef.current
        || requestContext !== journeyContextRef.current) return { stale: true };
      const warning = journeySnapshotRef.current
        ? 'No se pudieron actualizar las jornadas. Se conserva la última información visible.'
        : 'No se pudieron actualizar las jornadas. Reintenta para consultar la jornada solicitada.';
      setJourneyWarnings({ FABRICACION: warning, ENSAMBLE: warning });
      setCenterCatalogWarning(
        journeySnapshotRef.current
          ? 'No se pudo consultar el catálogo de centros. Las jornadas existentes siguen visibles.'
          : 'No se pudo consultar el catálogo de centros. Reintenta para volver a consultar.',
      );
      throw requestError;
    }
  }, [actorId, applyJourneyPayload]);

  const loadOts = useCallback((
    preferredOtId, preferredWorkId, filters = listFilters, options,
  ) => fetchJourneys(preferredOtId, preferredWorkId, filters, options), [
    fetchJourneys,
    listFilters,
  ]);

  // Browser Back/Forward changes the query without going through a click
  // handler. Rehydrate identity and filters from that URL before the
  // state-to-URL effect normalizes it again.
  const lastObservedSearchRef = useRef(searchParams.toString());
  const currentSearchSnapshotRef = useRef(searchParams.toString());
  currentSearchSnapshotRef.current = searchParams.toString();
  const historySyncRef = useRef(false);
  const skipUrlSyncRef = useRef(false);
  const skipDailyBoardUrlSyncRef = useRef(false);
  const ignoreHistorySyncRef = useRef(false);
  useEffect(() => {
    const rawSearch = searchParams.toString();
    if (ignoreHistorySyncRef.current) {
      ignoreHistorySyncRef.current = false;
      return;
    }
    if (rawSearch === lastObservedSearchRef.current) return;
    lastObservedSearchRef.current = rawSearch;
    historySyncRef.current = true;
    const context = journeyContextFromSearch(searchParams);
    const filtersChanged = context.fecha_operativa !== listFilters.fecha_operativa
      || context.turno !== listFilters.turno;
    const nextFilters = {
      fecha_operativa: context.fecha_operativa,
      turno: context.turno,
      // A chip-only query change must not clear the current machine filter.
      maquina_id: context.maquina_id,
    };
    skipDailyBoardUrlSyncRef.current = true;
    setDailyBoardFilter(normalizeDailyBoardFilter(searchParams.get('ot_estado')));
    setPerspective(context.perspective);
    setListFilters((current) => ({ ...current, ...nextFilters }));
    setHeaderForm((current) => ({
      ...current,
      fecha_operativa: context.fecha_operativa,
      turno: context.turno,
       maquina_id: context.maquina_id,
    }));
    if (context.perspective === 'ENSAMBLE') {
      explicitJourneyIdentityRef.current = context.ot || '';
      setAssemblyContextOtId(context.ot);
      setSelectedOtId('');
      setSelectedWorkId('');
      setSelectedMangaId('');
    } else {
      explicitJourneyIdentityRef.current = context.ot || '';
      setSelectedOtId(context.ot);
      setAssemblyContextOtId('');
      setSelectedWorkId(context.trabajo);
      setSelectedMangaId(context.manga);
      setIdentityError('');
    }
    if (filtersChanged) {
      // A history navigation to another jornada must not render the previous
      // board while its query is in flight. Explicit URL identities remain in
      // state so the response can validate them strictly.
      journeySnapshotRef.current = false;
      setOts([]);
      setAssemblyOts([]);
      setCatalogs((current) => ({ ...current, machines: [], allMachines: [] }));
      suppressMachineAutoSelectionRef.current = `${actorId}|${nextFilters.fecha_operativa}|${nextFilters.turno}`;
      setBusy(true);
      fetchJourneys(
        context.perspective === 'FABRICACION' ? context.ot : undefined,
        context.perspective === 'FABRICACION' ? context.trabajo : undefined,
        nextFilters,
      )
        .catch((requestError) => setError(
          mensajeErrorScm(requestError, 'No se pudieron cargar las jornadas del historial.'),
        ))
        .finally(() => setBusy(false));
    }
  }, [actorId, fetchJourneys, listFilters.fecha_operativa, listFilters.turno, listFilters.maquina_id, searchParams]);

  const loadFabricationOrderPage = useCallback(async (
    query = fabricationOrderPickerQuery,
    page = fabricationOrderPickerPage,
  ) => {
    if (!canViewFabricationOrders) return [];
    const request = ++fabricationOrderPickerRequestRef.current;
    const requestActorId = actorId;
    setFabricationOrderPickerState('loading');
    setFabricationOrderPickerError('');
    try {
      const payload = await listarOrdenesFabricacionScm({
        vista: 'resumen',
        q: query,
        estado: 'ELEGIBLES',
        orden: 'reciente',
        pagina: page,
        tamano: 25,
      });
      if (request !== fabricationOrderPickerRequestRef.current
        || requestActorId !== actorIdRef.current) return [];
      const orders = payload.items || [];
      setCatalogs((current) => ({ ...current, orders }));
      setFabricationOrderPickerPagination(payload.pagination || {
        page, page_size: 25, total: orders.length, total_pages: 1,
      });
      setFabricationOrderPickerState('ready');
      const nextOrder = orders.find(
        (item) => ['LIBERADA', 'PROGRAMADA', 'EN_EJECUCION'].includes(item.estado),
      ) || null;
      setWorkForm((current) => {
        if (current.orderId) return current;
        const nextRun = nextOrder?.corridas?.find(
          (item) => ['LIBERADA', 'EN_EJECUCION'].includes(item.estado),
        );
        return {
          ...current,
          orderId: nextOrder?.id || '',
          runId: nextRun?.id || '',
        };
      });
      if (nextOrder) {
        setSelectedFabricationOrderSnapshot((current) => current || nextOrder);
        setFabricationOrderPickerInputValue((current) => current || fabricationOrderLabel(nextOrder));
      }
      return orders;
    } catch (requestError) {
      if (request !== fabricationOrderPickerRequestRef.current
        || requestActorId !== actorIdRef.current) return [];
      setFabricationOrderPickerState('error');
      setFabricationOrderPickerError(mensajeErrorScm(
        requestError,
        'No se pudo consultar las OF para agregar el Trabajo. Reintenta la búsqueda.',
      ));
      return [];
    }
  }, [
    actorId,
    canViewFabricationOrders,
    fabricationOrderPickerPage,
    fabricationOrderPickerQuery,
  ]);

  useEffect(() => {
    if (!workCreateOpen) return undefined;
    const delay = fabricationOrderPickerQuery ? 250 : 0;
    const timer = window.setTimeout(() => {
      loadFabricationOrderPage();
    }, delay);
    return () => {
      window.clearTimeout(timer);
      fabricationOrderPickerRequestRef.current += 1;
    };
  }, [fabricationOrderPickerQuery, loadFabricationOrderPage, workCreateOpen]);

  const loadMoldCatalog = useCallback(async () => {
    if (!canViewFabricationOrders || typeof obtenerMoldes !== 'function') return [];
    try {
      const payload = await obtenerMoldes();
      const molds = Array.isArray(payload) ? payload : (payload?.items || []);
      setCatalogs((current) => ({ ...current, molds }));
      setMoldCatalogWarning('');
      return molds;
    } catch {
      setMoldCatalogWarning(
        'No se pudieron consultar los nombres de moldes; puedes buscar por código de molde u OF.',
      );
      return [];
    }
  }, [canViewFabricationOrders]);

  useEffect(() => {
    if (!isGlobalView) return undefined;
    let active = true;
    setBusy(true);
    setGlobalCatalogState('loading');
    setGlobalCatalogError('');
    setGlobalWorkerWarning('');
    setCatalogs({ orders: [], machines: [], allMachines: [], workers: [], molds: [] });
    Promise.allSettled([
      typeof obtenerMaquinas === 'function' ? obtenerMaquinas() : Promise.resolve([]),
      getTrabajadores({ rol: 'MAQUINISTA', activo: true }),
      canViewFabricationOrders && typeof obtenerMoldes === 'function'
        ? obtenerMoldes()
        : Promise.resolve([]),
    ]).then(([machinesResult, workersResult, moldResult]) => {
      if (!active) return;
      const essentialFailure = [machinesResult]
        .find((result) => result.status === 'rejected');
      if (essentialFailure) throw essentialFailure.reason;
      const machines = machinesResult.value || [];
      const workers = workersResult.status === 'fulfilled' ? (workersResult.value || []) : [];
      const moldPayload = moldResult.status === 'fulfilled' ? moldResult.value : [];
      const availableMachines = (machines || []).filter(isOperationalMachine);
      setCatalogs((current) => ({
        ...current,
        machines: availableMachines,
        allMachines: machines || [],
        workers: (workers || []).filter((item) => item.activo !== false),
        molds: Array.isArray(moldPayload) ? moldPayload : (moldPayload?.items || []),
      }));
      if (moldResult.status === 'rejected') {
        setMoldCatalogWarning(
          'No se pudieron cargar los nombres de moldes; se muestran los identificadores disponibles. Reintenta Actualizar para volver a consultar.',
        );
      } else setMoldCatalogWarning('');
      if (workersResult.status === 'rejected') {
        setGlobalWorkerWarning(
          'No se pudieron cargar los maquinistas; puedes asignarlos en cada trabajo. Reintenta Actualizar para volver a consultar.',
        );
      } else setGlobalWorkerWarning('');
      setGlobalCatalogState('ready');
    }).catch((requestError) => {
      if (!active) return;
      setGlobalCatalogState('error');
      setGlobalCatalogError(mensajeErrorScm(
        requestError,
        'No se pudieron cargar máquinas y maquinistas. Reintenta Actualizar antes de crear una OT.',
      ));
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [actorId, canViewFabricationOrders, globalReloadSignal, isGlobalView]);

  useEffect(() => {
    if (isGlobalView) return undefined;
    setBusy(true);
    journeySnapshotRef.current = false;
    setOts([]);
    setAssemblyOts([]);
    setCatalogs((current) => ({ ...current, machines: [], allMachines: [] }));
    let active = true;
    const currentJourneyContext = journeyContextFromSearch(
      new URLSearchParams(currentSearchSnapshotRef.current),
    );
    const initialFilters = {
      fecha_operativa: currentJourneyContext.fecha_operativa,
      turno: currentJourneyContext.turno,
      maquina_id: currentJourneyContext.maquina_id,
    };
    setListFilters(initialFilters);
    fetchJourneys(
      currentJourneyContext.perspective === 'FABRICACION'
        ? currentJourneyContext.ot : undefined,
      currentJourneyContext.perspective === 'FABRICACION'
        ? currentJourneyContext.trabajo : undefined,
      initialFilters,
    )
      .catch((requestError) => {
        if (active) setError(mensajeErrorScm(
          requestError, 'No se pudieron cargar jornadas y recursos.',
        ));
      })
      .finally(() => { if (active) setBusy(false); });
    Promise.all([
      getTrabajadores({ rol: 'MAQUINISTA', activo: true }),
      canViewFabricationOrders && typeof obtenerMoldes === 'function'
        ? loadMoldCatalog()
        : Promise.resolve([]),
    ])
      .then(([workers, moldPayload]) => {
        if (!active) return;
        const molds = Array.isArray(moldPayload)
          ? moldPayload
          : (moldPayload?.items || []);
        const activeWorkers = (workers || []).filter((item) => item.activo !== false);
        setCatalogs((current) => ({
          ...current,
          molds,
          workers: activeWorkers,
        }));
        setHeaderForm((current) => ({
          ...current,
          maquinista_predeterminado_id:
            current.maquinista_predeterminado_id || activeWorkers[0]?.id || '',
        }));
        setWorkForm((current) => ({
          ...current,
          orderId: current.orderId || '',
          runId: current.runId || '',
        }));
        setReliefForm((current) => ({
          ...current, workerId: current.workerId || activeWorkers[0]?.id || '',
        }));
      })
      .catch((requestError) => {
        if (active) setError(mensajeErrorScm(
          requestError, 'No se pudieron cargar maquinistas.',
        ));
      });
    return () => { active = false; };
  }, [actorId, canViewFabricationOrders, fetchJourneys, initialJourneyContext, isGlobalView, loadMoldCatalog]);

  useLayoutEffect(() => {
    const actorChanged = actorIdRef.current !== actorId;
    actorIdRef.current = actorId;
    if (actorChanged) {
      journeyRequestRef.current += 1;
      journeyContextRef.current = '';
      journeySnapshotRef.current = false;
      otDetailRequestRef.current += 1;
      otDetailContextRef.current = '';
      setOts([]);
      setAssemblyOts([]);
      setSelectedOtDetail(null);
      setSelectedOtDetailState('idle');
      setSelectedOtDetailError('');
      setSelectedOtId('');
      setSelectedWorkId('');
      setSelectedMangaId('');
      setAssemblyContextOtId('');
      setIdentityError('');
      fabricationOrderPickerRequestRef.current += 1;
      setWorkCreateOpen(false);
      setSelectedFabricationOrderSnapshot(null);
      setFabricationOrderPickerInputValue('');
      setFabricationOrderPickerQuery('');
      setFabricationOrderPickerPage(1);
      setFabricationOrderPickerPagination({ page: 1, page_size: 25, total: 0, total_pages: 1 });
      setFabricationOrderPickerState('idle');
      setFabricationOrderPickerError('');
      setFabricationOrderInputDirty(false);
      setWorkForm((current) => ({
        ...current, orderId: '', runId: '', quantities: {}, kgEdits: {},
      }));
      reliefRequestRef.current += 1;
      reliefPendingRef.current = false;
      replacementPrintJobsRef.current = [];
      setReplacementPrintJobs([]);
      setReliefRecoveryJobs([]);
      setReliefRecoveryMessages([]);
      setReliefNotice(null);
    }
  }, [actorId]);

  useEffect(() => {
    const changedWorkContext = selectedOtIdRef.current || selectedWorkIdRef.current;
    if (changedWorkContext && (
      selectedOtIdRef.current !== selectedOtId || selectedWorkIdRef.current !== selectedWorkId
    ) && reliefPendingRef.current) {
      reliefRequestRef.current += 1;
      reliefPendingRef.current = false;
      setBusy(false);
    }
    const currentReplacementJobs = replacementPrintJobsRef.current;
    const recoveryOrigin = currentReplacementJobs[0]?.relief_origin;
    if (currentReplacementJobs.length > 0 && recoveryOrigin) {
      setReliefRecoveryJobs((current) => mergePrintJobs(current, currentReplacementJobs));
      setReliefRecoveryMessages((current) => {
        const message = 'El relevo terminó; recupera las etiquetas en la cola central.';
        const key = `${recoveryOrigin.otId}|${recoveryOrigin.workId}|${message}`;
        if (current.some((item) => item.key === key)) return current;
        return [...current, { key, origin: recoveryOrigin, message }];
      });
    }
    selectedOtIdRef.current = selectedOtId;
    selectedWorkIdRef.current = selectedWorkId;
    setSelectedLabels([]);
    setSelectedRelief([]);
    replacementPrintJobsRef.current = [];
    setReplacementPrintJobs([]);
    setReliefNotice(null);
    setReliefDialogOpen(false);
    setReliefError('');
    setReliefForm((current) => ({ ...current, reason: '', confirmEmptyStickers: false }));
  }, [selectedOtId, selectedWorkId]);

  useEffect(() => {
    setReliefForm((current) => {
      const currentStillAvailable = reliefWorkers.some(
        (worker) => String(worker.id) === String(current.workerId),
      );
      if (currentStillAvailable) return current;
      return { ...current, workerId: reliefWorkers[0]?.id || '' };
    });
  }, [selectedWorkId, selectedRelief, catalogs.workers]);

  useEffect(() => {
    storeLastPendingPrintJob(printJob);
  }, [printJob]);

  useEffect(() => {
    if (isGlobalView) return undefined;
    const contextualOt = perspective === 'ENSAMBLE'
      ? assemblyContextOtId
      : selectedOtId;
    const syncingFromHistory = historySyncRef.current;
    historySyncRef.current = false;
    const replaceUrl = !identityNavigationRef.current;
    identityNavigationRef.current = false;
    // The history effect above updates identity state in a separate render.
    // Do not normalize the old state back into the URL during that render;
    // the following state commit will reconcile the complete URL context.
    if (syncingFromHistory) return;
    if (skipUrlSyncRef.current) {
      skipUrlSyncRef.current = false;
      return;
    }
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('fecha', listFilters.fecha_operativa);
      next.set('turno', listFilters.turno);
      next.set('modo', perspective === 'ENSAMBLE' ? 'armado' : 'fabricacion');
      const urlOt = contextualOt || explicitJourneyIdentityRef.current;
      if (urlOt) next.set('ot', urlOt);
      else next.delete('ot');
      if (perspective === 'FABRICACION' && selectedWorkId) next.set('trabajo', selectedWorkId);
      else next.delete('trabajo');
      if (perspective === 'FABRICACION' && selectedMangaId) next.set('manga', selectedMangaId);
      else next.delete('manga');
      if (listFilters.maquina_id) next.set('maquina_id', listFilters.maquina_id);
      else next.delete('maquina_id');
      const nextSearch = next.toString();
      lastObservedSearchRef.current = nextSearch;
      return nextSearch === current.toString() ? current : next;
    }, { replace: replaceUrl });
  }, [
    assemblyContextOtId,
    listFilters.fecha_operativa,
    listFilters.maquina_id,
    listFilters.turno,
    perspective,
    identityError,
    selectedOtId,
    selectedWorkId,
    selectedMangaId,
    isGlobalView,
    setSearchParams,
  ]);

  useEffect(() => {
    const journeyKey = `${actorId}|${listFilters.fecha_operativa}|${listFilters.turno}`;
    if (!listFilters.maquina_id || selectedFilteredOtId || identityError
      || suppressMachineAutoSelectionRef.current === journeyKey) return;
    const nextOt = filteredOts[0] || null;
    setSelectedOtId(nextOt?.public_id || '');
    setSelectedWorkId(nextOt?.trabajos_color?.[0]?.id || '');
    setSelectedMangaId('');
  }, [actorId, filteredOts, identityError, listFilters.fecha_operativa,
    listFilters.maquina_id, listFilters.turno, selectedFilteredOtId]);

  useEffect(() => {
    const request = ++planRequestRef.current;
    setDraftPlan(null);
    setPlanLoadedFor('');
    setPlanLoadError('');
    if (!workForm.orderId) {
      setPlanBusy(false);
      return undefined;
    }
    let active = true;
    setPlanBusy(true);
    obtenerPlanMangas(workForm.orderId)
      .then((payload) => {
        if (!active || request !== planRequestRef.current) return;
        setDraftPlan(payload.plan);
        setPlanLoadedFor(workForm.orderId);
        setWorkForm((current) => ({
          ...current,
          kgEdits: {},
          quantities: Object.fromEntries(
            (payload.plan?.lineas || []).map((line) => [line.id, line.saldo_un]),
          ),
        }));
      })
      .catch((requestError) => {
        if (active && request === planRequestRef.current) setPlanLoadError(mensajeErrorScm(
          requestError, 'No se pudo consultar la propuesta de mangas.',
        ));
      })
      .finally(() => { if (active && request === planRequestRef.current) setPlanBusy(false); });
    return () => { active = false; };
  }, [workForm.orderId, planReload]);

  useEffect(() => {
    if (!selectedOt?.public_id || !workForm.runId) {
      setContinuityCandidates([]);
      setSelectedContinuities([]);
      setContinuityError('');
      return undefined;
    }
    let active = true;
    setContinuityBusy(true);
    listarContinuidadesMangaPendientesScm(
      selectedOt.public_id, workForm.runId,
    )
      .then((payload) => {
        if (!active) return;
        const items = payload.items || [];
        setContinuityCandidates(items);
        setSelectedContinuities(items.map((item) => item.manga.public_id));
        setContinuityError('');
      })
      .catch((requestError) => {
        if (!active) return;
        setContinuityError(mensajeErrorScm(
          requestError,
          'No se pudieron consultar las continuidades. La lectura anterior sigue visible.',
        ));
      })
      .finally(() => { if (active) setContinuityBusy(false); });
    return () => { active = false; };
  }, [selectedOt?.public_id, workForm.runId, continuityReload]);

  const selectedWorkOrderId = selectedWork?.orden_fabricacion_id;
  const selectedWorkRunId = selectedWork?.corrida_fabricacion_id;
  const selectedWorkIsLegacy = Boolean(selectedWork?.legacy);

  useEffect(() => {
    if (!selectedWorkOrderId || selectedWorkIsLegacy) {
      selectedWorkPlanKeyRef.current = '';
      setSelectedWorkPlan(null);
      setSelectedWorkPlanError('');
      setMangaAllocation({ plan_linea_id: '', cantidad_un: '', motivo: '' });
      return undefined;
    }
    const planKey = `${selectedWorkOrderId}:${selectedWorkRunId || ''}`;
    if (selectedWorkPlanKeyRef.current !== planKey) setSelectedWorkPlan(null);
    selectedWorkPlanKeyRef.current = planKey;
    setSelectedWorkPlanError('');
    let active = true;
    obtenerPlanMangas(selectedWorkOrderId)
      .then((payload) => {
        if (!active) return;
        setSelectedWorkPlan(payload.plan);
        const firstLine = (payload.plan?.lineas || []).find(
          (line) => line.corrida_fabricacion_id === selectedWorkRunId,
        );
        setMangaAllocation({
          plan_linea_id: String(firstLine?.id || ''), cantidad_un: '', motivo: '',
        });
      })
      .catch((requestError) => {
        if (active) setSelectedWorkPlanError(mensajeErrorScm(
          requestError,
          'No se pudo consultar el plan del Trabajo. La lectura anterior sigue visible.',
        ));
      });
    return () => { active = false; };
  }, [selectedWorkOrderId, selectedWorkRunId, selectedWorkIsLegacy, selectedWorkPlanReload]);

  useEffect(() => {
    if (!selectedWorkOrderId || !selectedWorkId || selectedWorkIsLegacy) {
      setExtraRequests([]);
      setExtraRequestsError('');
      return;
    }
    loadExtraRequests(selectedWorkOrderId, selectedWorkId)
      .catch(() => {});
  }, [
    loadExtraRequests, selectedWorkId, selectedWorkIsLegacy, selectedWorkOrderId,
  ]);

  const refresh = useCallback(async () => {
    if (isGlobalView) {
      setGlobalReloadSignal((current) => current + 1);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await loadOts(selectedOtId, selectedWorkId);
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudo actualizar la jornada.'));
    } finally {
      setBusy(false);
    }
  }, [isGlobalView, loadOts, selectedOtId, selectedWorkId]);

  useEffect(() => {
    feedbackRetryRefs.current.refresh = refresh;
    feedbackRetryRefs.current.moldCatalog = loadMoldCatalog;
  }, [loadMoldCatalog, refresh]);

  const changeJourneyFilters = (nextFilters) => {
    const journeyChanged = nextFilters.fecha_operativa !== listFilters.fecha_operativa
      || nextFilters.turno !== listFilters.turno;
    if (journeyChanged) {
      // Editing the jornada starts a new consultation context. Clear the
      // previous document before the URL effect can carry its IDs forward.
      journeyRequestRef.current += 1;
      journeySnapshotRef.current = false;
      explicitJourneyIdentityRef.current = '';
      identityNavigationRef.current = false;
      setSelectedOtId('');
      setSelectedWorkId('');
      setSelectedMangaId('');
      setAssemblyContextOtId('');
      setIdentityError('');
      setError('');
      setJourneyWarnings({ FABRICACION: '', ENSAMBLE: '' });
      setCenterCatalogWarning('');
      setOts([]);
      setAssemblyOts([]);
      setCatalogs((current) => ({ ...current, machines: [], allMachines: [] }));
      // Clear the previous identity before the state-to-URL effect runs. The
      // next render writes the new jornada filters without briefly restoring
      // the old OT context from the URL.
      skipUrlSyncRef.current = true;
      ignoreHistorySyncRef.current = true;
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.set('fecha', nextFilters.fecha_operativa);
        next.set('turno', nextFilters.turno);
        next.set('modo', perspective === 'ENSAMBLE' ? 'armado' : 'fabricacion');
        next.delete('ot');
        next.delete('trabajo');
        next.delete('manga');
        if (nextFilters.maquina_id) next.set('maquina_id', nextFilters.maquina_id);
        else next.delete('maquina_id');
        lastObservedSearchRef.current = next.toString();
        return next;
      }, { replace: true });
      suppressMachineAutoSelectionRef.current = `${actorId}|${nextFilters.fecha_operativa}|${nextFilters.turno}`;
    }
    setListFilters(nextFilters);
  };

  const applyListFilters = async (event) => {
    event?.preventDefault();
    if (!listFilters.fecha_operativa || !listFilters.turno) {
      setError('Selecciona fecha y turno para actualizar el tablero.');
      return;
    }
    setBusy(true);
    setError('');
    const requestContext = `${actorId}|${listFilters.fecha_operativa}|${listFilters.turno}`;
    const journeyChanged = requestContext !== journeyContextRef.current;
    if (journeyChanged) {
      journeySnapshotRef.current = false;
      explicitJourneyIdentityRef.current = '';
      suppressMachineAutoSelectionRef.current = requestContext;
      setSelectedOtId('');
      setSelectedWorkId('');
      setSelectedMangaId('');
      setAssemblyContextOtId('');
      setIdentityError('');
    }
    try {
      await loadOts(
        journeyChanged ? '' : selectedOtId,
        journeyChanged ? '' : selectedWorkId,
        listFilters,
        {
          autoSelectFirst: !journeyChanged
            && suppressMachineAutoSelectionRef.current !== requestContext,
        },
      );
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudieron buscar las OT.'));
    } finally {
      setBusy(false);
    }
  };

  const changeJourneyPerspective = (nextPerspective) => {
    explicitJourneyIdentityRef.current = '';
    setPerspective(nextPerspective);
    if (nextPerspective === 'ENSAMBLE') setAssemblyContextOtId('');
  };

  const changeDailyBoardFilter = (nextFilter) => {
    setDailyBoardFilter(normalizeDailyBoardFilter(nextFilter));
  };

  useEffect(() => {
    if (skipDailyBoardUrlSyncRef.current) {
      skipDailyBoardUrlSyncRef.current = false;
      return;
    }
    const current = normalizeDailyBoardFilter(searchParams.get('ot_estado'));
    if (current === dailyBoardFilter && (dailyBoardFilter !== 'TODOS' || !searchParams.get('ot_estado'))) return;
    const next = new URLSearchParams(searchParams);
    if (dailyBoardFilter === 'TODOS') next.delete('ot_estado');
    else next.set('ot_estado', dailyBoardFilter);
    lastObservedSearchRef.current = next.toString();
    setSearchParams(next, { replace: true });
  }, [dailyBoardFilter, searchParams, setSearchParams]);

  const changeMachineFilter = (machineId) => {
    identityNavigationRef.current = true;
    explicitJourneyIdentityRef.current = '';
    suppressMachineAutoSelectionRef.current = '';
    setListFilters((current) => ({ ...current, maquina_id: machineId }));
    const nextOt = machineId
      ? ots.find((item) => String(machineIdFromOt(item)) === String(machineId))
      : ots[0];
    if (nextOt) {
      setSelectedOtId(nextOt.public_id);
      setSelectedWorkId(nextOt.trabajos_color?.[0]?.id || '');
      setSelectedMangaId('');
      setIdentityError('');
    } else {
      setSelectedOtId('');
      setSelectedWorkId('');
      setSelectedMangaId('');
      setIdentityError('');
    }
  };

  const resetDailyBoardFilters = () => {
    identityNavigationRef.current = true;
    skipUrlSyncRef.current = true;
    skipDailyBoardUrlSyncRef.current = true;
    ignoreHistorySyncRef.current = true;
    setDailyBoardFilter('TODOS');
    setListFilters((current) => ({ ...current, maquina_id: '' }));
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('maquina_id');
      next.delete('ot_estado');
      lastObservedSearchRef.current = next.toString();
      return next;
    }, { replace: true });
  };

  const createHeader = async (reviewedForm, operationId) => {
    const globalCreationReturnTo = isGlobalView
      ? `/produccion/ots-planta?${searchParams.toString()}`
      : '';
    if (!reviewedForm.maquina_id || !reviewedForm.fecha_operativa || !reviewedForm.turno) {
      throw new Error('Selecciona máquina, fecha y turno.');
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        fecha_operativa: reviewedForm.fecha_operativa,
        maquina_id: Number(reviewedForm.maquina_id),
        turno: reviewedForm.turno,
        ...(reviewedForm.maquinista_predeterminado_id ? {
          maquinista_predeterminado_id: Number(reviewedForm.maquinista_predeterminado_id),
        } : {}),
      };
      const result = await crearOtFabricacionScm(payload, operationId);
      const successMessage = `${result.ot.codigo_ot} creada como jornada de máquina, todavía sin color.`;
      setNotice(successMessage);
      const creationFilters = {
        fecha_operativa: reviewedForm.fecha_operativa,
        turno: reviewedForm.turno,
        maquina_id: '',
      };
      setCreationOpen(false);
      skipUrlSyncRef.current = true;
      setListFilters(creationFilters);
      setPerspective('FABRICACION');
      setSelectedOtId(result.ot.public_id);
      setSelectedWorkId('');
      setSelectedMangaId('');
      identityNavigationRef.current = true;
      const params = new URLSearchParams({
        fecha: creationFilters.fecha_operativa,
        turno: creationFilters.turno,
        modo: 'fabricacion',
        ot: result.ot.public_id,
        ...(globalCreationReturnTo ? { retorno: globalCreationReturnTo } : {}),
      });
      navigate('/produccion/ots-planta/trabajo?' + params.toString());
      try {
        await loadOts(result.ot.public_id, undefined, creationFilters);
      } catch {
        setNotice(`${successMessage} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudo crear la OT de máquina.'));
      throw requestError;
    } finally {
      setBusy(false);
    }
  };

  const createWork = async () => {
    if (!canAddColorWork) return;
    const assignments = kgAssignments
      .filter(({ model }) => model.valid && model.units > 0)
      .map(({ line, model }) => ({
        plan_linea_id: Number(line.id),
        cantidad_un: model.units,
      }));
    if (!selectedOt || !selectedRun || !selectedRunHasColor
      || !initialWorkWorker || (!assignments.length && !selectedContinuities.length)) {
      setError('Selecciona OT, color, maquinista y saldo nuevo o una manga abierta compatible.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await crearTrabajoColorScm(selectedOt.public_id, {
        corrida_fabricacion_id: selectedRun.id,
        maquinista_id: Number(initialWorkWorker.id),
        asignaciones: assignments,
        continuidad_manga_ids: selectedContinuities,
      });
      setNotice(
        `${result.trabajo_color.color || result.trabajo_color.codigo} agregado a ${selectedOt.codigo_ot}`
        + (selectedContinuities.length
          ? ` con ${selectedContinuities.length} manga(s) abierta(s), mismo QR y sin reimpresión.`
          : '.'),
      );
      try {
        await loadOts(selectedOt.public_id, result.trabajo_color.id);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
      setWorkWorkerOverride(null);
      setPlanReload((value) => value + 1);
      setWorkCreateOpen(false);
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudo agregar el Trabajo de color.'));
    } finally {
      setBusy(false);
    }
  };

  const recalculateDraftPlan = async () => {
    if (!workForm.orderId || planBusy || busy || !planConsulted || planLoadError) return;
    const request = ++planRequestRef.current;
    const hadPlan = Boolean(draftPlan);
    setPlanBusy(true);
    setError('');
    setPackagingBlocker(null);
    try {
      const result = await recalcularPlanMangas(workForm.orderId);
      if (request !== planRequestRef.current) return;
      setDraftPlan(result.plan);
      setWorkForm((current) => ({
        ...current,
        kgEdits: {},
        quantities: Object.fromEntries(
          result.plan.lineas.map((line) => [line.id, line.saldo_un]),
        ),
      }));
      setNotice(`Propuesta de mangas de ${selectedOrder?.codigo} ${hadPlan ? 'recalculada' : 'calculada'}. No se creó ninguna manga.`);
    } catch (requestError) {
      if (request !== planRequestRef.current) return;
      const blocker = packagingBlockerFromError(requestError);
      if (blocker) {
        setPackagingBlocker(blocker);
      } else {
        setError(mensajeErrorScm(requestError, 'No se pudo calcular la propuesta de mangas.'));
      }
    } finally {
      if (request === planRequestRef.current) setPlanBusy(false);
    }
  };

  const closeKgOt = async () => {
    if (!selectedOt) return;
    setBusy(true);
    setError('');
    try {
      await cambiarEstadoOtScm(selectedOt.public_id, 'cerrar', selectedOt.version);
      setNotice(`${selectedOt.codigo_ot}: cierre documental registrado en kg. No mueve stock.`);
      try { await loadOts(selectedOt.public_id, selectedWork?.id); }
      catch { setError('El cierre está confirmado. Actualice la consulta para ver el estado vigente.'); }
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudo confirmar el cierre. Revise los trabajos y tramos pendientes.'));
    } finally { setBusy(false); }
  };

  const transitionWork = async (action, reason = '') => {
    if (!selectedWork || selectedWork.legacy) return;
    setBusy(true);
    setError('');
    try {
      const result = await cambiarEstadoTrabajoColorScm(
        selectedWork.id, action, selectedWork.version, reason,
      );
      setNotice(
        `${result.trabajo_color.color || result.trabajo_color.codigo}: ${stateLabel(result.trabajo_color.estado)}.`,
      );
      setWorkActionDialog(null);
      setWorkActionReason('');
      try {
        await loadOts(selectedOt.public_id, selectedWork.id);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      const code = requestError.response?.data?.error?.code;
      setError(code === 'OT_WORK_ALREADY_RUNNING'
        ? `Pausa primero ${runningWork?.color || 'el trabajo en ejecución'} antes de iniciar otro color.`
        : mensajeErrorScm(requestError, 'No se pudo cambiar el estado del trabajo.'));
    } finally {
      setBusy(false);
    }
  };

  const submitWorkDialog = () => {
    if (workActionDialog?.action === 'anular' && !workActionReason.trim()) {
      setError('La anulación del trabajo requiere un motivo.');
      return;
    }
    transitionWork(workActionDialog.action, workActionReason);
  };

  const addMangas = async () => {
    if (
      !selectedWork || !mangaAllocation.plan_linea_id
      || Number(mangaAllocation.cantidad_un) <= 0
    ) {
      setError('Selecciona una salida y una cantidad positiva.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await agregarMangasTrabajoColorScm(selectedWork.id, {
        plan_linea_id: Number(mangaAllocation.plan_linea_id),
        cantidad_un: Number(mangaAllocation.cantidad_un),
      });
      setNotice(`${result.mangas.length} manga(s) agregadas a ${selectedWork.color}.`);
      setMangaAllocation((current) => ({ ...current, cantidad_un: '' }));
      try {
        await loadOts(selectedOt.public_id, selectedWork.id);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudieron agregar las mangas.'));
    } finally {
      setBusy(false);
    }
  };

  const requestExtraManga = async () => {
    if (
      !selectedOt || !selectedWork || !mangaAllocation.plan_linea_id
      || Number(mangaAllocation.cantidad_un) <= 0
      || !mangaAllocation.motivo.trim()
    ) {
      setError('La manga EXTRA requiere salida, cantidad y motivo.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await solicitarMangaExtraScm(selectedOt.public_id, {
        trabajo_color_id: selectedWork.id,
        plan_linea_id: Number(mangaAllocation.plan_linea_id),
        cantidad_un: Number(mangaAllocation.cantidad_un),
        motivo: mangaAllocation.motivo.trim(),
      });
      setNotice(`Solicitud EXTRA ${result.solicitud.id} enviada a aprobación.`);
      setMangaAllocation((current) => ({
        ...current, cantidad_un: '', motivo: '',
      }));
      try {
        await loadExtraRequests(selectedWorkOrderId, selectedWork.id);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudo solicitar la manga EXTRA.'));
    } finally {
      setBusy(false);
    }
  };

  const approveExtraManga = async (requestId) => {
    setBusy(true);
    setError('');
    try {
      const result = await aprobarMangaExtraScm(requestId);
      setNotice(`Solicitud aprobada: ${result.mangas.length} manga(s) EXTRA creadas.`);
      try {
        await Promise.all([
          loadOts(selectedOt.public_id, selectedWork.id),
          loadExtraRequests(selectedWorkOrderId, selectedWork.id),
        ]);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      setError(mensajeErrorScm(
        requestError,
        'No se aprobó la solicitud. Solicitante y aprobador deben ser personas distintas.',
      ));
    } finally {
      setBusy(false);
    }
  };

  const toggleReliefSelection = (id) => {
    setSelectedRelief((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      const manga = (selectedWork?.mangas || []).find((item) => item.public_id === id);
      const selectsOpen = manga?.estado === 'CONTINUIDAD_PENDIENTE';
      return [
        ...current.filter((itemId) => {
          const item = (selectedWork?.mangas || []).find(
            (candidate) => candidate.public_id === itemId,
          );
          return (item?.estado === 'CONTINUIDAD_PENDIENTE') === selectsOpen;
        }),
        id,
      ];
    });
  };

  const openReliefDialog = () => {
    setReliefError('');
    setTouchedFields({});
    setSelectedRelief([]);
    setReliefForm((current) => ({ ...current, reason: '', confirmEmptyStickers: false }));
    setReliefDialogOpen(true);
  };

  const closeReliefDialog = () => {
    if (busy) return;
    setReliefDialogOpen(false);
    setSelectedRelief([]);
    setReliefForm((current) => ({ ...current, reason: '', confirmEmptyStickers: false }));
    setReliefError('');
  };

  const recordReliefRecovery = (origin, jobs, message) => {
    const originJobs = jobs.map((job) => ({ ...job, relief_origin: origin }));
    if (originJobs.length) {
      setReliefRecoveryJobs((current) => mergePrintJobs(current, originJobs));
    }
    setReliefRecoveryMessages((current) => {
      const key = `${origin.otId}|${origin.workId}|${message}`;
      if (current.some((item) => item.key === key)) return current;
      return [...current, { key, origin, message }];
    });
  };

  const relieveWorker = async () => {
    if (!selectedWork || !reliefForm.workerId || !reliefForm.reason.trim()) {
      setReliefError('El relevo requiere maquinista y motivo.');
      return;
    }
    const transfersPrintedStickers = (selectedWork.mangas || []).some(
      (manga) => selectedRelief.includes(manga.public_id)
        && manga.estado === 'PREETIQUETADA',
    );
    if (transfersPrintedStickers && !reliefForm.confirmEmptyStickers) {
      setReliefError('Confirma que las mangas seleccionadas están vacías y los stickers no fueron utilizados.');
      return;
    }
    if (!reliefWorkers.some(
      (worker) => String(worker.id) === String(reliefForm.workerId),
    )) {
      setReliefError('El nuevo maquinista debe ser distinto del responsable actual.');
      return;
    }
    const requestId = ++reliefRequestRef.current;
    const requestActorId = actorId;
    const requestOtId = selectedOt.public_id;
    const requestWorkId = selectedWork.id;
    const requestOrigin = {
      actorId: requestActorId,
      otId: requestOtId,
      otCode: selectedOt.codigo_ot || requestOtId,
      workId: requestWorkId,
      workCode: selectedWork.codigo || requestWorkId,
      color: selectedWork.color || '',
    };
    const isCurrentRequest = () => requestId === reliefRequestRef.current
      && actorIdRef.current === requestActorId
      && selectedOtIdRef.current === requestOtId
      && selectedWorkIdRef.current === requestWorkId;
    reliefPendingRef.current = true;
    setBusy(true);
    setReliefError('');
    try {
      const result = await reasignarMangasTrabajoColorScm(selectedWork.id, {
        trabajador_id: Number(reliefForm.workerId),
        motivo: reliefForm.reason.trim(),
        version: selectedWork.version,
        manga_ids: selectedRelief,
        ...(selectedOpenRelief ? { manga_abierta: true } : {}),
        ...(transfersPrintedStickers ? { confirmacion_stickers_vacios: true } : {}),
      });
      const replacementJobs = result.trabajos_impresion_reemplazo || [];
      if (!isCurrentRequest()) {
        if (actorIdRef.current === requestActorId) {
          recordReliefRecovery(
            requestOrigin,
            replacementJobs,
            replacementJobs.length
              ? 'El relevo terminó; recupera las etiquetas en la cola central.'
              : 'El relevo terminó fuera de esta hoja; revisa la OT y el Trabajo de origen.',
          );
        }
        return;
      }
      const replacementJobsWithOrigin = replacementJobs.map((job) => ({
        ...job,
        relief_origin: requestOrigin,
      }));
      const nextReplacementJobs = mergePrintJobs(
        replacementPrintJobsRef.current,
        replacementJobsWithOrigin,
      );
      replacementPrintJobsRef.current = nextReplacementJobs;
      setReplacementPrintJobs(nextReplacementJobs);
      const replacementLabelCount = replacementJobs.reduce(
        (total, job) => total + (job.labels?.length || 0), 0,
      );
      const reliefSuccessMessage = selectedOpenRelief
        ? `${result.asignacion.trabajador} continúa ${result.mangas.length} manga(s) incompleta(s). Misma manga y QR; no se imprime otra preetiqueta.`
        : (
          `${result.asignacion.trabajador} quedó como responsable.`
          + (result.mangas.length
            ? ` ${result.mangas.length} sticker(s) pendiente(s) transferidos.`
            : ' Sin transferencia de stickers.')
          + (replacementLabelCount
            ? ` Reimprime ${replacementLabelCount} preetiqueta(s) de reemplazo.`
            : '')
        );
      setReliefNotice({ origin: requestOrigin, message: reliefSuccessMessage });
      setSelectedRelief([]);
      setReliefForm((current) => ({
        ...current, reason: '', confirmEmptyStickers: false,
      }));
      setReliefDialogOpen(false);
      try {
        await loadOts(selectedOt.public_id, selectedWork.id);
      } catch {
        if (isCurrentRequest()) {
          setReliefNotice((current) => current ? {
            ...current,
            message: `${current.message} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`,
          } : current);
        }
      }
    } catch (requestError) {
      if (isCurrentRequest()) {
        setReliefError(requestError?.response
          ? mensajeErrorScm(requestError, 'No se pudo registrar el relevo.')
          : 'Resultado no confirmado. Revisa el Trabajo de origen y la cola central; no reenvíes el relevo automáticamente.');
      } else if (!requestError?.response && actorIdRef.current === requestActorId) {
        recordReliefRecovery(
          requestOrigin,
          [],
          'Resultado no confirmado; revisa el Trabajo y la cola central de impresión. No reenvíes el relevo automáticamente.',
        );
      }
    } finally {
      if (isCurrentRequest()) {
        reliefPendingRef.current = false;
        setBusy(false);
      }
    }
  };

  const copyPrintJobId = async (printJobId) => {
    const value = String(printJobId || '').trim();
    if (!value) return;
    try {
      if (globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(value);
      } else {
        const input = document.createElement('textarea');
        input.value = value;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        input.remove();
      }
      setNotice(`ID ${value} copiado.`);
    } catch {
      setError('No se pudo copiar el ID. Selecciónalo manualmente.');
    }
  };

  const openPrintJobPreview = (printJobId) => {
    const previewUrl = buildScmPrelabelPreviewUrl(printJobId);
    globalThis.open(previewUrl, '_blank', 'noopener,noreferrer');
  };

  const generateLabels = async () => {
    if (busy || !selectedLabels.length) return;
    const selection = JSON.stringify([actorId, selectedWork.id, selectedLabels]);
    if (prelabelRequest.current?.selection !== selection) {
      prelabelRequest.current = { selection, id: crypto.randomUUID() };
    }
    const isCurrentWork = () => selectedWorkIdRef.current === selectedWork.id
      && actorIdRef.current === actorId;
    setGeneratingPrelabels(true);
    setError('');
    try {
      const result = await generarEtiquetasPrepesaje(selectedLabels, prelabelRequest.current.id);
      if (actorIdRef.current !== actorId) return;
      prelabelRequest.current = null;
      setPrintJob(result);
      if (!isCurrentWork()) return;
      setNotice(selectedLabels.length === 1
        ? 'Preetiqueta generada y pendiente de impresión.'
        : `${selectedLabels.length} preetiquetas generadas en un trabajo pendiente de impresión.`);
      setSelectedLabels([]);
      try {
        await loadOts(selectedOt.public_id, selectedWork.id);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      if (isCurrentWork()) setError(requestError?.response
        ? mensajeErrorScm(requestError, 'No se generaron las preetiquetas.')
        : 'No se pudo confirmar la generación. Vuelve a intentar con la misma selección para recuperar el trabajo.');
    } finally {
      setGeneratingPrelabels(false);
    }
  };

  const submitMangaAction = async () => {
    if (!mangaActionDialog || !mangaActionReason.trim()) {
      setError('Indica el motivo de la acción.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (mangaActionDialog.type === 'annul') {
        await anularMangaScm(mangaActionDialog.manga.public_id, mangaActionReason.trim());
        setNotice(`${mangaActionDialog.manga.codigo} anulada; el cupo volvió al trabajo.`);
      } else {
        const result = await reemplazarEtiquetaScm(
          mangaActionDialog.manga.etiqueta_vigente.public_id,
          mangaActionReason.trim(),
        );
        setPrintJob({ ...result, labels: [result.label] });
        setNotice(
          `Trabajo ${result.print_job_id}: etiqueta generada y pendiente de impresión.`,
        );
      }
      setMangaActionDialog(null);
      setMangaActionReason('');
      try {
        await loadOts(selectedOt.public_id, selectedWork.id);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se completó la acción de manga.'));
    } finally {
      setBusy(false);
    }
  };

  const openWeighing = async (manga, invoker = null) => {
    if (!canViewWeighing) {
      setIdentityError('La consulta de Manga/Pesaje requiere la capacidad MANGA_PESAJE_VER.');
      return;
    }
    weighingInvokerRef.current = invoker || null;
    mangaOpenRequestedRef.current = true;
    identityNavigationRef.current = true;
    setSelectedMangaId(manga.public_id);
    setWeighingBusy(true);
    setError('');
    try {
      const [detailResult, targetsResult] = await Promise.allSettled([
        obtenerPesajeMangaScm(manga.public_id),
        canReattributeManga && !manga.regularizado
          ? listarOtScm(
            selectedWork?.orden_fabricacion_id,
            'FABRICACION',
            { maquina_id: selectedOt?.maquina_id },
          )
          : Promise.resolve({ items: [] }),
      ]);
      if (detailResult.status === 'rejected') throw detailResult.reason;
      const detail = detailResult.value;
      const targetPayload = targetsResult.status === 'fulfilled'
        ? targetsResult.value
        : { items: [] };
      setAssignmentCorrectionTargets((targetPayload.items || []).flatMap(
        (ot) => (ot.trabajos_color || [])
          .filter((work) => ['PLANIFICADO', 'EN_EJECUCION', 'PAUSADO'].includes(work.estado))
          .map((work) => ({
            ...work,
            otCodigo: ot.codigo_ot || ot.codigo,
            otId: ot.public_id,
          })),
      ));
      setWeighingDialog({ manga, detail });
      setCorrectionForm({
        peso_bruto_kg: detail.vigente?.peso_bruto_kg || '',
        tara_kg: detail.vigente?.tara_kg || '',
        cantidad_confirmada: detail.vigente?.cantidad_confirmada || '',
        motivo: '',
      });
      setAnnulmentForm({ motivo: '', evidencia: '' });
      setReopeningForm({ tipo_reapertura: '', motivo: '', evidencia: '' });
      setAssignmentCorrectionForm({
        destinoTrabajoId: '', destinoAsignacionId: '', motivo: '', operationId: '',
      });
      setTouchedFields({});
      setAssignmentCorrectionPreview(null);
      if (canReattributeManga && targetsResult.status === 'rejected') {
        setPersistentNotice('Se abrió la manga, pero no se pudieron cargar los Trabajos destino. Reintenta al volver a abrirla.');
      }
    } catch (requestError) {
      mangaOpenRequestedRef.current = false;
      setError(mensajeErrorScm(requestError, 'No se pudo consultar el pesaje.'));
    } finally {
      setWeighingBusy(false);
    }
  };

  const closeWeighing = () => {
    mangaOpenRequestedRef.current = false;
    const invoker = weighingInvokerRef.current;
    const invokerLabel = weighingDialog?.manga?.codigo
      ? `Ver pesaje de ${weighingDialog.manga.codigo}` : '';
    focusAfterWeighingRef.current = invoker
      ? { type: 'invoker', element: invoker, label: invokerLabel, workId: selectedWorkId }
      : { type: 'work', workId: selectedWorkId };
    setWeighingDialog(null);
    setSelectedMangaId('');
  };

  useLayoutEffect(() => {
    if (weighingDialog || !focusAfterWeighingRef.current) return undefined;
    const focusTarget = focusAfterWeighingRef.current;
    if (focusTarget.workId && focusTarget.workId !== selectedWorkId) {
      focusAfterWeighingRef.current = null;
      return undefined;
    }
    let cancelled = false;
    const restoreFocus = () => {
      if (cancelled || focusAfterWeighingRef.current !== focusTarget) return;
      const currentWorkDetail = document.querySelector('[data-testid="ot-work-detail"]');
      if (focusTarget.type === 'invoker') {
        const currentInvoker = focusTarget.element && document.contains(focusTarget.element)
          ? focusTarget.element
          : (focusTarget.label
            ? document.querySelector(`[aria-label="${focusTarget.label}"]`) : null);
        if (currentInvoker) {
          currentInvoker.focus();
          focusAfterWeighingRef.current = null;
        } else if (currentWorkDetail) {
          currentWorkDetail.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
          currentWorkDetail.focus?.({ preventScroll: true });
          focusAfterWeighingRef.current = null;
        }
        return;
      }
      if (currentWorkDetail) {
        currentWorkDetail.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        currentWorkDetail.focus?.({ preventScroll: true });
        focusAfterWeighingRef.current = null;
      }
    };
    const frame = globalThis.requestAnimationFrame?.(restoreFocus);
    if (frame == null) restoreFocus();
    return () => {
      cancelled = true;
      if (frame != null) globalThis.cancelAnimationFrame?.(frame);
    };
  }, [selectedWorkId, weighingDialog]);

  useEffect(() => {
    if (!weighingDialog) return;
    const documentNode = weighingDocumentRef.current;
    let cancelled = false;
    const focusDocument = () => {
      if (cancelled || !documentNode || !document.contains(documentNode)) return;
      documentNode?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      documentNode?.querySelector?.('#manga-weighing-document-title')?.focus?.();
    };
    const frame = globalThis.requestAnimationFrame?.(focusDocument);
    if (frame == null) focusDocument();
    return () => {
      cancelled = true;
      if (frame != null) globalThis.cancelAnimationFrame?.(frame);
    };
  }, [weighingDialog]);

  // A shared/bookmarked URL can reopen the same weighing document after a
  // reload. Do not substitute another manga when the requested identity is
  // absent; keep the URL and expose the explicit identity error instead.
  useEffect(() => {
    if (!selectedWork) {
      if (weighingDialog) {
        setWeighingDialog(null);
      }
      mangaOpenRequestedRef.current = false;
      return;
    }
    if (!selectedMangaId) {
      // Back/Forward may remove manga before the document state commits.
      // Release the guard so a later Forward can retry the explicit URL.
      mangaOpenRequestedRef.current = false;
    }
    const documentBelongsToWork = weighingDialog?.manga?.trabajo_color_actual_id
      ? weighingDialog.manga.trabajo_color_actual_id === selectedWork.id
      : workWeighingRows(selectedWork).some((item) => item.public_id === selectedMangaId);
    if (weighingDialog && (!selectedMangaId
      || weighingDialog.manga?.public_id !== selectedMangaId
      || !documentBelongsToWork)) {
      setWeighingDialog(null);
      mangaOpenRequestedRef.current = false;
      return;
    }
    if (!selectedMangaId || weighingDialog || mangaOpenRequestedRef.current) return;
    if (!canViewWeighing) {
      setIdentityError('La consulta de Manga/Pesaje requiere la capacidad MANGA_PESAJE_VER.');
      return;
    }
    const manga = workWeighingRows(selectedWork).find(
      (item) => item.public_id === selectedMangaId,
    );
    if (!manga) {
      setIdentityError(`La manga solicitada (${selectedMangaId}) no pertenece al Trabajo seleccionado.`);
      return;
    }
    openWeighing(manga);
  }, [canViewWeighing, selectedMangaId, selectedWork, weighingDialog]);

  const previewAssignmentCorrection = async () => {
    if (!weighingDialog?.manga?.public_id || !assignmentCorrectionForm.destinoTrabajoId) {
      setError('Selecciona el Trabajo destino para revisar compatibilidad.');
      return;
    }
    setWeighingBusy(true);
    setError('');
    try {
      const result = await previsualizarCorreccionAsignacionMangaScm(
        weighingDialog.manga.public_id,
        assignmentCorrectionForm.destinoTrabajoId,
        assignmentCorrectionForm.destinoAsignacionId || undefined,
      );
      setAssignmentCorrectionPreview(result);
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudo revisar la compatibilidad.'));
      setAssignmentCorrectionPreview(null);
    } finally {
      setWeighingBusy(false);
    }
  };

  const applyAssignmentCorrection = async () => {
    if (!weighingDialog?.manga?.public_id || !assignmentCorrectionPreview?.puede_aplicar
      || !assignmentCorrectionForm.destinoAsignacionId || !assignmentCorrectionForm.motivo.trim()) {
      setError('Confirma compatibilidad, asignación destino y motivo.');
      return;
    }
    setWeighingBusy(true);
    setError('');
    const operationId = assignmentCorrectionForm.operationId || crypto.randomUUID();
    setAssignmentCorrectionForm((current) => ({ ...current, operationId }));
    try {
      const result = await corregirAsignacionTrabajoMangaScm(weighingDialog.manga.public_id, {
        destino_trabajo_ot_id: assignmentCorrectionForm.destinoTrabajoId,
        destino_asignacion_id: assignmentCorrectionForm.destinoAsignacionId,
        version: weighingDialog.detail.manga_version,
        motivo: assignmentCorrectionForm.motivo.trim(),
      }, operationId);
      closeWeighing();
      setAssignmentCorrectionPreview(null);
      setNotice(
        `Corrección ${result.correccion.id} aplicada. Se conservaron manga, QR, pesajes y saldo KG. No continúes con el rótulo anterior; coordina su actualización según el procedimiento del piloto.`,
      );
      try {
        await loadOts(selectedOt?.public_id, selectedWork?.id);
      } catch {
        setPersistentNotice(
          `Corrección ${result.correccion.id} aplicada. La vista quedó pendiente de actualizar; usa Recargar y no continúes con el rótulo anterior hasta coordinar su actualización.`,
        );
      }
    } catch (requestError) {
      const status = requestError?.response?.status;
      const code = requestError?.response?.data?.error?.code;
      if (status === 409 && code === 'VERSION_CONFLICT') {
        try {
          const detail = await obtenerPesajeMangaScm(weighingDialog.manga.public_id);
          setWeighingDialog((current) => (current ? { ...current, detail } : current));
        } catch {
          // El mensaje conserva la instrucción de recargar aunque falle esta recuperación.
        }
        setAssignmentCorrectionPreview(null);
        setAssignmentCorrectionForm((current) => ({ ...current, operationId: '' }));
        setError('La manga cambió mientras confirmabas. Recargamos su versión; revisa otra vez la compatibilidad antes de aplicar.');
      } else {
        if (status >= 400 && status < 500 && ![408, 429].includes(status)) {
          setAssignmentCorrectionPreview(null);
          setAssignmentCorrectionForm((current) => ({ ...current, operationId: '' }));
        }
        setError(mensajeErrorScm(requestError, 'No se pudo aplicar la corrección. Revisa el conflicto y vuelve a previsualizar.'));
      }
    } finally {
      setWeighingBusy(false);
    }
  };

  const refreshWeighing = async () => {
    if (!weighingDialog) return;
    const detail = await obtenerPesajeMangaScm(weighingDialog.manga.public_id);
    setWeighingDialog((current) => ({ ...current, detail }));
  };

  const requestWeighingCorrection = async () => {
    const original = weighingDialog?.detail?.original;
    if (!original || !correctionForm.motivo.trim()) {
      setError('La corrección requiere un motivo.');
      return;
    }
    setWeighingBusy(true);
    setError('');
    try {
      await solicitarCorreccionPesajeScm(original.public_id, {
        proposed: {
          peso_bruto_kg: correctionForm.peso_bruto_kg,
          tara_kg: correctionForm.tara_kg,
          cantidad_confirmada: correctionForm.cantidad_confirmada,
        },
        motivo: correctionForm.motivo.trim(),
      });
      setCorrectionForm((current) => ({ ...current, motivo: '' }));
      setNotice('Corrección solicitada. Debe aprobarla otro actor autorizado.');
      try {
        await refreshWeighing();
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      setError(mensajeErrorScm(requestError, 'No se pudo solicitar la corrección.'));
    } finally {
      setWeighingBusy(false);
    }
  };

  const approveWeighingCorrection = async (correctionId) => {
    setWeighingBusy(true);
    setError('');
    try {
      const result = await aprobarCorreccionPesajeScm(correctionId, {
        motivo_aprobacion: 'Validación de Jefe de Producción',
      });
      setPrintJob({ print_job_id: result.print_job_id, labels: [result.post_label] });
      setNotice('Corrección aplicada; la nueva etiqueta final quedó lista para imprimir.');
      try {
        await refreshWeighing();
        await loadOts(selectedOt.public_id, selectedWork.id);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      setError(mensajeErrorScm(
        requestError, 'No se aprobó. Usa un actor autorizado distinto del solicitante.',
      ));
    } finally {
      setWeighingBusy(false);
    }
  };

  const annulWeighing = async () => {
    const original = weighingDialog?.detail?.original;
    if (!original || !annulmentForm.motivo.trim()) {
      setError('La anulación requiere un motivo.');
      return;
    }
    setWeighingBusy(true);
    setError('');
    try {
      await anularPesajeScm(original.public_id, {
        motivo: annulmentForm.motivo.trim(),
        evidencia: annulmentForm.evidencia.trim() || null,
      });
      setNotice('Pesaje anulado; los QR quedaron invalidados y el cupo volvió al trabajo.');
      try {
        await refreshWeighing();
        await loadOts(selectedOt.public_id, selectedWork.id);
      } catch {
        setNotice((current) => `${current} Aplicado, pero no actualizado. Usa Actualizar; no reenvíes la acción.`);
      }
    } catch (requestError) {
      const code = requestError.response?.data?.error?.code;
      setError(code === 'RECEIPT_REVERSAL_REQUIRED'
        ? 'La manga ya ingresó a Almacén. Aprueba primero la reversa de recepción.'
        : mensajeErrorScm(requestError, 'No se pudo anular el pesaje.'));
    } finally {
      setWeighingBusy(false);
    }
  };

  const reopenManga = async () => {
    if (!weighingDialog?.detail?.vigente
      || !reopeningForm.tipo_reapertura || !reopeningForm.motivo.trim()) {
      setError('Seleccione el tipo de reapertura e indique un motivo.');
      return;
    }
    setWeighingBusy(true);
    setError('');
    try {
      await reabrirMangaScm(weighingDialog.manga.public_id, {
        version: weighingDialog.detail.manga_version,
        tipo_reapertura: reopeningForm.tipo_reapertura,
        motivo: reopeningForm.motivo.trim(),
        evidencia: reopeningForm.evidencia.trim() || null,
      });
      const continuedFilling = reopeningForm.tipo_reapertura === 'CONTINUAR_LLENADO';
      const retainedNet = weighingDialog.detail.vigente.peso_fisico_neto_kg;
      closeWeighing();
      setReopeningForm({ tipo_reapertura: '', motivo: '', evidencia: '' });
      setNotice(
        continuedFilling
          ? `${weighingDialog.manga.codigo} reabierta para continuar llenado. ${retainedNet} kg quedan como línea base; conserva su QR y cupo. Retire la etiqueta final anterior.`
          : `${weighingDialog.manga.codigo} reabierta por cierre accidental. El peso anterior queda solo en el historial; conserva su QR y cupo. Retire la etiqueta final anterior.`,
      );
      try {
        await loadOts(selectedOt.public_id, selectedWork.id);
      } catch {
        setError(
          'La manga sí fue reabierta, pero no se pudo refrescar la OT. Use Actualizar antes de continuar.',
        );
      }
    } catch (requestError) {
      const code = requestError.response?.data?.error?.code;
      setError(code === 'RECEIPT_REVERSAL_REQUIRED'
        ? 'La manga ya ingresó a Almacén. Aprueba primero la reversa de recepción.'
        : mensajeErrorScm(requestError, 'No se pudo reabrir la manga.'));
    } finally {
      setWeighingBusy(false);
    }
  };

  const selectOrder = (orderId) => {
    planRequestRef.current += 1;
    setDraftPlan(null);
    setPlanLoadedFor('');
    setPlanLoadError('');
    setPackagingBlocker(null);
    setFabricationOrderInputDirty(false);
    const order = catalogs.orders.find((item) => item.id === orderId);
    setSelectedFabricationOrderSnapshot(order || null);
    const run = order?.corridas?.find(
      (item) => ['LIBERADA', 'EN_EJECUCION'].includes(item.estado),
    );
    setFabricationOrderPickerInputValue(order ? fabricationOrderLabel(order) : '');
    setWorkForm((current) => ({
      ...current, orderId, runId: run?.id || '', quantities: {}, kgEdits: {},
    }));
  };

  const openMachineCard = (card) => {
    if (!card.ot) {
      setHeaderForm((current) => ({
        ...current,
        fecha_operativa: listFilters.fecha_operativa,
        turno: listFilters.turno,
        maquina_id: card.machine.id,
      }));
      setError('');
      setIdentityError('');
      setCreationOpen(true);
      return;
    }
    identityNavigationRef.current = true;
    setSelectedOtId(card.ot.public_id);
    setIdentityError('');
    if (isLanding) {
      const params = new URLSearchParams({
        fecha: listFilters.fecha_operativa,
        turno: listFilters.turno,
        modo: 'fabricacion',
        ot: card.ot.public_id,
        ...(card.activeWork?.id ? { trabajo: card.activeWork.id } : {}),
        retorno: boardReturnUrl,
      });
      navigate('/produccion/ots-planta/trabajo?' + params.toString());
      return;
    }
    setSelectedWorkId(card.activeWork?.id || card.ot.trabajos_color?.[0]?.id || '');
    setSelectedMangaId('');
    setListFilters((current) => ({ ...current, maquina_id: card.machine.id }));
    globalThis.requestAnimationFrame?.(() => {
      detailRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    });
  };

  const prelabelButtonText = selectedLabels.length
    ? `Generar ${selectedLabels.length} preetiqueta${selectedLabels.length > 1 ? 's' : ''}`
    : 'Generar preetiquetas';
  const overviewParams = new URLSearchParams({
    fecha: listFilters.fecha_operativa,
    turno: listFilters.turno,
    modo: perspective === 'ENSAMBLE' ? 'armado' : 'fabricacion',
  });
  const safeRequestedReturn = safePlantReturn(searchParams.get('retorno'));
  const overviewUrl = safeRequestedReturn
    ? safeRequestedReturn
    : `/produccion/ots-planta?${overviewParams.toString()}`;

  const dailyBoardParams = new URLSearchParams({
    fecha: listFilters.fecha_operativa,
    turno: listFilters.turno,
    modo: perspective === 'ENSAMBLE' ? 'armado' : 'fabricacion',
  });
  if (listFilters.maquina_id) dailyBoardParams.set('maquina_id', listFilters.maquina_id);
  if (dailyBoardFilter !== 'TODOS') dailyBoardParams.set('ot_estado', dailyBoardFilter);
  copyGlobalQuery(searchParams, dailyBoardParams);
  const dailyBoardUrl = `/produccion/ots-planta?${dailyBoardParams.toString()}`;
  const globalIndexParams = new URLSearchParams({
    vista: 'todas',
    fecha: listFilters.fecha_operativa,
    turno: listFilters.turno,
    modo: perspective === 'ENSAMBLE' ? 'armado' : 'fabricacion',
    return_to: dailyBoardUrl,
  });
  if (listFilters.maquina_id) globalIndexParams.set('maquina_id', listFilters.maquina_id);
  if (dailyBoardFilter !== 'TODOS') globalIndexParams.set('ot_estado', dailyBoardFilter);
  copyGlobalQuery(searchParams, globalIndexParams);
  const globalIndexUrl = `/produccion/ots-planta?${globalIndexParams.toString()}`;
  const safeBoardReturn = safePlantReturn(searchParams.get('return_to'));
  const boardReturnParams = new URLSearchParams(safeBoardReturn ? safeBoardReturn.split('?')[1] : '');
  boardReturnParams.set('fecha', listFilters.fecha_operativa);
  boardReturnParams.set('turno', listFilters.turno);
  boardReturnParams.set('modo', perspective === 'ENSAMBLE' ? 'armado' : 'fabricacion');
  if (listFilters.maquina_id) boardReturnParams.set('maquina_id', listFilters.maquina_id);
  else boardReturnParams.delete('maquina_id');
  if (dailyBoardFilter !== 'TODOS') boardReturnParams.set('ot_estado', dailyBoardFilter);
  else boardReturnParams.delete('ot_estado');
  copyGlobalQuery(searchParams, boardReturnParams);
  const boardReturnUrl = `/produccion/ots-planta?${boardReturnParams.toString()}`;
  const DailyBoardSurface = isDetail ? Box : Paper;
  const FabricationSurface = isDetail ? Paper : Box;
  const recoveryJobGroups = reliefRecoveryJobs.reduce((groups, job) => {
    const origin = job.relief_origin || {};
    const key = `${origin.otId || ''}|${origin.workId || ''}`;
    const current = groups.get(key) || { origin, jobs: [] };
    current.jobs = [...current.jobs, job];
    groups.set(key, current);
    return groups;
  }, new Map());
  const mangaList = selectedWork && (
    <>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={1}
        alignItems={{ md: 'center' }}
        sx={{ mb: 1.5 }}
      >
        <Typography fontWeight={850} sx={{ flex: 1 }}>
          Mangas de {selectedWork.color}
        </Typography>
        {canPrelabel && eligibleLabelIds.length > 1 && (
          <FormControlLabel
            control={<Checkbox
              size="small"
              checked={selectedLabels.length === eligibleLabelIds.length}
              indeterminate={selectedLabels.length > 0 && selectedLabels.length < eligibleLabelIds.length}
              disabled={busy}
              onChange={(_, checked) => setSelectedLabels(checked ? eligibleLabelIds : [])}
            />}
            label="Seleccionar todas las mangas pendientes"
          />
        )}
        {canPrelabel && (
          <Button
            variant="contained"
            startIcon={<PrintOutlinedIcon />}
            disabled={busy || !selectedLabels.length}
            onClick={generateLabels}
          >
            {prelabelButtonText}
          </Button>
        )}
        <Button
          component={RouterLink}
          to="/control/impresion-etiquetas"
          variant="outlined"
          size="small"
        >
          Recuperar etiquetas
        </Button>
      </Stack>
      <MangaTable
        work={selectedWork}
        canPrelabel={canPrelabel && !busy}
        canAnnulManga={canAnnulManga}
        canReplaceLabel={canReplaceLabel}
        canViewWeighing={canViewWeighing}
        canReattributeManga={canReattributeManga}
        canCloseControl={can('MANGA_FINALIZAR_PARCIAL')}
        onControlClosed={() => loadOts(selectedOtId, selectedWorkId)}
        selectedLabels={selectedLabels}
        onToggleLabel={(id) => setSelectedLabels((current) => (
          current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
        ))}
        onAnnul={(manga) => {
          setMangaActionReason('');
          setMangaActionDialog({ type: 'annul', manga });
        }}
        onReplace={(manga) => {
          setMangaActionReason('');
          setMangaActionDialog({ type: 'replace', manga });
        }}
        onWeighing={openWeighing}
        weighingBusy={weighingBusy}
      />
    </>
  );

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title={isDetail
          ? (selectedOt?.codigo_ot || selectedOtSummary?.codigo_ot || 'Hoja de OT')
          : 'OTs de planta'}
        description={isDetail && (selectedOt || selectedOtSummary)
          ? `${machineNameFromOt(selectedOt || selectedOtSummary)} · ${(selectedOt || selectedOtSummary).fecha_operativa} · turno ${stateLabel((selectedOt || selectedOtSummary).turno)}`
          : 'Consulta el turno completo y continúa el trabajo desde Máquinas o Centros de Armado sin mezclar sus responsabilidades.'}
        actions={(
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {!isDetail && canCreateOt && (isGlobalView || perspective === 'FABRICACION') && (
              <Button
                startIcon={<AddOutlinedIcon />}
                variant="contained"
                disabled={isGlobalView && (busy || globalCatalogState !== 'ready')}
                onClick={() => {
                  setError('');
                  setHeaderForm((current) => ({
                    ...current,
                    fecha_operativa: listFilters.fecha_operativa,
                    turno: listFilters.turno,
                    maquina_id: '',
                  }));
                  setCreationOpen(true);
                }}
              >
                Nueva OT
              </Button>
            )}
            {isDetail && (
              <Button
                component={RouterLink}
                to={overviewUrl}
                startIcon={<ArrowBackIcon />}
                variant="outlined"
              >
                Volver a OTs de planta
              </Button>
            )}
            <Button startIcon={<RefreshIcon />} variant="outlined" onClick={refresh}>
              Actualizar
            </Button>
          </Stack>
        )}
      />
      {!isDetail && (
        <ToggleButtonGroup
          exclusive
          size="small"
          value={isGlobalView ? 'global' : 'board'}
          aria-label="Vista de OTs"
          onChange={(_event, nextView) => {
            if (!nextView) return;
            navigate(nextView === 'global' ? globalIndexUrl : boardReturnUrl);
          }}
          sx={{ alignSelf: 'flex-start' }}
        >
          <ToggleButton value="board">Tablero diario</ToggleButton>
          <ToggleButton value="global">Todas las OT</ToggleButton>
        </ToggleButtonGroup>
      )}
      {canCreateOt && (
        <Dialog
          open={creationOpen}
          onClose={() => setCreationOpen(false)}
          fullWidth
          fullScreen={compactCreation}
          maxWidth="md"
          aria-labelledby="ot-create-title"
        >
          <DialogTitle id="ot-create-title">Nueva OT de máquina</DialogTitle>
          <DialogContent dividers>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <Typography variant="body2" color="text.secondary">
                Define dónde y cuándo se trabajará. Los trabajos de color se agregan después como una cola.
              </Typography>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
                  gap: 1.5,
                }}
              >
                <TextField
                  label="Fecha operativa"
                  type="date"
                  autoFocus
                  value={headerForm.fecha_operativa}
                  InputLabelProps={{ shrink: true }}
                  onChange={(event) => setHeaderForm((current) => ({
                    ...current, fecha_operativa: event.target.value,
                  }))}
                  fullWidth
                />
                <FormControl fullWidth>
                  <InputLabel>Máquina</InputLabel>
                  <Select
                    label="Máquina"
                    inputProps={{ 'aria-label': 'Máquina' }}
                    value={headerForm.maquina_id}
                    onChange={(event) => setHeaderForm((current) => ({
                      ...current, maquina_id: event.target.value,
                    }))}
                  >
                    <MenuItem value=""><em>Seleccionar máquina</em></MenuItem>
                    {catalogs.machines.map((item) => (
                      <MenuItem key={item.id} value={item.id} disabled={isHeaderMachineOff(item.id)}>
                        <Box component="span" sx={{ display: 'grid', lineHeight: 1.15 }}>
                          <Typography component="span" variant="body2">{item.nombre || item.codigo || item.id}</Typography>
                          {item.codigo && item.codigo !== item.nombre && <Typography component="span" variant="caption" color="text.secondary">{item.codigo}</Typography>}
                          {isHeaderMachineOff(item.id) && <Typography component="span" variant="caption" color="text.secondary">No trabajará en este turno</Typography>}
                        </Box>
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControl fullWidth>
                  <InputLabel>Turno</InputLabel>
                  <Select
                    label="Turno"
                    inputProps={{ 'aria-label': 'Turno' }}
                    value={headerForm.turno}
                    onChange={(event) => setHeaderForm((current) => ({
                      ...current, turno: event.target.value,
                    }))}
                  >
                    <MenuItem value="DIA">Día</MenuItem>
                    <MenuItem value="NOCHE">Noche</MenuItem>
                    <MenuItem value="EXTRA">Extra</MenuItem>
                  </Select>
                </FormControl>
                <FormControl fullWidth>
                  <InputLabel>Maquinista predeterminado</InputLabel>
                  <Select
                    label="Maquinista predeterminado"
                    inputProps={{ 'aria-label': 'Maquinista predeterminado' }}
                    value={headerForm.maquinista_predeterminado_id}
                    onChange={(event) => setHeaderForm((current) => ({
                      ...current, maquinista_predeterminado_id: event.target.value,
                    }))}
                  >
                    <MenuItem value=""><em>Asignar en cada trabajo</em></MenuItem>
                    {catalogs.workers.map((item) => (
                      <MenuItem key={item.id} value={item.id}>{item.nombre_completo}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>
              {error && (
                <Alert severity="error" onClose={() => setError('')}>
                  {error}
                </Alert>
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => {
                setCreationOpen(false);
              }}
            >
              Cancelar
            </Button>
            <OtCreationReview
              form={headerForm}
              machineOff={isHeaderMachineOff(headerForm.maquina_id)}
              disabled={busy || isHeaderMachineOff(headerForm.maquina_id) || (isGlobalView && globalCatalogState !== 'ready')}
              onConfirm={createHeader}
              onRefresh={() => loadOts(selectedOtId)}
              machine={catalogs.machines.find((item) => String(item.id) === String(headerForm.maquina_id))?.codigo}
              worker={catalogs.workers.find((item) => String(item.id) === String(headerForm.maquinista_predeterminado_id))?.nombre_completo}
            />
          </DialogActions>
        </Dialog>
      )}
      {!hasOperationalActions && (
        <Alert severity="info">
          Vista de consulta para {experience.label}. Las acciones se muestran a los responsables de la jornada.
        </Alert>
      )}
      {packagingBlocker && !workCreateOpen && (
        <PackagingConfigurationBlocker
          blocker={packagingBlocker}
          onClose={() => setPackagingBlocker(null)}
        />
      )}
      {identityError && (
        <Alert severity="error" role="alert" data-testid="ot-identity-error">
          <AlertTitle>Identidad no encontrada</AlertTitle>
          {identityError} No se seleccionó otra OT, Trabajo ni manga automáticamente.
        </Alert>
      )}
      {error && !workCreateOpen && !creationOpen && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
      {reliefNotice && (
        <Alert severity="success" data-testid="relief-notice" onClose={() => setReliefNotice(null)}>
          {reliefNotice.message} Origen: OT <strong>{reliefNotice.origin.otCode}</strong> · Trabajo{' '}
          <strong>{reliefNotice.origin.workCode}</strong>.
        </Alert>
      )}
      {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}

      {isGlobalView && (
        <>
          {globalCatalogError && (
            <Alert severity="error" action={<Button color="inherit" size="small" onClick={refresh}>Reintentar</Button>}>
              {globalCatalogError}
            </Alert>
          )}
          {globalWorkerWarning && (
            <Alert severity="warning" action={<Button color="inherit" size="small" onClick={refresh}>Reintentar</Button>}>
              {globalWorkerWarning}
            </Alert>
          )}
          <OtGlobalIndex
            actorId={actorId}
            reloadSignal={globalReloadSignal}
            orders={catalogs.orders}
            molds={catalogs.molds}
            machines={catalogs.allMachines}
            catalogWarning={moldCatalogWarning}
          />
        </>
      )}

      {!isGlobalView && <DailyBoardSurface data-testid="daily-board-surface" {...(!isDetail ? { variant: 'outlined' } : {})} sx={{ p: isDetail ? 0 : { xs: 1.25, md: 2 } }}>
      {!isDetail && <Typography component="h2" variant="h6" fontWeight={850}>Tablero diario</Typography>}
      {!isDetail && <PlantJourneysOverview
        filters={listFilters}
        onFiltersChange={changeJourneyFilters}
        onSubmit={applyListFilters}
        busy={busy}
        perspective={perspective}
        onPerspectiveChange={changeJourneyPerspective}
        journeyCount={ots.length + assemblyOts.length}
        runningCount={runningJourneyCount}
        machineCount={boardMachines.length}
        assemblyCenterCount={assemblyCenterCount}
        assemblyOts={assemblyOts}
        assemblyCenters={assemblyCenters}
        journeysReturnTo={boardReturnUrl}
        centerCatalogWarning={centerCatalogWarning}
        journeyWarnings={journeyWarnings}
        selectedAssemblyOtId={assemblyContextOtId}
        machineOptions={boardMachines}
        machineFilter={listFilters.maquina_id}
        onMachineFilterChange={changeMachineFilter}
         boardStateFilter={dailyBoardFilter}
         onBoardStateFilterChange={changeDailyBoardFilter}
         boardStatusCounts={boardStatusCounts}
        embedded
      />}

      <Stack
        id="plant-journeys-panel-fabrication"
        aria-hidden={isGlobalView ? 'true' : undefined}
        role={!isDetail ? 'tabpanel' : undefined}
        aria-labelledby={!isDetail ? 'plant-journeys-tab-fabrication' : undefined}
        hidden={isGlobalView || perspective !== 'FABRICACION'}
        spacing={2.5}
        sx={{ display: isGlobalView ? 'none' : (perspective === 'FABRICACION' ? 'flex' : 'none') }}
      >

      {busy && <Box sx={{ display: 'grid', placeItems: 'center', py: 2 }}><CircularProgress /></Box>}

      <FabricationSurface {...(isDetail ? { variant: 'outlined' } : {})} sx={{ p: 2 }}>
        {!isDetail && (<>
        <Typography variant="body2" color="text.secondary">
           Filtra las máquinas de la jornada y abre una tarjeta para consultar o continuar su detalle.
        </Typography>
        {!busy && (journeySnapshotRef.current || ots.length > 0) && (
          <DailyMachineBoard
            machines={boardMachines}
            ots={ots}
            workers={catalogs.workers}
            orders={catalogs.orders}
            selectedOtId={selectedOtId}
            canCreateOt={canCreateOt}
            onOpen={openMachineCard}
             machineFilter={listFilters.maquina_id}
             stateFilter={dailyBoardFilter}
            isOff={isBoardMachineOff}
            setOff={setBoardMachineOff}
            canEdit={canEditMachineAvailability}
             hideSummary
             onResetFilters={resetDailyBoardFilters}
          />
        )}

        <Divider sx={{ my: 2.5 }} />
        </>)}
        {!isLanding && (<>

        <Box ref={detailRef} sx={{ scrollMarginTop: 16 }}>
          <Typography
            component="h3"
            variant="h6"
            fontWeight={850}
            id="ot-machine-detail-heading"
          >
            {selectedOt ? 'Contexto de OT' : 'Lista y detalle de OT'}
          </Typography>
        </Box>
        {filteredOts.length > 0 && (
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            alignItems={{ md: 'center' }}
            sx={{ mt: 1.5, mb: 2 }}
          >
            <FormControl sx={{ width: { xs: '100%', md: 'auto' }, minWidth: { md: 310 } }}>
              <InputLabel id="ot-machine-select-label">OT de máquina</InputLabel>
              <Select
                id="ot-machine-select"
                labelId="ot-machine-select-label"
                label="OT de máquina"
                value={selectedFilteredOtId}
                onChange={(event) => {
                  identityNavigationRef.current = true;
                  explicitJourneyIdentityRef.current = '';
                  setSelectedOtId(event.target.value);
                  const next = ots.find((item) => item.public_id === event.target.value);
                  setSelectedWorkId(next?.trabajos_color?.[0]?.id || '');
                  setSelectedMangaId('');
                  setIdentityError('');
                }}
              >
                {filteredOts.map((item) => (
                  <MenuItem key={item.public_id} value={item.public_id}>
                    {item.codigo_ot} · {item.maquina_codigo || item.maquina} · {item.fecha_operativa} · {stateLabel(item.turno)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {selectedOt && (
              <Box sx={{ flex: 1 }}>
                <Typography fontWeight={850}>
                  {machineNameFromOt(selectedOt)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {selectedOt.codigo_ot} · {works.length} trabajos de color
                </Typography>
              </Box>
            )}
            {selectedOt && <Chip label={stateLabel(selectedOt.estado)} />}
            {import.meta.env.DEV && selectedOt?.public_id && selectedOt.turno !== 'NOCHE' && (
              <Button component={RouterLink} variant="outlined"
                to={{ pathname: `/calidad/estacion/ots/${encodeURIComponent(selectedOt.public_id)}`,
                  search: new URLSearchParams({ fecha: selectedOt.fecha_operativa, turno: selectedOt.turno, config: 'visitas' }).toString() }}>
                Configurar visitas de Calidad
              </Button>
            )}
            {selectedOt && canCloseWork && ['EN_EJECUCION', 'PAUSADA'].includes(selectedOt.estado)
              && (selectedOt.unidad_inventario === 'KG' || selectedOt.mangas?.some((manga) => manga.unidad_inventario === 'KG')) && (
              <Button disabled={busy} variant="outlined" color="success" onClick={closeKgOt}>Cerrar OT por kg medidos</Button>
            )}
          </Stack>
        )}
        {selectedOt && <OtAnnulmentAction key={selectedOt.public_id} ot={selectedOt} allowed={can('OT_ANULAR')}
          onRefresh={() => loadOts(selectedOt.public_id)}
          onSuccess={async (annulled) => {
            setNotice(`${annulled.codigo_ot} anulada. Su historial se conserva.`);
            await loadOts(annulled.public_id);
          }} />}
        {selectedOtDetailState === 'loading' && selectedOtSummary && (
          <Alert severity="info" data-testid="ot-detail-loading">
            Consultando el detalle de {selectedOtSummary.codigo_ot || selectedOtId}…
          </Alert>
        )}
        {selectedOtDetailState === 'error' && selectedOtSummary && (
          <Alert severity="warning" data-testid="ot-detail-error">
            {selectedOtDetailError}
          </Alert>
        )}
        {!busy && !selectedOt && !selectedOtSummary && !ots.length && !journeyWarnings.FABRICACION ? (
          <Alert severity="info">
            No hay OT para la fecha y turno seleccionados. Las máquinas siguen visibles para preparar su jornada.
          </Alert>
        ) : null}
        </>)}
      </FabricationSurface>

      {!isLanding && (<>
      {selectedOt?.cierre_kg && <Alert severity="info">
        Cierre de la jornada: {selectedOt.cierre_kg.kg_medido} kg medidos en sus tramos.
        {selectedOt.cierre_kg.kg_fabricacion_estimado != null && ` Fabricación estimada desde WIP concurrente: ${selectedOt.cierre_kg.kg_fabricacion_estimado} kg.`}
        {' '}El cierre no acredita stock.
      </Alert>}
      <Box
        data-testid="ot-master-detail"
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: 1.5,
          alignItems: 'start',
          minWidth: 0,
        }}
      >
      {selectedOt && selectedOt.estado !== 'ANULADA' && (
        <Paper component="section" data-testid="ot-work-queue" aria-labelledby="ot-work-navigation-title" variant="outlined"
          sx={{
            p: 1.5, width: '100%', maxWidth: '100%', overflowX: 'hidden', minWidth: 0,
            scrollSnapType: { xs: 'x proximity', lg: 'none' },
          }}>
          <Stack direction="row" spacing={1} justifyContent="space-between" alignItems="center" useFlexGap flexWrap="wrap" sx={{ mb: 1, minWidth: 0 }}>
            <Box sx={{ minWidth: 0, flex: '1 1 240px' }}>
              <Typography component="h2" id="ot-work-navigation-title" variant="subtitle1" fontWeight={850}>
                Trabajos de esta OT
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Seleccionar solo cambia la consulta; no inicia producción.
              </Typography>
            </Box>
            {canCreateOt && ['PLANIFICADA', 'EN_EJECUCION'].includes(selectedOt.estado) && (
              <Button variant={works.length ? 'outlined' : 'contained'} disabled={busy}
                onClick={() => {
                  setError('');
                  setFabricationOrderInputDirty(false);
                  setWorkCreateOpen(true);
                }}>
                Agregar trabajo
              </Button>
            )}
          </Stack>
          {works.length > 1 && (
            <details open data-testid="ot-work-queue-disclosure" style={{ minWidth: 0 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 700, padding: '4px 0 8px' }}>
                Cola plegable · {works.length} trabajos · Consultando: {selectedWork?.color || 'sin color'}
              </summary>
              <ColorWorkQueue works={works} selectedWorkId={selectedWorkId} onSelect={(id) => {
                identityNavigationRef.current = true;
                setSelectedWorkId(id);
                setSelectedMangaId('');
                setIdentityError('');
                workDetailRef.current?.scrollIntoView?.({ block: 'start' });
              }} />
            </details>
          )}
          {works.length === 1 && <ColorWorkQueue compact works={works} selectedWorkId={selectedWorkId} onSelect={(id) => {
            identityNavigationRef.current = true;
            setSelectedWorkId(id);
            setSelectedMangaId('');
            setIdentityError('');
            workDetailRef.current?.scrollIntoView?.({ block: 'start' });
          }} />}
        </Paper>
      )}
      {selectedOt && canCreateOt && ['PLANIFICADA', 'EN_EJECUCION'].includes(selectedOt.estado) && (
        <Dialog open={workCreateOpen} onClose={() => {
          if (!busy) {
            setFabricationOrderInputDirty(false);
            setWorkCreateOpen(false);
          }
        }}
          fullWidth maxWidth="md" aria-labelledby="add-color-work-title"
          fullScreen={compactCreation}
          slotProps={{
            paper: {
              sx: {
                m: { xs: 0.5, sm: 2 },
                width: { xs: 'calc(100% - 8px)', sm: 'calc(100% - 32px)' },
                maxHeight: { xs: 'calc(100dvh - 8px)', sm: 'calc(100dvh - 32px)' },
              },
            },
          }}>
          <DialogTitle id="add-color-work-title">
            Agregar Trabajo de color
          </DialogTitle>
          <DialogContent dividers>
          <Box sx={{ mb: 1.5, minWidth: 0 }} data-testid="color-work-destination">
            <Typography fontWeight={800} sx={{ overflowWrap: 'anywhere' }}>
              Destino: {machineNameFromOt(selectedOt)}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
              OT {selectedOt.codigo_ot}
              {machineCodeFromOt(selectedOt) && ` · código ${machineCodeFromOt(selectedOt)}`}
            </Typography>
          </Box>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Agrega un trabajo nuevo sin modificar el trabajo consultado. La OF define el color y las salidas desde su configuración liberada; no se escriben manualmente.
          </Typography>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          {packagingBlocker && <PackagingConfigurationBlocker blocker={packagingBlocker}
            onClose={() => setPackagingBlocker(null)} />}
          {moldCatalogWarning && (
            <Alert severity="warning" sx={{ mb: 2 }} action={(
              <Button color="inherit" size="small" onClick={loadMoldCatalog}>
                Reintentar moldes
              </Button>
            )}>
              {moldCatalogWarning}
            </Alert>
          )}
          <Stack spacing={1.25} sx={{ mb: 2 }}>
            <Autocomplete
                id="fabrication-order-select"
                options={eligibleOrders}
                value={selectedOrder}
                inputValue={fabricationOrderPickerInputValue}
                fullWidth
                clearOnBlur={false}
                loading={fabricationOrderPickerState === 'loading'}
                sx={{ width: '100%', minWidth: 0 }}
                isOptionEqualToValue={(option, value) => String(option.id) === String(value.id)}
                getOptionLabel={fabricationOrderLabel}
                filterOptions={(options) => options}
                onInputChange={(_event, value, reason) => {
                  if (reason === 'input') {
                    setFabricationOrderPickerInputValue(value);
                    setFabricationOrderPickerQuery(value);
                    setFabricationOrderPickerPage(1);
                    setFabricationOrderInputDirty(true);
                    return;
                  }
                  if (reason === 'clear') {
                    setFabricationOrderPickerInputValue('');
                    setFabricationOrderPickerQuery('');
                    setFabricationOrderPickerPage(1);
                    setFabricationOrderInputDirty(false);
                  } else if (reason === 'selectOption') {
                    setFabricationOrderInputDirty(false);
                  }
                }}
                onClose={(_event, reason) => {
                  if (reason === 'selectOption') {
                    setFabricationOrderInputDirty(false);
                    if (selectedOrder) setFabricationOrderPickerInputValue(
                      fabricationOrderLabel(selectedOrder),
                    );
                  }
                }}
                onChange={(_event, nextOrder, reason) => {
                  // Clearing is an explicit reset; typing alone never changes
                  // the selected OF or its already-consulted plan.
                  if (reason === 'clear') {
                    setFabricationOrderPickerInputValue('');
                    setFabricationOrderPickerQuery('');
                    setFabricationOrderPickerPage(1);
                    selectOrder('');
                    return;
                  }
                  setFabricationOrderPickerInputValue(nextOrder ? fabricationOrderLabel(nextOrder) : '');
                  setFabricationOrderPickerQuery('');
                  selectOrder(nextOrder?.id || '');
                }}
                loadingText="Consultando OF elegibles…"
                noOptionsText={fabricationOrderPickerState === 'error'
                  ? 'No se pudo consultar. Reintenta la búsqueda.'
                  : 'Sin OF que coincida con molde, código o ID'}
                renderOption={(props, item) => {
                  const mold = fabricationOrderMoldLabel(item);
                  const objectives = (item.corridas || [])
                    .filter((run) => ['LIBERADA', 'EN_EJECUCION'].includes(run.estado))
                    .map((run) => [
                      productionColorName(run),
                      productionRunArticleNames(run).join(', '),
                    ].filter(Boolean).join(' · '))
                    .join(' · ');
                  const { key, ...optionProps } = props;
                  return (
                    <Box component="li" key={key} {...optionProps} aria-label={mold ? undefined : item.codigo}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography fontWeight={850} sx={{ overflowWrap: 'anywhere' }}>
                          {mold || 'Molde no informado'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                          OF: {item.codigo} · Estado: {stateLabel(item.estado)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" display="block" sx={{ overflowWrap: 'anywhere' }}>
                          {objectives || 'Sin objetivos liberados'}
                        </Typography>
                      </Box>
                    </Box>
                  );
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Orden de fabricación"
                    placeholder="Buscar por molde, código o ID de OF"
                    error={fabricationOrderInputDirty}
                    helperText={fabricationOrderInputDirty
                      ? 'Selecciona una OF de los resultados para confirmar la búsqueda'
                      : undefined}
                  />
                )}
              />
            {fabricationOrderPickerError && (
              <Alert
                severity="error"
                action={(
                  <Button
                    color="inherit"
                    size="small"
                    onClick={() => loadFabricationOrderPage()}
                  >
                    Reintentar
                  </Button>
                )}
              >
                {fabricationOrderPickerError}
              </Alert>
            )}
            {fabricationOrderPickerPagination.total_pages > 1 && (
              <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                <Typography variant="caption" color="text.secondary">
                  {fabricationOrderPickerPagination.total} OF elegibles
                </Typography>
                <Pagination
                  count={fabricationOrderPickerPagination.total_pages}
                  page={fabricationOrderPickerPage}
                  onChange={(_event, page) => setFabricationOrderPickerPage(page)}
                  disabled={fabricationOrderPickerState === 'loading'}
                  size="small"
                  color="primary"
                  aria-label="Paginación de OF elegibles"
                  getItemAriaLabel={(type, page) => {
                    if (type === 'page') return `Ir a la página ${page}`;
                    if (type === 'next') return 'Ir a la página siguiente';
                    if (type === 'previous') return 'Ir a la página anterior';
                    return 'Ir a la última página';
                  }}
                />
              </Stack>
            )}
            {selectedOrder && canViewFabricationOrders && (
              <Box data-testid="fabrication-order-selection" sx={{ minWidth: 0 }}>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: { xs: 'block', sm: 'none' }, overflowWrap: 'anywhere' }}
                >
                  OF: {selectedOrder.codigo}
                </Typography>
                <Button component={RouterLink} target="_blank" rel="noopener noreferrer"
                  to={`/produccion/ordenes-fabricacion?of=${encodeURIComponent(selectedOrder.id)}`}
                  size="small" sx={{ alignSelf: 'flex-start', px: 0.5 }}>
                  Ver OF
                </Button>
              </Box>
            )}
            {availableRuns.length === 1 && (
              <Box
                data-testid="single-production-color"
                sx={{
                  minWidth: 0,
                  py: 0.75,
                  borderBottom: 1,
                  borderColor: 'divider',
                }}
              >
                <Typography variant="caption" color="text.secondary">
                  Color a fabricar
                </Typography>
                <ProductionColorLabel
                  name={productionColorName(availableRuns[0], draftPlan?.lineas)}
                  hex={productionColorHex(availableRuns[0])}
                />
                <Typography variant="body2" color="text.secondary">
                  {productionRunArticleNames(
                    availableRuns[0], draftPlan?.lineas,
                  ).join(', ') || 'Artículo no informado en la OF'}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block">
                  {selectedRunHasColor
                    ? 'Definido en la configuración liberada de la OF; no se edita aquí.'
                    : 'Completa el color en la configuración de la OF y libérala nuevamente.'}
                </Typography>
              </Box>
            )}
            {availableRuns.length > 1 && (
              <FormControl fullWidth sx={{ minWidth: 0 }} error={error === 'Selecciona OT, color, maquinista y saldo nuevo o una manga abierta compatible.'}>
                <InputLabel id="production-color-select-label">Color a fabricar</InputLabel>
                <Select
                  id="production-color-select"
                  labelId="production-color-select-label"
                  label="Color a fabricar"
                  value={workForm.runId}
                  sx={{ '& .MuiSelect-select': { whiteSpace: 'normal', overflowWrap: 'anywhere' } }}
                  renderValue={(value) => {
                    const index = availableRuns.findIndex((run) => run.id === value);
                    const run = availableRuns[index];
                    return run ? (
                      <ProductionColorLabel
                        name={productionRunOptionLabel(run, selectedOrder, draftPlan?.lineas, index)}
                        hex={productionColorHex(run)}
                      />
                    ) : '';
                  }}
                  onChange={(event) => setWorkForm({
                    ...workForm, runId: event.target.value,
                  })}
                >
                  {availableRuns.map((item, index) => (
                    <MenuItem
                      key={item.id}
                      value={item.id}
                      sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                      disabled={productionColorName(
                        item, draftPlan?.lineas,
                      ) === UNKNOWN_PRODUCTION_COLOR}
                    >
                      <ProductionColorLabel
                        name={productionRunOptionLabel(item, selectedOrder, draftPlan?.lineas, index)}
                        hex={productionColorHex(item)}
                      />
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
            {selectedOrder && availableRuns.length === 0 && (
              <Alert severity="warning">
                Esta OF no tiene colores liberados para fabricar.
              </Alert>
            )}
            <Stack
              direction="row"
              spacing={0.75}
              useFlexGap
              alignItems="center"
              flexWrap="wrap"
              sx={{ minWidth: 0, py: 0.75, borderBottom: 1, borderColor: 'divider' }}
              data-testid="work-initial-worker"
            >
              {defaultWorkWorker && !editingWorkWorker ? (
                <>
                  <Typography variant="body2" fontWeight={700} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                    Maquinista: {defaultWorkWorker.nombre_completo}
                    <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.75 }}>
                      ·
                    </Typography>{' '}
                    <Typography component="span" variant="caption" color="text.secondary">
                      Tomado de la OT
                    </Typography>
                  </Typography>
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() => setWorkWorkerOverride({
                      otId: selectedOt.public_id, workerId: defaultWorkWorker.id,
                    })}
                  >
                    Cambiar para este trabajo
                  </Button>
                </>
              ) : (
                <>
                  <FormControl disabled={busy}>
                    <InputLabel id="work-initial-worker-label">Maquinista inicial</InputLabel>
                    <Select
                      labelId="work-initial-worker-label"
                      label="Maquinista inicial"
                      value={initialWorkWorker?.id ?? ''}
                      onChange={(event) => setWorkWorkerOverride({
                        otId: selectedOt.public_id, workerId: event.target.value,
                      })}
                    >
                      {catalogs.workers.map((item) => (
                        <MenuItem key={item.id} value={item.id}>{item.nombre_completo}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <Typography variant="caption" color="text.secondary">
                    {defaultWorkWorker
                      ? 'Solo para este trabajo; no cambia el maquinista de la OT.'
                      : 'La OT no tiene un maquinista predeterminado disponible. Selecciona uno para este trabajo.'}
                  </Typography>
                  {defaultWorkWorker && (
                    <Button size="small" disabled={busy} onClick={() => setWorkWorkerOverride(null)}>
                      Usar maquinista de la OT
                    </Button>
                  )}
                </>
              )}
            </Stack>
          </Stack>
          <Stack spacing={1} sx={{ mb: 2 }}>
            <Typography component="h3" variant="subtitle1" fontWeight={800}>Propuesta de mangas</Typography>
            {planBusy && (
              <Stack direction="row" spacing={1} alignItems="center" role="status">
                <CircularProgress size={20} />
                <Typography>Preparando propuesta de mangas…</Typography>
              </Stack>
            )}
            {!planBusy && planLoadError && (
              <Alert severity="error" action={(
                <Button onClick={() => setPlanReload((value) => value + 1)}>Reintentar consulta</Button>
              )}>{planLoadError}</Alert>
            )}
            {!planBusy && planConsulted && !draftPlan && (
              <Alert severity="info">
                Esta OF aún no tiene un plan de mangas.
                <Typography variant="body2">Calcula la propuesta para revisar capacidades y cantidades antes de agregar el trabajo. Este cálculo no crea mangas.</Typography>
              </Alert>
            )}
            {planReady && (
              <>
                <Typography variant="body2">Revisión {draftPlan.revision}. Son unidades de planificación, no un conteo físico confirmado.</Typography>
                <details data-testid="manga-plan-tools">
                  <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
                    Herramientas de propuesta
                  </summary>
                  <Stack spacing={0.75} sx={{ pt: 0.75 }}>
                    <Typography variant="caption" color="text.secondary">
                      Recalcula solo si necesitas actualizar la propuesta con la configuración liberada de la OF y las reglas de empaque aprobadas. Genera otra revisión; no modifica la OF ni crea mangas.
                    </Typography>
                    {planConsulted && !planLoadError && canManagePlan && (
                      <Button variant="text" sx={{ alignSelf: 'flex-start' }}
                        disabled={planBusy || busy} onClick={recalculateDraftPlan}>
                        Recalcular propuesta
                      </Button>
                    )}
                  </Stack>
                </details>
                {draftRunLines.length === 0 && <Alert severity="warning">La propuesta no tiene salidas para este color.</Alert>}
              </>
            )}
            {planConsulted && !planLoadError && !draftPlan && (
              canManagePlan ? (
                <Button variant="outlined" sx={{ alignSelf: 'flex-start' }}
                  disabled={planBusy || busy} onClick={recalculateDraftPlan}>
                  Calcular propuesta de mangas
                </Button>
              ) : (
                <Typography variant="body2">Para calcular o recalcular la propuesta, solicita apoyo a una persona autorizada.</Typography>
              )
            )}
          </Stack>
          {continuityBusy && (
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
              <CircularProgress size={20} />
              <Typography variant="body2">Buscando mangas abiertas compatibles…</Typography>
            </Stack>
          )}
          {!continuityBusy && continuityError && (
            <Alert
              severity="error"
              sx={{ mb: 2 }}
              action={(
                <Button onClick={() => setContinuityReload((value) => value + 1)}>
                  Reintentar consulta
                </Button>
              )}
            >
              {continuityError}
            </Alert>
          )}
          {!continuityBusy && continuityCandidates.length > 0 && (
            <Paper
              variant="outlined"
              sx={{ p: 1.5, mb: 2, borderColor: 'warning.main', bgcolor: 'warning.50' }}
            >
              <Typography fontWeight={900}>Mangas abiertas del turno anterior</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                Continúan en esta OT con el mismo sticker y QR. El responsable será el maquinista inicial elegido arriba; no debe aceptar otro paso.
              </Typography>
              <Stack spacing={1}>
                {continuityCandidates.map((candidate) => {
                  const manga = candidate.manga;
                  const checked = selectedContinuities.includes(manga.public_id);
                  return (
                    <FormControlLabel
                      key={manga.public_id}
                      control={(
                        <Checkbox
                          checked={checked}
                          onChange={() => setSelectedContinuities((current) => (
                            checked
                              ? current.filter((value) => value !== manga.public_id)
                              : [...current, manga.public_id]
                          ))}
                          inputProps={{
                            'aria-label': `Continuar ${manga.codigo} en esta OT`,
                          }}
                        />
                      )}
                      label={(
                        <Box>
                          <Typography fontWeight={850}>
                            {manga.codigo} · {candidate.conteo_acumulado_un}/
                            {manga.cantidad_asignada_un} un · faltan {candidate.cantidad_pendiente_un}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {candidate.origen.ot_codigo} · turno {stateLabel(candidate.origen.turno)} ·
                            {' '}{candidate.origen.maquinista || 'responsable de origen'} ·
                            {' '}último NET {candidate.control_frontera?.peso_neto_kg || '—'} kg
                          </Typography>
                        </Box>
                      )}
                    />
                  );
                })}
              </Stack>
              <Alert severity="info" sx={{ mt: 1 }}>
                Al agregar el color se programa automáticamente el tramo del nuevo responsable. No se crea otra manga ni se consume nuevamente el plan.
              </Alert>
            </Paper>
          )}
          {planReady && draftRunLines.length > 0 && (
            <Stack spacing={1.5} sx={{ mb: 2 }}>
              {kgAssignments.map(({ line, model }) => (
                <WorkKgAllocation key={line.id}
                  line={{ ...line, color: line.color || productionColorName(selectedRun, draftPlan.lineas) }}
                  model={model} disabled={busy || planBusy} compact
                  onEdit={(edit) => setWorkForm((current) => ({ ...current,
                    kgEdits: { ...current.kgEdits, [line.id]: edit },
                  }))} />
              ))}
            </Stack>
          )}
          </DialogContent>
          <DialogActions>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              alignItems={{ sm: 'center' }}
              justifyContent={{ xs: 'flex-start', sm: 'flex-end' }}
              sx={{ width: '100%', minWidth: 0 }}
            >
              {!canAddColorWork && colorWorkBlocker && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  data-testid="color-work-block-reason"
                  role="status"
                  sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}
                >
                  {colorWorkBlocker}
                </Typography>
              )}
              <Stack
                direction="row"
                spacing={1}
                sx={{ width: { xs: '100%', sm: 'auto' } }}
              >
                <Button disabled={busy} onClick={() => setWorkCreateOpen(false)}>Volver sin agregar</Button>
                <Button variant="contained" disabled={!canAddColorWork} onClick={createWork}>
                  {busy ? 'Agregando trabajo…' : 'Agregar a la cola de esta OT'}
                </Button>
              </Stack>
            </Stack>
          </DialogActions>
        </Dialog>
      )}

      {selectedWork && !weighingDialog && (
        <Paper component="section" data-testid="ot-work-detail" aria-label="Trabajo consultado"
          ref={(node) => {
            workDetailRef.current = node;
            const focusTarget = focusAfterWeighingRef.current;
            if (node && focusTarget?.type === 'work') {
              if (focusTarget.workId && focusTarget.workId !== selectedWorkId) {
                focusAfterWeighingRef.current = null;
              } else {
                focusAfterWeighingRef.current = null;
                node.focus({ preventScroll: true });
              }
            }
          }} tabIndex={-1}
          variant="outlined" sx={{
            p: 2, minWidth: 0, scrollMarginTop: 16, display: 'flex', flexDirection: 'column',
          }}>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1}
            alignItems={{ md: 'center' }}
            useFlexGap
            sx={{
              mb: 2,
              minWidth: 0,
              flexWrap: 'wrap',
              '& > *': { minWidth: 0, maxWidth: '100%' },
              '& .MuiButton-root': { whiteSpace: 'normal', overflowWrap: 'anywhere' },
            }}
          >
            <Box sx={{ flex: 1 }}>
              <Typography component="h2" variant="h6" fontWeight={850} sx={{ overflowWrap: 'anywhere' }}>
                {selectedWork.color}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                {selectedWork.codigo || `Trabajo ${selectedWork.secuencia}`} · {selectedWork.orden_fabricacion_codigo}
                {' · responsable '}{currentWorker?.trabajador || 'por asignar'}
              </Typography>
            </Box>
            {!selectedWork.legacy && canCreateOt && (
              <Button variant="outlined" size="small" onClick={openReliefDialog}>
                Gestionar relevo
              </Button>
            )}
            <Chip
              label={stateLabel(selectedWork.estado)}
              color={selectedWork.estado === 'EN_EJECUCION' ? 'success' : 'default'}
            />
            {!selectedWork.legacy && canStartWork && selectedWork.estado === 'PLANIFICADO' && (
              <Button
                variant="contained"
                disabled={busy || Boolean(runningWork && runningWork.id !== selectedWork.id)}
                onClick={() => transitionWork('iniciar')}
              >
                Iniciar este color
              </Button>
            )}
            {!selectedWork.legacy && canStartWork && selectedWork.estado === 'PAUSADO' && (
              <Button
                variant="contained"
                disabled={busy || Boolean(runningWork && runningWork.id !== selectedWork.id)}
                onClick={() => transitionWork('reanudar')}
              >
                Reanudar este color
              </Button>
            )}
            {!selectedWork.legacy && canStartWork && selectedWork.estado === 'EN_EJECUCION' && (
              <Button
                variant="outlined"
                color="warning"
                onClick={() => {
                  setWorkActionReason('');
                  setWorkActionDialog({ action: 'pausar' });
                }}
              >
                Pausar para cambiar de color
              </Button>
            )}
            {!selectedWork.legacy && canCloseWork && selectedWork.estado === 'EN_EJECUCION' && (
              <Button
                color="success"
                variant="outlined"
                disabled={busy || pendingWorkMangas.length > 0}
                onClick={() => transitionWork('completar')}
              >
                Completar trabajo
              </Button>
            )}
            {!selectedWork.legacy && canCloseWork
              && ['PLANIFICADO', 'PAUSADO'].includes(selectedWork.estado) && (
                <Button
                  color="error"
                  variant="text"
                  onClick={() => {
                    setWorkActionReason('');
                    setWorkActionDialog({ action: 'anular' });
                  }}
                >
                  Anular trabajo
                </Button>
            )}
          </Stack>
          {runningWork && runningWork.id !== selectedWork.id && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              {runningWork.color} está en ejecución. Páusalo antes de iniciar o reanudar este color.
            </Alert>
          )}
          {selectedWork.estado === 'EN_EJECUCION' && pendingWorkMangas.length > 0 && (
            <Alert severity="info" sx={{ mb: 2 }}>
              No se puede completar todavía: {pendingWorkMangas.length} manga(s) siguen sin pesar o anular.
            </Alert>
          )}
          {selectedWorkPlanError && (
            <Alert
              severity="error"
              sx={{ mb: 2 }}
              action={(
                <Button onClick={() => setSelectedWorkPlanReload((value) => value + 1)}>
                  Reintentar consulta
                </Button>
              )}
            >
              {selectedWorkPlanError}
            </Alert>
          )}
          {extraRequestsError && (
            <Alert
              severity="error"
              sx={{ mb: 2 }}
              action={(
                <Button onClick={() => loadExtraRequests(selectedWorkOrderId, selectedWork.id).catch(() => {})}>
                  Reintentar consulta
                </Button>
              )}
            >
              {extraRequestsError}
            </Alert>
          )}

          <Box sx={{ minWidth: 0 }} data-testid="manga-list-before-tools">
            {mangaList}
          </Box>

          {!selectedWork.legacy
            && selectedWork.estado !== 'COMPLETADO'
            && (canPlanMangas || canRequestExtra)
            && selectedWorkLines.length > 0 && (
            <details style={{ order: 4 }}>
            <summary>Herramientas de ampliación</summary>
            <Paper variant="outlined" sx={{ p: 1.5, mb: 2, order: 4 }}>
              <Typography fontWeight={850}>Mangas adicionales para este color</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                La salida y la solicitud quedan vinculadas únicamente a {selectedWork.color}.
              </Typography>
              <Stack direction={{ xs: 'column', lg: 'row' }} spacing={1} useFlexGap flexWrap="wrap" sx={{ minWidth: 0 }}>
                <FormControl size="small" sx={{ minWidth: 280 }}>
                  <InputLabel id="manga-plan-line-label">Salida de este trabajo</InputLabel>
                  <Select
                    id="manga-plan-line"
                    labelId="manga-plan-line-label"
                    label="Salida de este trabajo"
                    value={mangaAllocation.plan_linea_id}
                    onChange={(event) => setMangaAllocation({
                      ...mangaAllocation, plan_linea_id: event.target.value,
                    })}
                  >
                    {selectedWorkLines.map((line) => (
                      <MenuItem key={line.id} value={String(line.id)}>
                        {line.articulo.nombre} · saldo {compactQuantity(line.saldo_un)}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <TextField
                  size="small"
                  type="number"
                  label="Cantidad (un)"
                  value={mangaAllocation.cantidad_un}
                  inputProps={{ min: 1, step: 1 }}
                  onChange={(event) => setMangaAllocation({
                    ...mangaAllocation, cantidad_un: event.target.value,
                  })}
                />
                {canRequestExtra && (
                  <TextField
                    size="small"
                    label="Motivo para manga EXTRA"
                    value={mangaAllocation.motivo}
                    onChange={(event) => setMangaAllocation({
                      ...mangaAllocation, motivo: event.target.value,
                    })}
                    sx={{ flex: 1, minWidth: 230 }}
                  />
                )}
                {canPlanMangas && (
                  <Button variant="outlined" disabled={busy} onClick={addMangas}>
                    Agregar normales
                  </Button>
                )}
                {canRequestExtra && (
                  <Button
                    color="warning"
                    variant="contained"
                    disabled={busy || !mangaAllocation.motivo.trim()}
                    onClick={requestExtraManga}
                  >
                    Solicitar EXTRA
                  </Button>
                )}
              </Stack>
            </Paper>
            </details>
          )}

          {canApproveExtra && extraRequests.length > 0 && (
            <Paper
              variant="outlined"
              sx={{ p: 1.5, mb: 2, borderColor: 'warning.light', order: 5 }}
            >
              <Typography fontWeight={850}>Autorizaciones EXTRA de este color</Typography>
              <Stack spacing={1} sx={{ mt: 1 }}>
                {extraRequests.map((item) => (
                  <Stack
                    key={item.id}
                    direction={{ xs: 'column', md: 'row' }}
                    spacing={1}
                    alignItems={{ md: 'center' }}
                  >
                    <Typography variant="body2" sx={{ flex: 1 }}>
                      {compactQuantity(item.cantidad_solicitada_un)} un · {item.motivo}
                    </Typography>
                    <Button
                      size="small"
                      color="warning"
                      variant="outlined"
                      aria-label={`Aprobar solicitud ${item.id}`}
                      disabled={busy}
                      onClick={() => approveExtraManga(item.id)}
                    >
                      Aprobar EXTRA
                    </Button>
                  </Stack>
                ))}
              </Stack>
            </Paper>
          )}

        </Paper>
      )}
      <Box
        ref={mangaDocumentSlotRef}
        data-testid="manga-document-slot"
        sx={{ gridColumn: '1 / -1', minWidth: 0, width: '100%' }}
      />
      </Box>
      {printJob && (
        <Alert severity="info">
          <Stack spacing={1}>
            <Box>
              <Typography fontWeight={850}>
                {printJob.labels?.length === 1 ? 'Preetiqueta generada' : 'Preetiquetas generadas'}
                {' y pendiente'}{printJob.labels?.length === 1 ? '' : 's'} de impresión
              </Typography>
              <Typography variant="body2">
                Trabajo <strong>{printJob.print_job_id}</strong> · {printJob.labels?.length || 0}{' '}
                {printJob.labels?.length === 1 ? 'etiqueta' : 'etiquetas'}.
                La vista previa no registra una impresión física.
              </Typography>
            </Box>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              alignItems={{ sm: 'center' }}
            >
              <Button
                size="small"
                variant="outlined"
                onClick={() => copyPrintJobId(printJob.print_job_id)}
              >
                Copiar ID del trabajo
              </Button>
              <Button
                size="small"
                variant="contained"
                onClick={() => openPrintJobPreview(printJob.print_job_id)}
              >
                Abrir vista previa en estación
              </Button>
            </Stack>
          </Stack>
        </Alert>
      )}

      {replacementPrintJobs.length > 0 && (
        <Alert severity="warning">
          <Typography fontWeight={850}>Reimpresión obligatoria por relevo</Typography>
          <Typography variant="body2">
            La preetiqueta anterior se invalida y debe reemplazarse. Abre todos estos trabajos en la estación de pesaje:
          </Typography>
          <Box component="ul" sx={{ my: 0.75, pl: 2.5 }}>
            {replacementPrintJobs.map((job) => {
              const labelCount = job.labels?.length || 0;
              return (
                <Typography component="li" key={job.print_job_id} variant="body2">
                  <strong>{job.print_job_id}</strong> · {labelCount} {labelCount === 1 ? 'etiqueta' : 'etiquetas'}
                </Typography>
              );
            })}
          </Box>
        </Alert>
      )}

      {reliefRecoveryMessages.length > 0 && (
        <Alert severity="warning" data-testid="relief-recovery-alert">
          <Stack spacing={1}>
            <Typography fontWeight={850}>Recuperación de relevo</Typography>
            {reliefRecoveryMessages.map((item) => {
              const group = recoveryJobGroups.get(`${item.origin.otId}|${item.origin.workId}`);
              const ids = (group?.jobs || []).map(printJobId).filter(Boolean);
              return (
                <Box key={item.key}>
                  <Typography variant="body2">
                    {item.message} Origen: OT <strong>{item.origin.otCode}</strong> · Trabajo{' '}
                    <strong>{item.origin.workCode}</strong>
                    {item.origin.color ? ` · ${item.origin.color}` : ''}.
                  </Typography>
                  {ids.length > 0 && (
                    <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                      Trabajos de impresión: {ids.join(', ')}.
                    </Typography>
                  )}
                </Box>
              );
            })}
            <Button
              component={RouterLink}
              to="/control/impresion-etiquetas"
              variant="outlined"
              size="small"
              sx={{ alignSelf: 'flex-start' }}
            >
              Recuperar etiquetas en cola central
            </Button>
          </Stack>
        </Alert>
      )}

      </>)}
      </Stack>
      </DailyBoardSurface>}

      <Dialog open={Boolean(workActionDialog)} onClose={() => setWorkActionDialog(null)} fullWidth maxWidth="sm">
        <DialogTitle>
          {workActionDialog?.action === 'anular' ? 'Anular Trabajo de color' : 'Pausar Trabajo de color'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity={workActionDialog?.action === 'anular' ? 'warning' : 'info'}>
              {workActionDialog?.action === 'anular'
                ? 'La evidencia se conserva y las mangas sin pesar devolverán su cupo.'
                : 'Podrás iniciar otro color y reanudar este trabajo más adelante.'}
            </Alert>
            <TextField
              autoFocus
              multiline
              minRows={2}
              label={workActionDialog?.action === 'anular' ? 'Motivo obligatorio' : 'Motivo de pausa opcional'}
              value={workActionReason}
              onChange={(event) => setWorkActionReason(event.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setWorkActionDialog(null)}>Cancelar</Button>
          <Button
            variant="contained"
            color={workActionDialog?.action === 'anular' ? 'error' : 'warning'}
            disabled={busy || (workActionDialog?.action === 'anular' && !workActionReason.trim())}
            onClick={submitWorkDialog}
          >
            {workActionDialog?.action === 'anular' ? 'Anular trabajo' : 'Pausar trabajo'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(mangaActionDialog)} onClose={() => setMangaActionDialog(null)} fullWidth maxWidth="sm">
        <DialogTitle>
          {mangaActionDialog?.type === 'annul' ? 'Anular manga' : 'Reemplazar etiqueta'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity="warning">
              {mangaActionDialog?.type === 'annul'
                ? 'La manga y sus etiquetas quedarán anuladas; no se elimina la evidencia.'
                : 'La etiqueta actual será invalidada y se generará otra identidad imprimible.'}
            </Alert>
            <TextField
              autoFocus
              multiline
              minRows={3}
              label="Motivo obligatorio"
              value={mangaActionReason}
              onChange={(event) => setMangaActionReason(event.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMangaActionDialog(null)}>Cancelar</Button>
          <Button
            variant="contained"
            color={mangaActionDialog?.type === 'annul' ? 'error' : 'primary'}
            disabled={busy || !mangaActionReason.trim()}
            onClick={submitMangaAction}
          >
            Confirmar acción
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={reliefDialogOpen}
        onClose={closeReliefDialog}
        fullWidth
        maxWidth="sm"
        scroll="paper"
        aria-labelledby="relief-dialog-title"
      >
        <DialogTitle id="relief-dialog-title">Gestionar relevo</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              {selectedOt?.codigo_ot} · {selectedWork?.codigo || 'Trabajo'} · {selectedWork?.color || 'Color'}
            </Typography>
            <Typography variant="body2">
              Responsable actual: <strong>{currentWorker?.trabajador || 'Por asignar'}</strong>
            </Typography>
            {reliefError && <Alert severity="error" role="alert">{reliefError}</Alert>}
            <Alert severity="info">
              Selecciona mangas pendientes o controladas para el mismo relevo, sin mezclar ambos grupos.
              Las mangas pesadas, recibidas o anuladas no son elegibles; no se reescribe su peso ni conteo.
            </Alert>
            <Alert severity="warning">
              Después de confirmar, si sales o recargas, el relevo puede haberse aplicado. Revisa el Trabajo de origen
              y recupera las etiquetas en la cola central antes de reintentar; no reenvíes automáticamente.
            </Alert>
            {reliefEligibleMangas.length === 0 ? (
              <Alert severity="warning">
                No hay mangas elegibles para relevo en este Trabajo de color.
              </Alert>
            ) : (
              <Stack spacing={0.75} sx={{ maxHeight: 250, overflowY: 'auto' }}>
                {(selectedWork?.mangas || []).map((manga) => {
                const eligible = [
                  'PLANIFICADA', 'PREETIQUETADA', 'CONTINUIDAD_PENDIENTE',
                ].includes(manga.estado);
                return (
                  <FormControlLabel
                    key={manga.public_id}
                    sx={{ minWidth: 0, alignItems: 'flex-start' }}
                    control={(
                      <Checkbox
                        checked={selectedRelief.includes(manga.public_id)}
                        disabled={!eligible}
                        onChange={() => toggleReliefSelection(manga.public_id)}
                        inputProps={{ 'aria-label': `Incluir ${manga.codigo} en el relevo` }}
                      />
                    )}
                    label={(
                      <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        <Typography variant="body2" fontWeight={750} sx={{ overflowWrap: 'anywhere' }}>
                          {manga.codigo} · {manga.articulo_nombre || 'Salida no informada'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {stateLabel(manga.estado)} · {manga.maquinista_actual || manga.maquinista || 'Por asignar'}
                          {!eligible ? ' · No elegible para relevo' : ''}
                        </Typography>
                      </Box>
                    )}
                  />
                );
                })}
              </Stack>
            )}
            {pendingReliefIds.length > 0 && (
              <Button
                size="small"
                onClick={() => setSelectedRelief(
                  allPendingReliefSelected ? [] : pendingReliefIds,
                )}
              >
                {allPendingReliefSelected
                  ? 'Quitar selección de stickers pendientes'
                  : `Seleccionar los ${pendingReliefIds.length} stickers pendientes`}
              </Button>
            )}
            {openReliefIds.length > 0 && (
              <Alert severity="warning">
                {openReliefIds.length} manga(s) tienen un control vigente. Selecciona sólo ese grupo
                para conservar manga y QR; no vuelvas a escribir su peso o conteo. Si la manga debe pasar
                a otra OT, usa la continuidad al agregar el Trabajo de color posterior.
              </Alert>
            )}
            <FormControl fullWidth size="small" error={Boolean(touchedFields.reliefWorker && !reliefForm.workerId)}>
              <InputLabel id="relief-worker-label">Nuevo maquinista</InputLabel>
              <Select
                id="relief-worker"
                labelId="relief-worker-label"
                label="Nuevo maquinista"
                value={reliefForm.workerId}
                onBlur={() => touchField('reliefWorker')}
                onChange={(event) => setReliefForm({ ...reliefForm, workerId: event.target.value })}
              >
                {reliefWorkers.map((item) => (
                  <MenuItem key={item.id} value={item.id}>{item.nombre_completo}</MenuItem>
                ))}
              </Select>
              {touchedFields.reliefWorker && !reliefForm.workerId && <FormHelperText>Selecciona el nuevo maquinista.</FormHelperText>}
            </FormControl>
            <TextField
              fullWidth
              size="small"
              label="Motivo del relevo"
              value={reliefForm.reason}
              error={Boolean(touchedFields.reliefReason && !reliefForm.reason.trim())}
              helperText={touchedFields.reliefReason && !reliefForm.reason.trim() ? 'Indica el motivo del relevo.' : undefined}
              onBlur={() => touchField('reliefReason')}
              onChange={(event) => setReliefForm({ ...reliefForm, reason: event.target.value })}
            />
            {selectedRelief.length === 0 && selectedWork?.estado !== 'EN_EJECUCION' && (
              <Typography variant="caption" color="text.secondary">
                El relevo sin stickers se registra cuando el Trabajo de color está en ejecución.
              </Typography>
            )}
            {(selectedWork?.mangas || []).some(
              (manga) => selectedRelief.includes(manga.public_id) && manga.estado === 'PREETIQUETADA',
            ) && (
              <FormControlLabel
                control={(
                  <Checkbox
                    checked={reliefForm.confirmEmptyStickers}
                    onChange={(event) => setReliefForm({
                      ...reliefForm, confirmEmptyStickers: event.target.checked,
                    })}
                  />
                )}
                label="Confirmo que estas mangas están vacías y sus stickers no fueron utilizados"
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeReliefDialog} disabled={busy}>Cancelar</Button>
          <Button
            variant="contained"
            disabled={
              busy
              || !reliefForm.reason.trim()
              || (selectedRelief.length === 0 && selectedWork?.estado !== 'EN_EJECUCION')
            }
            onClick={relieveWorker}
          >
            {selectedRelief.length
              ? (selectedOpenRelief
                ? 'Registrar relevo · continúa incompleta'
                : `Relevar y transferir ${selectedRelief.length} sticker${selectedRelief.length > 1 ? 's' : ''}`)
              : 'Registrar relevo sin stickers'}
          </Button>
        </DialogActions>
      </Dialog>

      {weighingDialog && mangaDocumentSlotRef.current && createPortal(
        (
      <Paper
        ref={weighingDocumentRef}
        component="article"
        data-testid="manga-weighing-document"
        aria-labelledby="manga-weighing-document-title"
        variant="outlined"
        sx={{
          mb: 2, borderColor: 'primary.main', overflow: 'hidden', minWidth: 0,
          gridColumn: '1 / -1',
          '& table': { minWidth: { xs: 0, sm: 520 } },
          '& .MuiTableContainer-root': { overflowX: { xs: 'hidden', sm: 'auto' } },
        }}
      >
        <DialogTitle id="manga-weighing-document-title" tabIndex={-1}>
          Pesaje de {weighingDialog?.manga?.codigo}
        </DialogTitle>
        <DialogContent>
          {weighingBusy && <CircularProgress size={24} />}
          {weighingDialog?.detail?.regularizado && (
            <Stack spacing={1.5} sx={{ pt: 1 }}>
              <Typography fontWeight={800}>{weighingDialog.detail.vigente.peso_fisico_neto_kg} kg netos</Typography>
              <Typography variant="body2">
                {weighingDialog.detail.vigente.fecha_local_pesaje.split('-').reverse().join('/')}
                {' · Pesaje final regularizado · Entregada a Armado'}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Bruto {weighingDialog.detail.vigente.peso_bruto_kg} kg
                {' · '}Tara {weighingDialog.detail.vigente.tara_kg} kg
              </Typography>
              <PostWeighingLabelVisualization
                regularizedManga={weighingDialog.manga}
                canReprint={canReprintPost}
                actorId={actorId}
              />
            </Stack>
          )}
          {weighingDialog?.detail && !weighingDialog.detail.regularizado && (
            <Stack spacing={2} sx={{ pt: 1 }}>
              {weighingDialog.detail.anulacion && (
                <Alert severity="warning">
                  Pesaje anulado: {weighingDialog.detail.anulacion.motivo}. Los QR anteriores ya no son válidos.
                </Alert>
              )}
              {weighingDialog.detail.reapertura && (
                <Alert severity="warning">
                  Cierre reabierto: {weighingDialog.detail.reapertura.motivo}. La manga conserva su QR.
                </Alert>
              )}
              {weighingDialog.detail.original && (
                <Alert severity="info">
                  El original es inmutable. Una corrección aprobada crea una proyección vigente y otra etiqueta final.
                </Alert>
              )}
              {!weighingDialog.detail.original && weighingDialog.manga.continuidad?.ultimo_control && (
                <Alert severity="info">
                  Manga abierta con control vigente de{' '}
                  {weighingDialog.manga.continuidad.ultimo_control.peso_neto_kg} kg.
                  La corrección conserva este control y el mismo QR.
                </Alert>
              )}
              {weighingDialog.detail.correccion_asignacion && (
                <Alert severity="success">
                  <Stack spacing={0.4}>
                    <Typography variant="body2" fontWeight={850}>
                      Corrección auditada {weighingDialog.detail.correccion_asignacion.id} ya aplicada
                    </Typography>
                    <Typography variant="body2">
                      {weighingDialog.detail.correccion_asignacion.origen?.trabajo_codigo || 'Origen sin código'}
                      {' → '}
                      {weighingDialog.detail.correccion_asignacion.destino?.trabajo_codigo || 'Destino sin código'}
                    </Typography>
                    <Typography variant="body2">
                      Motivo: {weighingDialog.detail.correccion_asignacion.motivo}
                      {' · '}Actor: {weighingDialog.detail.correccion_asignacion.actor_id}
                    </Typography>
                    <Typography variant="caption">
                      Operación: {weighingDialog.detail.correccion_asignacion.operation_id}
                    </Typography>
                    <Typography variant="body2">
                      Para el piloto esta manga admite una sola corrección de OT/Trabajo.
                    </Typography>
                  </Stack>
                </Alert>
              )}
              {canReattributeManga
                && weighingDialog.manga.unidad_inventario === 'KG'
                && (weighingDialog.detail.vigente
                  || weighingDialog.manga.continuidad?.ultimo_control)
                && !weighingDialog.detail.correccion_asignacion
                && !weighingDialog.detail.anulacion && (
                <Paper variant="outlined" sx={{ p: 1.5, borderColor: 'warning.main' }}>
                  <Stack spacing={1}>
                    <Typography fontWeight={850} color="warning.dark">
                      Corregir OT / Trabajo de color
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Conserva manga, QR, pesajes y saldo KG. Solo se permite una OT/Trabajo
                      compatible y se bloquea si ya hubo recepción, reserva, retiro, retorno,
                      división o movimiento posterior.
                    </Typography>
                    <FormControl fullWidth size="small" error={Boolean(touchedFields.correctionTarget && !assignmentCorrectionForm.destinoTrabajoId)}>
                      <InputLabel id="assignment-correction-target-label">Trabajo destino</InputLabel>
                      <Select
                        labelId="assignment-correction-target-label"
                        label="Trabajo destino"
                        value={assignmentCorrectionForm.destinoTrabajoId}
                        onBlur={() => touchField('correctionTarget')}
                        onChange={(event) => {
                          setAssignmentCorrectionForm((current) => ({
                            ...current,
                            destinoTrabajoId: event.target.value,
                            destinoAsignacionId: '',
                            operationId: '',
                          }));
                          setAssignmentCorrectionPreview(null);
                        }}
                      >
                        <MenuItem value=""><em>Seleccionar</em></MenuItem>
                        {assignmentCorrectionTargets
                          .filter((work) => work.id !== weighingDialog.manga.trabajo_color_actual_id)
                          .map((work) => (
                            <MenuItem key={work.id} value={work.id}>
                              {work.otCodigo || 'OT'} · {work.codigo} · {work.color_nombre || work.color || 'color'}
                            </MenuItem>
                          ))}
                      </Select>
                      {touchedFields.correctionTarget && !assignmentCorrectionForm.destinoTrabajoId && <FormHelperText>Selecciona el Trabajo destino.</FormHelperText>}
                    </FormControl>
                    {assignmentCorrectionForm.destinoTrabajoId && (
                      <FormControl fullWidth size="small" error={Boolean(touchedFields.correctionAssignment && !assignmentCorrectionForm.destinoAsignacionId)}>
                        <InputLabel id="assignment-correction-assignment-label">Asignación destino</InputLabel>
                        <Select
                          labelId="assignment-correction-assignment-label"
                          label="Asignación destino"
                          value={assignmentCorrectionForm.destinoAsignacionId}
                          onBlur={() => touchField('correctionAssignment')}
                          onChange={(event) => {
                            setAssignmentCorrectionForm((current) => ({
                              ...current, destinoAsignacionId: event.target.value, operationId: '',
                            }));
                            setAssignmentCorrectionPreview(null);
                          }}
                        >
                          <MenuItem value=""><em>Seleccionar</em></MenuItem>
                          {(assignmentCorrectionTargets.find(
                            (work) => work.id === assignmentCorrectionForm.destinoTrabajoId,
                          )?.asignaciones_personal || []).filter(
                            (assignment) => ['ACTIVA', 'PREVISTA'].includes(assignment.estado),
                          ).map((assignment) => (
                            <MenuItem key={assignment.id} value={assignment.id}>
                              {assignment.trabajador || `Trabajador #${assignment.trabajador_id}`} · {assignment.estado}
                            </MenuItem>
                          ))}
                        </Select>
                        {touchedFields.correctionAssignment && !assignmentCorrectionForm.destinoAsignacionId && <FormHelperText>Selecciona la asignación destino.</FormHelperText>}
                      </FormControl>
                    )}
                    <Button
                      variant="outlined"
                      disabled={weighingBusy || !assignmentCorrectionForm.destinoTrabajoId}
                      onClick={previewAssignmentCorrection}
                    >
                      Revisar compatibilidad y bloqueos
                    </Button>
                    {assignmentCorrectionPreview && (
                      <Stack spacing={1}>
                        <Alert severity={assignmentCorrectionPreview.puede_aplicar ? 'success' : 'warning'}>
                          <Typography variant="body2" fontWeight={800}>
                            {assignmentCorrectionPreview.puede_aplicar
                              ? 'Compatible: confirma el motivo para aplicar la corrección.'
                              : `Bloqueada: ${[
                                ...(assignmentCorrectionPreview.compatibilidad || []),
                                ...(assignmentCorrectionPreview.bloqueos || []),
                              ].map((item) => item.message).join(' ')}`}
                          </Typography>
                          {!assignmentCorrectionPreview.puede_aplicar && [
                            ...(assignmentCorrectionPreview.compatibilidad || []),
                            ...(assignmentCorrectionPreview.bloqueos || []),
                          ].some((item) => item.recovery) && (
                            <Typography variant="body2">
                              Cómo resolver: {[
                                ...(assignmentCorrectionPreview.compatibilidad || []),
                                ...(assignmentCorrectionPreview.bloqueos || []),
                              ].map((item) => item.recovery).filter(Boolean).join(' ')}
                            </Typography>
                          )}
                          <Typography variant="body2">
                            Manga/QR: {assignmentCorrectionPreview.manga.codigo}
                            {' · '}KG: {assignmentCorrectionPreview.kg_referencia || 'sin lectura'}
                            {assignmentCorrectionPreview.kg_fuente
                              ? ` (${assignmentCorrectionPreview.kg_fuente})` : ''}
                          </Typography>
                          <Typography variant="body2">
                            Origen: {assignmentCorrectionPreview.origen.ot_codigo}
                            {' / '}{assignmentCorrectionPreview.origen.trabajo_codigo}
                          </Typography>
                          <Typography variant="body2">
                            Destino: {assignmentCorrectionPreview.destino.ot_codigo}
                            {' / '}{assignmentCorrectionPreview.destino.trabajo_codigo}
                          </Typography>
                        </Alert>
                        {compactWeighing ? (
                          <Stack spacing={1} data-testid="assignment-preview-cards">
                            {(assignmentCorrectionPreview.verificaciones || []).map((check) => (
                              <Paper key={check.campo} variant="outlined" sx={{ p: 1.25 }}>
                                <Typography fontWeight={800}>{check.etiqueta}</Typography>
                                <Typography variant="body2">Origen: {check.origen ?? '—'}</Typography>
                                <Typography variant="body2">Destino: {check.destino ?? '—'}</Typography>
                                <Typography variant="body2">
                                  Resultado: {check.coincide ? 'PASS' : 'FAIL'}
                                </Typography>
                              </Paper>
                            ))}
                          </Stack>
                        ) : (
                          <TableContainer component={Paper} variant="outlined">
                            <Table size="small" aria-label="Verificaciones de compatibilidad">
                              <TableHead><TableRow>
                                <TableCell>Verificación</TableCell>
                                <TableCell>Origen</TableCell>
                                <TableCell>Destino</TableCell>
                                <TableCell>Resultado</TableCell>
                              </TableRow></TableHead>
                              <TableBody>
                                {(assignmentCorrectionPreview.verificaciones || []).map((check) => (
                                  <TableRow key={check.campo}>
                                    <TableCell>{check.etiqueta}</TableCell>
                                    <TableCell>{check.origen ?? '—'}</TableCell>
                                    <TableCell>{check.destino ?? '—'}</TableCell>
                                    <TableCell>{check.coincide ? 'PASS' : 'FAIL'}</TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </TableContainer>
                        )}
                      </Stack>
                    )}
                    <TextField
                      label="Motivo obligatorio"
                      multiline
                      minRows={2}
                      value={assignmentCorrectionForm.motivo}
                      error={Boolean(touchedFields.correctionReason && !assignmentCorrectionForm.motivo.trim())}
                      helperText={touchedFields.correctionReason && !assignmentCorrectionForm.motivo.trim() ? 'Indica el motivo de la corrección.' : undefined}
                      onBlur={() => touchField('correctionReason')}
                      onChange={(event) => setAssignmentCorrectionForm((current) => ({
                        ...current, motivo: event.target.value, operationId: '',
                      }))}
                    />
                    <Button
                      color="warning"
                      variant="contained"
                      disabled={weighingBusy || !assignmentCorrectionPreview?.puede_aplicar
                        || !assignmentCorrectionForm.destinoAsignacionId
                        || !assignmentCorrectionForm.motivo.trim()}
                      onClick={applyAssignmentCorrection}
                    >
                      Confirmar corrección auditada
                    </Button>
                  </Stack>
                </Paper>
              )}
              {weighingDialog.detail.original && (
              compactWeighing ? (
                <Stack spacing={1} data-testid="weighing-version-cards">
                  {[
                    ['Original', weighingDialog.detail.original],
                    ['Vigente', weighingDialog.detail.vigente],
                  ].filter(([, value]) => value).map(([label, value]) => (
                    <Paper key={label} variant="outlined" sx={{ p: 1.25 }}>
                      <Typography fontWeight={800}>{label}</Typography>
                      <Stack spacing={0.25} sx={{ mt: 0.5 }}>
                        <Typography variant="body2">Peso bruto: {value.peso_bruto_kg} kg</Typography>
                        <Typography variant="body2">Tara: {value.tara_kg} kg</Typography>
                        <Typography variant="body2">Peso neto real: {value.peso_fisico_neto_kg} kg</Typography>
                        <Typography variant="body2">Cantidad: {value.cantidad_confirmada} un</Typography>
                        <Typography variant="body2">Peso fabricado teórico: {value.kg_produccion_ot} kg</Typography>
                      </Stack>
                    </Paper>
                  ))}
                </Stack>
              ) : (
                <TableContainer component={Paper} variant="outlined">
                  <Table size="small">
                    <TableHead><TableRow>
                      <TableCell>Versión</TableCell>
                      <TableCell align="right">Peso bruto (kg)</TableCell>
                      <TableCell align="right">Tara (kg)</TableCell>
                      <TableCell align="right">Peso neto real (kg)</TableCell>
                      <TableCell align="right">Cantidad (un)</TableCell>
                      <TableCell align="right">Peso fabricado teórico (kg)</TableCell>
                    </TableRow></TableHead>
                    <TableBody>
                      {[
                        ['Original', weighingDialog.detail.original],
                        ['Vigente', weighingDialog.detail.vigente],
                      ].filter(([, value]) => value).map(([label, value]) => (
                        <TableRow key={label}>
                          <TableCell>{label}</TableCell>
                          <TableCell align="right">{value.peso_bruto_kg}</TableCell>
                          <TableCell align="right">{value.tara_kg}</TableCell>
                          <TableCell align="right">{value.peso_fisico_neto_kg}</TableCell>
                          <TableCell align="right">{value.cantidad_confirmada}</TableCell>
                          <TableCell align="right">{value.kg_produccion_ot}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )
              )}

              <PostWeighingLabelVisualization
                label={postLabelForWeighing(weighingDialog.detail, weighingDialog.manga)}
                pesaje={weighingDialog.detail.current_source?.pesaje || weighingDialog.detail.vigente}
                stationId={weighingDialog.manga.station_id || weighingDialog.manga.estacion_id || ''}
                canReprint={canReprintPost}
                actorId={actorId}
              />

              {canRequestCorrection && weighingDialog.detail.vigente
                && !weighingDialog.detail.anulacion && (
                <Stack spacing={1} sx={{ order: 2 }}>
                  <Divider />
                  <Typography fontWeight={850}>Solicitar corrección</Typography>
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
                    <TextField
                      type="number"
                      label="Peso bruto (kg)"
                      size="small"
                      value={correctionForm.peso_bruto_kg}
                      onChange={(event) => setCorrectionForm({
                        ...correctionForm, peso_bruto_kg: event.target.value,
                      })}
                    />
                    <TextField
                      type="number"
                      label="Tara (kg)"
                      size="small"
                      value={correctionForm.tara_kg}
                      onChange={(event) => setCorrectionForm({
                        ...correctionForm, tara_kg: event.target.value,
                      })}
                    />
                    <TextField
                      type="number"
                      label="Cantidad (un)"
                      size="small"
                      value={correctionForm.cantidad_confirmada}
                      onChange={(event) => setCorrectionForm({
                        ...correctionForm, cantidad_confirmada: event.target.value,
                      })}
                    />
                  </Stack>
                  <TextField
                    label="Motivo obligatorio"
                    multiline
                    minRows={2}
                    value={correctionForm.motivo}
                    error={Boolean(touchedFields.correctionReason && !correctionForm.motivo.trim())}
                    helperText={touchedFields.correctionReason && !correctionForm.motivo.trim() ? 'Indica el motivo de la corrección.' : undefined}
                    onBlur={() => touchField('correctionReason')}
                    onChange={(event) => setCorrectionForm({
                      ...correctionForm, motivo: event.target.value,
                    })}
                  />
                  <Button
                    variant="outlined"
                    disabled={weighingBusy || !correctionForm.motivo.trim()}
                    onClick={requestWeighingCorrection}
                  >
                    Solicitar corrección
                  </Button>
                </Stack>
              )}

              {canReopenManga && weighingDialog.detail.vigente
                && !weighingDialog.detail.anulacion && (
                <Paper variant="outlined" sx={{ p: 1.5, borderColor: 'warning.main', order: 1 }}>
                  <Stack spacing={1}>
                    <Typography fontWeight={850} color="warning.dark">
                      Reabrir manga
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Devuelve esta misma manga a llenado. Conserva su ID, QR, controles,
                      cupo y el cierre anterior en el historial; invalida la etiqueta final.
                    </Typography>
                    <FormControl fullWidth size="small">
                      <InputLabel id="reopening-type-label">Tipo de reapertura</InputLabel>
                      <Select
                        labelId="reopening-type-label"
                        label="Tipo de reapertura"
                        value={reopeningForm.tipo_reapertura}
                        onBlur={() => touchField('reopeningType')}
                        onChange={(event) => setReopeningForm({
                          ...reopeningForm, tipo_reapertura: event.target.value,
                        })}
                        inputProps={{ 'aria-label': 'Tipo de reapertura' }}
                      >
                        <MenuItem value="CIERRE_ACCIDENTAL">Cierre accidental</MenuItem>
                        <MenuItem value="CONTINUAR_LLENADO">Continuar llenado</MenuItem>
                      </Select>
                      {touchedFields.reopeningType && !reopeningForm.tipo_reapertura && <FormHelperText>Selecciona el tipo de reapertura.</FormHelperText>}
                    </FormControl>
                    {reopeningForm.tipo_reapertura === 'CIERRE_ACCIDENTAL' && (
                      <Alert severity="info">
                        El NET anterior quedará solo en el historial y no limitará el
                        siguiente pesaje. Úselo cuando la lectura o el cierre fueron erróneos.
                      </Alert>
                    )}
                    {reopeningForm.tipo_reapertura === 'CONTINUAR_LLENADO' && (
                      <Alert severity="info">
                        El NET final de {weighingDialog.detail.vigente.peso_fisico_neto_kg} kg
                        será la línea base. El siguiente pesaje deberá superarlo y mostrará
                        únicamente la diferencia agregada.
                      </Alert>
                    )}
                    <Alert severity="warning">
                      Retire o marque como inválida la etiqueta final anterior antes de continuar.
                    </Alert>
                    <TextField
                      label="Motivo de reapertura"
                      multiline
                      minRows={2}
                      value={reopeningForm.motivo}
                      error={Boolean(touchedFields.reopeningReason && !reopeningForm.motivo.trim())}
                      helperText={touchedFields.reopeningReason && !reopeningForm.motivo.trim() ? 'Indica el motivo de reapertura.' : undefined}
                      onBlur={() => touchField('reopeningReason')}
                      onChange={(event) => setReopeningForm({
                        ...reopeningForm, motivo: event.target.value,
                      })}
                    />
                    <TextField
                      label="Evidencia opcional de reapertura"
                      value={reopeningForm.evidencia}
                      onChange={(event) => setReopeningForm({
                        ...reopeningForm, evidencia: event.target.value,
                      })}
                    />
                    <Button
                      color="warning"
                      variant="contained"
                      disabled={weighingBusy || !reopeningForm.tipo_reapertura
                        || !reopeningForm.motivo.trim()}
                      onClick={reopenManga}
                    >
                      Reabrir manga y continuar con el mismo QR
                    </Button>
                  </Stack>
                </Paper>
              )}

              {canAnnulWeighing && weighingDialog.detail.vigente
                && !weighingDialog.detail.anulacion && (
                <Paper variant="outlined" sx={{ p: 1.5, borderColor: 'error.light', order: 3 }}>
                  <Stack spacing={1}>
                    <Typography fontWeight={850} color="error">Anular pesaje</Typography>
                    <Typography variant="body2" color="text.secondary">
                      Invalida ambas etiquetas, anula la manga y devuelve su cupo al Trabajo de color. Si ingresó a Almacén, exige primero la reversa.
                    </Typography>
                    <TextField
                      label="Motivo de anulación"
                      multiline
                      minRows={2}
                      value={annulmentForm.motivo}
                      error={Boolean(touchedFields.annulmentReason && !annulmentForm.motivo.trim())}
                      helperText={touchedFields.annulmentReason && !annulmentForm.motivo.trim() ? 'Indica el motivo de anulación.' : undefined}
                      onBlur={() => touchField('annulmentReason')}
                      onChange={(event) => setAnnulmentForm({
                        ...annulmentForm, motivo: event.target.value,
                      })}
                    />
                    <TextField
                      label="Evidencia opcional"
                      value={annulmentForm.evidencia}
                      onChange={(event) => setAnnulmentForm({
                        ...annulmentForm, evidencia: event.target.value,
                      })}
                    />
                    <Button
                      color="error"
                      variant="contained"
                      disabled={weighingBusy || !annulmentForm.motivo.trim()}
                      onClick={annulWeighing}
                    >
                      Anular pesaje definitivamente
                    </Button>
                  </Stack>
                </Paper>
              )}

              {weighingDialog.detail.correcciones?.map((correction) => (
                <Paper key={correction.id} variant="outlined" sx={{ p: 1.5, order: 4 }}>
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} alignItems={{ md: 'center' }}>
                    <Box sx={{ flex: 1 }}>
                      <Typography fontWeight={800}>
                        {correction.estado} · solicitante #{correction.requested_by_id}
                      </Typography>
                      <Typography variant="body2">{correction.reason}</Typography>
                    </Box>
                    {canApproveCorrection && correction.estado === 'PENDIENTE' && (
                      <Button
                        variant="contained"
                        color="warning"
                        disabled={weighingBusy}
                        onClick={() => approveWeighingCorrection(correction.id)}
                      >
                        Aprobar corrección
                      </Button>
                    )}
                  </Stack>
                </Paper>
              ))}

              {weighingDialog.detail.historial?.length > 1 && (
                <Paper variant="outlined" sx={{ p: 1.5, order: 5 }}>
                  <Stack spacing={1}>
                    <Typography fontWeight={850}>Historial de cierres</Typography>
                    {weighingDialog.detail.historial.map((entry) => (
                      <Box key={entry.pesaje.public_id}>
                        <Typography variant="body2" fontWeight={750}>
                          {entry.pesaje.estado} · NET {entry.pesaje.peso_fisico_neto_kg} kg
                        </Typography>
                        {entry.reapertura && (
                          <Typography variant="body2" color="text.secondary">
                            Reabierto: {entry.reapertura.motivo}
                          </Typography>
                        )}
                        {entry.anulacion && (
                          <Typography variant="body2" color="text.secondary">
                            Anulado: {entry.anulacion.motivo}
                          </Typography>
                        )}
                      </Box>
                    ))}
                  </Stack>
                </Paper>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions><Button onClick={closeWeighing}>Volver al Trabajo</Button></DialogActions>
      </Paper>
        ),
        mangaDocumentSlotRef.current,
      )}
    </Stack>
  );
}
