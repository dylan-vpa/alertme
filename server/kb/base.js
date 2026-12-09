// Base de conocimiento editable (normas, guías, planes, protocolos) para el chat (RAG con QVAC).
//
// Cada documento es un archivo Markdown en la carpeta del territorio (por defecto data/kb/) con una
// cabecera de metadatos entre líneas «---» (clave: valor). Se puede editar a mano o por la API.
//   - Nada se borra en silencio: eliminar mueve el archivo a _papelera/ y todo cambio queda en _registro.jsonl
//     con quién, cuándo, qué acción y qué campos cambiaron.
//   - `incluir: ruta/del/repo` toma el cuerpo de otro archivo del repositorio (p. ej. docs/modelo.md),
//     para no duplicar texto que ya se mantiene en otro lugar. Al editar el texto desde la API se deja de incluir.
//   - Visibilidad: `publica` (todos los roles, también Ciudadanía) o `interna` (solo personal de la entidad).
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const TIPOS = ['norma', 'guia', 'plan', 'protocolo', 'metodologia', 'otro'];
export const VISIBILIDADES = ['publica', 'interna'];
export const VIGENCIAS = ['vigente', 'derogada', 'en_revision'];
const CAMPOS = ['id', 'titulo', 'tipo', 'fuente', 'url', 'fecha', 'vigencia', 'visibilidad', 'activo', 'resumen', 'incluir', 'archivo_original', 'creado', 'actualizado', 'actualizado_por'];
const EDITABLES = ['titulo', 'tipo', 'fuente', 'url', 'fecha', 'vigencia', 'visibilidad', 'activo', 'resumen'];
const MAX_FRAG = 540; // GTE-Large acepta ~700 caracteres en español; el resto es para «título — sección: »

