import {
  Alert,
  Box,
  Button,
  CircularProgress,
  FormControlLabel,
  Grid,
  Paper,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined';
import { useCallback, useEffect, useState } from 'react';
import PageHeader from './ui/PageHeader';
import { listarAccesosEstaciones, guardarAccesosEstacion } from '../services/scmStationAccessApi';

const ACCESS_OPTIONS = [
  { key: 'production_weighing', label: 'Pesaje de Producción', description: 'Entrada al trabajo de pesaje de la estación.' },
  { key: 'print_queue', label: 'Bandeja de impresión', description: 'Consulta y seguimiento de etiquetas pendientes.' },
  { key: 'inventory', label: 'Inventario de mesa', description: 'Repesaje o alta de inventario sin origen.' },
  { key: 'assembly_returns', label: 'Retornos de Armado', description: 'Registro de retornos medidos hacia Almacén.' },
  { key: 'assembly_dispatch', label: 'Salida a Armado', description: 'Salida de materiales hacia Armado.' },
];

const cloneFeatures = (features = {}) => ACCESS_OPTIONS.reduce((result, option) => {
  result[option.key] = Boolean(features[option.key]);
  return result;
}, {});

const isConflict = (error) => error?.response?.status === 409;

const errorMessage = (error) => {
  if (isConflict(error)) return 'La configuración cambió mientras editabas. Recarga la versión vigente antes de guardar.';
  if (error?.response?.status === 403) return 'No tienes autorización para administrar accesos de estaciones.';
  return 'No se pudo cargar o guardar la configuración. Revisa la conexión y reintenta.';
};

function StationAccessRow({ option, checked, supported, disabled, onChange }) {
  const inputLabel = `${option.label} en Inicio y barra`;
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      alignItems={{ sm: 'center' }}
      spacing={1}
      sx={{ py: 1.25, borderTop: '1px solid', borderColor: 'divider' }}
    >
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography component="div" fontWeight={750}>{option.label}</Typography>
        <Typography variant="body2" color="text.secondary">{option.description}</Typography>
        {!supported && (
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.25 }}>
            No disponible en este puesto.
          </Typography>
        )}
      </Box>
      <FormControlLabel
        sx={{ m: 0, minWidth: { sm: 198 }, justifyContent: 'flex-end' }}
        control={(
          <Switch
            checked={checked}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
            slotProps={{ input: { 'aria-label': inputLabel } }}
          />
        )}
        label={checked ? 'Activo' : 'Inactivo'}
        labelPlacement="start"
      />
    </Stack>
  );
}

