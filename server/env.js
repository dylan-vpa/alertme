// Carga .env ANTES que cualquier otro módulo del servidor: varios leen variables al importarse
// (CORS, límite del chat, rerank, OCR, voz, Fabric). Por eso server/index.js lo importa primero.
// Las variables ya definidas en el entorno (por ejemplo DEMO=1 en la línea de comandos) tienen prioridad.
try { process.loadEnvFile(); } catch { /* .env opcional */ }
