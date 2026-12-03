import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import ClearIcon from '@mui/icons-material/Clear';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import { useEffect, useRef, useState } from 'react';
import { listarPesajesInventarioScm } from '../services/scmInventoryApi';
import { mensajeErrorScm } from '../services/scmEngineeringApi';
import DateRangeFilters from './DateRangeFilters';

const OPERATION_LABELS = {
  CONTROL_INVENTARIO: 'Control de inventario',
  RECEPCION_ALMACEN: 'Recepción en almacén',
  RECEPCION_PRODUCCION: 'Recepción desde producción',
  REPESAJE: 'Repesaje',
  RETORNO: 'Retorno',
};

const label = (value, fallback = 'Ausente') => {
  if (value === null || value === undefined || value === '') return fallback;
  const key = String(value).trim().toUpperCase();
  return OPERATION_LABELS[key] || String(value).replaceAll('_', ' ').toLocaleLowerCase('es').replace(/^./, (letter) => letter.toUpperCase());
};

const kg = (value, signed = false) => {
  if (value === null || value === undefined || value === '') return 'Ausente';
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 'Ausente';
  const formatted = parsed.toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return `${signed && parsed > 0 ? '+' : ''}${formatted} kg`;
};

const variation = (value) => value === null || value === undefined || value === '' ? '—' : kg(value, true);

const dateInLima = (value) => value
  ? new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value))
  : 'Ausente';

const text = (value, fallback = 'Ausente') => value === null || value === undefined || value === '' ? fallback : String(value);

const pieceAndColor = ({ pieza, color }) => {
  if (!pieza || !color) return pieza || color || 'Ausente';
  if (pieza.toLocaleUpperCase('es').endsWith(color.toLocaleUpperCase('es'))) return pieza;
  return [pieza, color].join(' · ');
};

const columns = [
  ['Fecha y hora (Lima)', (item) => dateInLima(item.fecha)],
  ['Manga', (item) => text(item.manga)],
  ['Operación / origen', (item) => label(item.operacion)],
  ['Pieza / color', pieceAndColor],
  ['Bruto kg', (item) => kg(item.bruto_kg)],
  ['Tara kg', (item) => kg(item.tara_kg)],
  ['Neto kg', (item) => kg(item.neto_kg)],
  ['Variación kg', (item) => variation(item.variacion_kg)],
  ['Estado', (item) => label(item.estado, '—')],
  ['Zona', (item) => text(item.zona, 'Sin zona registrada')],
];

