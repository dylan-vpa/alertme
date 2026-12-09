const DIVIPOLA = 'gdxc-w37w';

// El portal no tiene now(): el corte se calcula aquí, en hora de Colombia (como publica el IDEAM),
// redondeado a la hora para que la caché de 15 minutos sirva.
export function hace48Horas(ahora = Date.now()) {
  const local = new Date(ahora - 48 * 3600_000 - 5 * 3600_000);
  return `${local.toISOString().slice(0, 13)}:00:00`;
}

function variantes(nombre) {
  const mayusculas = nombre.trim().toUpperCase();
  const sinTildes = mayusculas.normalize('NFD').replace(/\p{M}/gu, '');
  return [...new Set([mayusculas, sinTildes])].map((x) => `'${x.replaceAll("'", "''")}'`).join(',');
}

// Los conjuntos del IDEAM publican nombres, por lo que primero se resuelve la pareja oficial por DIVIPOLA.
async function filtroMunicipal(consultar, divipola) {
  const registro = await consultar({
    id: DIVIPOLA,
    parametros: { select: 'dpto,nom_mpio', where: `cod_mpio = '${divipola}'`, limit: 2 },
    interpretar: ([fila, duplicado]) => !duplicado && typeof fila?.dpto === 'string' &&
      typeof fila?.nom_mpio === 'string' ? { departamento: fila.dpto, municipio: fila.nom_mpio } : null,
  });
  if (registro.origen == null) throw new Error('El portal no respondió la consulta de DIVIPOLA.');
  const lugar = registro.datos;
  return lugar ? `upper(departamento) IN (${variantes(lugar.departamento)}) AND upper(municipio) IN (${variantes(lugar.municipio)})` : null;
}

export const ideamEstaciones = {
  id: 'ideam_estaciones',
  dataset: 'hp9r-jxuu',
  nombre: 'Estaciones del IDEAM',
  entidad: 'IDEAM',
  licencia: 'CC BY-SA 4.0',
  alimenta: 'Número de estaciones registradas y activas en el municipio',
  async cargar(consultar, divipola) {
    const where = await filtroMunicipal(consultar, divipola);
    if (!where) return null;
    return consultar({
      id: this.dataset,
      parametros: { select: 'estado,count(*) as total', where, group: 'estado', limit: 50 },
      interpretar(filas) {
        if (!filas.length) return null;
        const conteos = filas.map(({ estado, total }) => ({ estado, total: Number(total) }));
        if (conteos.some((e) => !Number.isSafeInteger(e.total) || e.total < 1))
          throw new Error('Conteo de estaciones inválido.');
        return {
          estaciones: conteos.reduce((n, e) => n + e.total, 0),
          activas: conteos.filter((e) => e.estado === 'Activa').reduce((n, e) => n + e.total, 0),
        };
      },
    });
  },
};

export const ideamLluvia = {
  id: 'ideam_precipitacion',
  dataset: '57sv-p2fu',
  nombre: 'Precipitación observada por el IDEAM',
  entidad: 'IDEAM',
  licencia: 'CC BY-SA 4.0',
  alimenta: 'Mediciones de lluvia de 10 minutos de las últimas 48 horas',
  nota: 'Lecturas automáticas preliminares. El máximo corresponde a una lectura de 10 minutos.',
  async cargar(consultar, divipola) {
    const where = await filtroMunicipal(consultar, divipola);
    if (!where) return null;
    return consultar({
      id: this.dataset,
      ttlMs: 15 * 60 * 1000,
      parametros: {
        select: 'count(*) as lecturas,count(distinct codigoestacion) as estaciones,max(valorobservado) as maximo_mm,max(fechaobservacion) as ultima_observacion',
        where: `${where} AND codigosensor = '0240' AND unidadmedida = 'mm' AND valorobservado >= 0 AND fechaobservacion >= '${hace48Horas()}'`,
      },
      interpretar([fila]) {
        const lecturas = Number(fila?.lecturas);
        if (lecturas === 0) return null;
        const estaciones = Number(fila?.estaciones);
        const maximo_mm = Number(fila?.maximo_mm);
        if (!Number.isSafeInteger(lecturas) || lecturas < 1 || !Number.isSafeInteger(estaciones) || estaciones < 1 ||
            fila.maximo_mm == null || !Number.isFinite(maximo_mm) || maximo_mm < 0 ||
            !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(fila.ultima_observacion))
          throw new Error('Resumen de precipitación inválido.');
        return { lecturas, estaciones, maximo_mm, ultima_observacion: fila.ultima_observacion };
      },
    });
  },
};
