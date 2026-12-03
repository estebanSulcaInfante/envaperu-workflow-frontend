import {
  Alert,
  Box,
  Chip,
  Link as MuiLink,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

const number = (value) => Number(value || 0);
const inventoryUnit = (item) =>
  item?.unidad || item?.unidad_inventario || item?.articulo?.unidad_inventario || item?.articulo?.unidad || 'UN';
const displayDate = (value) => (value ? new Date(value).toLocaleString('es-PE', { timeZone: 'America/Lima' }) : '—');
const displayMovementDate = (value) => (value
  ? new Date(value).toLocaleString('es-PE', { timeZone: 'America/Lima' })
  : '—');
const movementType = (value) => String(value || '—').replaceAll('_', ' ');
const COLOR_HEX = /^#[\da-f]{3}(?:[\da-f]{3})?$/i;
const identity = (value) => (String(value || '').trim() || 'Sin registro');
const articleName = (item) => item?.articulo_nombre || item?.articulo?.nombre || 'Sin registro';
const articleCode = (item) => item?.articulo_codigo || item?.articulo?.codigo || '—';
const zonesItemLabel = (item) => item?.pieza_nombre || articleName(item);
const registeredZoneNames = (item) => {
  if (Array.isArray(item?.zonas_registradas)) {
    return item.zonas_registradas
      .map((zone) => typeof zone === 'string' ? zone.trim() : zone?.nombre || zone?.codigo || '')
      .filter(Boolean);
  }
  return [];
};
const registeredZonesLabel = (item) => {
  const names = registeredZoneNames(item);
  if (item?.sin_zona_registrada) return [...names, 'Sin zona registrada'].join(' · ') || 'Sin zona registrada';
  return names.join(' · ') || 'Sin zona registrada';
};
const kardexLocationLabel = (item) => {
  const location = item?.ubicacion || {};
  return [location.nombre || item?.ubicacion_nombre, location.codigo || item?.ubicacion_codigo]
    .filter(Boolean)
    .join(' · ') || 'No informada';
};
const inventoryDateLabel = (value) => (value
  ? new Date(value).toLocaleDateString('es-PE', { timeZone: 'America/Lima' })
  : '');
const inventoryTypeLabels = {
  CONTEO_C66: 'Conteo C66',
  PESAJE_INVENTARIO: 'Pesaje de inventario',
  REPESAJE_INVENTARIO: 'Repesaje de inventario',
};
const inventorySessionLabels = {
  ABIERTA: 'Sesión abierta',
  EN_REVISION: 'En revisión',
  EN_CURSO: 'En curso',
  APROBADA: 'Aprobada',
  APROBADO: 'Aprobado',
  CERRADA: 'Cerrada',
};
const inventoryEvidenceLabels = {
  NO_HABIDA: 'No habida',
  HABIDA: 'Habida',
  REPESAJE: 'Repesaje',
};
const inventoryStatusLabel = (item) => {
  const status = item?.ultimo_inventariado;
  if (!status || typeof status !== 'object') return 'Sin inventario registrado';
  const type = String(status.tipo || '').toUpperCase();
  if (type === 'PRECARGA_HISTORICA') return 'Precarga histórica · sin fecha de conteo';
  const evidence = inventoryEvidenceLabels[String(status.clase_evidencia || '').toUpperCase()];
  const typeLabel = inventoryTypeLabels[type];
  const session = inventorySessionLabels[String(status.estado_sesion || '').toUpperCase()];
  const dateLabel = inventoryDateLabel(status.fecha);
  const primaryLabel = evidence || typeLabel;
  const details = [primaryLabel, session].filter(Boolean).join(' · ');
  if (dateLabel && details) return `${dateLabel} · ${details}`;
  if (details) return `${details} sin fecha de conteo`;
  if (dateLabel) return `${dateLabel} · inventario registrado`;
  return 'Sin inventario registrado';
};
const inventoryStatusHelp = 'Por manga: última evidencia de una manga de la pieza-color.';
const inventoryStatusHeading = 'Último inventariado · por manga';
const isWip = (item) => {
  const className = String(item?.clase || item?.articulo?.clase || '').toUpperCase();
  const id = item?.articulo_scm_id ?? item?.articulo_id ?? item?.articulo?.id;
  return className.includes('WIP') || String(id || '').toUpperCase().startsWith('WIP:');
};
const pieceOrWipName = (item) => item?.pieza_nombre || (isWip(item) ? articleName(item) : 'Sin registro');
const validDate = (value) => {
  if (!value) return false;
  return !Number.isNaN(new Date(value).valueOf());
};

function LastMovementCell({ item }) {
  const timestamp = item?.ultimo_movimiento_at;
  if (!validDate(timestamp)) {
    return <Typography variant="body2" color="text.secondary">Sin movimientos</Typography>;
  }

  const label = displayMovementDate(timestamp);
  const articleId = item?.articulo_scm_id ?? item?.articulo_id ?? item?.articulo?.id;
  const articleFilterId = articleId !== null && articleId !== undefined && articleId !== ''
    ? (String(articleId).includes(':') ? String(articleId).toUpperCase() : `${isWip(item) ? 'WIP' : 'ARTICULO'}:${articleId}`)
    : null;
  const pieceId = item?.pieza_id;
  const wipId = isWip(item) && !pieceId ? item?.articulo_scm_id : null;
  const pieceKey = !pieceId && !wipId ? item?.pieza_clave : null;
  const filterId = articleFilterId || (pieceId ? (String(pieceId).includes(':') ? String(pieceId).toUpperCase() : `PIEZA:${pieceId}`) : null) || (wipId ? `WIP:${wipId}` : pieceKey);
  if (!filterId) return <Typography variant="body2">{label}</Typography>;

  const pieceName = pieceOrWipName(item);
  const isArticleFallback = String(pieceKey || '').toUpperCase().startsWith('ARTICULO:');
  const filterLabel = articleFilterId
    ? `${isWip(item) ? 'WIP' : 'Artículo'}: ${articleName(item)}`
    : `${isArticleFallback ? 'Artículo' : isWip(item) ? 'WIP' : 'Pieza'}: ${isArticleFallback ? articleName(item) : pieceName}`;
  const params = new URLSearchParams({ tab: 'movements', pieza_label: filterLabel });
  // Keep old numeric piece links valid; the selector canonicalizes them to
  // PIEZA:<id> when resolving/deduplicating the active chip.
  params.set('pieza_id', String(articleFilterId ? filterId : pieceId || filterId));
  return (
    <MuiLink
      component={RouterLink}
      to={`/almacen/kardex-piezas?${params.toString()}`}
      aria-label={`Último movimiento de ${filterLabel}: ${label}`}
      title={`Ver todos los movimientos de ${filterLabel}`}
      sx={{ display: 'inline-block', overflowWrap: 'anywhere' }}
    >
      {label}
    </MuiLink>
  );
}

function ColorLabel({ name, hex }) {
  const validHex = typeof hex === 'string' && COLOR_HEX.test(hex.trim()) ? hex.trim() : null;
  return (
    <Stack component="span" direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0, display: 'inline-flex' }}>
      {validHex && (
        <Box
          component="span"
          data-testid={`kardex-color-swatch-${validHex}`}
          aria-hidden="true"
          sx={{ width: 14, height: 14, flex: '0 0 auto', borderRadius: '50%', bgcolor: validHex, border: '1px solid', borderColor: 'divider' }}
        />
      )}
      <Box component="span" sx={{ overflowWrap: 'anywhere' }}>{identity(name)}</Box>
    </Stack>
  );
}
const compactTable = {
  width: '100%',
  minWidth: 0,
  tableLayout: 'fixed',
  '& th, & td': { px: 1, verticalAlign: 'top', overflowWrap: 'anywhere' },
  '& th:first-of-type': { width: '48%' },
  '& th': { whiteSpace: 'normal' },
  '& tbody tr:nth-of-type(even)': { bgcolor: 'action.hover' },
  '& tbody tr:hover': { bgcolor: 'primary.50' },
  '& td': { borderColor: 'divider' },
};

