// Casos por muestra y escenarios del plan (solo el equipo de Prevención sube y compara casos).
//   GET    /api/casos                    lista (la muestra base primero) con el resumen de cada uno
//   POST   /api/casos                    { nombre, archivos: [{ nombre, base64 }] }  (un .zip o los CSV y el GeoJSON sueltos)
//   GET    /api/casos/comparar?ids=a,b   resumen lado a lado
//   GET    /api/casos/:id                plan por zona y contorno de las zonas (las propuestas van marcadas)
//   DELETE /api/casos/:id
//   GET    /api/escenarios?monto=&criterio=&zona=&caso=   presupuesto (Prevención) y proyección (Prevención y Campo)
import { ErrorHttp, leerBody } from './http.js';
import { exigir } from './permisos.js';
import { borrarCaso, compararCasos, crearCaso, datosCaso, detalleCaso, leerZip, listarCasos } from '../datos/casos.js';
import { CRITERIOS, compararCriterios, leerMonto, proyectarPlan, simularPresupuesto } from '../datos/escenarios.js';

const LIMITE = 60 * 1024 * 1024; // 40 MB en base64 + margen
const comoHttp = (e) => (e instanceof ErrorHttp ? e : new ErrorHttp(e.status || 500, e.message));

export function rutasCasos(r) {
  r.get('/api/casos', async (ctx) => { exigir(ctx, 'casos'); return { casos: await listarCasos() }; });

  r.post('/api/casos', async (ctx) => {
    exigir(ctx, 'casos');
    const body = await leerBody(ctx.req, LIMITE);
    const lista = Array.isArray(body.archivos) ? body.archivos : [];
    if (!lista.length) throw new ErrorHttp(400, 'Suba un .zip con la muestra o sus archivos CSV (inmuebles.csv es obligatorio).');
    const archivos = {};
    for (const a of lista.slice(0, 20)) {
      if (!a?.nombre || !a?.base64) throw new ErrorHttp(400, 'Cada archivo debe traer { nombre, base64 }.');
      const buf = Buffer.from(String(a.base64).replace(/^data:[^,]*,/, ''), 'base64');
      if (/\.zip$/i.test(a.nombre)) {
        try { Object.assign(archivos, await leerZip(buf)); } catch { throw new ErrorHttp(400, `No se pudo abrir ${a.nombre}.`); }
      } else archivos[a.nombre] = buf.toString('utf8');
    }
    try {
      const caso = await crearCaso({ nombre: body.nombre, archivos });
      ctx.res.statusCode = 201;
      return { caso };
    } catch (e) { throw comoHttp(e); }
  });

  r.get('/api/casos/comparar', async (ctx) => {
    exigir(ctx, 'casos');
    const ids = String(ctx.url.searchParams.get('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!ids.length) throw new ErrorHttp(400, 'Indique ids=caso1,caso2');
    return compararCasos(ids);
  });

  r.get('/api/casos/:id', async (ctx) => {
    exigir(ctx, 'casos');
    const c = await datosCaso(ctx.params.id);
    if (!c) throw new ErrorHttp(404, `No existe el caso ${ctx.params.id}`);
    return detalleCaso(c.meta, c.datos);
  });

  r.delete('/api/casos/:id', async (ctx) => {
    exigir(ctx, 'casos');
    try { return await borrarCaso(ctx.params.id); } catch (e) { throw comoHttp(e); }
  });

  r.get('/api/escenarios', async (ctx) => {
    exigir(ctx, 'escenarios');
    const q = ctx.url.searchParams;
    const caso = q.get('caso') || 'muestra';
    if (caso !== 'muestra') exigir(ctx, 'casos');
    const c = await datosCaso(caso);
    if (!c) throw new ErrorHttp(404, `No existe el caso ${caso}`);
    const zona = q.get('zona') || null;
    if (zona && !c.datos.plan.some((z) => z.id_zona === zona)) throw new ErrorHttp(404, `No existe la zona ${zona}`);
    const criterio = CRITERIOS[q.get('criterio')] ? q.get('criterio') : 'orden';
    const monto = q.get('monto') ? leerMonto(q.get('monto')) : null;
    const costoPlan = c.datos.plan.reduce((a, z) => a + z.costo_total_cop, 0);
    const out = {
      caso: { id: caso, nombre: c.meta.nombre },
      costo_plan_cop: costoPlan,
      zonas: c.datos.plan.map((z) => ({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, costo_total_cop: z.costo_total_cop })),
      proyeccion: proyectarPlan(c.datos, { idZona: zona, monto: ctx.rol === 'funcionario' ? monto : null }),
    };
    if (ctx.rol === 'funcionario' && monto) {
      out.presupuesto = simularPresupuesto(c.datos, monto, { criterio });
      out.comparacion = compararCriterios(c.datos, monto);
      // Curva monto → críticos (para la gráfica del panel): 0 %, 5 %, … 100 % del costo del plan.
      out.curva = Array.from({ length: 21 }, (_, i) => {
        const m = Math.round((costoPlan * i) / 20);
        const s = simularPresupuesto(c.datos, m, { criterio });
        return { monto_cop: m, criticos: s.con_presupuesto.criticos, vulnerables_criticos: s.con_presupuesto.vulnerables_criticos_total };
      });
    }
    return out;
  });
}
