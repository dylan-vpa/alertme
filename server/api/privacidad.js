// Reglas de privacidad (Ley 1581 de 2012) y agregados que puede ver el rol público.
// El rol público solo recibe cifras por zona o barrio; nunca inmuebles ni hogares individuales.

export const NIVELES = ['critico', 'alto', 'medio', 'bajo'];
export const ROLES = ['funcionario', 'publico'];

/** Rol de la petición: cabecera X-Rol. Si falta o no es válida, es `publico`. */
export function rolDe(req) {
  const r = String(req.headers['x-rol'] || '').trim().toLowerCase();
  return ROLES.includes(r) ? r : 'publico';
}

/** `acepta_notificaciones` llega como 'True'/'False' (CSV) o booleano (módulo de datos). */
export const aceptaNotificaciones = (h) => h.acepta_notificaciones === true || String(h.acepta_notificaciones).trim().toLowerCase() === 'true';

/** Hogar sin teléfono: lo que puede ver un funcionario en la ficha del inmueble. */
export function hogarSinTelefono(h) {
  const { telefono_enmascarado, ...resto } = h; // eslint-disable-line no-unused-vars
  return resto;
}

export const normalizarTexto = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Agregados por barrio o zona: { clave, inmuebles, personas, por_nivel, ... }. */
export function agregar(datos, por = 'zona') {
  const campo = por === 'barrio' ? 'barrio' : 'id_zona';
  const nombres = new Map(datos.plan.map((z) => [z.id_zona, z]));
  const grupos = new Map();
  for (const x of datos.inmuebles) {
    const clave = x[campo];
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        clave, inmuebles: 0, personas: 0,
        por_nivel: Object.fromEntries(NIVELES.map((n) => [n, 0])),
        personas_por_nivel: Object.fromEntries(NIVELES.map((n) => [n, 0])),
        puntaje_promedio: 0, _suma: 0,
        vulnerables_criticos: { menores_5: 0, adultos_mayores: 0, discapacidad: 0 },
        ...(por === 'barrio' ? { localidad: x.localidad } : {
          nombre_zona: nombres.get(clave)?.nombre_zona ?? null, tipo_amenaza: x.tipo_amenaza, localidad: x.localidad,
        }),
      });
    }
    const g = grupos.get(clave);
    g.inmuebles++;
    g.personas += x.num_personas || 0;
    g.por_nivel[x.nivel] = (g.por_nivel[x.nivel] || 0) + 1;
    g.personas_por_nivel[x.nivel] = (g.personas_por_nivel[x.nivel] || 0) + (x.num_personas || 0);
    g._suma += x.puntaje || 0;
    if (x.nivel === 'critico') {
      g.vulnerables_criticos.menores_5 += x.menores_5 || 0;
      g.vulnerables_criticos.adultos_mayores += x.adultos_mayores || 0;
      g.vulnerables_criticos.discapacidad += x.personas_discapacidad || 0;
    }
  }
  return [...grupos.values()].map(({ _suma, ...g }) => ({ ...g, puntaje_promedio: +(_suma / g.inmuebles).toFixed(1) }))
    .sort((a, b) => b.por_nivel.critico - a.por_nivel.critico || b.puntaje_promedio - a.puntaje_promedio);
}

/** Eventos históricos agregados por zona y tipo (sin coordenadas puntuales). */
export function eventosPorZona(eventos) {
  const m = new Map();
  for (const e of eventos) {
    const k = e.id_zona;
    if (!m.has(k)) m.set(k, { id_zona: k, eventos: 0, personas_afectadas: 0, viviendas_afectadas: 0, viviendas_destruidas: 0, heridos: 0, tipos: {}, anios: new Set(), lluvia_max_24h: 0 });
    const g = m.get(k);
    g.eventos++;
    g.personas_afectadas += Number(e.personas_afectadas) || 0;
    g.viviendas_afectadas += Number(e.viviendas_afectadas) || 0;
    g.viviendas_destruidas += Number(e.viviendas_destruidas) || 0;
    g.heridos += Number(e.personas_heridas) || 0;
    g.tipos[e.tipo_evento] = (g.tipos[e.tipo_evento] || 0) + 1;
    if (e.fecha) g.anios.add(String(e.fecha).slice(0, 4));
    g.lluvia_max_24h = Math.max(g.lluvia_max_24h, Number(e.lluvia_mm_24h) || 0);
  }
  return [...m.values()].map((g) => ({ ...g, anios: [...g.anios].sort() }));
}
