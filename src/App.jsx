import CalidadProcesoScm from './components/CalidadProcesoScm';
import { QualityOtContextRedirect } from './components/quality/QualityOtContextRedirect';
import { todayInLima } from './utils/limaDate';
import { BrowserRouter, Navigate, Routes, Route, useLocation, useNavigate, useParams } from 'react-router-dom';
import { 
  ThemeProvider, 
  createTheme, 
  CssBaseline,
} from '@mui/material';
import AppShell from './components/layout/AppShell';
import RoleHome from './components/RoleHome';
import OrdenForm from './components/OrdenForm';
import OrdenesLista from './components/OrdenesLista';
import RegistrosLista from './components/RegistrosLista';
import MoldesLista from './components/MoldesLista';
import MoldeDetalle from './components/MoldeDetalle';
import ProductosAdmin from './components/ProductosAdmin';
import PiezasAdmin from './components/PiezasAdmin';
import TrabajadoresAdmin from './components/TrabajadoresAdmin';
import MaquinasAdmin from './components/MaquinasAdmin';
import TalonariosAdmin from './components/TalonariosAdmin';
import ImportarCatalogo from './components/ImportarCatalogo';
import ConfigurarProducto from './components/ConfigurarProducto';
import RevisionProductos from './components/RevisionProductos';
import PlanificacionProduccion from './components/PlanificacionProduccion';
import ProductionPlanningScm from './components/ProductionPlanningScm';
import PreparacionMateriales from './components/PreparacionMateriales';
import RecepcionMateriales from './components/RecepcionMateriales';
import ScmGuide from './components/ScmGuide';
import ProductionProgressDashboard from './components/ProductionProgressDashboard';
import ProductionSupervisionScm from './components/ProductionSupervisionScm';
import ControlConsolidationRedirect from './components/ControlConsolidationRedirect';
import MangaExplorerScm, { MangaExplorerDetailRoute } from './components/MangaExplorerScm';
import PrintJobsControlScm from './components/PrintJobsControlScm';
import LegacyProductionOrders from './components/LegacyProductionOrders';
import MasterDataHub from './components/MasterDataHub';
import ColoresRecetasAdmin from './components/ColoresRecetasAdmin';
import MaterialCatalogPage from './components/MaterialCatalogPage';
import LineasFamiliasAdmin from './components/LineasFamiliasAdmin';
import ScmEngineeringAdmin from './components/ScmEngineeringAdmin';
import OtMangasScm from './components/OtMangasScm';
import FabricationWorkspaceScm from './components/FabricationWorkspaceScm';
import AssemblyOrdersScm from './components/AssemblyOrdersScm';
import PiecesKardexScm from './components/PiecesKardexScm';
import KgPtAvailabilityScm from './components/KgPtAvailabilityScm';
import ReprocessingScm from './components/ReprocessingScm';
import OperationalAlertsScm from './components/OperationalAlertsScm';
import WarehouseReceivingScm from './components/WarehouseReceivingScm';
import InternalSupplyScm from './components/InternalSupplyScm';
import ErrorBoundary from './components/ErrorBoundary';
import WorkspaceFeatureRoute from './components/WorkspaceFeatureRoute';
import WorkspaceAreaRedirect from './components/WorkspaceAreaRedirect';
import { ScmActorProvider, useScmActor } from './context/ScmActorContext';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/AuthContext';
import AuthGate from './components/auth/AuthGate';
import RolesCapabilitiesAdmin from './components/RolesCapabilitiesAdmin';
import ProductOnboardingPage from './components/productOnboarding/ProductOnboardingPage';
import WarehouseOperationsScm from './components/WarehouseOperationsScm';
import WarehouseKgCustodyScm from './components/WarehouseKgCustodyScm';
import Mn31DespachoScm from './components/Mn31DespachoScm';
import WarehouseSetupScm from './components/WarehouseSetupScm';
import StationAccessAdmin from './components/StationAccessAdmin';
import InventoryC66Scm from './components/InventoryC66Scm';
import InventoryMissingReviewScm from './components/InventoryMissingReviewScm';
import MangaFichaScm from './components/MangaFichaScm';
import PreparedMaterialMachineScanner from './components/PreparedMaterialMachineScanner';
import ControlAvanceOfTv from './components/ControlAvanceOfTv';
import PersonalAgentAccess from './components/assistantAgent/PersonalAgentAccess';
import FeedbackProvider from './context/FeedbackContext';

