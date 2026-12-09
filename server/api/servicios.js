// Estado de servicios e integraciones para la vista «Configuración» (solo rol funcionario).
// Nunca devuelve valores de variables de entorno: solo su nombre y si están configuradas.
// Los adaptadores se declaran aquí con su estado de integración.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { estadoIA, MODELOS } from '../ia/index.js';
import { CANALES } from '../notificaciones/index.js';
import { estadoMensajeria, VARIABLES_MENSAJERIA } from '../notificaciones/proveedores.js';
import { resumenLatencia, inicio } from './metricas.js';
import { CAP_SENDER } from './cap.js';
import { CATALOGO, estadoModelo, elegido } from '../ia/catalogo.js';
import { recursos, eleccion } from '../ia/recursos.js';
import { estadoRerank } from '../ia/rerank.js';
import { estadoFabric } from '../ia/fabric.js';
import { estadoClima } from '../clima/openmeteo.js';
import { estadoDatosAbiertos } from '../datos_abiertos/index.js';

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
  { id: 'open_meteo', nombre: 'Open-Meteo (pronóstico de lluvia)', entidad: 'Open-Meteo', alimenta: 'Lluvia pronosticada para la alerta temprana', estado: 'conectado', licencia: 'Por verificar', url: 'https://api.open-meteo.com/v1/forecast' },
  { id: 'sisben_rui', nombre: 'SISBÉN IV / RUI', entidad: 'DNP · municipio', alimenta: 'Vulnerabilidad social por hogar', estado: 'convenio', licencia: 'Datos personales (Ley 1581 de 2012)', url: null },
  { id: 'rud', nombre: 'Registro Único de Damnificados', entidad: 'UNGRD', alimenta: 'Historial de afectación por hogar', estado: 'convenio', licencia: 'Datos personales (Ley 1581 de 2012)', url: null },
  { id: 'snr', nombre: 'Matrícula inmobiliaria (SNR)', entidad: 'Superintendencia de Notariado y Registro', alimenta: 'Tenencia del predio', estado: 'convenio', licencia: 'Por convenio', url: null },
];

const USO = { voz_a_texto: 'Voz a texto (micrófono del chat)', texto_a_voz: 'Texto a voz («Escuchar»)', rerank: 'Reordenar fuentes del chat', ocr: 'OCR de PDF escaneados e imágenes' };

/** Lista de modelos con su estado: no_descargado | no_cargado | cargando | listo | error | apagado (+ experimental). */
function modelosIA(ia) {
  const existentes = {
    qwen3_1_7b: ia.llm_id === 'qwen3_1_7b' ? ia.llm : 'no_cargado',
    qwen3_4b: ia.llm_id === 'qwen3_4b' ? ia.llm : null,
    gte_large: ia.embeddings,
  };
  const mapa = { pendiente: 'cargando', indexando: 'cargando' };
  return Object.keys(CATALOGO).map((id) => {
    const m = estadoModelo(id);
    let estado = m.estado;
    if (existentes[id]) estado = mapa[existentes[id]] ?? existentes[id];
    if (id === 'qwen3_1_7b' && ia.llm_id !== 'qwen3_1_7b' && m.en_disco) estado = 'no_cargado';
    const f = m.funcion;
    const uso = f === 'llm' ? (id === ia.llm_id ? 'Modelo de lenguaje (en uso)' : 'Modelo de lenguaje (alternativo)')
      : f === 'embeddings' ? 'Búsqueda semántica' : `${USO[f]}${elegido(f) === id ? '' : ' (alternativo)'}`;
    return { id, nombre: m.nombre, uso, estado, experimental: m.experimental, en_disco: m.en_disco, tamano_mb: m.tamano_mb, licencia: m.licencia, error: m.error };
  });
}

