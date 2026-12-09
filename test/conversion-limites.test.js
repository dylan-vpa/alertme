import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { aMarkdown } from '../server/kb/convertir.js';
import { extraerTextoOCR } from '../server/ia/ocr.js';

test('Excel rechaza el tamaño acumulado del ZIP y más de 50 hojas antes de cargar el libro', async () => {
  const grande = new JSZip();
  const bloques = Buffer.alloc(31 * 1024 * 1024);
  grande.file('xl/media/a.bin', bloques);
  grande.file('xl/media/b.bin', bloques);
  const comprimido = await grande.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await assert.rejects(aMarkdown('grande.xlsx', comprimido), /pasa de 60 MB descomprimido/);

  const muchas = new JSZip();
  for (let n = 1; n <= 51; n++) muchas.file(`xl/worksheets/sheet${n}.xml`, '<worksheet/>');
  await assert.rejects(aMarkdown('muchas.xlsx', await muchas.generateAsync({ type: 'nodebuffer' })), /más de 50 hojas/);

  const declaradas = new JSZip();
  declaradas.file('xl/workbook.xml', `<workbook><sheets>${'<sheet/>'.repeat(51)}</sheets></workbook>`);
  const xml = await declaradas.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await assert.rejects(aMarkdown('declaradas.xlsx', xml), /más de 50 hojas/);

  const libro = new ExcelJS.Workbook();
  for (let n = 1; n <= 50; n++) libro.addWorksheet(`Hoja ${n}`).getCell('A1').value = `Dato ${n}`;
  const permitido = await aMarkdown('permitido.xlsx', Buffer.from(await libro.xlsx.writeBuffer()));
  assert.equal(permitido.hojas, 50);
});

test('OCR rechaza PNG, JPEG y BMP de más de 40 megapíxeles a partir de sus cabeceras', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d494844520000200000002000', 'hex');
  const jpg = Buffer.from('ffd8ffe00004ffffffc2000b082000200001011100', 'hex');
  const bmp = Buffer.alloc(54);
  bmp.write('BM');
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(8192, 18);
  bmp.writeInt32LE(-8192, 22);
  for (const [ext, imagen] of Object.entries({ png, jpg, bmp })) {
    await assert.rejects(extraerTextoOCR(imagen, { tipo: 'imagen', nombre: `grande.${ext}` }), /40 megapíxeles/, ext);
  }
});
