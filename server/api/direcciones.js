// Dirección colombiana → barrio, sin geocodificador y sin inventar ubicaciones.
//
// 1) normalizarDireccion: entiende «Calle», «Cl», «Cll», «Carrera», «Cra», «Kr», «Diagonal», «Dg»,
//    «Transversal», «Tv», «Avenida», «Av», con o sin «#», «No.» o guion: «cl 60 no 28 12» → Calle 60 # 28-12.
// 2) ubicarDireccion: compara la vía (tipo y número) y el cruce con las direcciones aproximadas del
//    territorio. Nunca responde con una sola vivienda: toma el tramo de la vía más corto que reúna al
//    menos MINIMO_TRAMO viviendas y devuelve solo los barrios de ese tramo (nombre y localidad).
//    Ley 1581: sin ids, sin coordenadas, sin cifras, sin decir si la dirección exacta existe.
//    Si la vía no está en los datos, lo dice y ofrece elegir el barrio o tocar el mapa.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizarTexto } from './privacidad.js';
import { cargarTerritorio, parseCsv } from '../datos/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Viviendas mínimas que debe tener el tramo de vía usado para responder (k-anonimato). */
export const MINIMO_TRAMO = 5;
/** Barrios máximos que se ofrecen para elegir. */
export const MAX_CANDIDATOS = 4;

const TIPOS = [
  ['Avenida Calle', /^(avenida|av|avda)\s*(calle|cl|cll)$/],
  ['Avenida Carrera', /^(avenida|av|avda)\s*(carrera|cra|kr|kra|cr)$/],
  ['Calle', /^(calle|cl|cll|clle|cal|call)$/],
  ['Carrera', /^(carrera|cra|kr|kra|cr|carr|krr|cra)$/],
  ['Diagonal', /^(diagonal|dg|diag)$/],
  ['Transversal', /^(transversal|tv|tr|trans|transv|trv)$/],
  ['Avenida', /^(avenida|av|avda)$/],
];