export default function StationAccessAdmin() {
  const [stations, setStations] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [dirty, setDirty] = useState({});
  const [savingId, setSavingId] = useState('');
  const [reloadingId, setReloadingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [stationMessages, setStationMessages] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const payload = await listarAccesosEstaciones();
      const rows = Array.isArray(payload?.stations) ? payload.stations : [];
      setStations(rows);
      setDrafts(Object.fromEntries(rows.map((station) => [station.station_id, cloneFeatures(station.features)])));
      setDirty({});
      setStationMessages({});
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const reloadStation = useCallback(async (stationId) => {
    setReloadingId(stationId);
    setStationMessages((current) => ({ ...current, [stationId]: { severity: 'info', text: 'Recargando configuración vigente…' } }));
    try {
      const payload = await listarAccesosEstaciones();
      const updated = (payload?.stations || []).find((item) => item.station_id === stationId);
      if (!updated) throw new Error('station-not-found');
      const features = cloneFeatures(updated.features);
      setStations((current) => current.map((item) => (item.station_id === stationId ? updated : item)));
      setDrafts((current) => ({ ...current, [stationId]: features }));
      setDirty((current) => ({ ...current, [stationId]: false }));
      setStationMessages((current) => ({ ...current, [stationId]: null }));
    } catch (error) {
      setStationMessages((current) => ({ ...current, [stationId]: { severity: 'error', text: errorMessage(error), reloadable: true } }));
    } finally {
      setReloadingId('');
    }
  }, []);

  const updateDraft = (station, key, value) => {
    setDrafts((current) => ({
      ...current,
      [station.station_id]: { ...current[station.station_id], [key]: value },
    }));
    setDirty((current) => ({ ...current, [station.station_id]: true }));
    setStationMessages((current) => ({ ...current, [station.station_id]: null }));
  };

  const discard = (station) => {
    setDrafts((current) => ({ ...current, [station.station_id]: cloneFeatures(station.features) }));
    setDirty((current) => ({ ...current, [station.station_id]: false }));
    setStationMessages((current) => ({ ...current, [station.station_id]: null }));
  };

  const save = async (station) => {
    setSavingId(station.station_id);
    setStationMessages((current) => ({ ...current, [station.station_id]: { severity: 'info', text: 'Guardando cambios…' } }));
    try {
      const saved = await guardarAccesosEstacion(station.station_id, {
        revision: station.revision,
        features: drafts[station.station_id],
      });
      const savedFeatures = cloneFeatures(saved?.features || drafts[station.station_id]);
      setStations((current) => current.map((item) => (
        item.station_id === station.station_id
          ? { ...item, ...saved, features: savedFeatures }
          : item
      )));
      setDrafts((current) => ({ ...current, [station.station_id]: savedFeatures }));
      setDirty((current) => ({ ...current, [station.station_id]: false }));
      setStationMessages((current) => ({ ...current, [station.station_id]: { severity: 'success', text: `Cambios guardados para ${station.station_id}. Vuelve a Inicio o recarga el menú en 10 s para reflejarlos.` } }));
    } catch (error) {
      setStationMessages((current) => ({
        ...current,
        [station.station_id]: {
          severity: isConflict(error) ? 'warning' : 'error',
          text: errorMessage(error),
          conflict: isConflict(error),
        },
      }));
    } finally {
      setSavingId('');
    }
  };

  if (loading) {
    return <Stack role="status" aria-label="Cargando accesos por estación" spacing={1.25} sx={{ py: 2 }}>
      <CircularProgress size={24} />
      <Typography color="text.secondary">Cargando accesos por estación…</Typography>
    </Stack>;
  }

  if (loadError) {
    return <Stack spacing={2}>
      <PageHeader title="Estaciones" description="Define qué tareas puede descubrir cada puesto en Inicio y en la barra." />
      <Alert severity="error" action={<Button color="inherit" startIcon={<RefreshOutlinedIcon />} onClick={() => void load()}>Reintentar</Button>}>
        {loadError}
      </Alert>
    </Stack>;
  }

  return (
    <Stack spacing={2.5}>
      <PageHeader title="Estaciones" description="Elige qué tareas aparecen en Inicio y en la barra de cada estación." />
      <Alert severity="info">
        Estos accesos solo controlan la visibilidad de tareas. Los permisos de cada operación siguen protegidos por la API.
      </Alert>
      {stations.length === 0 && <Alert severity="warning">No hay estaciones configuradas para administrar.</Alert>}
      <Grid container spacing={2}>
        {stations.map((station) => {
          const draft = drafts[station.station_id] || cloneFeatures(station.features);
          const supported = new Set(station.supported || ACCESS_OPTIONS.map((option) => option.key));
          const activeCount = ACCESS_OPTIONS.filter((option) => supported.has(option.key) && draft[option.key]).length;
          const message = stationMessages[station.station_id];
          return (
            <Grid key={station.station_id} size={{ xs: 12, lg: 6 }}>
            <Paper component="section" role="region" aria-label={`Estación ${station.station_id}`} variant="outlined" sx={{ p: { xs: 1.75, md: 2.5 }, height: '100%' }}>
              <Stack spacing={1.25}>
                <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1}>
                  <Box>
                    <Typography component="h2" variant="h6" fontWeight={850}>Estación {station.station_id}</Typography>
                    <Typography variant="body2" color="text.secondary">{activeCount} tareas activas</Typography>
                    <Typography variant="caption" color="text.secondary">Revisión {station.revision}</Typography>
                  </Box>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    <Button size="small" variant="text" startIcon={<UndoOutlinedIcon />} disabled={!dirty[station.station_id] || Boolean(savingId || reloadingId)} onClick={() => discard(station)} aria-label={`Descartar cambios de ${station.station_id}`}>Descartar</Button>
                    <Button size="small" variant="contained" startIcon={savingId === station.station_id ? <CircularProgress size={16} color="inherit" /> : <SaveOutlinedIcon />} disabled={!dirty[station.station_id] || Boolean(savingId || reloadingId)} onClick={() => void save(station)} aria-label={`Guardar estación ${station.station_id}`}>{savingId === station.station_id ? 'Guardando…' : 'Guardar'}</Button>
                  </Stack>
                </Stack>
                {message && (
                  <Alert
                    severity={message.severity}
                    action={(message.conflict || message.reloadable) ? <Button color="inherit" size="small" disabled={reloadingId === station.station_id} onClick={() => void reloadStation(station.station_id)} aria-label={`Recargar ${station.station_id}`}>{reloadingId === station.station_id ? 'Recargando…' : 'Recargar'}</Button> : undefined}
                  >
                    {message.text}
                  </Alert>
                )}
                <Box>
                  {ACCESS_OPTIONS.map((option) => (
                    <StationAccessRow
                      key={option.key}
                      option={option}
                      checked={Boolean(draft[option.key])}
                      supported={supported.has(option.key)}
                      disabled={!supported.has(option.key) || Boolean(savingId || reloadingId)}
                      onChange={(value) => updateDraft(station, option.key, value)}
                    />
                  ))}
                </Box>
              </Stack>
            </Paper>
            </Grid>
          );
        })}
      </Grid>
    </Stack>
  );
}
