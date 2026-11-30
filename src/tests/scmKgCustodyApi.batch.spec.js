import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getMock, postMock } = vi.hoisted(() => ({ getMock: vi.fn(), postMock: vi.fn() }));

vi.mock('../services/api', () => ({
  default: { get: getMock, post: postMock },
  API_BASE_URL: '/api',
}));
vi.mock('../services/scmEngineeringApi', () => ({ obtenerActorScm: () => 17 }));

import { validarSalidaLoteKg } from '../services/scmKgCustodyApi';

describe('cliente de validación saliente KG por lote', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    postMock.mockResolvedValue({ data: { items: [] } });
  });

  it('envía códigos en orden y conserva el actor sin idempotencia de escritura', async () => {
    await validarSalidaLoteKg(['A', 'B']);

    expect(postMock).toHaveBeenCalledWith(
      '/scm/v1/unidades-kg/validar-salida-lote',
      { codigos: ['A', 'B'] },
      { headers: { 'X-Actor-Id': '17' } },
    );
  });

  it('rechaza un lote vacío o mayor al límite antes de tocar el transporte', async () => {
    await expect(validarSalidaLoteKg([])).rejects.toThrow(/entre 1 y 500/);
    await expect(validarSalidaLoteKg(Array.from({ length: 501 }, (_, index) => `K-${index}`))).rejects.toThrow(/entre 1 y 500/);
    expect(postMock).not.toHaveBeenCalled();
  });
});
