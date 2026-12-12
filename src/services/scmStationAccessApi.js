import api from './api';
import { workspaceAdminConfig } from './workspaceAdminApi';

const stationsFrom = (payload) => payload?.stations || payload || [];

export const listarAccesosEstaciones = async () => {
  const response = await api.get('/scm/estaciones/accesos', workspaceAdminConfig());
  return { stations: stationsFrom(response.data) };
};

export const guardarAccesosEstacion = async (stationId, payload) => {
  const response = await api.put(
    `/scm/estaciones/${encodeURIComponent(stationId)}/accesos`,
    payload,
    workspaceAdminConfig(),
  );
  return response.data;
};
