// Datos abiertos de datos.gov.co para el contexto del municipio activo (DIVIPOLA del territorio).
// Solo agregados: el portal hace el conteo y aquí se guarda el resultado, nunca filas de personas ni de predios.
// Estados: en_uso (hay dato real), sin_datos (el portal respondió, pero no hay registros del municipio),
// sin_respuesta (el portal no respondió y no hay copia guardada) y requiere_convenio.
import { ErrorHttp } from '../api/http.js';
import { crearClienteSoda, HOST_SODA } from './socrata.js';
import { ideamEstaciones, ideamLluvia } from './fuentes/ideam.js';
import { integracionActiva } from '../integraciones/index.js';
import { ungrd } from './fuentes/ungrd.js';
import { sisbenGrupos } from './fuentes/dnp.js';
import { viviendasDane } from './fuentes/dane.js';
import { poblacionEscolar } from './fuentes/men.js';

export const FUENTES = [sisbenGrupos, viviendasDane, poblacionEscolar, ungrd, ideamLluvia, ideamEstaciones];
/** Las fuentes del IDEAM se consultan solo con la integración «ideam» activa (Configuración → Integraciones). */
const fuentesActivas = () => FUENTES.filter((f) => !f.id.startsWith('ideam') || integracionActiva('ideam'));

export const CONVENIO = [
  { id: 'sisben_nominal', nombre: 'Sisbén IV nominal (hogar por hogar)', entidad: 'DNP y Alcaldía',
    alimenta: 'Vulnerabilidad social de cada hogar',
    nota: 'Datos personales (Ley 1581 de 2012). Requiere convenio con el DNP y la Alcaldía; en datos.gov.co solo está la muestra anonimizada.' },
  { id: 'catastro_predio', nombre: 'Catastro por predio', entidad: 'Gestor catastral del municipio',
    alimenta: 'Material, avalúo y uso de cada predio',
    nota: 'Barranquilla es gestor catastral propio y no publica en datos.gov.co la base predial ni estadísticas catastrales del municipio (verificado el 9 de diciembre de 2026). Requiere convenio.' },
];

let consultar = crearClienteSoda();
const ultimo = new Map();

/** Solo para pruebas: cambia el cliente SODA (p. ej. con fetch simulado) y olvida los estados. */
export function fijarClienteSoda(cliente) { consultar = cliente; ultimo.clear(); }

function ficha(f, r, error) {
  const estado = error || r?.origen == null ? 'sin_respuesta' : r.datos == null ? 'sin_datos' : 'en_uso';
  return {
    id: f.id, nombre: f.nombre, entidad: f.entidad, dataset: f.dataset, licencia: f.licencia, alimenta: f.alimenta,
    ...(f.nota && { nota: f.nota }),
    url: `https://${HOST_SODA}/d/${f.dataset}`,
    estado,
    consultado_en: r?.consultado_en ?? null, actualizado_en: r?.actualizado_en ?? null,
    origen: r?.origen ?? null, desactualizado: r?.origen === 'cache_vencida',
    datos: estado === 'en_uso' ? r.datos : null,
  };
}

async function cargarFuente(f, divipola) {
  let resultado;
  try { resultado = ficha(f, await f.cargar(consultar, divipola)); }
  catch { resultado = ficha(f, null, true); }
  ultimo.set(f.id, resultado);
  return resultado;
}

const divipolaDe = (datos) => {
  const d = String(datos.territorio?.divipola ?? '');
  if (!/^\d{5}$/.test(d)) throw new ErrorHttp(503, 'Falta configurar el DIVIPOLA del territorio (territorios/<id>.json).', { codigo: 'DATOS_ABIERTOS_SIN_TERRITORIO' });
  return d;
};

const convenio = () => CONVENIO.map((c) => ({ ...c, estado: 'requiere_convenio' }));

export async function resumenDatosAbiertos(datos) {
  const divipola = divipolaDe(datos);
  return {
    divipola, municipio: datos.territorio?.municipio ?? null, portal: `https://${HOST_SODA}`,
    fuentes: await Promise.all(fuentesActivas().map((f) => cargarFuente(f, divipola))),
    convenio: convenio(),
  };
}

export async function fuenteDatosAbiertos(datos, id) {
  const divipola = divipolaDe(datos);
  const f = fuentesActivas().find((x) => x.id === id);
  if (f) return cargarFuente(f, divipola);
  const c = convenio().find((x) => x.id === id);
  if (c) return c;
  throw new ErrorHttp(404, 'No existe esa fuente de datos abiertos.');
}

/** Estado sin consultar la red (para Configuración → Servicios): lo último que se supo de cada fuente. */
export function estadoDatosAbiertos() {
  return [
    ...fuentesActivas().map((f) => {
      const u = ultimo.get(f.id);
      return u ? (({ datos, ...resto }) => resto)(u)
        : { id: f.id, nombre: f.nombre, entidad: f.entidad, dataset: f.dataset, licencia: f.licencia, alimenta: f.alimenta,
          url: `https://${HOST_SODA}/d/${f.dataset}`, estado: 'consultando', consultado_en: null, actualizado_en: null };
    }),
    ...convenio(),
  ];
}

/** Primera consulta en segundo plano al arrancar el servidor (no bloquea; con caché de un día). */
export function iniciarDatosAbiertos(datos) {
  if (process.env.DATOS_ABIERTOS === 'off') return;
  resumenDatosAbiertos(datos).catch(() => {});
}