export function estadoServicios(datos) {
  const ia = estadoIA();
  const lat = resumenLatencia();
  const mensajeria = estadoMensajeria();
  const activos = mensajeria.canales.filter((c) => c.configurado);
  const modo = mensajeria.modo === 'prueba'
    ? `Prueba: solo se envía a ${mensajeria.numeros_prueba} números autorizados, con un tope de ${mensajeria.tope_diario} envíos al día.`
    : mensajeria.confirmado ? `Real: cada aviso requiere la aprobación de Prevención. Tope de ${mensajeria.tope_diario} envíos al día.`
      : 'Real: el envío está deshabilitado hasta que se confirme el modo (NOTIF_REAL_CONFIRMADO=1).';
  const t = datos.territorio || {};
  const c = datos.calidad || {};
  const clima = estadoClima(datos);
  const horaClima = clima.actualizado_en && new Date(clima.actualizado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota' });
  const notaClima = !clima.actualizado_en
    ? 'En uso. Fuente y hora de actualización disponibles después de la primera consulta de clima.'
    : clima.desactualizado
      ? `En uso, sin conexión. Se muestra el último pronóstico real guardado (Open-Meteo, ${horaClima}, hora de Colombia).`
      : `En uso. Fuente actual: Open-Meteo. Última actualización: ${horaClima} (hora de Colombia).`;
  const dirSw = path.resolve(import.meta.dirname, '../../web/dist/sw.js');
  return {
    generado: new Date().toISOString(),
    servidor: { estado: 'ok', activo_desde: new Date(inicio).toISOString(), segundos_activo: Math.round((Date.now() - inicio) / 1000), node: process.version, variables: env(['PORT', 'CORS_ORIGINS']) },
    ia: {
      motor: MODELOS.motor, llm: MODELOS.llm, embeddings: MODELOS.embeddings, dispositivo: 'CPU (sin GPU, sin internet)',
      estado_llm: ia.llm, estado_embeddings: ia.embeddings, error: ia.error, indice: ia.indice, ms_carga: ia.ms_carga,
      latencia: lat,
      // Modelos (los de siempre y los nuevos, que cargan solo al usarse). Sin rutas de disco ni secretos.
      modelos: modelosIA(ia),
      llm_elegido: ia.llm_id === 'fabric'
        ? { id: 'fabric', nombre: 'QVAC Fabric del evento', motivo: 'QVAC_PROVEEDOR=fabric', ajuste_4b: null }
        : { id: ia.llm_id, nombre: CATALOGO[ia.llm_id]?.nombre ?? ia.llm_id, motivo: eleccion.motivo, ajuste_4b: eleccion.ajuste_4b },
      recursos: { fuente: recursos.fuente, ram_total_gb: recursos.ram_total_gb, ram_libre_gb: +(os.freemem() / 1024 ** 3).toFixed(1), cpu: recursos.cpu, nucleos: recursos.nucleos, actualizado: recursos.actualizado, error: recursos.error },
      rerank: (({ modo, k, umbral, activo }) => ({ modo, k, umbral, activo }))(estadoRerank()),
      cancelaciones: ia.cancelaciones ?? 0, reintentos: ia.reintentos ?? 0,
      // Dónde corre la inferencia. Del servidor Fabric solo se dice si la URL y el token están configurados.
      inferencia: (({ proveedor, url_configurada, url_valida, motivo, token_configurado }) => ({
        proveedor, texto: proveedor === 'fabric' ? 'QVAC Fabric del evento' : '100 % QVAC local', url_configurada, token_configurado,
        // ¿Se puede elegir Fabric? Solo con https://64.226.114.64 configurado (el token lo pone Dylan en .env).
        fabric_disponible: url_valida && token_configurado, motivo_fabric: url_valida ? (token_configurado ? null : 'Falta QVAC_FABRIC_TOKEN en .env') : (motivo ?? 'Falta QVAC_FABRIC_URL en .env'),
        local_disponible: ia.llm_id !== 'fabric',
      }))(estadoFabric()),
      // P2P (startRpcServer / discoverRpcServers) no está activo: ver docs/roadmap.md.
      nodo: { equipo: 'este equipo', p2p: 'apagado', pares: null },
      variables: env(['IA', 'IA_PRECALENTAR', 'CHAT_LIMITE_IA_MS', 'IA_LLM', 'IA_STT_MODELO', 'IA_TTS_MODELO', 'IA_OCR_MODELO', 'IA_RERANK', 'IA_RERANK_K', 'IA_RERANK_UMBRAL', 'IA_PERMITIR_DESCARGA', 'QVAC_PROVEEDOR', 'QVAC_FABRIC_URL', 'QVAC_FABRIC_TOKEN', 'QVAC_FABRIC_MODELO']),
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
    datos_abiertos: estadoDatosAbiertos(),
    adaptadores: ADAPTADORES.map((a) => a.id === 'open_meteo' ? { ...a, ...clima, nota: notaClima } : a),
    notificaciones: {
      proveedor: [...new Set(mensajeria.canales.map((c) => c.proveedor))].join(','),
      nombre: [...new Set(mensajeria.canales.map((c) => c.nombre_proveedor))].join(' · '),
      modo: mensajeria.modo, configurado: activos.length > 0,
      canales: mensajeria.canales.map((c) => ({
        id: c.id, nombre: `${CANALES[c.id].nombre} (${c.nombre_proveedor})`, configurado: c.configurado, aviso: c.aviso,
        ...(c.proveedor === 'sendblue' && { nota: 'Sendblue entrega por iMessage o SMS según su cobertura.' }),
      })),
      nota: [activos.length ? `Canales listos: ${activos.map((c) => CANALES[c.id].nombre).join(', ')}.` : 'Ningún canal está configurado.', modo,
        ...new Set(mensajeria.canales.filter((c) => !c.configurado && c.aviso).map((c) => `${c.aviso}.`))].join(' '),
      variables: env(VARIABLES_MENSAJERIA),
    },
    cap: { version: 'CAP 1.2 (OASIS)', status: 'Actual con Open-Meteo; Exercise con el histórico del reto', exporta: true, endpoint: '/api/alertas/lluvia/cap', remitente: CAP_SENDER },
    pwa: { manifest: true, service_worker: fs.existsSync(dirSw) },
  };
}