const quitar = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** «Cl. 60 No 28 - 12 Sur» → { tipo: 'Calle', numero: '60', cruce: '28', placa: '12', texto: 'Calle 60 # 28-12' }. null si no se entiende. */
export function normalizarDireccion(entrada) {
  let s = quitar(entrada).slice(0, 120);
  s = s.replace(/\bno\.?(?=[\s\d#])|\bnum(ero)?\b\.?|\bnro\b\.?|n[°º]\.?/g, ' # ').replace(/[.,;]/g, ' ').replace(/\s+/g, ' ').trim();
  // Tipo de vía: una o dos palabras al inicio (también pegado al número: «cl60», «cra5»).
  const m0 = s.match(/^([a-z]+)(?:\s+([a-z]+))?\s*(.*)$/);
  if (!m0) return null;
  let tipo = null, resto = '';
  const dos = `${m0[1]} ${m0[2] ?? ''}`.trim();
  for (const [nombre, re] of TIPOS) {
    if (m0[2] && re.test(dos)) { tipo = nombre; resto = m0[3]; break; }
  }
  if (!tipo) for (const [nombre, re] of TIPOS) {
    if (re.test(m0[1])) { tipo = nombre; resto = `${m0[2] ?? ''} ${m0[3]}`.trim(); break; }
  }
  if (!tipo) return null;
  // Número de la vía (con letra y «bis» opcionales), cruce y placa.
  const m = resto.match(/^(\d{1,3})\s*([a-h])?\s*(bis)?\s*([a-h])?\s*(sur|norte|este|oeste)?\s*(?:#|-|\s)\s*(\d{1,3})\s*([a-h])?\s*(bis)?\s*(?:-|\s)?\s*(\d{1,3})?\b/);
  const solo = resto.match(/^(\d{1,3})\s*([a-h])?\b/);
  if (!m && !solo) return null;
  const letra = (x) => (x ? x.toUpperCase() : '');
  const numero = m ? `${m[1]}${letra(m[2])}${m[3] ? ' Bis' : ''}${letra(m[4])}` : `${solo[1]}${letra(solo[2])}`;
  const cruce = m ? `${m[6]}${letra(m[7])}` : null;
  const placa = m?.[9] ?? null;
  const texto = `${tipo} ${numero}${cruce ? ` # ${cruce}${placa ? `-${placa}` : ''}` : ''}`;
  return { tipo, numero, cruce, placa, texto };
}

const num = (x) => parseInt(x, 10);

/**
 * Índice de vías: [{ tipo, numero, cruce, barrio }] de las viviendas validadas (datos.inmuebles), con la
 * dirección aproximada leída del archivo del territorio. Queda en el servidor; nunca se envía.
 */
export function indiceVias(datos, direccionPorId) {
  const out = [];
  for (const x of datos.inmuebles) {
    const e = normalizarDireccion(direccionPorId.get(x.id_inmueble));
    if (e) out.push({ tipo: e.tipo, numero: e.numero, cruce: e.cruce ? num(e.cruce) : null, barrio: x.barrio });
  }
  return out;
}

let cacheVias = null;
/** Lee las direcciones aproximadas del archivo de inmuebles del territorio (una vez). */
export async function cargarVias(datos) {
  if (cacheVias) return cacheVias;
  const terr = await cargarTerritorio();
  const f = path.join(path.resolve(ROOT, terr.datos.directorio), terr.datos.archivos.inmuebles);
  const filas = parseCsv(await fs.readFile(f, 'utf8'));
  cacheVias = indiceVias(datos, new Map(filas.map((r) => [r.id_inmueble, r.direccion_aprox])));
  return cacheVias;
}

/**
 * Ubica una dirección en barrios del territorio.
 * Devuelve { estado: 'barrio' | 'elegir' | 'sin_coincidencia' | 'no_entendida', direccion, candidatos: [{ nombre, localidad }], mensaje }.
 */
export function ubicarDireccion(datos, vias, entrada) {
  const texto = String(entrada ?? '').slice(0, 160);
  // Si la persona escribió el nombre del barrio, eso manda.
  const t = normalizarTexto(texto);
  const barrios = new Map();
  for (const x of datos.inmuebles) if (!barrios.has(x.barrio)) barrios.set(x.barrio, x.localidad);
  const nombrado = [...barrios.keys()].sort((a, b) => b.length - a.length).find((b) => t.includes(normalizarTexto(b)));

  const d = normalizarDireccion(texto);
  if (nombrado) {
    return { estado: 'barrio', direccion: d?.texto ?? null, candidatos: [{ nombre: nombrado, localidad: barrios.get(nombrado) }],
      mensaje: `Usamos el barrio que escribió: ${nombrado}.` };
  }
  if (!d) {
    return { estado: 'no_entendida', direccion: null, candidatos: [],
      mensaje: 'No entendimos la dirección. Escríbala así: Calle 60 # 28-12. También puede buscar por barrio o tocar su zona en el mapa.' };
  }

  // Viviendas sobre la misma vía (solo se usa tipo, número y cruce; nunca se devuelven).
  const misma = vias.filter((v) => v.tipo === d.tipo && v.numero === d.numero);
  if (misma.length < MINIMO_TRAMO) {
    return { estado: 'sin_coincidencia', direccion: d.texto, candidatos: [],
      mensaje: `No tenemos la ${d.texto.split(' #')[0]} en los datos del territorio. ¿Cuál es su barrio? También puede tocar su zona en el mapa.` };
  }

  // Tramo más corto alrededor del cruce con al menos MINIMO_TRAMO viviendas.
  let tramo = misma;
  if (d.cruce) {
    const c = num(d.cruce);
    for (const w of [2, 5, 10, 20]) {
      const cerca = misma.filter((x) => x.cruce != null && Math.abs(x.cruce - c) <= w);
      if (cerca.length >= MINIMO_TRAMO) { tramo = cerca; break; }
    }
  }
  const cuenta = new Map();
  for (const x of tramo) cuenta.set(x.barrio, (cuenta.get(x.barrio) || 0) + 1);
  const candidatos = [...cuenta.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
    .slice(0, MAX_CANDIDATOS).map(([nombre]) => ({ nombre, localidad: barrios.get(nombre) }));

  if (candidatos.length === 1) {
    return { estado: 'barrio', direccion: d.texto, candidatos,
      mensaje: `Por la vía y la cuadra, su dirección queda en ${candidatos[0].nombre}. Si no es su barrio, elíjalo.` };
  }
  return { estado: 'elegir', direccion: d.texto, candidatos,
    mensaje: `Por ese tramo de la ${d.texto.split(' #')[0]} pasan varios barrios. ¿Cuál es el suyo?` };
}
