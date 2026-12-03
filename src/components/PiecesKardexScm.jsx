import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  FormControl,
  InputAdornment,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  TablePagination,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableFooter,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import PageHeader from './ui/PageHeader';
import { BalanceGrid, MovementGrid } from './inventoryKardexTables';
import PesajesHistoryView from './PesajesHistoryView';
import { useScmActor } from '../context/ScmActorContext';
import {
  explorarSaldosInventarioScm,
  exportarKardexPiezasScm,
  listarMovimientosInventarioScm,
  obtenerInventarioPiezasScm,
} from '../services/scmInventoryApi';
import { mensajeErrorScm } from '../services/scmEngineeringApi';
import { obtenerResumenInventarioScm } from '../services/scmWarehouseOperationsApi';

const EMPTY_ROWS = [];
const EMPTY_SUMMARY = {};
const PIECES_QUERY = { kardex: 'PIEZAS_WIP', unidad: 'KG' };
const BALANCE_SORTS = [
  { value: 'CODIGO', label: 'Código A–Z' },
  { value: 'NOMBRE', label: 'Nombre A–Z' },
  { value: 'FISICO_DESC', label: 'Mayor stock registrado' },
  { value: 'LIBRE_DESC', label: 'Mayor stock libre' },
  { value: 'ACTUALIZADO', label: 'Actualización reciente' },
];
const MOVEMENT_SORTS = ['RECIENTES', 'ANTIGUOS'];
const DEFAULT_FILTERS = {
  tab: 'balances',
  q: '',
  location: 'TODAS',
  availability: 'TODOS',
  sort: 'CODIGO',
  limit: 25,
};
const AVAILABILITY_FILTERS = ['TODOS', 'CON_EXISTENCIA', 'LIBRE', 'RESERVADO', 'NO_DISPONIBLE'];
const PENDING_ZONE = '__PENDIENTE__';

const todayInLima = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const isIsoDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
};

const dateRangeMessage = (start, end) => {
  if (!start && !end) return '';
  if ((start && !isIsoDate(start)) || (end && !isIsoDate(end))) return 'Usa fechas válidas con formato AAAA-MM-DD.';
  if (start && end && start > end) return 'La fecha inicial no puede ser posterior a la fecha final.';
  return '';
};

