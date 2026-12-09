// Estado de servicios e integraciones para la vista «Configuración» (solo rol funcionario).
// Nunca devuelve valores de variables de entorno: solo su nombre y si están configuradas.
// Los adaptadores se declaran aquí con su estado real hoy: ninguno de los externos está conectado todavía.
import fs from 'node:fs';
import path from 'node:path';
import { estadoIA, MODELOS } from '../ia/index.js';
import { CANALES, proveedorActivo } from '../notificaciones/index.js';
import { resumenLatencia, inicio } from './metricas.js';
import { CAP_SENDER } from './cap.js';

const env = (nombres) => nombres.map((n) => ({ nombre: n, configurada: Boolean(process.env[n] && String(process.env[n]).trim()) }));

// Adaptadores de datos (plantilla de territorios). estado: conectado | disponible | convenio.
// Las URL son las páginas públicas de cada fuente; las que no hemos verificado quedan en null.
const ADAPTADORES = [
  { id: 'catastro_igac', nombre: 'Base catastral pública IGAC (corte mensual)', entidad: 'IGAC', alimenta: 'Exposición y vulnerabilidad física', estado: 'disponible', licencia: 'CC BY-SA 4.0',
    url: 'https://services2.arcgis.com/RVvWzU3lgJISqdke/arcgis/rest/services/Base_Catastral_Publica_del_Gestor_IGAC_10_2026/FeatureServer',
    nota: 'Barranquilla: gestor propio (Distrito), no publicado en IGAC. Sirve para municipios con gestor IGAC (consultar primero CAPA_GESTORES). El servicio cambia de nombre cada mes (…_MM_AAAA); máx. 2000 registros por petición (paginar con resultOffset); reintentar ante 502/503.' },
  { id: 'igac_gestores', nombre: 'Gestor catastral por municipio', entidad: 'IGAC', alimenta: 'Decide si el catastro viene del IGAC o de un gestor propio', estado: 'disponible', licencia: 'CC BY-SA 4.0',
    url: 'https://services2.arcgis.com/RVvWzU3lgJISqdke/arcgis/rest/services/CAPA_GESTORES_10062026/FeatureServer/0', nota: 'Campo mpio_cdpmp → Gestor. Si no es «Igac», el municipio requiere su propia fuente.' },
  { id: 'igac_limites', nombre: 'Límites municipales', entidad: 'IGAC', alimenta: 'Contorno del territorio', estado: 'disponible', licencia: 'CC BY-SA 4.0',
    url: 'https://mapas2.igac.gov.co/server/rest/services/limites/limites/MapServer/1', nota: 'Campo MpCodigo (DIVIPOLA).' },
  { id: 'igac_mdt', nombre: 'Modelo digital de terreno municipal', entidad: 'IGAC', alimenta: 'Pendiente y flujo (ladera e inundación)', estado: 'disponible', licencia: 'CC BY-SA 4.0',
    url: 'https://mapas2.igac.gov.co/image/rest/services/md/', nota: 'mdt{DIVIPOLA}{nombre}/ImageServer, raster 1–5 m en EPSG:9377 (exportImage a TIFF). Verificado para Soledad, Galapa y Puerto Colombia; Barranquilla sin verificar. Respaldo: SRTM 30 m del IGAC (solo identify).' },
  { id: 'igac_geocodificador', nombre: 'Geocodificador IGAC', entidad: 'IGAC', alimenta: 'Dirección → coordenada para cruzar hogares', estado: 'convenio', licencia: 'Requiere token o convenio', url: null },
  { id: 'dane_mgn_cnpv', nombre: 'DANE MGN + CNPV por manzana', entidad: 'DANE', alimenta: 'Vulnerabilidad social agregada', estado: 'disponible', licencia: 'Por verificar', url: 'https://geoportal.dane.gov.co/' },
  { id: 'ungrd_emergencias', nombre: 'Emergencias UNGRD', entidad: 'UNGRD · datos.gov.co', alimenta: 'Calibración con eventos históricos', estado: 'disponible', licencia: 'CC BY 4.0 (2343-nuqp, V2); la versión wwkg-r6te es CC BY-SA 4.0', url: 'https://www.datos.gov.co/resource/2343-nuqp.json' },
  { id: 'sgc_simma', nombre: 'SGC SIMMA (movimientos en masa)', entidad: 'Servicio Geológico Colombiano', alimenta: 'Amenaza por ladera si falta la del POT', estado: 'disponible', licencia: 'CC BY 4.0', url: 'https://simma.sgc.gov.co/' },
  { id: 'ideam_incendio', nombre: 'IDEAM incendio diario', entidad: 'IDEAM · datos.gov.co', alimenta: 'Amenaza por incendio de cobertura vegetal', estado: 'disponible', licencia: 'CC BY-SA 4.0', url: 'https://www.datos.gov.co/resource/vnzc-4d6e.json' },
  { id: 'barrios_barranquilla', nombre: 'Barrios de Barranquilla', entidad: 'Alcaldía de Barranquilla · datos.gov.co', alimenta: 'Límites de barrio para la consulta ciudadana', estado: 'disponible', licencia: 'CC BY-SA 4.0', url: 'https://www.datos.gov.co/resource/qui6-qeux.json' },
  { id: 'datos_gov_co', nombre: 'datos.gov.co (catálogo)', entidad: 'MinTIC', alimenta: 'Catastro abierto de otros municipios (p. ej. Cartagena)', estado: 'disponible', licencia: 'Según cada conjunto de datos', url: 'https://www.datos.gov.co/' },
  { id: 'open_meteo', nombre: 'Open-Meteo (pronóstico de lluvia)', entidad: 'Open-Meteo', alimenta: 'Lluvia pronosticada para la alerta temprana', estado: 'disponible', licencia: 'Por verificar', url: 'https://api.open-meteo.com/v1/forecast', nota: 'No requiere clave.' },
  { id: 'sisben_rui', nombre: 'SISBÉN IV / RUI', entidad: 'DNP · municipio', alimenta: 'Vulnerabilidad social por hogar', estado: 'convenio', licencia: 'Datos personales (Ley 1581 de 2012)', url: null },
  { id: 'rud', nombre: 'Registro Único de Damnificados', entidad: 'UNGRD', alimenta: 'Historial de afectación por hogar', estado: 'convenio', licencia: 'Datos personales (Ley 1581 de 2012)', url: null },
  { id: 'snr', nombre: 'Matrícula inmobiliaria (SNR)', entidad: 'Superintendencia de Notariado y Registro', alimenta: 'Tenencia del predio', estado: 'convenio', licencia: 'Por convenio', url: null },
];