export function BalanceGrid({
  items,
  busy,
  emptyMessage = 'No hay saldos que coincidan con los filtros.',
  balanceLabel = 'Físico',
  compact = false,
  ariaLabel = 'Saldos del Kardex',
  locationLabel = 'Ubicación',
  showPieceMetadata = false,
  showLastMovementLink = false,
  showRegisteredZones = false,
  showKardexLocation = false,
  showInventoryStatus = false,
  showZonesLink = false,
  zonesHrefForItem,
}) {
  const narrowViewport = useMediaQuery('(max-width:899px)');
  const compactLayout = compact && narrowViewport;
  if (compactLayout) {
    return (
      <TableContainer sx={{ maxHeight: 560 }}>
        <Table size="small" aria-label={ariaLabel} sx={compactTable}>
          <TableHead>
            <TableRow>
              <TableCell>Pieza / WIP y {locationLabel}</TableCell>
              <TableCell align="right">{balanceLabel}</TableCell>
              <TableCell align="right">Libre</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((item) => {
              const article = item.articulo || {};
              const location = item.ubicacion || {};
              const unit = inventoryUnit(item);
              const physical = item.cantidad_fisica ?? item.fisico ?? '0';
              const reserved = item.cantidad_reservada ?? item.reservado ?? '0';
              const unavailable = item.cantidad_no_disponible ?? item.no_disponible ?? '0';
              const free = item.cantidad_libre ?? item.libre ?? '0';
              return (
                <TableRow key={item.id}>
                  <TableCell>
                    {showPieceMetadata ? (
                      <>
                        <Typography fontWeight={750} sx={{ overflowWrap: 'anywhere' }}>
                          Pieza / WIP: {pieceOrWipName(item)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                          Artículo: {articleName(item)} · Código: {articleCode(item)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                          Moldes registrados: {identity(item.molde_nombre)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                          Color: <ColorLabel name={item.color_nombre} hex={item.color_hex} />
                        </Typography>
                      </>
                    ) : (
                      <>
                        <Typography fontWeight={750} sx={{ overflowWrap: 'anywhere' }}>
                          {article.nombre || item.articulo_nombre || '—'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                          Código: {article.codigo || item.articulo_codigo || '—'}
                        </Typography>
                      </>
                    )}
                    <Typography variant="body2" fontWeight={650} sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>
                      {locationLabel}: {showRegisteredZones ? registeredZonesLabel(item) : [location.nombre || item.ubicacion_nombre || '—', location.codigo || item.ubicacion_codigo || '—'].join(' · ')}
                    </Typography>
                    {showKardexLocation && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                        Ubicación en Kardex: {kardexLocationLabel(item)}
                      </Typography>
                    )}
                    {showZonesLink && zonesHrefForItem?.(item) && (
                      <MuiLink component={RouterLink} to={zonesHrefForItem(item)} aria-label={`Ver zonas de ${zonesItemLabel(item)} · ${item.color_nombre || articleCode(item)}`} sx={{ display: 'block', mt: 0.5, overflowWrap: 'anywhere' }}>
                        Ver zonas
                      </MuiLink>
                    )}
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                      Reservado: {reserved} {unit} · No disponible: {unavailable} {unit}
                    </Typography>
                    {showLastMovementLink ? (
                      <Box component="span" sx={{ display: 'block', mt: 0.5 }}>
                        <Typography component="span" variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          Último movimiento:
                        </Typography>
                        <LastMovementCell item={item} />
                      </Box>
                    ) : (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        Actualizado: {displayDate(item.updated_at)}
                      </Typography>
                    )}
                    {showInventoryStatus && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, overflowWrap: 'anywhere' }} aria-label={`${inventoryStatusHelp} ${inventoryStatusLabel(item)}`}>
                        {inventoryStatusHeading}: {inventoryStatusLabel(item)}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {physical} {unit}
                  </TableCell>
                  <TableCell align="right">
                    <Chip
                      size="small"
                      color={number(free) > 0 ? 'success' : 'default'}
                      label={`${free} ${unit}`}
                      sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800 }}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
            {!busy && items.length === 0 && (
              <TableRow>
                <TableCell colSpan={3 + (showLastMovementLink ? 1 : 0)}>
                  <Alert severity="info">{emptyMessage}</Alert>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    );
  }

  return (
    <TableContainer sx={{ maxHeight: 560 }}>
      <Table
        size="small"
        stickyHeader
        aria-label={ariaLabel}
        sx={{
          minWidth: showPieceMetadata ? 1000 : 1050,
          '& th': { fontWeight: 800, whiteSpace: 'nowrap' },
          '& tbody tr:nth-of-type(even)': { bgcolor: 'action.hover' },
          '& tbody tr:hover': { bgcolor: 'primary.50' },
          '& td': { borderColor: 'divider' },
        }}
      >
        <TableHead>
          <TableRow>
            {showPieceMetadata ? (
              <>
                <TableCell>Pieza / WIP</TableCell>
                <TableCell sx={{ minWidth: 140 }}>Color</TableCell>
                <TableCell sx={{ minWidth: 140 }}>Moldes registrados</TableCell>
              </>
            ) : (
              <>
                <TableCell>Código</TableCell>
                <TableCell>Artículo</TableCell>
              </>
            )}
            {showPieceMetadata ? (
              <>
                <TableCell align="right">{balanceLabel}</TableCell>
                {showRegisteredZones && <TableCell>{locationLabel}</TableCell>}
                {showRegisteredZones && showInventoryStatus && <TableCell title={inventoryStatusHelp}>{inventoryStatusHeading}</TableCell>}
                <TableCell align="right">Libre</TableCell>
                <TableCell align="right">Reservado</TableCell>
                <TableCell align="right">No disponible</TableCell>
                <TableCell>Clase</TableCell>
                {!showRegisteredZones && <TableCell>{locationLabel}</TableCell>}
              </>
            ) : (
              <>
                <TableCell>Clase</TableCell>
                <TableCell>{locationLabel}</TableCell>
                <TableCell align="right">{balanceLabel}</TableCell>
                <TableCell align="right">Reservado</TableCell>
                <TableCell align="right">No disponible</TableCell>
                <TableCell align="right">Libre</TableCell>
              </>
            )}
                <TableCell>{showLastMovementLink ? 'Último movimiento' : 'Actualizado'}</TableCell>
                {showInventoryStatus && !showRegisteredZones && <TableCell>{inventoryStatusHeading}</TableCell>}
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((item) => {
            const article = item.articulo || {};
            const location = item.ubicacion || {};
            const unit = inventoryUnit(item);
            return (
              <TableRow key={item.id}>
                {showPieceMetadata ? (
                  <>
                    <TableCell sx={{ minWidth: 220 }}>
                      <Typography fontWeight={800} sx={{ overflowWrap: 'anywhere' }}>{pieceOrWipName(item)}</Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                        Artículo: {articleName(item)} · Código: {articleCode(item)}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ minWidth: 130 }}>
                      <ColorLabel name={item.color_nombre} hex={item.color_hex} />
                    </TableCell>
                    <TableCell sx={{ minWidth: 140 }}>{identity(item.molde_nombre)}</TableCell>
                  </>
                ) : (
                  <>
                    <TableCell sx={{ fontWeight: 800, whiteSpace: 'nowrap', overflowWrap: 'anywhere' }}>
                      {article.codigo || item.articulo_codigo || '—'}
                    </TableCell>
                    <TableCell>
                      <Typography fontWeight={700}>{article.nombre || item.articulo_nombre || '—'}</Typography>
                    </TableCell>
                  </>
                )}
                {showPieceMetadata ? (
                  <>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {item.cantidad_fisica ?? item.fisico ?? '0'} {unit}
                    </TableCell>
                    {showRegisteredZones ? (
                      <>
                        <TableCell>
                          <Typography variant="body2" fontWeight={650}>{registeredZonesLabel(item)}</Typography>
                          {showKardexLocation && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Ubicación en Kardex: {kardexLocationLabel(item)}</Typography>}
                          {showZonesLink && zonesHrefForItem?.(item) && (
                            <MuiLink component={RouterLink} to={zonesHrefForItem(item)} aria-label={`Ver zonas de ${zonesItemLabel(item)} · ${item.color_nombre || articleCode(item)}`} sx={{ display: 'block', mt: 0.5, overflowWrap: 'anywhere' }}>
                              Ver zonas
                            </MuiLink>
                          )}
                        </TableCell>
                        {showInventoryStatus && (
                          <TableCell
                            title={inventoryStatusHelp}
                            aria-label={`${inventoryStatusHelp} ${inventoryStatusLabel(item)}`}
                            sx={{ maxWidth: 210, whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                          >
                            {inventoryStatusLabel(item)}
                          </TableCell>
                        )}
                      </>
                    ) : null}
                    <TableCell align="right">
                      <Chip size="small" color={number(item.cantidad_libre ?? item.libre) > 0 ? 'success' : 'default'}
                        label={`${item.cantidad_libre ?? item.libre ?? '0'} ${unit}`} sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800 }} />
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {item.cantidad_reservada ?? item.reservado ?? '0'} {unit}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {item.cantidad_no_disponible ?? item.no_disponible ?? '0'} {unit}
                    </TableCell>
                    {showRegisteredZones && <TableCell><Chip size="small" variant="outlined" label={String(article.clase || item.clase || '—').replaceAll('_', ' ')} /></TableCell>}
                  </>
                ) : (
                  <>
                    <TableCell>
                      <Chip size="small" variant="outlined" label={String(article.clase || item.clase || '—').replaceAll('_', ' ')} />
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" fontWeight={650}>{showRegisteredZones ? registeredZonesLabel(item) : (location.nombre || item.ubicacion_nombre || '—')}</Typography>
                      {showKardexLocation && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Ubicación en Kardex: {kardexLocationLabel(item)}</Typography>}
                      {!showRegisteredZones && <Typography variant="caption" color="text.secondary">{location.codigo || item.ubicacion_codigo || '—'}</Typography>}
                    </TableCell>
                    {[
                      item.cantidad_fisica ?? item.fisico,
                      item.cantidad_reservada ?? item.reservado,
                      item.cantidad_no_disponible ?? item.no_disponible,
                    ].map((value, index) => (
                      <TableCell key={`${item.id}-${index}`} align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        {value ?? '0'} {unit}
                      </TableCell>
                    ))}
                    <TableCell align="right">
                      <Chip size="small" color={number(item.cantidad_libre ?? item.libre) > 0 ? 'success' : 'default'}
                        label={`${item.cantidad_libre ?? item.libre ?? '0'} ${unit}`} sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800 }} />
                    </TableCell>
                  </>
                )}
                {showPieceMetadata && !showRegisteredZones && (
                  <>
                    <TableCell><Chip size="small" variant="outlined" label={String(article.clase || item.clase || '—').replaceAll('_', ' ')} /></TableCell>
                    <TableCell>
                      <Typography variant="body2" fontWeight={650}>{showRegisteredZones ? registeredZonesLabel(item) : (location.nombre || item.ubicacion_nombre || '—')}</Typography>
                      {showKardexLocation && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Ubicación en Kardex: {kardexLocationLabel(item)}</Typography>}
                      {!showRegisteredZones && <Typography variant="caption" color="text.secondary">{location.codigo || item.ubicacion_codigo || '—'}</Typography>}
                    </TableCell>
                  </>
                )}
                <TableCell sx={{ minWidth: showLastMovementLink ? 170 : undefined, whiteSpace: showLastMovementLink ? 'normal' : 'nowrap' }}>
                  {showLastMovementLink ? <LastMovementCell item={item} /> : displayDate(item.updated_at)}
                </TableCell>
                {showInventoryStatus && !showRegisteredZones && (
                  <TableCell title={inventoryStatusHelp} aria-label={`${inventoryStatusHelp} ${inventoryStatusLabel(item)}`} sx={{ maxWidth: 210, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                    {inventoryStatusLabel(item)}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
          {!busy && items.length === 0 && (
            <TableRow>
                <TableCell colSpan={(showPieceMetadata ? 10 : 9) + (showInventoryStatus ? 1 : 0)}>
                <Alert severity="info">{emptyMessage}</Alert>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function MovementGrid({
  items,
  busy,
  emptyMessage = 'No hay movimientos que coincidan con los filtros.',
  compact = false,
  ariaLabel = 'Movimientos del Kardex',
  locationLabel = 'Ubicación',
  showPieceMetadata = false,
}) {
  const narrowViewport = useMediaQuery('(max-width:899px)');
  const compactLayout = compact && narrowViewport;
  if (compactLayout) {
    return (
      <TableContainer sx={{ maxHeight: 560 }}>
        <Table size="small" aria-label={ariaLabel} sx={compactTable}>
          <TableHead>
            <TableRow>
              <TableCell>Movimiento</TableCell>
              <TableCell align="right">Variación</TableCell>
              <TableCell align="right">Saldo</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((item) => {
              const unit = item.unidad || inventoryUnit(item);
              return (
                <TableRow key={`${unit}-${item.id}`}>
                  <TableCell>
                    <Chip
                      size="small"
                      label={movementType(item.tipo)}
                      sx={{ mb: 0.25, maxWidth: '100%', height: 'auto', '& .MuiChip-label': { whiteSpace: 'normal' } }}
                    />
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {displayMovementDate(item.created_at)}
                    </Typography>
                    {showPieceMetadata ? (
                      <>
                        <Typography fontWeight={750} sx={{ overflowWrap: 'anywhere' }}>
                          Pieza / WIP: {pieceOrWipName(item)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                          Artículo pieza-color / WIP: {articleName(item)} · Código: {articleCode(item)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                          Molde: {identity(item.molde_nombre)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                          Color: <ColorLabel name={item.color_nombre} hex={item.color_hex} />
                        </Typography>
                      </>
                    ) : (
                      <Typography fontWeight={750} sx={{ overflowWrap: 'anywhere' }}>
                        {item.articulo_nombre || '—'}
                      </Typography>
                    )}
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', overflowWrap: 'anywhere' }}
                    >
                      {showPieceMetadata ? locationLabel : `Código: ${item.articulo_codigo || '—'} · ${locationLabel}`}: {item.ubicacion_codigo || '—'}
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', overflowWrap: 'anywhere' }}
                    >
                      Motivo: {item.motivo || '—'}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {item.cantidad_delta ?? '0'} {unit}
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {item.saldo_fisico_resultante ?? '0'} {unit}
                  </TableCell>
                </TableRow>
              );
            })}
            {!busy && items.length === 0 && (
              <TableRow>
                <TableCell colSpan={3}>
                  <Alert severity="info">{emptyMessage}</Alert>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    );
  }

  return (
    <TableContainer sx={{ maxHeight: 560 }}>
      <Table
        size="small"
        stickyHeader
        aria-label={ariaLabel}
        sx={{
          minWidth: showPieceMetadata ? 1000 : 980,
          '& th': { fontWeight: 800, whiteSpace: 'nowrap' },
          '& tbody tr:nth-of-type(even)': { bgcolor: 'action.hover' },
          '& tbody tr:hover': { bgcolor: 'primary.50' },
        }}
      >
        <TableHead>
          <TableRow>
            <TableCell>Fecha</TableCell>
            {showPieceMetadata ? (
              <>
                <TableCell>Pieza / WIP</TableCell>
                <TableCell align="right">Variación</TableCell>
                <TableCell align="right">Saldo resultante</TableCell>
                <TableCell sx={{ minWidth: 130 }}>Color</TableCell>
                <TableCell sx={{ minWidth: 140 }}>Molde</TableCell>
              </>
            ) : (
              <>
                <TableCell>Código</TableCell>
                <TableCell>Artículo</TableCell>
                <TableCell>{locationLabel}</TableCell>
                <TableCell>Tipo</TableCell>
                <TableCell align="right">Variación</TableCell>
                <TableCell align="right">Saldo resultante</TableCell>
              </>
            )}
            {showPieceMetadata && <><TableCell>{locationLabel}</TableCell><TableCell>Tipo</TableCell></>}
            <TableCell>Motivo</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={`${item.unidad || inventoryUnit(item)}-${item.id}`}>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>{displayMovementDate(item.created_at)}</TableCell>
              {showPieceMetadata ? (
                <>
                  <TableCell sx={{ minWidth: 240 }}>
                    <Typography fontWeight={750}>{pieceOrWipName(item)}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>
                      Artículo: {articleName(item)} · Código: {articleCode(item)}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{item.cantidad_delta ?? '0'} {item.unidad || 'UN'}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{item.saldo_fisico_resultante ?? '0'} {item.unidad || 'UN'}</TableCell>
                  <TableCell sx={{ minWidth: 130 }}><ColorLabel name={item.color_nombre} hex={item.color_hex} /></TableCell>
                  <TableCell sx={{ minWidth: 140 }}>{identity(item.molde_nombre)}</TableCell>
                </>
              ) : (
                <>
                  <TableCell sx={{ fontWeight: 800 }}>{item.articulo_codigo || '—'}</TableCell>
                  <TableCell>{item.articulo_nombre || '—'}</TableCell>
                  <TableCell>{item.ubicacion_codigo || '—'}</TableCell>
                  <TableCell><Chip size="small" label={movementType(item.tipo)} /></TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{item.cantidad_delta ?? '0'} {item.unidad || 'UN'}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{item.saldo_fisico_resultante ?? '0'} {item.unidad || 'UN'}</TableCell>
                </>
              )}
              {showPieceMetadata && (
                <>
                  <TableCell>{item.ubicacion_codigo || '—'}</TableCell>
                  <TableCell><Chip size="small" label={movementType(item.tipo)} /></TableCell>
                </>
              )}
              <TableCell>{item.motivo || '—'}</TableCell>
            </TableRow>
          ))}
          {!busy && items.length === 0 && (
            <TableRow>
              <TableCell colSpan={showPieceMetadata ? 9 : 8}>
                <Alert severity="info">{emptyMessage}</Alert>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
