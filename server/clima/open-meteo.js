import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ErrorHttp } from '../api/http.js';

export const URL_CLIMA = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVO = path.resolve(import.meta.dirname, '../../data/clima/ultima.json');
const HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:00$/;
export const horaColombia = (fecha) => new Date(fecha - 5 * 3600000).toISOString().slice(0, 13) + ':00';

export function crearFuenteClima({ archivo = ARCHIVO, pedir = (...args) => fetch(...args), ahora = Date.now } = {}) {
  let enCurso;
  let reciente;
  let ultimoIntento = -Infinity;
  async function consultar(datos) {
    const puntos = datos.estaciones.map(({ id_estacion, latitud, longitud }) => [id_estacion, Number(latitud), Number(longitud)]);
    const clave = JSON.stringify(puntos);
    const valida = (respuesta) => Array.isArray(respuesta) && respuesta.length === puntos.length && respuesta.every(({ hourly } = {}) =>
      hourly?.time?.length && Array.isArray(hourly.precipitation) && hourly.time.length === hourly.precipitation.length &&
      hourly.time.every((h) => HORA.test(h)) && hourly.precipitation.some((mm) => Number.isFinite(mm) && mm >= 0));
    try {
      const url = new URL(URL_CLIMA);
      url.search = new URLSearchParams({
        latitude: puntos.map((p) => p[1]).join(','), longitude: puntos.map((p) => p[2]).join(','),
        timezone: 'America/Bogota', hourly: 'precipitation', past_hours: '24', forecast_hours: '25',
      });
      const r = await pedir(url, { redirect: 'error', signal: AbortSignal.timeout(6500) });
      if (!r.ok) throw new Error();
      const cuerpo = await r.json();
      const respuesta = Array.isArray(cuerpo) ? cuerpo : [cuerpo];
      if (!valida(respuesta)) throw new Error();
      const guardado = { clave, fuente: 'Open-Meteo', consultado_en: new Date(ahora()).toISOString(), respuesta };
      try {
        await mkdir(path.dirname(archivo), { recursive: true });
        const temporal = archivo + '.' + randomUUID();
        await writeFile(temporal, JSON.stringify(guardado));
        await rename(temporal, archivo);
      } catch {
        console.warn('[clima] No se pudo guardar la última respuesta de Open-Meteo.');
      }
      return { ...guardado, desactualizado: false };
    } catch {
      const guardado = await readFile(archivo, 'utf8').then(JSON.parse).catch(() => null);
      if (guardado?.fuente === 'Open-Meteo' && guardado.clave === clave &&
          Number.isFinite(Date.parse(guardado.consultado_en)) && valida(guardado.respuesta)) {
        return { ...guardado, desactualizado: true };
      }
      throw new ErrorHttp(503, 'Sin conexión al servicio de clima', { codigo: 'CLIMA_SIN_DATOS' });
    }
  }
  return async (datos) => {
    if (reciente && ahora() - ultimoIntento < (reciente.desactualizado ? 15000 : 60000)) return reciente;
    enCurso ??= consultar(datos).then((r) => {
      reciente = r;
      ultimoIntento = ahora();
      return r;
    }).finally(() => { enCurso = undefined; });
    return enCurso;
  };
}

export const obtenerClima = crearFuenteClima();