const workspace = (featureKey, element) => (
  <WorkspaceFeatureRoute featureKey={featureKey}>{element}</WorkspaceFeatureRoute>
);

function FeedbackRouteScope({ children }) {
  const location = useLocation();
  const { actorId } = useScmActor();
  const scopeKey = `${actorId || 'anonymous'}:${location.pathname}${location.search}`;
  return <FeedbackProvider scopeKey={scopeKey}>{children}</FeedbackProvider>;
}

function AuthFeedbackScope({ children }) {
  const { session, passwordSetupRequired, reauthenticationRequired } = useAuth();
  const phase = passwordSetupRequired ? 'password-setup' : reauthenticationRequired ? 'reauthentication' : session?.user?.id ? 'authenticated' : 'login';
  return <FeedbackProvider scopeKey={`auth:${session?.user?.id || 'anonymous'}:${phase}`}>{children}</FeedbackProvider>;
}

// Tema claro corporativo ENVAPERU
const envaTheme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#1E3A5F',
      light: '#E3F2FD',
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: '#D32F2F',
    },
    success: {
      main: '#2E7D32',
      light: '#E8F5E9',
    },
    warning: {
      main: '#F57C00',
      light: '#FFF3E0',
    },
    info: {
      main: '#0288D1',
      light: '#E1F5FE',
    },
    background: {
      default: '#F5F5F5',
      paper: '#FFFFFF',
    },
    text: {
      primary: '#1A1A1A',
      secondary: '#666666',
    },
  },
  typography: {
    fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
  },
  components: {
    MuiChip: {
      styleOverrides: {
        root: {
          '&.MuiChip-filled.MuiChip-colorWarning': {
            color: '#fff',
            backgroundColor: '#AD4A00',
            '&.MuiChip-clickable:hover, &.Mui-focusVisible': { backgroundColor: '#893B00' },
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
          borderRadius: 8,
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          textTransform: 'none',
          fontWeight: 600,
        },
      },
    },
    MuiTextField: {
      styleOverrides: {
        root: {
          '& .MuiOutlinedInput-root': {
            borderRadius: 8,
          },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          backgroundColor: '#EEF2F5',
          color: '#243746',
          fontWeight: 750,
          whiteSpace: 'nowrap',
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 650,
        },
      },
    },
  },
});

function MangaExplorerLegacyRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: '/control/mangas', search: location.search }} replace />;
}

