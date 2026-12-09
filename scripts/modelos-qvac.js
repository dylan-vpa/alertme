// Modelos QVAC de la app: tamaño de descarga (del registro del SDK o de un HEAD), licencia y si ya están en disco.
//   node scripts/modelos-qvac.js                      → tabla (no descarga nada)
//   node scripts/modelos-qvac.js --descargar <id>...  → descarga esos modelos (requiere aprobación previa)
// Ids: whisper_es_tiny, whisper_small, supertonic2, chatterbox_ml, rerank_bge_m3, ocr_doctr, ocr_easyocr, qwen3_4b
// Visión opcional: visionpsy_nano (411,9 MB con proyector, Apache 2.0, IA_VISION_MODELO=visionpsy_nano).
import { CATALOGO, enCache, DIR_MODELOS } from '../server/ia/catalogo.js';

const args = process.argv.slice(2);
const MB = (b) => (b / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 });

if (args[0] !== '--descargar') {
  console.log(`Carpeta de modelos: ${DIR_MODELOS()}\n`);
  let nuevos = 0, faltan = 0;
  for (const m of Object.values(CATALOGO)) {
    const disco = enCache(m.archivos);
    if (!m.existente) { nuevos += m.bytes; if (!disco) faltan += m.bytes; }
    console.log(`${m.existente ? ' ' : '+'} ${m.id.padEnd(16)} ${MB(m.bytes).padStart(9)} MB  ${disco ? 'en disco' : 'NO descargado'}  · ${m.nombre} · ${m.licencia} · ${m.fuente}`);
  }
  console.log(`\nModelos nuevos (+): ${MB(nuevos)} MB en total; faltan por descargar ${MB(faltan)} MB.`);
  process.exit(0);
}

const ids = args.slice(1);
if (!ids.length || ids.some((id) => !CATALOGO[id])) { console.error('Indique ids válidos:', Object.keys(CATALOGO).join(', ')); process.exit(1); }
const { downloadAsset, close } = await import('@qvac/sdk');
for (const id of ids) {
  for (const a of CATALOGO[id].archivos) {
    console.log(`▸ ${id}: ${a.name ?? a.src} (${MB(a.expectedSize)} MB)`);
    await downloadAsset({ assetSrc: a.src ?? a, onProgress: (p) => process.stderr.write(`\r  ${p.percentage?.toFixed?.(0) ?? '?'} %`) });
    process.stderr.write('\n');
  }
}
await close();
