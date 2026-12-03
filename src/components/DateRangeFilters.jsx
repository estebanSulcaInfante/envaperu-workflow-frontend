import { Alert, Button, Stack, TextField } from '@mui/material';
import { todayInLima } from '../utils/limaDate';

const dateWithOffset = (offset) => {
  const today = todayInLima();
  if (!today) return '';
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

export default function DateRangeFilters({
  dateFrom = '',
  dateTo = '',
  dateRangeError = '',
  onChange,
  fromKey = 'fecha_desde',
  toKey = 'fecha_hasta',
}) {
  const change = (updates) => onChange?.(updates);
  const setDay = (value) => change({ [fromKey]: value, [toKey]: value });

  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ xs: 'stretch', sm: 'center' }} sx={{ width: '100%' }}>
        <TextField
          size="small"
          type="date"
          label="Desde"
          value={dateFrom}
          onChange={(event) => change({ [fromKey]: event.target.value || null })}
          error={Boolean(dateRangeError)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ minWidth: { sm: 170 } }}
        />
        <TextField
          size="small"
          type="date"
          label="Hasta"
          value={dateTo}
          onChange={(event) => change({ [toKey]: event.target.value || null })}
          error={Boolean(dateRangeError)}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ minWidth: { sm: 170 } }}
        />
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
          <Button size="small" variant="outlined" onClick={() => setDay(todayInLima())}>Hoy</Button>
          <Button size="small" variant="outlined" onClick={() => setDay(dateWithOffset(-1))}>Ayer</Button>
          <Button size="small" variant="outlined" onClick={() => setDay(dateWithOffset(-2))}>Anteayer</Button>
          <Button size="small" variant="outlined" sx={{ whiteSpace: 'nowrap', alignSelf: { xs: 'flex-start', sm: 'center' } }} onClick={() => change({ [fromKey]: null, [toKey]: null })}>
            Todas las fechas
          </Button>
        </Stack>
      </Stack>
      {dateRangeError && (
        <Alert severity="warning" aria-label="Rango de fechas inválido" sx={{ mt: 1.5 }}>
          {dateRangeError} Corrige Desde/Hasta o selecciona Todas las fechas.
        </Alert>
      )}
    </>
  );
}