function CalidadPilotoRoute({ station = false }) {
  const location = useLocation();
  const navigate = useNavigate();
  const q = new URLSearchParams(location.search);
  const fecha = q.get('fecha') || todayInLima();
  const turno = ['DIA', 'NOCHE', 'EXTRA'].includes(q.get('turno')) ? q.get('turno') : 'DIA';
  const machine = q.get('maquina') || 'TODAS';
  const position = Number(q.get('pos') || 0);
  const updateFilters = ({ date, shift, machine: nextMachine }) => {
    const next = new URLSearchParams();
    if (date) next.set('fecha', date);
    if (shift) next.set('turno', shift);
    if (nextMachine && nextMachine !== 'TODAS') next.set('maquina', nextMachine);
    navigate({ pathname: station ? '/calidad/estacion' : '/calidad/reporte', search: `?${next.toString()}` }, { replace: true });
  };
  const openOt = (otId, state) => {
    const next = new URLSearchParams();
    if (state?.date) next.set('fecha', state.date);
    if (state?.shift) next.set('turno', state.shift);
    if (state?.machine && state.machine !== 'TODAS') next.set('maquina', state.machine);
    if (Number.isFinite(state?.position)) next.set('pos', String(Math.round(state.position)));
    navigate({ pathname: station ? '/calidad/estacion' : '/calidad/reporte', search: `?${next.toString()}` }, { replace: true });
    navigate({ pathname: `/calidad/reporte/ots/${encodeURIComponent(otId)}`, search: `?${next.toString()}` });
  };
  const openStation = (otId) => navigate({ pathname: `/calidad/estacion/ots/${encodeURIComponent(otId)}`, search: location.search });
  const openReport = (otId, state) => {
    const next = new URLSearchParams();
    if (state?.date) next.set('fecha', state.date);
    if (state?.shift) next.set('turno', state.shift);
    if (state?.machine && state.machine !== 'TODAS') next.set('maquina', state.machine);
    navigate({ pathname: `/calidad/reporte/ots/${encodeURIComponent(otId)}`, search: `?${next.toString()}` });
  };
  return <CalidadProcesoScm key={[fecha, turno, station ? 'station' : 'report'].join('/')} view={station ? 'station-board' : 'board'} initialDate={fecha} initialShift={turno} initialMachine={machine} restorePosition={position} onOpenOt={station ? openReport : openOt} onOpenStation={openStation} onFiltersChange={updateFilters} centralQuality />;
}

function CalidadOtSheetRoute({ station = false }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { otId } = useParams();
  const q = new URLSearchParams(location.search);
  if (!q.get('fecha') || !q.get('turno')) {
    return <QualityOtContextRedirect key={otId} otId={otId} location={location} />;
  }
  const fecha = q.get('fecha');
  const turno = ['DIA', 'NOCHE', 'EXTRA'].includes(q.get('turno')) ? q.get('turno') : 'DIA';
  const machine = q.get('maquina') || 'TODAS';
  const backToBoard = (state) => {
    const next = new URLSearchParams();
    if (state?.date || fecha) next.set('fecha', state?.date || fecha);
    if (state?.shift || turno) next.set('turno', state?.shift || turno);
    const nextMachine = state?.machine || machine;
    if (nextMachine && nextMachine !== 'TODAS') next.set('maquina', nextMachine);
    const position = Number(q.get('pos'));
    if (Number.isFinite(position) && position > 0) next.set('pos', String(Math.round(position)));
    navigate({ pathname: station ? '/calidad/estacion' : '/calidad/reporte', search: `?${next.toString()}` }, { replace: true });
  };
  const openStation = (nextOtId) => navigate({ pathname: `/calidad/estacion/ots/${encodeURIComponent(nextOtId || otId)}`, search: location.search });
  return <CalidadProcesoScm key={`${otId}/${fecha}/${turno}/${station ? 'station' : 'report'}`} view={station ? 'station' : 'sheet'} otId={otId} initialDate={fecha} initialShift={turno} initialMachine={machine} initialOt={location.state?.qualityOtContext} onBack={backToBoard} onOpenStation={openStation} centralQuality />;
}

