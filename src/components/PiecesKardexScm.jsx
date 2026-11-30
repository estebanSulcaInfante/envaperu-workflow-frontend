import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  Divider,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputAdornment,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  TablePagination,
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
import { useScmActor } from '../context/ScmActorContext';
import {
  explorarSaldosInventarioScm,
  exportarKardexPiezasScm,
  listarMovimientosInventarioScm,
} from '../services/scmInventoryApi';
import { mensajeErrorScm } from '../services/scmEngineeringApi';
import { obtenerResumenInventarioScm } from '../services/scmWarehouseOperationsApi';

const EMPTY_ROWS = [];
const EMPTY_SUMMARY = {};
const PIECES_QUERY = { kardex: 'PIEZAS_WIP', unidad: 'KG' };
const BALANCE_SORTS = [
  { value: 'CODIGO', label: 'Código A–Z' },
  { value: 'NOMBRE', label: 'Nombre A–Z' },
  { value: 'FISICO_DESC', label: 'Mayor existencia' },
  { value: 'LIBRE_DESC', label: 'Mayor saldo libre' },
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
    sort: allowedSorts.includes(requestedSort) ? requestedSort : tab === 'movements' ? 'RECIENTES' : 'CODIGO',
    limit: [25, 50, 100].includes(Number(params.get('limite')))
      ? Number(params.get('limite'))
      : DEFAULT_FILTERS.limit,
  };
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

const summarize = (summary) => {
  const candidates = summary?.piezas_kg || summary?.piezas_wip || [];
  return (Array.isArray(candidates) ? candidates : []).reduce(
    (totals, item) => {
      const physical = number(item.fisico ?? item.cantidad_fisica);
      const reserved = number(item.reservado ?? item.cantidad_reservada);
      const unavailable = number(item.no_disponible ?? item.cantidad_no_disponible);
      const free = item.libre ?? item.cantidad_libre ?? physical - reserved - unavailable;
      return {
        physical: totals.physical + physical,
        reserved: totals.reserved + reserved,
        unavailable: totals.unavailable + unavailable,
        free: totals.free + number(free),
      };
    },
    { physical: 0, reserved: 0, unavailable: 0, free: 0 },
  );
};