export default function PesajesHistoryView({
  manga = '',
  onMangaChange,
  reloadSignal = 0,
  canReadProduction,
  dateFrom = '',
  dateTo = '',
  dateRangeError = '',
  onDateChange,
  dateFromKey = 'fecha_desde',
  dateToKey = 'fecha_hasta',
  exporting = false,
  onExport,
  exportFeedback = null,
}) {
  const isNarrow = useMediaQuery('(max-width:899px)');
  const [draftManga, setDraftManga] = useState(manga);
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(25);
  const [retryVersion, setRetryVersion] = useState(0);
  const [result, setResult] = useState({ key: '', status: 'loading', items: [], total: 0, error: '' });
  const controllerRef = useRef(null);
  const committedMangaRef = useRef(manga);
  const committedDateRangeRef = useRef(`${dateFrom}|${dateTo}`);
  const skipStalePageRequestRef = useRef(false);

  // Synchronize only when navigation changes the committed URL value. The
  // debounced commit keeps this equal while typing, so focus is preserved.
  useEffect(() => {
    if (manga !== committedMangaRef.current) {
      committedMangaRef.current = manga;
      if (page !== 0) skipStalePageRequestRef.current = true;
      // Navigation can replace the committed value while this component stays mounted.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDraftManga(manga);
      setPage(0);
    }
  }, [manga, page]);

  useEffect(() => {
    const next = `${dateFrom}|${dateTo}`;
    if (next !== committedDateRangeRef.current) {
      committedDateRangeRef.current = next;
      if (page !== 0) skipStalePageRequestRef.current = true;
      // A changed filter always starts from the first result page.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPage(0);
    }
  }, [dateFrom, dateTo, page]);

  useEffect(() => {
    const timer = globalThis.setTimeout(() => {
      const next = draftManga.trim();
      if (next !== manga) onMangaChange?.(next);
    }, 300);
    return () => globalThis.clearTimeout(timer);
  }, [draftManga, manga, onMangaChange]);

  useEffect(() => {
    const requestKey = JSON.stringify([manga, dateFrom, dateTo, page, limit, reloadSignal, retryVersion]);
    controllerRef.current?.abort();
    if (skipStalePageRequestRef.current && page !== 0) return undefined;
    skipStalePageRequestRef.current = false;
    if (draftManga.trim() !== manga.trim() || dateRangeError) return undefined;
    const controller = new AbortController();
    controllerRef.current = controller;
    listarPesajesInventarioScm({
      ...(manga.trim() ? { manga: manga.trim() } : {}),
      ...(dateFrom ? { fecha_desde: dateFrom } : {}),
      ...(dateTo ? { fecha_hasta: dateTo } : {}),
      pagina: page + 1,
      limite: limit,
    }, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setResult({
          key: requestKey,
          status: 'ready',
          items: Array.isArray(payload?.items) ? payload.items : [],
          total: Number(payload?.total || 0),
          error: '',
        });
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, status: 'error', items: [], total: 0, error: mensajeErrorScm(cause, 'No se pudo cargar el historial de pesajes.') });
      });
    return () => controller.abort();
  }, [dateFrom, dateRangeError, dateTo, draftManga, limit, manga, page, reloadSignal, retryVersion]);

  const retry = () => setRetryVersion((value) => value + 1);
  const requestKey = JSON.stringify([manga, dateFrom, dateTo, page, limit, reloadSignal, retryVersion]);
  const loading = !dateRangeError && (draftManga.trim() !== manga.trim() || result.key !== requestKey || result.status === 'loading');
  const error = !dateRangeError && !loading && result.status === 'error';
  const ready = !dateRangeError && !loading && result.status === 'ready';
  const exportButton = (
    <Button
      size="small"
      variant="outlined"
      startIcon={exporting ? <CircularProgress color="inherit" size={16} /> : <DownloadOutlinedIcon />}
      onClick={onExport}
      disabled={!ready || exporting || Boolean(dateRangeError) || draftManga.trim() !== manga.trim()}
      aria-label={exporting ? 'Generando descarga del historial de pesajes' : 'Descargar historial de pesajes en Excel'}
    >
      {exporting ? 'Generando…' : 'Descargar Excel'}
    </Button>
  );

  return (
    <Stack spacing={2.5} sx={{ p: { xs: 1.5, sm: 2 } }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'flex-start', sm: 'center' }} justifyContent="space-between">
        <Box>
          <Typography component="h2" variant="h5" fontWeight={850}>Historial de pesajes</Typography>
        </Box>
      </Stack>
      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
        <TextField
          fullWidth
          size="small"
          label="Filtrar por manga exacta"
          value={draftManga}
          onChange={(event) => { setDraftManga(event.target.value); setPage(0); }}
          helperText={canReadProduction
            ? 'Deja vacío para consultar todas las mangas.'
            : 'Tu cuenta puede consultar los pesajes de Almacén. Los pesajes de Producción requieren el permiso de consulta de pesajes de manga.'}
          inputProps={{ 'aria-label': 'Filtrar por manga exacta' }}
          InputProps={{
            endAdornment: draftManga ? (
              <InputAdornment position="end">
                <IconButton size="small" edge="end" aria-label="Quitar filtro de manga exacta" onClick={() => { setDraftManga(''); setPage(0); }}>
                  <ClearIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ) : null,
          }}
        />
        <Box sx={{ mt: 1.5 }}>
          <DateRangeFilters
            dateFrom={dateFrom}
            dateTo={dateTo}
            dateRangeError={dateRangeError}
            fromKey={dateFromKey}
            toKey={dateToKey}
            onChange={(updates) => { setPage(0); onDateChange?.(updates); }}
          />
        </Box>
      </Paper>
      {exportFeedback}
      {!ready && <Box sx={{ display: 'flex', justifyContent: { xs: 'stretch', sm: 'flex-end' } }}>{exportButton}</Box>}
      {loading && <Alert severity="info" role="status" aria-label="Cargando historial de pesajes"><CircularProgress size={18} sx={{ mr: 1, verticalAlign: 'middle' }} /> Cargando historial de pesajes…</Alert>}
      {error && <Alert severity="error" action={<Button color="inherit" onClick={retry}>Reintentar</Button>}>{result.error}</Alert>}
      {ready && (
        <Paper variant="outlined" sx={{ overflow: 'hidden', borderRadius: 3 }}>
          <Box sx={{ p: 2, pb: 1 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }} justifyContent="space-between">
              <Typography variant="body2" color="text.secondary">{result.total} {result.total === 1 ? 'pesaje' : 'pesajes'}</Typography>
              {exportButton}
            </Stack>
          </Box>
          {isNarrow ? (
            <Stack spacing={1} sx={{ p: 1.5 }}>
              {result.items.map((item) => (
                <Paper key={item.id || `${item.manga}-${item.fecha}`} variant="outlined" sx={{ p: 1.5 }}>
                  <Stack spacing={0.5}>
                    <Stack direction="row" justifyContent="space-between" spacing={1}>
                      <Typography fontWeight={800}>{text(item.manga)}</Typography>
                      {item.estado && <Chip size="small" label={label(item.estado)} />}
                    </Stack>
                    <Typography variant="body2">{pieceAndColor(item)}</Typography>
                    <Typography variant="caption" color="text.secondary">{dateInLima(item.fecha)} · {label(item.operacion)}</Typography>
                    <Typography variant="body2">Bruto {kg(item.bruto_kg)} · Tara {kg(item.tara_kg)} · Neto {kg(item.neto_kg)}</Typography>
                    <Typography variant="body2">Variación: {variation(item.variacion_kg)} · Zona: {text(item.zona, 'Sin zona registrada')}</Typography>
                  </Stack>
                </Paper>
              ))}
              {!result.items.length && <Alert severity="info">No hay pesajes visibles para esta consulta.</Alert>}
            </Stack>
          ) : (
            <TableContainer sx={{ maxHeight: 560 }}>
              <Table size="small" stickyHeader aria-label="Historial de pesajes" sx={{ minWidth: 1180, '& th': { fontWeight: 800, whiteSpace: 'nowrap' }, '& tbody tr:nth-of-type(even)': { bgcolor: 'action.hover' } }}>
                <TableHead><TableRow>{columns.map(([heading]) => <TableCell key={heading} align={heading.endsWith(' kg') ? 'right' : 'left'}>{heading}</TableCell>)}</TableRow></TableHead>
                <TableBody>
                  {result.items.map((item) => (
                    <TableRow key={item.id}>
                      {columns.map(([heading, render]) => (
                        <TableCell key={heading} align={heading.endsWith(' kg') ? 'right' : 'left'}
                          sx={{ whiteSpace: heading.endsWith(' kg') || heading === 'Fecha y hora (Lima)' || heading === 'Manga' ? 'nowrap' : 'normal', fontVariantNumeric: 'tabular-nums' }}>
                          {render(item)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                  {!result.items.length && <TableRow><TableCell colSpan={columns.length}><Alert severity="info">No hay pesajes visibles para esta consulta.</Alert></TableCell></TableRow>}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          <TablePagination
            component="div"
            count={result.total}
            page={page}
            onPageChange={(_event, nextPage) => setPage(nextPage)}
            rowsPerPage={limit}
            onRowsPerPageChange={(event) => { setLimit(Number(event.target.value)); setPage(0); }}
            rowsPerPageOptions={[25, 100]}
            labelRowsPerPage="Filas por página"
            labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
          />
        </Paper>
      )}
    </Stack>
  );
}
