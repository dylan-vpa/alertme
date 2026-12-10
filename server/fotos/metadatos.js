// Metadatos de una foto ANTES de limpiarla: fecha de toma, cámara, programa, GPS y marcas de IA generativa.
// Se leen solo para validar el reporte; la foto que se guarda sigue sin EXIF ni GPS (server/fotos/imagen.js) y el
// GPS exacto nunca se guarda: solo el resultado de la comparación (distancia redondeada al barrio).
// Lector EXIF mínimo (TIFF/IFD) para JPEG (APP1) y WebP (bloque EXIF). PNG: solo marcas de texto.

const TAGS = { 0x010f: 'marca', 0x0110: 'modelo', 0x0131: 'programa', 0x0132: 'fecha_archivo', 0x8769: 'exif', 0x8825: 'gps' };
const TAGS_EXIF = { 0x9003: 'fecha_toma', 0x9010: 'zona_horaria' };

function leerTiff(buf, base) {
  const le = buf.toString('latin1', base, base + 2) === 'II';
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const out = {};
  const valor = (tipo, n, off) => {
    const tam = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 }[tipo] ?? 1;
    const pos = tam * n <= 4 ? off : base + u32(off);
    if (pos < 0 || pos + tam * n > buf.length) return null;
    if (tipo === 2) return buf.toString('latin1', pos, pos + n).replace(/\0+$/, '').trim();
    if (tipo === 3) return n === 1 ? u16(pos) : Array.from({ length: n }, (_, i) => u16(pos + 2 * i));
    if (tipo === 4) return n === 1 ? u32(pos) : Array.from({ length: n }, (_, i) => u32(pos + 4 * i));
    if (tipo === 5) return Array.from({ length: n }, (_, i) => { const d = u32(pos + 8 * i + 4); return d ? u32(pos + 8 * i) / d : 0; });
    if (tipo === 1 || tipo === 7) return [...buf.subarray(pos, pos + n)];
    return null;
  };
  const ifd = (off, tags, destino, profundidad = 0) => {
    if (profundidad > 2 || off < 8 || base + off + 2 > buf.length) return;
    const n = Math.min(u16(base + off), 200);
    for (let i = 0; i < n; i++) {
      const e = base + off + 2 + i * 12;
      if (e + 12 > buf.length) return;
      const tag = u16(e), tipo = u16(e + 2), cuenta = u32(e + 4);
      if (cuenta > 10_000) continue;
      const v = valor(tipo, cuenta, e + 8);
      destino[tags === null ? tag : tags[tag] ?? tag] = v;
    }
  };
  if (u16(base + 2) !== 42) return out;
  const raiz = {};
  ifd(u32(base + 4), TAGS, raiz);
  Object.assign(out, raiz);
  if (typeof raiz.exif === 'number') { const x = {}; ifd(raiz.exif, TAGS_EXIF, x, 1); Object.assign(out, x); }
  if (typeof raiz.gps === 'number') { const g = {}; ifd(raiz.gps, null, g, 1); out.gps = g; } else delete out.gps;
  delete out.exif;
  return out;
}

function bloqueExif(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let p = 2;
    while (p + 4 < buf.length && buf[p] === 0xff) {
      const marca = buf[p + 1], largo = buf.readUInt16BE(p + 2);
      if (marca === 0xe1 && buf.toString('latin1', p + 4, p + 10) === 'Exif\0\0') return p + 10;
      if (marca === 0xda) break;
      p += 2 + largo;
    }
    return null;
  }
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    let p = 12;
    while (p + 8 <= buf.length) {
      const id = buf.toString('latin1', p, p + 4), largo = buf.readUInt32LE(p + 4);
      if (id === 'EXIF') { const i = p + 8; return buf.toString('latin1', i, i + 6) === 'Exif\0\0' ? i + 6 : i; }
      p += 8 + largo + (largo % 2);
    }
  }
  return null;
}

const grados = (v, ref) => {
  if (!Array.isArray(v) || v.length < 3) return null;
  const g = v[0] + v[1] / 60 + v[2] / 3600;
  return /[SW]/i.test(String(ref ?? '')) ? -g : g;
};

/** EXIF «2026:12:10 14:03:22» (hora local de la cámara) → ISO; sin zona horaria se asume la de Colombia. */
function fechaExif(s, zona) {
  const m = String(s ?? '').match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const z = /^[+-]\d{2}:\d{2}$/.test(String(zona ?? '')) ? zona : '-05:00';
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${z}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const RE_IA = /(c2pa|trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|DALL[·-]?E|Midjourney|Stable ?Diffusion|Firefly|Imagen|Gemini|ChatGPT|OpenAI|Ideogram|Leonardo\.Ai|Flux)/i;
const RE_EDITOR = /(Photoshop|Lightroom|GIMP|Snapseed|Canva|PicsArt|Pixelmator|Affinity|Facetune|Meitu|Remini|Fotor)/i;

/** Lee lo que la foto dice de sí misma. Nunca lanza: una foto rara simplemente no trae datos. */
export function leerMetadatos(buf) {
  const out = { tiene_exif: false, fecha_toma: null, camara: null, programa: null, gps: null, marca_ia: null, editor: null };
  try {
    // Marcas de procedencia (C2PA / IPTC «trainedAlgorithmicMedia») o de generadores, en XMP o texto: se buscan en
    // los primeros 256 KB, donde van los metadatos.
    const cabeza = buf.subarray(0, 256 * 1024).toString('latin1');
    out.marca_ia = cabeza.match(RE_IA)?.[0] ?? null;
    const base = bloqueExif(buf);
    if (base == null) return out;
    const t = leerTiff(buf, base);
    out.tiene_exif = Object.keys(t).length > 0;
    out.camara = [t.marca, t.modelo].filter((x) => typeof x === 'string' && x).join(' ') || null;
    out.programa = typeof t.programa === 'string' && t.programa ? t.programa.slice(0, 80) : null;
    out.fecha_toma = fechaExif(t.fecha_toma ?? t.fecha_archivo, t.zona_horaria);
    out.editor = (out.programa ?? '').match(RE_EDITOR)?.[0] ?? null;
    if (!out.marca_ia) out.marca_ia = (out.programa ?? '').match(RE_IA)?.[0] ?? null;
    const lat = grados(t.gps?.[2], t.gps?.[1]), lon = grados(t.gps?.[4], t.gps?.[3]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.gps = { lat, lon };
  } catch { /* metadatos dañados: se tratan como ausentes */ }
  return out;
}