function App() {
  return (
    <ThemeProvider theme={envaTheme}>
      <CssBaseline />
      <BrowserRouter>
        <AuthProvider>
          <AuthFeedbackScope>
            <AuthGate>
              <ScmActorProvider>
                <FeedbackRouteScope>
                  <AppShell>
                    <ErrorBoundary>
              <Routes>
                <Route path="/" element={workspace('home.workspace', <RoleHome />)} />
                <Route path="/guia/scm" element={<ScmGuide />} />
                <Route path="/mi-agente" element={<PersonalAgentAccess autoStart />} />
                <Route path="/planificacion" element={workspace('planning.demand', <ProductionPlanningScm />)} />
                <Route path="/planificacion/:solicitudId" element={workspace('planning.demand', <PlanificacionProduccion />)} />
                <Route path="/produccion/ordenes" element={workspace('control.legacyOrders', <OrdenesLista />)} />
                <Route path="/produccion" element={<WorkspaceAreaRedirect areaKey="production" />} />
                <Route path="/produccion/ordenes/nueva-excepcional" element={workspace('planning.exceptionalOp', <OrdenForm />)} />
                <Route path="/produccion/registros" element={workspace('control.dailyRecords', <RegistrosLista />)} />
                <Route path="/produccion/talonarios" element={workspace('control.talonarios', <TalonariosAdmin />)} />
                <Route path="/calidad" element={<Navigate to="/calidad/reporte" replace />} />
                <Route path="/calidad/tablero" element={<Navigate to="/calidad/reporte" replace />} />
                <Route path="/calidad/reporte" element={workspace('quality.report', <CalidadPilotoRoute />)} />
                <Route path="/calidad/reporte/ots/:otId" element={workspace('quality.report', <CalidadOtSheetRoute />)} />
                <Route path="/calidad/ots/:otId" element={workspace('quality.report', <CalidadOtSheetRoute />)} />
                <Route path="/calidad/estacion" element={workspace('quality.station', <CalidadPilotoRoute station />)} />
                <Route path="/calidad/estacion/ots/:otId/*" element={workspace('quality.station', <CalidadOtSheetRoute station />)} />
                <Route path="/control" element={<WorkspaceAreaRedirect areaKey="control" />} />
                <Route path="/control/supervision-produccion" element={workspace('control.productionSupervision', <ProductionSupervisionScm />)} />
                <Route path="/control/avance-of-tv" element={workspace('control.productionProgressTv', <ControlAvanceOfTv />)} />
                <Route path="/control/avance-of" element={workspace('control.productionProgress', <ControlConsolidationRedirect />)} />
                <Route path="/control/mangas" element={workspace('control.mangaExplorer', <MangaExplorerScm />)} />
                <Route path="/control/mangas/:publicId" element={workspace('control.mangaExplorer', <MangaExplorerDetailRoute />)} />
                <Route path="/control/historico-produccion" element={<MangaExplorerLegacyRedirect />} />
                <Route path="/control/inventario" element={workspace('control.inventory', <ControlConsolidationRedirect />)} />
                <Route path="/control/impresion-etiquetas" element={workspace('control.printJobs', <PrintJobsControlScm />)} />
                <Route path="/control/auditoria-hojas" element={workspace('control.sheetAudit', null)} />
                <Route path="/produccion/supervision" element={<Navigate to="/control/supervision-produccion" replace />} />
                <Route path="/produccion/avance" element={workspace('control.progress', <ProductionProgressDashboard />)} />
                <Route path="/produccion/pesajes" element={workspace('control.weighings', <LegacyProductionOrders />)} />
                <Route path="/produccion/ots-planta" element={workspace('production.machineWork', <OtMangasScm view="landing" />)} />
                <Route path="/produccion/ots-planta/trabajo" element={workspace('production.machineWork', <OtMangasScm view="detail" />)} />
                <Route path="/produccion/ots-mangas" element={workspace('production.machineWork', <OtMangasScm view="landing" />)} />
                <Route path="/produccion/ordenes-fabricacion" element={workspace('production.fabrication', <FabricationWorkspaceScm />)} />
                <Route path="/produccion/ordenes-armado" element={workspace('production.assembly', <AssemblyOrdersScm />)} />
                <Route path="/produccion/ordenes-ensamble" element={<Navigate to="/produccion/ordenes-armado" replace />} />
                <Route path="/produccion/abastecimiento" element={workspace('materials.internalSupply', <InternalSupplyScm />)} />
                <Route path="/produccion/recepcion-material-preparado" element={workspace('production.preparedMaterialReceipt', <PreparedMaterialMachineScanner />)} />
                <Route path="/almacen/reservas-staging" element={<Navigate to="/produccion/abastecimiento" replace />} />
                <Route path="/produccion/kardex" element={workspace('warehouse.kardex', null)} />
                <Route path="/almacen/kardex" element={workspace('warehouse.kardex', null)} />
                <Route path="/almacen/kardex-piezas" element={workspace('warehouse.kardexPieces', <PiecesKardexScm />)} />
                <Route path="/almacen/kardex/disponibilidad" element={workspace('warehouse.availability', <KgPtAvailabilityScm />)} />
                <Route path="/almacen/inventario-c66" element={workspace('warehouse.inventoryC66', <InventoryC66Scm />)} />
                <Route path="/almacen/revision-faltantes" element={workspace('warehouse.missingReview', <InventoryMissingReviewScm />)} />
                <Route path="/almacen/ficha-manga" element={workspace('warehouse.mangaFicha', <MangaFichaScm />)} />
                <Route path="/almacen/operaciones" element={<Navigate to="/almacen/salidas-retornos" replace />} />
                <Route path="/almacen/salidas-retornos" element={workspace('warehouse.operations', <WarehouseKgCustodyScm />)} />
                <Route path="/almacen/despacho-mn31" element={workspace('warehouse.mn31Dispatch', <Mn31DespachoScm />)} />
                <Route path="/almacen/transferencias" element={workspace('warehouse.transfers', <WarehouseOperationsScm transfersOnly />)} />
                <Route path="/produccion/recepcion-mangas" element={workspace('warehouse.receiving', <WarehouseReceivingScm />)} />
                <Route path="/produccion/reproceso" element={workspace('materials.reprocessing', <ReprocessingScm />)} />
                <Route path="/produccion/alertas" element={workspace('control.alerts', <OperationalAlertsScm />)} />
                <Route path="/materiales/recepciones" element={workspace('external.receiving', <RecepcionMateriales />)} />
                <Route path="/materiales/recepciones/nueva" element={workspace('external.receiving', <RecepcionMateriales />)} />
                <Route path="/materiales/recepciones/:recepcionId" element={workspace('external.receiving', <RecepcionMateriales />)} />
                <Route path="/materiales/recepciones/:recepcionId/editar" element={workspace('external.receiving', <RecepcionMateriales />)} />
                <Route path="/materiales/compras" element={workspace('external.purchases', <RecepcionMateriales />)} />
                <Route path="/materiales/calidad" element={workspace('external.quality', <RecepcionMateriales />)} />
                <Route path="/materiales/inventario" element={workspace('external.inventory', <RecepcionMateriales />)} />
                <Route path="/materiales/documentos" element={workspace('external.documents', <RecepcionMateriales />)} />
                <Route path="/materiales/cobertura" element={workspace('external.coverage', <RecepcionMateriales />)} />
                <Route path="/materiales/preparaciones" element={workspace('materials.preparation', <PreparacionMateriales />)} />
                <Route path="/materiales/preparaciones/:numeroOp" element={workspace('materials.preparation', <PreparacionMateriales />)} />
                <Route path="/ordenes/:numeroOp/materiales" element={workspace('materials.preparation', <PreparacionMateriales />)} />
                <Route path="/datos-maestros" element={workspace('masters.hub', <MasterDataHub />)} />
                <Route path="/datos-maestros/alta-producto" element={workspace('masters.productOnboarding', <ProductOnboardingPage />)} />
                <Route path="/datos-maestros/alta-producto/:draftId" element={workspace('masters.productOnboarding', <ProductOnboardingPage />)} />
                <Route path="/datos-maestros/alta-producto/:draftId/:stepId" element={workspace('masters.productOnboarding', <ProductOnboardingPage />)} />
                <Route path="/datos-maestros/productos" element={workspace('masters.products', <ProductosAdmin />)} />
                <Route path="/datos-maestros/piezas" element={workspace('masters.pieces', <PiezasAdmin />)} />
                <Route path="/datos-maestros/trabajadores" element={workspace('masters.workers', <TrabajadoresAdmin />)} />
                <Route path="/datos-maestros/maquinas" element={workspace('masters.machines', <MaquinasAdmin />)} />
                <Route path="/datos-maestros/moldes" element={workspace('masters.molds', <MoldesLista />)} />
                <Route path="/datos-maestros/moldes/:codigo" element={workspace('masters.moldDetail', <MoldeDetalle />)} />
                <Route path="/datos-maestros/configuracion-guiada" element={workspace('masters.wizard', <ConfigurarProducto />)} />
                <Route path="/datos-maestros/materiales" element={workspace('masters.materials', <MaterialCatalogPage />)} />
                <Route path="/datos-maestros/clasificacion" element={workspace('masters.classification', <LineasFamiliasAdmin />)} />
                <Route path="/datos-maestros/colores" element={workspace('masters.colors', <ColoresRecetasAdmin />)} />
                <Route path="/datos-maestros/ingenieria-scm" element={workspace('masters.engineering', <ScmEngineeringAdmin />)} />
                <Route path="/datos-maestros/reproceso" element={workspace('masters.reprocessingRules', <ReprocessingScm initialTab={4} />)} />
                <Route path="/catalogo/importar" element={workspace('masters.import', <ImportarCatalogo />)} />
                <Route path="/catalogo/configurar" element={<Navigate to="/datos-maestros/configuracion-guiada" replace />} />
                <Route path="/datos-maestros/configurar" element={<Navigate to="/datos-maestros/configuracion-guiada" replace />} />
                <Route path="/catalogo/revision" element={workspace('masters.review', <RevisionProductos />)} />
                <Route path="/configuracion" element={workspace('admin.settings', <RecepcionMateriales forcedSection="configuracion" />)} />
                <Route path="/administracion/roles-capacidades" element={workspace('admin.roles', <RolesCapabilitiesAdmin />)} />
                <Route path="/administracion/almacenes" element={workspace('admin.warehouses', <WarehouseSetupScm />)} />
                <Route path="/administracion/estaciones" element={workspace('admin.stations', <StationAccessAdmin />)} />

                <Route path="/ordenes" element={<Navigate to="/produccion/ordenes" replace />} />
                <Route path="/ordenes/nueva" element={<Navigate to="/produccion/ordenes/nueva-excepcional" replace />} />
                <Route path="/registros" element={<Navigate to="/produccion/registros" replace />} />
                <Route path="/registros/talonarios" element={<Navigate to="/produccion/talonarios" replace />} />
                <Route path="/pesaje/avance" element={<Navigate to="/produccion/avance" replace />} />
                <Route path="/pesaje/ordenes" element={<Navigate to="/produccion/pesajes" replace />} />
                <Route path="/materiales" element={<WorkspaceAreaRedirect areaKey="materials" />} />
                <Route path="/materiales/catalogos" element={<Navigate to="/datos-maestros/materiales" replace />} />
                <Route path="/materiales/configuracion" element={<Navigate to="/configuracion" replace />} />
                <Route path="/catalogo/productos" element={<Navigate to="/datos-maestros/productos" replace />} />
                <Route path="/catalogo/piezas" element={<Navigate to="/datos-maestros/piezas" replace />} />
                <Route path="/catalogo/trabajadores" element={<Navigate to="/datos-maestros/trabajadores" replace />} />
                <Route path="/catalogo/maquinas" element={<Navigate to="/datos-maestros/maquinas" replace />} />
                <Route path="/catalogo/moldes" element={<Navigate to="/datos-maestros/moldes" replace />} />
                <Route path="/catalogo/clasificacion" element={<Navigate to="/datos-maestros/clasificacion" replace />} />
                <Route path="/catalogo/moldes/:codigo" element={workspace('masters.moldDetail', <MoldeDetalle />)} />
              </Routes>
                    </ErrorBoundary>
                  </AppShell>
                </FeedbackRouteScope>
              </ScmActorProvider>
            </AuthGate>
          </AuthFeedbackScope>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;