const hash = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
const sinTildes = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
export const slug = (s) => sinTildes(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'documento';

// ------------------------------------------------------------------ formato del archivo
/** Lee «---\nclave: valor\n---\ncuerpo». Los valores son texto; activo es booleano. */
export function parsearDocumento(txt) {
  const t = txt.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  if (m) {
    for (const linea of m[1].split('\n')) {
      const i = linea.indexOf(':');
      if (i < 1) continue;
      const k = linea.slice(0, i).trim();
      let v = linea.slice(i + 1).trim();
      if (/^".*"$/.test(v)) v = v.slice(1, -1).replace(/\\"/g, '"');
      meta[k] = v;
    }
  }
  meta.activo = meta.activo === undefined ? true : String(meta.activo) !== 'false';
  return { meta, cuerpo: (m ? m[2] : t).trim() };
}

export function serializarDocumento(meta, cuerpo) {
  const linea = (k) => {
    const v = meta[k];
    if (v === undefined || v === null || v === '') return null;
    const s = String(v).replace(/\n/g, ' ');
    return `${k}: ${/[:#"]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s}`;
  };
  return `---\n${CAMPOS.map(linea).filter(Boolean).join('\n')}\n---\n\n${(cuerpo ?? '').trim()}\n`;
}

/** Normaliza y valida metadatos. Lanza Error con mensaje en español si algo no es válido. */
export function validarMeta(m) {
  const out = { ...m };
  for (const k of ['titulo', 'fuente', 'url', 'fecha', 'resumen']) if (out[k] != null) out[k] = String(out[k]).trim();
  if (!out.titulo) throw new Error('Falta el título');
  out.tipo = out.tipo ? slug(out.tipo).replace(/-/g, '_') : 'otro';
  if (out.tipo === 'guía') out.tipo = 'guia';
  if (!TIPOS.includes(out.tipo)) throw new Error(`tipo debe ser uno de: ${TIPOS.join(', ')}`);
  out.visibilidad = out.visibilidad ? sinTildes(out.visibilidad).toLowerCase() : 'interna'; // por defecto, lo más restrictivo
  if (!VISIBILIDADES.includes(out.visibilidad)) throw new Error(`visibilidad debe ser: ${VISIBILIDADES.join(' o ')}`);
  out.vigencia = out.vigencia ? sinTildes(out.vigencia).toLowerCase().replace(/\s+/g, '_') : 'vigente';
  if (!VIGENCIAS.includes(out.vigencia)) throw new Error(`vigencia debe ser: ${VIGENCIAS.join(', ')}`);
  if (out.fecha && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(out.fecha)) throw new Error('fecha debe ser AAAA, AAAA-MM o AAAA-MM-DD');
  if (out.url && !/^https?:\/\//.test(out.url)) throw new Error('url debe empezar por http:// o https://');
  out.activo = out.activo === undefined ? true : out.activo === true || out.activo === 'true';
  return out;
}

// ------------------------------------------------------------------ troceo para embeddings
/**
 * Parte el cuerpo en fragmentos de ≤ MAX_FRAG caracteres respetando títulos Markdown y artículos
 * («ARTÍCULO 12»). Cada fragmento lleva su sección para que el chat cite con precisión.
 */
export function trocear(cuerpo) {
  const lineas = cuerpo.replace(/\r\n/g, '\n').split('\n');
  const secciones = [];
  let actual = { titulo: '', texto: [] };
  for (const l0 of lineas) {
    const l = l0.replace(/^>\s?/, ''); // citas Markdown: se quita el «>»
    const h = l.match(/^#{1,4}\s+(.+)$/) || l.match(/^\s*(ART[ÍI]CULO\s+\d+[o°º]?\.?[^.]*\.?)/i);
    if (h) { if (actual.texto.join('').trim() || actual.titulo) secciones.push(actual); actual = { titulo: h[1].replace(/\s+/g, ' ').trim().slice(0, 120), texto: h[0] === l || /^#/.test(l) ? [] : [l] }; }
    else actual.texto.push(l);
  }
  secciones.push(actual);
  const frags = [];
  for (const s of secciones) {
    const texto = s.texto.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
    if (!texto) continue;
    const parrafos = texto.split('\n');
    let buf = '', cab = null, enTabla = false;
    const cerrar = () => { if (buf.trim()) frags.push({ seccion: s.titulo, texto: buf.trim() }); buf = ''; };
    for (let p of parrafos) {
      // Tablas (p. ej. hojas de Excel): una fila por línea y el encabezado se repite en cada fragmento,
      // para que el chat sepa a qué columna corresponde cada valor.
      if (/^\|.*\|$/.test(p)) {
        if (/^\|[\s:|-]+\|$/.test(p)) continue; // separador | --- |
        if (!enTabla) { enTabla = true; cab = p; }
        if ((buf + '\n' + p).length > MAX_FRAG) { cerrar(); if (p !== cab) buf = cab; }
        buf += (buf ? '\n' : '') + p;
        continue;
      }
      enTabla = false;
      while (p.length > MAX_FRAG) { // párrafo muy largo: se corta en frases
        const corte = Math.max(p.lastIndexOf('. ', MAX_FRAG), MAX_FRAG / 2);
        if (buf) cerrar();
        buf = p.slice(0, corte + 1); cerrar();
        p = p.slice(corte + 1).trim();
      }
      if ((buf + ' ' + p).length > MAX_FRAG) cerrar();
      buf += (buf ? ' ' : '') + p;
    }
    cerrar();
  }
  return frags;
}

// ------------------------------------------------------------------ almacén
/**
 * @param dir carpeta de la base (absoluta o relativa al repo)
 * @returns API del almacén. Todas las escrituras quedan en _registro.jsonl.
 */
export function crearBase(dir) {
  const DIR = path.resolve(ROOT, dir);
  const PAPELERA = path.join(DIR, '_papelera');
  const ORIGINALES = path.join(DIR, '_originales');
  const REGISTRO = path.join(DIR, '_registro.jsonl');
  const archivo = (id) => path.join(DIR, `${id}.md`);
  const idValido = (id) => /^[a-z0-9][a-z0-9-]{0,79}$/.test(id);
  const ahora = () => new Date().toISOString();

  async function leer(id) {
    if (!idValido(id)) return null;
    let txt;
    try { txt = await fs.readFile(archivo(id), 'utf8'); } catch { return null; }
    const { meta, cuerpo } = parsearDocumento(txt);
    meta.id = id;
    let texto = cuerpo;
    if (meta.incluir) {
      const f = path.resolve(ROOT, meta.incluir);
      if (f.startsWith(ROOT + path.sep)) { try { texto = (await fs.readFile(f, 'utf8')).trim(); } catch { texto = cuerpo; } }
    }
    return { meta, cuerpo, texto, hash: hash(JSON.stringify([meta.titulo, meta.fuente, meta.visibilidad, meta.vigencia, meta.activo, texto])) };
  }

  async function anotar(entrada) {
    await fs.mkdir(DIR, { recursive: true });
    await fs.appendFile(REGISTRO, JSON.stringify({ fecha: ahora(), ...entrada }) + '\n');
  }

  async function escribir(id, meta, cuerpo) {
    await fs.mkdir(DIR, { recursive: true });
    const tmp = archivo(id) + '.tmp';
    await fs.writeFile(tmp, serializarDocumento({ ...meta, id }, cuerpo));
    await fs.rename(tmp, archivo(id));
  }

  return {
    dir: DIR,
    async listar() {
      let nombres = [];
      try { nombres = (await fs.readdir(DIR)).filter((f) => f.endsWith('.md') && !f.startsWith('_') && f !== 'README.md'); } catch {}
      const docs = (await Promise.all(nombres.map((f) => leer(f.slice(0, -3))))).filter(Boolean);
      return docs.sort((a, b) => a.meta.titulo.localeCompare(b.meta.titulo, 'es'));
    },
    obtener: leer,

    /** Crea un documento. `quien` = { usuario, rol }. Devuelve el documento leído. */
    async crear({ meta, texto, original }, quien) {
      const m = validarMeta(meta);
      if (!texto?.trim() && !m.incluir) throw new Error('El documento no tiene texto');
      let id = m.id && idValido(m.id) ? m.id : slug(m.titulo);
      for (let n = 2; await leer(id); n++) id = `${slug(m.titulo).slice(0, 55)}-${n}`;
      const t = ahora();
      if (original) {
        await fs.mkdir(ORIGINALES, { recursive: true });
        const ext = path.extname(original.nombre).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin';
        await fs.writeFile(path.join(ORIGINALES, `${id}${ext}`), original.buffer);
        m.archivo_original = `_originales/${id}${ext}`;
      }
      await escribir(id, { ...m, creado: t, actualizado: t, actualizado_por: quien.usuario }, texto ?? '');
      await anotar({ accion: 'crear', id, usuario: quien.usuario, rol: quien.rol, titulo: m.titulo, visibilidad: m.visibilidad, ...(original ? { archivo: original.nombre } : {}) });
      return leer(id);
    },

    /** Edita texto y/o metadatos. Solo cambia lo que llega. */
    async actualizar(id, cambios, quien) {
      const d = await leer(id);
      if (!d) return null;
      const meta = { ...d.meta };
      const cambiados = [];
      for (const k of EDITABLES) if (cambios[k] !== undefined && String(cambios[k]) !== String(meta[k] ?? '')) { meta[k] = cambios[k]; cambiados.push(k); }
      let cuerpo = d.cuerpo;
      if (typeof cambios.texto === 'string' && cambios.texto.trim() !== d.texto.trim()) {
        cuerpo = cambios.texto; cambiados.push('texto');
        if (meta.incluir) { delete meta.incluir; cambiados.push('incluir'); } // el texto pasa a vivir en la base
      }
      if (!cambiados.length) return d;
      const v = validarMeta(meta);
      await escribir(id, { ...v, actualizado: ahora(), actualizado_por: quien.usuario }, cuerpo);
      await anotar({ accion: cambios.activo === false || cambios.activo === 'false' ? 'desactivar' : cambios.activo === true && !d.meta.activo ? 'activar' : 'editar', id, usuario: quien.usuario, rol: quien.rol, campos: cambiados });
      return leer(id);
    },

    /** Mueve el documento (y su original) a _papelera/. No se borra nada en silencio. */
    async eliminar(id, quien) {
      const d = await leer(id);
      if (!d) return false;
      await fs.mkdir(PAPELERA, { recursive: true });
      const marca = ahora().replace(/[:.]/g, '-');
      await fs.rename(archivo(id), path.join(PAPELERA, `${id}--${marca}.md`));
      await anotar({ accion: 'eliminar', id, usuario: quien.usuario, rol: quien.rol, titulo: d.meta.titulo, papelera: `_papelera/${id}--${marca}.md` });
      return true;
    },

    async registro({ id, limite = 200 } = {}) {
      let txt = '';
      try { txt = await fs.readFile(REGISTRO, 'utf8'); } catch {}
      const filas = txt.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      return filas.filter((r) => !id || r.id === id).reverse().slice(0, limite);
    },
  };
}

// ------------------------------------------------------------------ fragmentos para el corpus
/** Documentos activos → fragmentos del corpus de QVAC ({ id, texto, fuente, tipo:'kb', publico, url, kb_id, … }). */
export function fragmentosDe(docs) {
  const out = [];
  for (const d of docs) {
    if (!d.meta.activo) continue;
    const m = d.meta;
    const fuente = `${m.titulo}${m.vigencia === 'derogada' ? ' (derogada)' : ''}`;
    trocear(d.texto).forEach((f, n) => {
      out.push({
        id: `kb:${m.id}#${n}`, kb_id: m.id, tipo: 'kb', subtipo: m.tipo, publico: m.visibilidad === 'publica',
        fuente: f.seccion ? `${fuente}, ${f.seccion}` : fuente, url: m.url || null, entidad: m.fuente || null,
        texto: `${m.titulo}${f.seccion ? ` — ${f.seccion}` : ''}: ${f.texto}`,
      });
    });
  }
  return out;
}