const readUrlFilters = (params) => {
  const tab = params.get('tab') === 'movements' ? 'movements' : 'balances';
  const requestedSort = params.get('ordenar');
  const allowedSorts = tab === 'movements' ? MOVEMENT_SORTS : BALANCE_SORTS.map((item) => item.value);
  return {
    tab,
    q: params.get('q') || '',
    location: params.get('ubicacion') || 'TODAS',
    availability: AVAILABILITY_FILTERS.includes(params.get('disponibilidad'))
      ? params.get('disponibilidad')
      : 'TODOS',
    pieceIds: String(params.get('pieza_id') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    pieceLabel: params.get('pieza_label') || '',
    dateFrom: params.get('fecha_desde') || '',
    dateTo: params.get('fecha_hasta') || '',
    sort: allowedSorts.includes(requestedSort) ? requestedSort : tab === 'movements' ? 'RECIENTES' : 'CODIGO',
    limit: [25, 50, 100].includes(Number(params.get('limite')))
      ? Number(params.get('limite'))
      : DEFAULT_FILTERS.limit,
    manga: params.get('manga') || '',
  };
};

const pieceIdsParam = (pieceIds) => (Array.isArray(pieceIds) ? pieceIds.filter(Boolean).join(',') : String(pieceIds || '').trim());

const canonicalDisplayId = (value) => {
  const raw = String(value || '').trim();
  return raw && !raw.includes(':') && /^\d+$/.test(raw) ? `PIEZA:${raw}` : raw.toUpperCase();
};

const optionIdentity = (option) => String(option?.id || '').trim();

const isWipArticle = (article) => {
  const raw = String(article?.clase || article?.class_name || article?.tipo || article?.id || '').toUpperCase();
  return raw.includes('WIP');
};

const articleOptionId = (article) => {
  const rawId = article?.id ?? article?.articulo_scm_id ?? article?.articulo_id;
  if (rawId === null || rawId === undefined || rawId === '') return '';
  const value = String(rawId);
  if (value.includes(':')) return value.toUpperCase();
  return `${isWipArticle(article) ? 'WIP' : 'ARTICULO'}:${value}`;
};

const masterOptionId = (piece) => {
  const rawId = piece?.id ?? piece?.pieza_id;
  if (rawId === null || rawId === undefined || rawId === '') return '';
  const value = String(rawId);
  return value.includes(':') ? value.toUpperCase() : `PIEZA:${value}`;
};

const selectorOptions = (summary) => {
  const articles = (Array.isArray(summary?.articulos) ? summary.articulos : [])
    .map((article) => {
      const id = articleOptionId(article);
      if (!id) return null;
      const label = article?.nombre || article?.articulo_nombre || article?.codigo || id;
      return {
        id,
        label,
        shortLabel: label,
        group: isWipArticle(article) ? 'WIP' : 'Pieza-color',
        detail: article?.codigo,
        optionType: 'article',
      };
    })
    .filter(Boolean);
  const masters = (Array.isArray(summary?.piezas) ? summary.piezas : [])
    .map((piece) => {
      const id = masterOptionId(piece);
      if (!id) return null;
      const label = piece?.nombre || piece?.pieza_nombre || piece?.codigo || id;
      return {
        id,
        label,
        shortLabel: label,
        group: 'Pieza',
        detail: 'Todos los colores',
        optionType: 'master',
      };
    })
    .filter(Boolean);
  const unique = new Map();
  [...articles, ...masters].forEach((option) => {
    if (!unique.has(option.id)) unique.set(option.id, option);
  });
  return [...unique.values()].sort((left, right) =>
    left.group.localeCompare(right.group, 'es') || left.label.localeCompare(right.label, 'es'));
};

const selectedFromUrl = (pieceIds, pieceLabel, options) => {
  const legacyLabels = String(pieceLabel || '').split(' · ').map((value) => value.trim()).filter(Boolean);
  return pieceIds.map((id, index) => {
    const canonicalId = canonicalDisplayId(id);
    return options.find((option) => option.id === canonicalId) || {
      id: canonicalId,
      label: legacyLabels[index] || canonicalId,
      shortLabel: legacyLabels[index] || canonicalId,
      group: 'Selección actual',
      detail: 'Filtro heredado',
      optionType: 'legacy',
    };
  });
};

const number = (value) => Number(value || 0);
const unit = (item) =>
  String(item?.unidad || item?.unidad_inventario || item?.articulo?.unidad || 'KG').toUpperCase();
const pageFrom = (payload, fallbackLength = 0) =>
  payload?.page || {
    total: fallbackLength,
    has_more: false,
    next_cursor: null,
    limit: 25,
  };

const formatKgNumber = (value) => number(value).toLocaleString('es-PE', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

const formatKg = (value) => `${formatKgNumber(value)} KG`;

const formatKgMaybe = (value) => value === null || value === undefined || value === '' ? 'Sin pesaje' : formatKg(value);
const formatRepesaje = (value) => value === null || value === undefined || value === '' ? 'Sin repesaje' : formatKg(value);

const formatDate = (value) => value
  ? new Date(value).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' })
  : 'Sin registro';

const formatLimaDate = (value) => value
  ? new Date(value).toLocaleString('es-PE', { timeZone: 'America/Lima' })
  : 'No informado';

const initialZoneKey = (item) => item?.zona_codigo || PENDING_ZONE;

const initialZoneLabel = (item) => item?.zona || (item?.zona_codigo ? item.zona_codigo : 'Zona por confirmar');

const CUSTODY_LABELS = {
  RETIRADA_ARMADO: 'Salida a Armado',
  DISPONIBLE_PRODUCCION: 'Disponible',
  EN_PRODUCCION: 'En producción',
  RECIBIDA_ALMACEN: 'Recibida en almacén',
  ALMACENADA_CONTROLADA: 'Almacenada y controlada',
  RESERVADA: 'Reservada',
  REPESADA_PENDIENTE_RECEPCION: 'Repesaje pendiente de recepción',
  PENDIENTE_CALIDAD: 'Pendiente de Calidad',
  PENDIENTE_VERIFICACION: 'Pendiente de verificación',
  REVERSADA: 'Reversada',
};

const custodyLabel = (item) => {
  const raw = item?.custodia_nombre || item?.custodia || item?.estado_logistico;
  if (!raw) return 'No informado';
  const normalized = String(raw).toLocaleUpperCase('es');
  if (normalized.includes('ARMAD')) return 'Salida a Armado';
  if (normalized.includes('NO_HABIDA') || normalized.includes('NO HABIDA')) return 'No habida · pendiente de aprobación';
  const key = String(raw).toLocaleUpperCase('es');
  return CUSTODY_LABELS[key] || String(raw).replaceAll('_', ' ').toLocaleLowerCase('es').replace(/^./, (letter) => letter.toUpperCase());
};

const statusLabel = (item) => {
  const raw = item?.estado_nombre || item?.estado;
  if (!raw) return 'No informado';
  const normalized = String(raw).toLocaleUpperCase('es');
  if (normalized.includes('NO_HABIDA') || normalized.includes('NO HABIDA')) return 'No habida · pendiente de aprobación';
  return CUSTODY_LABELS[normalized] || String(raw).replaceAll('_', ' ').toLocaleLowerCase('es').replace(/^./, (letter) => letter.toUpperCase());
};

const isArmadoCustody = (item) => String(item?.custodia_nombre || item?.estado_nombre || item?.custodia || item?.estado || item?.estado_logistico || '')
  .toLocaleUpperCase('es').includes('ARMAD');

const isAvailableCustody = (item) => Number(item?.disponible_kg ?? 0) > 0;

const summaryCellSx = {
  px: { xs: 0.75, sm: 2 },
  py: { xs: 0.75, sm: 1 },
  fontSize: { xs: '0.72rem', sm: '0.875rem' },
  lineHeight: 1.2,
};

const itemSearchText = (item) => [
  item?.manga, item?.of, item?.ot, item?.pieza, item?.color, item?.zona_codigo,
  item?.zona, item?.custodia, item?.estado, item?.origen, item?.custodia_nombre, item?.estado_nombre, item?.origen_nombre,
].filter(Boolean).join(' ').toLocaleLowerCase('es');

const registeredKg = (item) => item?.neto_kardex_kg ?? item?.neto_kg;
const observedKg = (item) => item?.neto_observado_kg;
const originLabel = (item) => item?.origen_nombre || item?.origen || 'Conteo de mangas';
const initialInventoryQuery = (item) => {
  const pieceName = item?.pieza_nombre || item?.pieza || item?.articulo?.nombre || item?.articulo_nombre || '';
  const color = item?.color_nombre || '';
  const normalizedPiece = String(pieceName).toLocaleLowerCase('es');
  const normalizedColor = String(color).trim().toLocaleLowerCase('es');
  return [pieceName, normalizedColor && !normalizedPiece.includes(normalizedColor) ? color : null]
    .filter(Boolean).join(' ');
};
const initialInventoryHref = (item, returnTo = '') => {
  const value = initialInventoryQuery(item);
  if (!value) return null;
  const params = new URLSearchParams({ vista: 'inventario', inventario_q: value });
  if (returnTo) params.set('inventario_return', returnTo);
  return `/almacen/kardex-piezas?${params.toString()}`;
};
const pesajesMangaHref = (item) => {
  const manga = String(item?.manga || '').trim();
  if (!manga) return null;
  return `/almacen/kardex-piezas?${new URLSearchParams({ vista: 'pesajes', manga }).toString()}`;
};
const safeStockReturn = (value) => {
  const raw = String(value || '');
  if (!raw.startsWith('/')) return '';
  try {
    const url = new URL(raw, 'http://local.invalid');
    if (url.pathname !== '/almacen/kardex-piezas') return '';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '';
  }
};

function InitialInventoryView({ reloadSignal = 0, onExport, exporting = false, initialQuery = '', initialZone = 'TODAS', onFiltersChange, returnTo = '' }) {
  const [items, setItems] = useState([]);
  const [zones, setZones] = useState([]);
  const [pending, setPending] = useState([]);
  const [originQuery] = useState(initialQuery);
  const query = initialQuery;
  const zoneFilter = initialZone;
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const version = requestVersion.current + 1;
    requestVersion.current = version;
    setStatus('loading');
    setError('');
    try {
      const payload = await obtenerInventarioPiezasScm();
      if (version !== requestVersion.current) return;
      setItems(Array.isArray(payload?.items) ? payload.items : []);
      setZones(Array.isArray(payload?.zonas) ? payload.zonas : []);
      setPending(Array.isArray(payload?.pendientes) ? payload.pendientes : []);
      setStatus('ready');
    } catch (cause) {
      if (version !== requestVersion.current) return;
      setError(mensajeErrorScm(cause, 'No se pudo cargar el inventario por habitación.'));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) load();
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [load, reloadSignal]);

  const zonesWithPending = useMemo(() => {
    const known = new Map(zones.filter((zone) => zone?.codigo).map((zone) => [zone.codigo, zone]));
    [...items, ...pending].forEach((item) => {
      const code = item?.zona_codigo;
      if (code && !known.has(code)) known.set(code, { codigo: code, nombre: item.zona || code });
    });
    return [...known.values()].sort((left, right) => String(left.nombre).localeCompare(String(right.nombre), 'es'));
  }, [items, pending, zones]);

  const matches = useCallback((item) => (
    (zoneFilter === 'TODAS' || initialZoneKey(item) === zoneFilter)
    && (!query.trim() || itemSearchText(item).includes(query.trim().toLocaleLowerCase('es')))
  ), [query, zoneFilter]);
  const visibleItems = useMemo(() => items.filter(matches), [items, matches]);
  const visiblePending = useMemo(() => pending.filter(matches), [matches, pending]);
  const summaryByZone = useMemo(() => {
    const grouped = new Map();
    visibleItems.forEach((item) => {
      const key = initialZoneKey(item);
      const current = grouped.get(key) || { key, label: initialZoneLabel(item), count: 0, historic: 0, available: 0 };
      current.count += 1;
      current.historic += number(registeredKg(item));
      current.available += number(item.disponible_kg);
      grouped.set(key, current);
    });
    return [...grouped.values()].sort((left, right) => left.label.localeCompare(right.label, 'es'));
  }, [visibleItems]);
  const availableCount = visibleItems.filter(isAvailableCustody).length;
  const armadoCount = visibleItems.filter(isArmadoCustody).length;
  const totals = useMemo(() => summaryByZone.reduce((result, row) => ({
    count: result.count + row.count,
    historic: result.historic + row.historic,
    available: result.available + row.available,
  }), { count: 0, historic: 0, available: 0 }), [summaryByZone]);
  const contextualQuery = originQuery.trim() && query.trim() === originQuery.trim();
  const emptyQueryMessage = contextualQuery && zoneFilter === 'TODAS' && visibleItems.length === 0 && visiblePending.length === 0
    ? `Sin zona física registrada para «${query.trim()}».`
    : 'No hay mangas que coincidan con los filtros.';

  const viewHeading = (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'flex-start', sm: 'center' }} justifyContent="space-between">
        <Typography component="h2" variant="h5" fontWeight={850}>Inventario por habitación</Typography>
        {returnTo && <Button component={RouterLink} to={returnTo} size="small" variant="outlined">Volver a Stock</Button>}
      </Stack>
      <Typography variant="body2" color="text.secondary">Integra las mangas del conteo y la precarga histórica. La habitación ayuda a localizarlas y no crea un saldo separado.</Typography>
    </Box>
  );

  if (status === 'loading') {
    return (
      <Stack spacing={2.5}>
        {viewHeading}
        <Alert severity="info" role="status" aria-label="Cargando inventario por habitación">Cargando inventario por habitación…</Alert>
      </Stack>
    );
  }

  if (status === 'error') {
    return (
      <Stack spacing={2.5}>
        {viewHeading}
        <Alert severity="error" action={<Button color="inherit" onClick={load}>Reintentar</Button>}>{error}</Alert>
      </Stack>
    );
  }

  return (
    <Stack spacing={2.5}>
      {viewHeading}
      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
          <TextField
            fullWidth
            size="small"
            label="Buscar manga, pieza u orden"
            value={query}
            onChange={(event) => onFiltersChange?.({ inventario_q: event.target.value || null })}
            sx={{ flex: 2 }}
          />
          <FormControl size="small" sx={{ minWidth: { md: 280 } }}>
            <InputLabel id="initial-zone-label">Zona física</InputLabel>
            <Select labelId="initial-zone-label" label="Zona física" value={zoneFilter} onChange={(event) => onFiltersChange?.({ inventario_zona: event.target.value === 'TODAS' ? null : event.target.value })}>
              <MenuItem value="TODAS">Todas las zonas</MenuItem>
              <MenuItem value={PENDING_ZONE}>Zona por confirmar</MenuItem>
              {zonesWithPending.map((zone) => <MenuItem key={zone.codigo} value={zone.codigo}>{zone.nombre}</MenuItem>)}
            </Select>
          </FormControl>
        </Stack>
      </Paper>
      <Paper variant="outlined" sx={{ overflow: 'hidden', borderRadius: 3 }}>
        <Box sx={{ p: 2, pb: 1 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} spacing={1}>
            <Box>
          <Typography component="h2" variant="h6" fontWeight={850}>Resumen por zona</Typography>
          <Typography variant="body2" color="text.secondary">{visibleItems.length} {visibleItems.length === 1 ? 'manga' : 'mangas'} en la consulta · {availableCount} {availableCount === 1 ? 'disponible' : 'disponibles'} · {armadoCount} {armadoCount === 1 ? 'salida' : 'salidas'} a Armado. Las piezas informadas sin pesaje se muestran aparte.</Typography>
            </Box>
          </Stack>
        </Box>
        <TableContainer>
          <Table size="small" aria-label="Resumen por zona" sx={{ width: '100%', tableLayout: { xs: 'fixed', sm: 'auto' } }}>
            <TableHead><TableRow><TableCell sx={{ ...summaryCellSx, width: { xs: '43%', sm: 'auto' }, whiteSpace: { xs: 'normal', sm: 'nowrap' } }}>Zona</TableCell><TableCell align="right" sx={{ ...summaryCellSx, width: { xs: '13%', sm: 'auto' }, whiteSpace: { xs: 'normal', sm: 'nowrap' } }}>Mangas</TableCell><TableCell align="right" sx={{ ...summaryCellSx, width: { xs: '22%', sm: 'auto' }, whiteSpace: { xs: 'normal', sm: 'nowrap' } }}>Neto registrado kg</TableCell><TableCell align="right" sx={{ ...summaryCellSx, width: { xs: '22%', sm: 'auto' }, whiteSpace: { xs: 'normal', sm: 'nowrap' } }}>Disponible kg</TableCell></TableRow></TableHead>
            <TableBody>
              {summaryByZone.map((row) => <TableRow key={row.key}><TableCell sx={{ ...summaryCellSx, overflowWrap: 'anywhere' }}>{row.label}</TableCell><TableCell align="right" sx={{ ...summaryCellSx, whiteSpace: 'nowrap' }}>{row.count}</TableCell><TableCell align="right" sx={{ ...summaryCellSx, whiteSpace: 'nowrap' }}>{formatKgNumber(row.historic)}</TableCell><TableCell align="right" sx={{ ...summaryCellSx, whiteSpace: 'nowrap' }}>{formatKgNumber(row.available)}</TableCell></TableRow>)}
              {summaryByZone.length === 0 && <TableRow><TableCell colSpan={4}><Typography color="text.secondary">{emptyQueryMessage}</Typography></TableCell></TableRow>}
            </TableBody>
            <TableFooter><TableRow><TableCell sx={{ ...summaryCellSx, fontWeight: 850 }}>Total</TableCell><TableCell align="right" sx={{ ...summaryCellSx, fontWeight: 850, whiteSpace: 'nowrap' }}>{totals.count}</TableCell><TableCell align="right" sx={{ ...summaryCellSx, fontWeight: 850, whiteSpace: 'nowrap' }}>{formatKgNumber(totals.historic)}</TableCell><TableCell align="right" sx={{ ...summaryCellSx, fontWeight: 850, whiteSpace: 'nowrap' }}>{formatKgNumber(totals.available)}</TableCell></TableRow></TableFooter>
          </Table>
        </TableContainer>
      </Paper>
      {visiblePending.length > 0 && (
        <Paper variant="outlined" sx={{ overflow: 'hidden', borderRadius: 3 }}>
          <Box sx={{ p: 2, pb: 1 }}><Typography component="h2" variant="h6" fontWeight={850}>Piezas informadas sin pesaje</Typography><Typography variant="body2" color="text.secondary">No cuentan como manga ni como kilos hasta que exista un pesaje.</Typography></Box>
          <TableContainer><Table size="small" aria-label="Piezas informadas sin pesaje"><TableHead><TableRow><TableCell>Pieza</TableCell><TableCell>OF / OT</TableCell><TableCell>Zona física registrada</TableCell></TableRow></TableHead><TableBody>{visiblePending.map((item, index) => <TableRow key={`${item.pieza}-${item.of}-${item.ot}-${index}`}><TableCell>{item.pieza || 'Sin pieza'}</TableCell><TableCell>{[item.of, item.ot].filter(Boolean).join(' / ') || 'Sin orden'}</TableCell><TableCell>{initialZoneLabel(item)}</TableCell></TableRow>)}</TableBody></Table></TableContainer>
        </Paper>
      )}
      <Paper variant="outlined" sx={{ overflow: 'hidden', borderRadius: 3 }}>
          <Box sx={{ p: 2, pb: 1 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} spacing={1}>
              <Typography component="h2" variant="h6" fontWeight={850}>Detalle por manga</Typography>
              <Button variant="outlined" size="small" aria-label="Descargar inventario en Excel" disabled={exporting} startIcon={exporting ? <CircularProgress color="inherit" size={16} /> : <DownloadOutlinedIcon />} onClick={() => onExport?.({ tabla: 'inventario', q: query.trim(), zona: zoneFilter === 'TODAS' ? undefined : zoneFilter === PENDING_ZONE ? 'SIN_ZONA' : zoneFilter })}>
                Descargar inventario
              </Button>
            </Stack>
          </Box>
        <TableContainer sx={{ maxWidth: '100%', overflowX: 'auto' }}>
          <Table size="small" aria-label="Detalle por manga" sx={{ minWidth: 1120 }}>
            <TableHead><TableRow><TableCell>Manga</TableCell><TableCell>OF / OT</TableCell><TableCell>Pieza / color</TableCell><TableCell>Fecha de pesaje</TableCell><TableCell>Neto registrado kg</TableCell><TableCell>Neto de repesaje kg</TableCell><TableCell>Disponible kg</TableCell><TableCell>Estado</TableCell><TableCell>Custodia</TableCell><TableCell>Zona física registrada</TableCell><TableCell>Procedencia</TableCell></TableRow></TableHead>
            <TableBody>
              {visibleItems.map((item, index) => <TableRow key={`${item.manga || 'manga'}-${index}`}><TableCell sx={{ fontWeight: 750 }}>{pesajesMangaHref(item) ? <Button component={RouterLink} to={pesajesMangaHref(item)} size="small" variant="text" sx={{ minWidth: 0, p: 0, fontWeight: 800 }}>{item.manga}</Button> : 'Sin ID'}</TableCell><TableCell>{[item.of, item.ot].filter(Boolean).join(' / ') || 'Sin orden'}</TableCell><TableCell>{[item.pieza, item.color].filter(Boolean).join(' · ') || 'Sin pieza/color'}</TableCell><TableCell>{formatDate(item.fecha_pesaje)}</TableCell><TableCell>{formatKgMaybe(registeredKg(item))}</TableCell><TableCell>{formatRepesaje(observedKg(item))}</TableCell><TableCell>{formatKg(item.disponible_kg)}</TableCell><TableCell><Chip size="small" label={statusLabel(item)} /></TableCell><TableCell><Chip size="small" label={custodyLabel(item)} color={isAvailableCustody(item) ? 'success' : 'default'} /></TableCell><TableCell>{initialZoneLabel(item)}</TableCell><TableCell>{originLabel(item)}</TableCell></TableRow>)}
              {visibleItems.length === 0 && <TableRow><TableCell colSpan={11}><Typography color="text.secondary">{emptyQueryMessage}</Typography></TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
    </Stack>
  );
}

const totalMetric = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const activeKardexTotals = (tab, payload) => {
  const raw = payload?.totales;
  if (!raw || typeof raw !== 'object') return null;
  if (tab === 'movements') {
    return {
      tab,
      entradas: totalMetric(raw.entradas_kg),
      salidas: totalMetric(raw.salidas_kg),
      saldoNeto: totalMetric(raw.saldo_neto_kg),
    };
  }
  return {
    tab,
    physical: totalMetric(raw.fisico_kg),
    reserved: totalMetric(raw.reservado_kg),
    unavailable: totalMetric(raw.no_disponible_kg),
    free: totalMetric(raw.libre_kg),
  };
};

const contextLocationsFrom = (payload) => {
  const source = payload?.ubicaciones_kardex;
  if (!Array.isArray(source)) return [];
  return source
    .map((item) => typeof item === 'string' ? item.trim() : item?.nombre || item?.codigo || '')
    .filter(Boolean);
};

const contextLabelFrom = (payload) => {
  const values = contextLocationsFrom(payload);
  return values.length > 1 ? `Varias ubicaciones en Kardex (${values.join(' · ')})` : values[0] || '';
};

const formatTotal = (value) => value === null
  ? '—'
  : `${value.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} KG`;

function SummaryCards({ tab, totals, asOf, loading, error, blocked = false }) {
  if (blocked || error) return null;
  if (!totals && !loading)
    return (
      <Alert severity="info">
        El listado no informó totales para este alcance.
      </Alert>
    );
  const cards = (totals?.tab || tab) === 'movements'
    ? [
      ['Entradas', totals?.entradas ?? null],
      ['Salidas', totals?.salidas ?? null],
      ['Saldo del período', totals?.saldoNeto ?? null, 'Entradas menos salidas.'],
    ]
    : [
      ['Stock registrado', totals?.physical ?? null],
      ['Reservado', totals?.reserved ?? null],
      ['No disponible', totals?.unavailable ?? null],
      ['Libre', totals?.free ?? null],
    ];
  return (
    <>
      <Stack direction="row" flexWrap="wrap" gap={1.25} aria-busy={loading || undefined}>
        {cards.map(([label, value, description]) => (
          <Paper
            key={label}
            variant="outlined"
            sx={{ flex: { xs: '1 1 calc(50% - 10px)', md: '1 1 0' }, p: 1.5, minWidth: 0 }}
          >
            <Typography variant="overline" color="primary" fontWeight={900}>
              {label}
            </Typography>
            <Typography variant="h5" fontWeight={850} sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', fontSize: { xs: '1.15rem', sm: '1.5rem' }, letterSpacing: '-0.02em' }}>
              {formatTotal(value)}
            </Typography>
            {description && <Typography variant="caption" color="text.secondary">{description}</Typography>}
          </Paper>
        ))}
        <Typography variant="caption" color="text.secondary" sx={{ flexBasis: '100%' }}>
              {loading ? 'Cargando totales…' : `Actualizado: ${formatLimaDate(asOf)} (Lima)`}
        </Typography>
      </Stack>
    </>
  );
}

export default function PiecesKardexScm() {
  const { actorId, can } = useScmActor();
  if (!can('INVENTARIO_VER'))
    return <Alert severity="warning">No tienes permiso para consultar inventario.</Alert>;
  return <PiecesKardexWorkspace key={actorId} can={can} />;
}

function PiecesKardexWorkspace({ can }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    tab: activeTab,
    q: debouncedQuery,
    location,
    availability,
    pieceIds,
    pieceLabel,
    dateFrom,
    dateTo,
    sort,
    limit: rowsPerPage,
    manga,
  } = readUrlFilters(searchParams);
  const effectiveQuery = debouncedQuery.trim();
  const pieceIdsKey = pieceIdsParam(pieceIds);
  const urlKey = searchParams.toString();
  const stockReturnHref = useMemo(() => {
    const params = new URLSearchParams(searchParams);
    params.delete('vista');
    params.delete('inventario_q');
    params.delete('inventario_return');
    return `/almacen/kardex-piezas${params.toString() ? `?${params.toString()}` : ''}`;
  }, [searchParams]);
  const inventoryView = ['inventario', 'inventario-inicial'].includes(searchParams.get('vista'));
  const pesajesView = searchParams.get('vista') === 'pesajes';
  const selectedTab = pesajesView ? 'pesajes' : inventoryView ? 'initial' : activeTab;
  const [draft, setDraft] = useState(null);
  const [pieceOpen, setPieceOpen] = useState(false);
  const pieceSearchOrigin = useRef(debouncedQuery);
  const query = draft?.urlKey === urlKey ? draft.value : debouncedQuery;
  const queryTimer = useRef(null);
  const dateRangeError = activeTab === 'movements' ? dateRangeMessage(dateFrom, dateTo) : '';
  const criteria = JSON.stringify([
    activeTab,
    effectiveQuery,
    location,
    availability,
    activeTab === 'movements' ? dateFrom : '',
    activeTab === 'movements' ? dateTo : '',
    pieceIdsKey,
    sort,
    rowsPerPage,
  ]);
  const [pagination, setPagination] = useState({ criteria, page: 0, cursors: [null] });
  const page = pagination.criteria === criteria ? pagination.page : 0;
  const cursor = page ? pagination.cursors[page] : null;
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [summaryRetryVersion, setSummaryRetryVersion] = useState(0);
  const [tableResult, setTableResult] = useState(null);
  const [summaryResult, setSummaryResult] = useState(null);
  const [exportState, setExportState] = useState('idle');
  const [exportError, setExportError] = useState('');
  const [exportNotice, setExportNotice] = useState('');
  const [initialRefreshVersion, setInitialRefreshVersion] = useState(0);
  const [pesajesRefreshVersion, setPesajesRefreshVersion] = useState(0);
  const exportController = useRef(null);
  const tableController = useRef(null);
  const exportRequest = useRef({ table: selectedTab, specificParams: {} });
  const mountedRef = useRef(true);
  const requestKey = JSON.stringify([criteria, page, cursor]);
  const currentTable = tableResult?.key === requestKey ? tableResult : null;
  const rows = currentTable?.items || EMPTY_ROWS;
  const pageMeta = currentTable?.meta || pageFrom();
  const busy = !dateRangeError && currentTable?.version !== refreshVersion;
  const error = !busy && currentTable?.error;
  const stale = Boolean(error && currentTable?.updatedAt);
  const lastUpdatedAt = currentTable?.updatedAt;
  const summary = summaryResult?.data || EMPTY_SUMMARY;
  const summaryError = summaryResult?.error;
  const pieceOptions = useMemo(() => selectorOptions(summary), [summary]);
  const selectedPieceOptions = useMemo(
    () => selectedFromUrl(pieceIdsKey ? pieceIdsKey.split(',').filter(Boolean) : [], pieceLabel, pieceOptions),
    [pieceIdsKey, pieceLabel, pieceOptions],
  );
  const pendingFreeText = !selectedPieceOptions.length
    && draft?.urlKey === urlKey
    && draft.value !== debouncedQuery;

  const refresh = () => {
    setRefreshVersion((value) => value + 1);
    if (inventoryView) setInitialRefreshVersion((value) => value + 1);
    if (pesajesView) setPesajesRefreshVersion((value) => value + 1);
  };

  const retrySummary = () => setSummaryRetryVersion((value) => value + 1);

  const downloadExport = async (table = selectedTab, specificParams = {}) => {
    exportRequest.current = { table, specificParams };
    const exportParams = {
      tabla: table === 'initial' ? 'inventario' : table === 'balances' ? 'saldos' : 'movimientos',
      ...(table === 'balances' || table === 'movements' ? PIECES_QUERY : {}),
      ...(table === 'balances' && availability !== 'TODOS' ? { disponibilidad: availability } : {}),
      ...(table !== 'initial' && location !== 'TODAS' ? { ubicacion: location } : {}),
      ...(table !== 'initial' && effectiveQuery ? { q: effectiveQuery } : {}),
      ...(table === 'movements' && dateFrom ? { fecha_desde: dateFrom } : {}),
      ...(table === 'movements' && dateTo ? { fecha_hasta: dateTo } : {}),
      ...(pieceIdsKey ? { pieza_id: pieceIdsKey } : {}),
      ...(table !== 'initial' ? { ordenar: sort } : {}),
      ...specificParams,
    };
    const exportLabel = table === 'initial' ? 'inventario por habitación' : table === 'movements' ? 'movimientos' : 'saldos';
    exportController.current?.abort();
    const controller = new AbortController();
    exportController.current = controller;
    setExportState('loading');
    setExportError('');
    setExportNotice('');
    try {
      const workbook = await exportarKardexPiezasScm(pieceIdsKey || undefined, { signal: controller.signal, params: exportParams });
      if (!mountedRef.current || controller.signal.aborted) return;
      const objectUrl = globalThis.URL?.createObjectURL?.(workbook.blob);
      if (!objectUrl) throw new Error('El navegador no pudo preparar el archivo Excel.');
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = workbook.filename || 'kardex-piezas-wip.xlsx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      globalThis.URL?.revokeObjectURL?.(objectUrl);
      setExportState('success');
      setExportNotice(`Excel descargado: ${exportLabel}.`);
    } catch (cause) {
      if (!mountedRef.current || controller.signal.aborted) return;
      setExportState('error');
      setExportError(mensajeErrorScm(cause, 'No se pudo descargar el Excel. Revisa tu conexión e inténtalo de nuevo.'));
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      exportController.current?.abort();
    };
  }, []);

  const updateUrl = useCallback(
    (updates, replace = true) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          Object.entries(updates).forEach(([key, value]) => {
            if (value === null || value === undefined || value === '' || value === 'TODAS' || value === 'TODOS') {
              next.delete(key);
            } else {
              next.set(key, String(value));
            }
          });
          return next;
        },
        { replace },
      );
    },
    [setSearchParams],
  );
  const handlePesajesMangaChange = useCallback((value) => updateUrl({ manga: value || null }, true), [updateUrl]);

  useEffect(() => () => globalThis.clearTimeout(queryTimer.current), [urlKey]);

  useEffect(() => {
    if (inventoryView || pesajesView) return undefined;
    let active = true;
    obtenerResumenInventarioScm(PIECES_QUERY)
      .then((data) => {
        if (active) setSummaryResult({ version: refreshVersion, data });
      })
      .catch((cause) => {
        if (active)
          setSummaryResult((previous) => ({
            version: refreshVersion,
            data: previous?.data,
            error: mensajeErrorScm(cause, 'No se cargó el resumen de piezas y WIP.'),
          }));
      });
    return () => {
      active = false;
    };
  }, [inventoryView, pesajesView, refreshVersion, summaryRetryVersion]);

  useEffect(() => {
    if (inventoryView || pesajesView) return undefined;
    let active = true;
    tableController.current?.abort();
    const controller = new AbortController();
    tableController.current = controller;
    const requestParams = {
      ...PIECES_QUERY,
      ...(effectiveQuery ? { q: effectiveQuery } : {}),
      ...(location !== 'TODAS' ? { ubicacion: location } : {}),
      ...(activeTab === 'balances' ? { disponibilidad: availability } : {}),
      ...(activeTab === 'movements' && dateFrom ? { fecha_desde: dateFrom } : {}),
      ...(activeTab === 'movements' && dateTo ? { fecha_hasta: dateTo } : {}),
      ...(pieceIdsKey ? { pieza_id: pieceIdsKey } : {}),
      ordenar: sort,
      limite: rowsPerPage,
      ...(cursor ? { cursor } : {}),
    };
    if (dateRangeError) {
      setTableResult({ key: requestKey, version: refreshVersion, items: [], meta: pageFrom() });
      return () => {
        active = false;
        controller.abort();
      };
    }
    const request =
      activeTab === 'balances'
        ? explorarSaldosInventarioScm(requestParams, { signal: controller.signal })
        : listarMovimientosInventarioScm(requestParams, { signal: controller.signal });
    request
      .then((payload) => {
        if (!active || controller.signal.aborted) return;
        const items = (payload?.items || []).filter((item) => unit(item) === 'KG');
        const result = {
          key: requestKey,
          tab: activeTab,
          version: refreshVersion,
          items,
          meta: pageFrom(payload, items.length),
          totals: activeKardexTotals(activeTab, payload),
          context: contextLabelFrom(payload),
          contextLocations: contextLocationsFrom(payload),
          asOf: payload?.as_of || null,
          updatedAt: payload?.as_of || new Date().toISOString(),
        };
        setTableResult(result);
      })
      .catch((cause) => {
        if (!active || controller.signal.aborted) return;
        setTableResult((previous) => ({
          ...(previous?.key === requestKey ? previous : {}),
          key: requestKey,
          tab: activeTab,
          version: refreshVersion,
          totals: null,
          context: '',
          contextLocations: [],
          asOf: null,
          error: mensajeErrorScm(cause, 'No se pudo cargar el Inventario de piezas y WIP.'),
        }));
      });
    return () => {
      active = false;
      controller.abort();
      if (tableController.current === controller) tableController.current = null;
    };
  }, [activeTab, availability, cursor, dateFrom, dateRangeError, dateTo, effectiveQuery, inventoryView, pesajesView, location, pieceIdsKey, requestKey, refreshVersion, rowsPerPage, sort]);

  const templateRows = tableResult?.tab === activeTab ? tableResult.items || EMPTY_ROWS : EMPTY_ROWS;
  const templateContextLocations = tableResult?.tab === activeTab ? tableResult.contextLocations || [] : [];
  const displayRows = busy ? templateRows : rows;
  const totals = busy ? null : currentTable?.totals || null;
  const contextLabel = busy ? '' : currentTable?.context || '';
  const contextLocations = busy ? templateContextLocations : currentTable?.contextLocations || [];
  const locationOptions = useMemo(() => {
    const values = new Map(
      (Array.isArray(summary.ubicaciones) ? summary.ubicaciones : [])
        .map((item) => [item.codigo, item.nombre || item.codigo])
        .filter(([codigo]) => codigo),
    );
    rows.forEach((item) => {
      const codigo = item.ubicacion?.codigo || item.ubicacion_codigo;
      if (codigo && !values.has(codigo)) values.set(codigo, item.ubicacion?.nombre || codigo);
    });
    if (location !== 'TODAS' && !values.has(location)) values.set(location, location);
    return [...values.entries()]
      .map(([codigo, nombre]) => ({ codigo, nombre }))
      .sort((left, right) => left.codigo.localeCompare(right.codigo, 'es'));
  }, [location, rows, summary]);

  const changeFilters = (updates, replace = true) => {
    globalThis.clearTimeout(queryTimer.current);
    setDraft(null);
    updateUrl({ q: selectedPieceOptions.length ? debouncedQuery : query.trim(), ...updates }, replace);
  };

  const changeTab = (tab) => {
    if (tab === 'initial') {
      globalThis.clearTimeout(queryTimer.current);
      setDraft(null);
      updateUrl({ q: query.trim(), vista: 'inventario', tab: null }, false);
      return;
    }
    if (tab === 'pesajes') {
      globalThis.clearTimeout(queryTimer.current);
      setDraft(null);
      updateUrl({ vista: 'pesajes', manga: manga || null, tab: null }, false);
      return;
    }
    changeFilters({
      vista: null,
      inventario_q: null,
      inventario_return: null,
      manga: null,
      tab,
      ordenar: null,
    }, false);
  };

  const handlePieceSelection = (_event, nextValue) => {
    const exactSelections = nextValue.filter((value) => value && typeof value === 'object' && value.id);
    const freeText = nextValue.find((value) => typeof value === 'string' && value.trim());
    globalThis.clearTimeout(queryTimer.current);
    setDraft(null);
    updateUrl({
      q: freeText ? freeText.trim() : pieceSearchOrigin.current,
      pieza_id: exactSelections.length ? exactSelections.map((value) => optionIdentity(value)).join(',') : null,
      // The summary is the source of truth for labels. Keep legacy pieza_label
      // only when readUrlFilters supplied it; new selections stay URL-compact.
      pieza_label: null,
    });
  };

  const handlePieceInputChange = (_event, value, reason) => {
    if (reason === 'reset') return;
    setPieceOpen(true);
    setDraft({ urlKey, value });
    // Once an exact chip is selected, typing only searches the option list.
    // Keep the table's q stable until free text is explicitly committed with
    // Enter (freeSolo onChange), so adding a second color never hides rows.
    if (selectedPieceOptions.length) return;
    globalThis.clearTimeout(queryTimer.current);
    queryTimer.current = globalThis.setTimeout(() => {
      setDraft(null);
      updateUrl({ q: value.trim() ? value : null });
    }, 300);
  };

  const pageHeader = (
    <PageHeader
      title="Inventario de piezas y WIP"
      actions={
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} flexWrap="wrap" useFlexGap>
          <Button startIcon={<RefreshIcon />} variant="outlined" onClick={refresh} disabled={pendingFreeText}>
            Actualizar
          </Button>
        </Stack>
      }
    />
  );
  const navigationLinks = (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'flex-start', sm: 'center' }} flexWrap="wrap" useFlexGap>
      {can('INVENTARIO_CONTEO_C66') && (
        <Button component={RouterLink} to="/almacen/inventario-c66" variant="text" size="small">
          Conteo C66
        </Button>
      )}
      {can('INVENTARIO_VER') && (
        <Button component={RouterLink} to="/almacen/revision-faltantes" variant="text" size="small">
          Revisión de faltantes
        </Button>
      )}
    </Stack>
  );
  const exportFeedback = (
    <>
      {exportNotice && <Alert severity="success" onClose={() => setExportNotice('')}>{exportNotice}</Alert>}
      {exportState === 'loading' && (
        <Alert severity="info" role="status" aria-label="Exportación a Excel en curso">
          Preparando el Excel…
        </Alert>
      )}
      {exportState === 'error' && (
        <Alert
          severity="error"
          aria-label="Error de exportación"
          action={
            <Button color="inherit" onClick={() => downloadExport(exportRequest.current.table, exportRequest.current.specificParams)}>
              Reintentar exportación
            </Button>
          }
        >
          {exportError}
        </Alert>
      )}
    </>
  );
  const tabs = (
    <Tabs
      value={selectedTab}
      onChange={(_event, value) => changeTab(value)}
      aria-label="Vistas del Inventario de piezas y WIP"
      variant="scrollable"
      scrollButtons="auto"
    >
      <Tab
        id="pieces-kardex-tab-balances"
        aria-controls="pieces-kardex-panel-balances"
        value="balances"
        label="Stock"
      />
      <Tab
        id="pieces-kardex-tab-movements"
        aria-controls="pieces-kardex-panel-movements"
        value="movements"
        label="Movimientos de Kardex"
      />
      <Tab
        id="pieces-kardex-tab-initial"
        aria-controls="pieces-kardex-panel-initial"
        value="initial"
        label="Inventario por habitación"
      />
      <Tab
        id="pieces-kardex-tab-pesajes"
        aria-controls="pieces-kardex-panel-pesajes"
        value="pesajes"
        label="Historial de pesajes"
      />
    </Tabs>
  );

  return (
    <Stack spacing={2.5}>
      {pageHeader}
      {navigationLinks}
      <Paper
        data-testid="pieces-kardex-shell"
        variant="outlined"
        aria-busy={inventoryView ? undefined : busy}
        sx={{ overflow: 'hidden', borderRadius: 3, minWidth: 0 }}
      >
        {tabs}
        <Divider />
        <Box
          role="tabpanel"
          id={`pieces-kardex-panel-${selectedTab}`}
          aria-labelledby={`pieces-kardex-tab-${selectedTab}`}
          sx={{ minWidth: 0, overflowX: 'hidden' }}
        >
          {pesajesView ? (
            <PesajesHistoryView
              canReadProduction={can('MANGA_PESAJE_VER')}
              manga={manga}
              reloadSignal={pesajesRefreshVersion}
              onMangaChange={handlePesajesMangaChange}
            />
          ) : inventoryView ? (
            <Box sx={{ p: { xs: 1.5, sm: 2 } }}>
              {exportFeedback}
              <InitialInventoryView
                reloadSignal={initialRefreshVersion}
                exporting={exportState === 'loading'}
                initialQuery={searchParams.get('inventario_q') || ''}
                initialZone={searchParams.get('inventario_zona') || 'TODAS'}
                onFiltersChange={(updates) => updateUrl(updates, true)}
                returnTo={safeStockReturn(searchParams.get('inventario_return'))}
                onExport={(params) => downloadExport('initial', params)}
              />
            </Box>
          ) : (
            <>
              <Stack spacing={1.5} sx={{ p: 2 }}>
                {exportFeedback}
                {error && !stale && (
                  <Alert
                    severity="error"
                    action={
                      <Button color="inherit" onClick={refresh}>
                        Reintentar
                      </Button>
                    }
                  >
                    {error}{summaryError ? ' No se pudo cargar el catálogo de piezas.' : ''}
                  </Alert>
                )}
                {stale && (
                  <Alert
                    severity="warning"
                    action={
                      <Button color="inherit" onClick={refresh}>
                        Reintentar
                      </Button>
                    }
                  >
                    No se pudo actualizar. Mostrando la última respuesta válida (
                    {lastUpdatedAt ? `${formatLimaDate(lastUpdatedAt)} (Lima)` : 'hora no informada'}).
                  </Alert>
                )}
                <SummaryCards
                  tab={activeTab}
                  totals={totals}
                  asOf={busy ? null : currentTable?.asOf || null}
                  loading={busy}
                  error={error}
                  blocked={Boolean(dateRangeError)}
                />
                {summaryError && !error && !dateRangeError && (
                  <Alert
                    severity="warning"
                    aria-label="Catálogo de piezas no disponible"
                    action={(
                      <Button color="inherit" onClick={retrySummary}>
                        Reintentar catálogo
                      </Button>
                    )}
                  >
                    No se pudo cargar el catálogo de piezas. Puedes continuar con los resultados y sus totales; reintenta para seleccionar piezas exactas.
                  </Alert>
                )}
                {activeTab === 'balances' && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    aria-label={contextLabel ? `Ubicación en Kardex ${contextLabel}` : undefined}
                    aria-hidden={contextLabel ? undefined : true}
                    sx={{ minHeight: '1.25rem', visibility: contextLabel && location === 'TODAS' ? 'visible' : 'hidden' }}
                  >
                    {contextLabel && location === 'TODAS' ? `Ubicación en Kardex: ${contextLabel}` : '\u00a0'}
                  </Typography>
                )}
                <Stack direction={{ xs: 'column', lg: 'row' }} spacing={1.5} sx={{ width: '100%' }}>
                  <Autocomplete
                    multiple
                    freeSolo
                    disableCloseOnSelect
                    fullWidth
                    size="small"
                    options={pieceOptions}
                    value={selectedPieceOptions}
                    inputValue={query}
                    filterSelectedOptions
                    open={pieceOpen}
                    onOpen={() => setPieceOpen(true)}
                    onClose={(_event, reason) => {
                      if (reason === 'blur' || reason === 'escape') setPieceOpen(false);
                    }}
                    groupBy={(option) => option.group}
                    getOptionLabel={(option) => typeof option === 'string' ? option : option.label}
                    isOptionEqualToValue={(option, value) => optionIdentity(option) === optionIdentity(value)}
                    filterOptions={(options, state) => {
                      const needle = state.inputValue.trim().toLocaleLowerCase('es');
                      if (!needle) return options;
                      return options.filter((option) => [option.label, option.detail, option.id].filter(Boolean)
                        .join(' ').toLocaleLowerCase('es').includes(needle));
                    }}
                    onFocus={() => { pieceSearchOrigin.current = debouncedQuery; setPieceOpen(true); }}
                    onChange={handlePieceSelection}
                    onInputChange={handlePieceInputChange}
                    noOptionsText="No hay identidades en el resumen. Puedes buscar texto libre."
                    sx={{ flex: 2, minWidth: { lg: 320 } }}
                    renderOption={(props, option) => (
                      <Box component="li" {...props} key={option.id} sx={{ display: 'block !important' }}>
                        <Typography variant="body2" fontWeight={750}>{option.label}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {option.detail || option.id}
                        </Typography>
                      </Box>
                    )}
                    renderValue={(tagValue, getItemProps) => tagValue.map((option, index) => {
                      const { key, ...itemProps } = getItemProps({ index });
                      return (
                        <Chip
                          {...itemProps}
                          key={key || optionIdentity(option)}
                          size="small"
                          variant="outlined"
                          label={option.label}
                          aria-label={`Selección: ${option.label}. Presiona Retroceso para quitarla.`}
                        />
                      );
                    })}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Buscar pieza o WIP"
                        placeholder={
                          activeTab === 'movements' ? 'Código, nombre, ubicación o referencia' : 'Código, nombre o ubicación'
                        }
                        // Autocomplete's anchor/ref/endAdornment live in InputProps
                        // on MUI 7; do not overwrite them through slotProps.input.
                        InputProps={{
                          ...params.InputProps,
                          startAdornment: (
                            <>
                              <InputAdornment position="start">
                                <SearchIcon fontSize="small" />
                              </InputAdornment>
                              {params.InputProps?.startAdornment}
                            </>
                          ),
                        }}
                      />
                    )}
                  />
                  <FormControl size="small" sx={{ minWidth: { lg: 220 } }}>
                    <InputLabel id="pieces-location-label">Ubicación en Kardex</InputLabel>
                    <Select
                      labelId="pieces-location-label"
                      id="pieces-location"
                      label="Ubicación en Kardex"
                      value={location}
                      onChange={(event) => changeFilters({ ubicacion: event.target.value })}
                    >
                      <MenuItem value="TODAS">Todas las ubicaciones</MenuItem>
                      {locationOptions.map((item) => (
                        <MenuItem key={item.codigo} value={item.codigo}>
                          {item.codigo}
                          {item.nombre !== item.codigo ? ` · ${item.nombre}` : ''}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  {activeTab === 'balances' && (
                    <FormControl size="small" sx={{ minWidth: { lg: 190 } }}>
                      <InputLabel id="pieces-availability-label">Disponibilidad</InputLabel>
                      <Select
                        labelId="pieces-availability-label"
                        id="pieces-availability"
                        label="Disponibilidad"
                        value={availability}
                        onChange={(event) => changeFilters({ disponibilidad: event.target.value })}
                      >
                        <MenuItem value="TODOS">Todo el stock</MenuItem>
                        <MenuItem value="CON_EXISTENCIA">Con stock</MenuItem>
                        <MenuItem value="LIBRE">Con stock libre</MenuItem>
                        <MenuItem value="RESERVADO">Con reserva</MenuItem>
                        <MenuItem value="NO_DISPONIBLE">No disponible</MenuItem>
                      </Select>
                    </FormControl>
                  )}
                  <FormControl size="small" sx={{ minWidth: { lg: 190 } }}>
                    <InputLabel id="pieces-sort-label">Ordenar</InputLabel>
                    <Select
                      labelId="pieces-sort-label"
                      id="pieces-sort"
                      label="Ordenar"
                      value={sort}
                      onChange={(event) => changeFilters({ ordenar: event.target.value })}
                    >
                      {(activeTab === 'movements'
                        ? [
                            { value: 'RECIENTES', label: 'Más recientes' },
                            { value: 'ANTIGUOS', label: 'Más antiguos' },
                          ]
                        : BALANCE_SORTS
                      ).map((item) => (
                        <MenuItem key={item.value} value={item.value}>
                          {item.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Stack>
                {activeTab === 'movements' && (
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ xs: 'stretch', sm: 'center' }} sx={{ width: '100%' }}>
                    <TextField
                      size="small"
                      type="date"
                      label="Desde"
                      value={dateFrom}
                      onChange={(event) => changeFilters({ fecha_desde: event.target.value })}
                      error={Boolean(dateRangeError)}
                      slotProps={{ inputLabel: { shrink: true } }}
                      sx={{ minWidth: { sm: 170 } }}
                    />
                    <TextField
                      size="small"
                      type="date"
                      label="Hasta"
                      value={dateTo}
                      onChange={(event) => changeFilters({ fecha_hasta: event.target.value })}
                      error={Boolean(dateRangeError)}
                      slotProps={{ inputLabel: { shrink: true } }}
                      sx={{ minWidth: { sm: 170 } }}
                    />
                    <Button size="small" variant="outlined" onClick={() => { const today = todayInLima(); changeFilters({ fecha_desde: today, fecha_hasta: today }); }}>
                      Hoy
                    </Button>
                    <Button size="small" variant="outlined" onClick={() => { const today = todayInLima(); const date = new Date(`${today}T00:00:00Z`); date.setUTCDate(date.getUTCDate() - 1); const value = date.toISOString().slice(0, 10); changeFilters({ fecha_desde: value, fecha_hasta: value }); }}>
                      Ayer
                    </Button>
                    <Button size="small" variant="outlined" onClick={() => { const today = todayInLima(); const date = new Date(`${today}T00:00:00Z`); date.setUTCDate(date.getUTCDate() - 2); const value = date.toISOString().slice(0, 10); changeFilters({ fecha_desde: value, fecha_hasta: value }); }}>
                      Anteayer
                    </Button>
                    <Button size="small" variant="outlined" sx={{ whiteSpace: 'nowrap', alignSelf: { xs: 'flex-start', sm: 'center' } }} onClick={() => changeFilters({ fecha_desde: null, fecha_hasta: null })}>
                      Todas las fechas
                    </Button>
                  </Stack>
                )}
                {activeTab === 'movements' && dateRangeError && (
                  <Alert severity="warning" aria-label="Rango de fechas inválido">
                    {dateRangeError} Corrige Desde/Hasta o selecciona Todas las fechas.
                  </Alert>
                )}
                <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} spacing={1}>
                  <Typography variant="body2" color="text.secondary">
                    <strong>{busy ? '—' : rows.length}</strong> de {busy ? '—' : pageMeta.total} registro(s) visibles
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={exportState === 'loading' ? <CircularProgress color="inherit" size={16} /> : <DownloadOutlinedIcon />}
                    onClick={() => downloadExport(activeTab)}
                    disabled={exportState === 'loading' || Boolean(dateRangeError) || pendingFreeText}
                    aria-label={exportState === 'loading' ? 'Generando descarga de Excel' : `Descargar ${activeTab === 'movements' ? 'movimientos' : 'saldos'} en Excel`}
                  >
                    {exportState === 'loading' ? 'Generando…' : 'Descargar Excel'}
                  </Button>
                </Stack>
              </Stack>
              <Divider />
              <Box sx={{ position: 'relative' }}>
                <Box sx={{ visibility: busy ? 'hidden' : 'visible' }} aria-hidden={busy || undefined}>
                  {activeTab === 'movements' ? (
                    <MovementGrid items={displayRows} busy={Boolean(error)} compact ariaLabel="Movimientos de Kardex" locationLabel="Ubicación en Kardex" showPieceMetadata />
                  ) : (
                    <BalanceGrid
                      items={displayRows}
                      busy={Boolean(error)}
                      compact
                      ariaLabel="Stock registrado"
                      locationLabel="Zonas registradas"
                      showRegisteredZones
                      showKardexLocation={contextLocations.length !== 1}
                      showInventoryStatus
                      showZonesLink
                      zonesHrefForItem={(item) => initialInventoryHref(item, stockReturnHref)}
                      balanceLabel="Stock registrado"
                      showPieceMetadata
                      showLastMovementLink
                      emptyMessage={
                        effectiveQuery || location !== 'TODAS' || availability !== 'TODOS'
                          ? 'No hay stock de piezas y WIP que coincida con los filtros.'
                          : 'No hay stock de piezas y WIP en el alcance activo.'
                      }
                    />
                  )}
                </Box>
                {busy && (
                  <Alert severity="info" role="status" aria-label="Cargando tabla del Kardex" sx={{ position: 'absolute', inset: 0, alignItems: 'flex-start' }}>
                    Cargando resultados…
                  </Alert>
                )}
              </Box>
              <Divider />
              <TablePagination
                component="div"
                disabled={Boolean(dateRangeError)}
                count={pageMeta.total}
                page={page}
                onPageChange={(_event, nextPage) => {
                  if (busy || error || (nextPage > page && !pageMeta.has_more)) return;
                  const cursors = pagination.criteria === criteria ? [...pagination.cursors] : [null];
                  if (nextPage > page) cursors[nextPage] = pageMeta.next_cursor;
                  setPagination({ criteria, page: nextPage, cursors });
                }}
                rowsPerPage={rowsPerPage}
                onRowsPerPageChange={(event) => changeFilters({ limite: Number(event.target.value) })}
                rowsPerPageOptions={[25, 50, 100]}
                labelRowsPerPage="Filas por página"
                labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
              />
            </>
          )}
        </Box>
      </Paper>
    </Stack>
  );
}