export function estadoServicios(datos) {
  const ia = estadoIA();
  const lat = resumenLatencia();
  const prov = proveedorActivo();
  const t = datos.territorio || {};
  const c = datos.calidad || {};
  const dirSw = path.resolve(import.meta.dirname, '../../web/dist/sw.js');
  return {
    generado: new Date().toISOString(),
    servidor: { estado: 'ok', activo_desde: new Date(inicio).toISOString(), segundos_activo: Math.round((Date.now() - inicio) / 1000), node: process.version, variables: env(['PORT', 'CORS_ORIGINS']) },
    ia: {
      motor: MODELOS.motor, llm: MODELOS.llm, embeddings: MODELOS.embeddings, dispositivo: 'CPU (sin GPU, sin internet)',
      estado_llm: ia.llm, estado_embeddings: ia.embeddings, error: ia.error, indice: ia.indice, ms_carga: ia.ms_carga,
      latencia: lat,
      variables: env(['IA', 'IA_PRECALENTAR', 'CHAT_LIMITE_IA_MS']),
    },
    territorio: {
      id: t.id, municipio: t.municipio, departamento: t.departamento, divipola: t.divipola,
      fuente: t.fuente ?? 'Sample sintético del reto Territorio Previene',
      ultima_carga: new Date(inicio).toISOString(),
      modelo: datos.modelo?.version,
      registros: { inmuebles: datos.inmuebles.length, hogares: datos.hogares.length, zonas: datos.plan.length },
      calidad: { hallazgos: c.hallazgos, corregidos: c.corregidos, imputados: c.imputados, excluidos: c.excluidos, marcados: c.marcados, confiabilidad_global_pct: c.confiabilidad_global_pct },
      capas_abiertas: (t.capas_abiertas || []).map(({ id, nombre, entidad, tipo, url, licencia, verificado, uso }) => ({ id, nombre, entidad, tipo, url, verificado, uso: uso ?? null, estado: 'disponible',
        licencia: /no declarada/i.test(licencia || '') ? 'Sin licencia declarada; citar Alcaldía de Barranquilla' : licencia })),
      variables: env(['TERRITORIO']),
    },
    adaptadores: ADAPTADORES,
    notificaciones: {
      proveedor: prov.id, nombre: prov.nombre, modo: prov.modo,
      canales: Object.values(CANALES).map((x) => ({ id: x.id, nombre: x.nombre })),
      nota: 'Simulado: no se envía ningún mensaje. La integración real con ZommIA va después del hackathon.',
      variables: env(['NOTIF_PROVEEDOR', 'NOTIF_MODO', 'ZOMMIA_API_URL', 'ZOMMIA_API_KEY']),
    },
    cap: { version: 'CAP 1.2 (OASIS)', status: 'Exercise', exporta: true, endpoint: '/api/alertas/lluvia/cap', remitente: CAP_SENDER },
    pwa: { manifest: true, service_worker: fs.existsSync(dirSw) },
  };
}