function SummaryCards({ totals, asOf, loading, error, hasData, onRetry }) {
  if (error && !hasData)
    return (
      <Alert
        severity="warning"
        action={
          <Button color="inherit" onClick={onRetry}>
            Reintentar
          </Button>
        }
      >
        Resumen de piezas y WIP no disponible.
      </Alert>
    );
  if (loading)
    return (
      <Alert severity="info" role="status">
        Cargando resumen de piezas y WIP…
      </Alert>
    );
  const cards = [
    ['Saldo registrado', totals.physical],
    ['Reservado', totals.reserved],
    ['No disponible', totals.unavailable],
    ['Libre', totals.free],
  ];
  return (
    <>
      {error && (
        <Alert
          severity="warning"
          action={
            <Button color="inherit" onClick={onRetry}>
              Reintentar
            </Button>
          }
        >
          Resumen desactualizado. Se muestra la última consulta disponible.
        </Alert>
      )}
      <Stack direction="row" flexWrap="wrap" gap={1.25}>
        {cards.map(([label, value]) => (
          <Paper
            key={label}
            variant="outlined"
            sx={{ flex: { xs: '1 1 calc(50% - 10px)', md: '1 1 0' }, p: 1.5, minWidth: 0 }}
          >
            <Typography variant="overline" color="primary" fontWeight={900}>
              {label}
            </Typography>
            <Typography variant="h5" fontWeight={850} sx={{ fontVariantNumeric: 'tabular-nums' }}>
              {value.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} KG
            </Typography>
          </Paper>
        ))}
        <Typography variant="caption" color="text.secondary" sx={{ flexBasis: '100%' }}>
          Actualizado: {asOf ? new Date(asOf).toLocaleString('es-PE') : 'No informado'}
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
    sort,
    limit: rowsPerPage,
  } = readUrlFilters(searchParams);
  const urlKey = searchParams.toString();
  const [draft, setDraft] = useState(null);
  const query = draft?.urlKey === urlKey ? draft.value : debouncedQuery;
  const queryTimer = useRef(null);
  const criteria = JSON.stringify([activeTab, debouncedQuery, location, availability, sort, rowsPerPage]);
  const [pagination, setPagination] = useState({ criteria, page: 0, cursors: [null] });
  const page = pagination.criteria === criteria ? pagination.page : 0;
  const cursor = page ? pagination.cursors[page] : null;
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [tableResult, setTableResult] = useState(null);
  const [summaryResult, setSummaryResult] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPiece, setExportPiece] = useState(null);
  const [exportState, setExportState] = useState('idle');
  const [exportError, setExportError] = useState('');
  const [exportNotice, setExportNotice] = useState('');
  const exportController = useRef(null);
  const mountedRef = useRef(true);
  const requestKey = JSON.stringify([criteria, page, cursor]);
  const currentTable = tableResult?.key === requestKey ? tableResult : null;
  const rows = currentTable?.items || EMPTY_ROWS;
  const pageMeta = currentTable?.meta || pageFrom();
  const busy = currentTable?.version !== refreshVersion;
  const error = !busy && currentTable?.error;
  const stale = Boolean(error && currentTable?.updatedAt);
  const lastUpdatedAt = currentTable?.updatedAt;
  const summary = summaryResult?.data || EMPTY_SUMMARY;
  const pieceOptions = useMemo(
    () => (Array.isArray(summary.piezas) ? summary.piezas : [])
      .filter((item) => item && item.id !== null && item.id !== undefined && String(item.nombre || '').trim())
      .map((item) => ({
        id: item.id,
        nombre: String(item.nombre).trim(),
        codigo: String(item.codigo || '').trim(),
      })),
    [summary],
  );
  const summaryBusy = summaryResult?.version !== refreshVersion;
  const summaryError = summaryResult?.error;
  const asOf = summary.as_of;

  const refresh = () => {
    setRefreshVersion((value) => value + 1);
  };

  const openExport = () => {
    setExportPiece(null);
    setExportError('');
    setExportState('idle');
    setExportOpen(true);
  };

  const closeExport = () => {
    if (exportState !== 'loading') setExportOpen(false);
  };

  const downloadExport = async () => {
    exportController.current?.abort();
    const controller = new AbortController();
    exportController.current = controller;
    setExportState('loading');
    setExportError('');
    setExportNotice('');
    try {
      const workbook = await exportarKardexPiezasScm(exportPiece?.id, { signal: controller.signal });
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
      setExportNotice(`Excel descargado: ${exportPiece?.nombre || 'todas las piezas y WIP'}.`);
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

  useEffect(() => () => globalThis.clearTimeout(queryTimer.current), [urlKey]);

  useEffect(() => {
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
  }, [refreshVersion]);

  useEffect(() => {
    let active = true;
    const requestParams = {
      ...PIECES_QUERY,
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(location !== 'TODAS' ? { ubicacion: location } : {}),
      ...(activeTab === 'balances' ? { disponibilidad: availability } : {}),
      ordenar: sort,
      limite: rowsPerPage,
      ...(cursor ? { cursor } : {}),
    };
    const request =
      activeTab === 'balances'
        ? explorarSaldosInventarioScm(requestParams)
        : listarMovimientosInventarioScm(requestParams);
    request
      .then((payload) => {
        if (!active) return;
        const items = (payload?.items || []).filter((item) => unit(item) === 'KG');
        setTableResult({
          key: requestKey,
          version: refreshVersion,
          items,
          meta: pageFrom(payload, items.length),
          updatedAt: payload?.as_of || new Date().toISOString(),
        });
      })
      .catch((cause) => {
        if (!active) return;
        setTableResult((previous) => ({
          ...(previous?.key === requestKey ? previous : {}),
          key: requestKey,
          version: refreshVersion,
          error: mensajeErrorScm(cause, 'No se pudo cargar el Inventario de piezas y WIP.'),
        }));
      });
    return () => {
      active = false;
    };
  }, [activeTab, availability, cursor, debouncedQuery, location, requestKey, refreshVersion, rowsPerPage, sort]);

  const totals = useMemo(() => summarize(summary), [summary]);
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
    updateUrl({ q: query.trim(), ...updates }, replace);
  };

  const changeTab = (tab) => {
    changeFilters({ tab, ordenar: null }, false);
  };

  const handleQueryChange = (event) => {
    const value = event.target.value;
    setDraft({ urlKey, value });
    globalThis.clearTimeout(queryTimer.current);
    queryTimer.current = globalThis.setTimeout(() => {
      setDraft(null);
      updateUrl({ q: value.trim() });
    }, 250);
  };

  if (summaryBusy && busy && !error) {
    return (
      <Stack spacing={2.5}>
        <PageHeader
          title="Inventario de piezas y WIP"
          description="Consulta el saldo registrado y los movimientos de piezas y subensambles en kilos."
        />
        <Alert severity="info" role="status" aria-label="Cargando Inventario de piezas y WIP">
          Cargando saldo registrado y movimientos de piezas y WIP…
        </Alert>
      </Stack>
    );
  }

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Inventario de piezas y WIP"
        description="Consulta el saldo registrado y los movimientos de piezas y subensambles en kilos."
        actions={
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} flexWrap="wrap" useFlexGap>
            <Button startIcon={<DownloadOutlinedIcon />} variant="contained" onClick={openExport}>
              Exportar a Excel
            </Button>
            <Button startIcon={<RefreshIcon />} variant="outlined" onClick={refresh}>
              Actualizar
            </Button>
          </Stack>
        }
      />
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
        <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 520 }}>
          Al cerrar un conteo completo se solicita la revisión. La aprobación registra el ajuste en el Kardex.
        </Typography>
      </Stack>
      {exportNotice && <Alert severity="success" onClose={() => setExportNotice('')}>{exportNotice}</Alert>}
      {error && !stale && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={refresh}>
              Reintentar
            </Button>
          }
        >
          {error}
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
          {lastUpdatedAt ? new Date(lastUpdatedAt).toLocaleString('es-PE') : 'hora no informada'}).
        </Alert>
      )}
      <SummaryCards
        totals={totals}
        asOf={asOf}
        loading={summaryBusy}
        error={summaryError}
        hasData={Object.keys(summary).length > 0}
        onRetry={refresh}
      />
      <Paper variant="outlined" aria-busy={busy} sx={{ overflow: 'hidden', borderRadius: 3 }}>
        <Tabs
          value={activeTab}
          onChange={(_event, value) => changeTab(value)}
          aria-label="Vistas del Inventario de piezas y WIP"
          variant="scrollable"
          scrollButtons="auto"
        >
          <Tab value="balances" label={`Saldos${activeTab === 'balances' ? ` · ${pageMeta.total}` : ''}`} />
          <Tab value="movements" label={`Movimientos de Kardex${activeTab === 'movements' ? ` · ${pageMeta.total}` : ''}`} />
        </Tabs>
        <Divider />
        <Stack direction={{ xs: 'column', lg: 'row' }} spacing={1.5} sx={{ p: 2 }}>
          <TextField
            fullWidth
            size="small"
            label="Buscar pieza o WIP"
            placeholder={
              activeTab === 'movements' ? 'Código, nombre, ubicación o referencia' : 'Código, nombre o ubicación'
            }
            value={query}
            onChange={handleQueryChange}
            sx={{ flex: 2, minWidth: { lg: 320 } }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <FormControl size="small" sx={{ minWidth: { lg: 220 } }}>
            <InputLabel id="pieces-location-label">Ubicación</InputLabel>
            <Select
              labelId="pieces-location-label"
              id="pieces-location"
              label="Ubicación"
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
                <MenuItem value="TODOS">Todos los saldos</MenuItem>
                <MenuItem value="CON_EXISTENCIA">Con existencia</MenuItem>
                <MenuItem value="LIBRE">Con saldo libre</MenuItem>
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
        <Box sx={{ px: 2, pb: 1 }}>
          <Typography variant="body2" color="text.secondary">
            <strong>{rows.length}</strong> de {pageMeta.total} registro(s) visible(s)
          </Typography>
        </Box>
        <Divider />
        {busy ? (
          <Alert severity="info" role="status" aria-label="Cargando tabla del Kardex">
            Cargando resultados…
          </Alert>
        ) : activeTab === 'movements' ? (
          <MovementGrid items={rows} busy={Boolean(error)} compact ariaLabel="Movimientos de Kardex" showPieceMetadata />
        ) : (
          <BalanceGrid
            items={rows}
            busy={Boolean(error)}
            compact
            ariaLabel="Saldo registrado"
            balanceLabel="Saldo registrado"
            showPieceMetadata
            emptyMessage={
              debouncedQuery || location !== 'TODAS' || availability !== 'TODOS'
                ? 'No hay saldos de piezas y WIP que coincidan con los filtros.'
                : 'No hay saldos de piezas y WIP en el alcance activo.'
            }
          />
        )}
        <Divider />
        <TablePagination
          component="div"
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
      </Paper>
      <Dialog open={exportOpen} onClose={closeExport} fullWidth maxWidth="sm">
        <DialogTitle>Exportar Kardex a Excel</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography>
              El archivo incluye las hojas <strong>Saldos</strong> y <strong>Movimientos</strong>, con todos sus registros.
            </Typography>
            <Autocomplete
              options={pieceOptions}
              value={exportPiece}
              onChange={(_event, value) => setExportPiece(value)}
              isOptionEqualToValue={(option, value) => String(option.id) === String(value.id)}
              getOptionKey={(option) => String(option.id)}
              getOptionLabel={(option) => option?.nombre || ''}
              noOptionsText="No hay piezas en el resumen"
              renderOption={(props, option) => {
                const { key, ...optionProps } = props;
                return (
                  <li key={key || option.id} {...optionProps}>
                    <Stack spacing={0.15}>
                      <Typography>{option.nombre}</Typography>
                      {option.codigo && <Typography variant="caption" color="text.secondary">{option.codigo}</Typography>}
                    </Stack>
                  </li>
                );
              }}
              renderInput={(params) => <TextField {...params} label="Pieza (opcional)" helperText="Por defecto: todas las piezas y WIP" />}
            />
            <Typography variant="body2" color="text.secondary">
              Alcance seleccionado: <strong>{exportPiece?.nombre || 'Todas las piezas y WIP'}</strong>
            </Typography>
            {exportState === 'loading' && (
              <Alert severity="info" role="status" icon={<CircularProgress size={18} />}>
                Preparando el Excel…
              </Alert>
            )}
            {exportState === 'error' && <Alert severity="error">{exportError}</Alert>}
            {exportState === 'success' && <Alert severity="success">Descarga iniciada.</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeExport} disabled={exportState === 'loading'}>Cerrar</Button>
          <Button onClick={downloadExport} variant="contained" disabled={exportState === 'loading'}>
            {exportState === 'loading' ? 'Generando…' : 'Descargar Excel'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
