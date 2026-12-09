// Sisbén IV agregado por grupo (A a D) a partir de la muestra anonimizada que publica el DNP.
// La consulta agrega en el portal (count y sum del factor de expansión): nunca se descargan filas de personas.
export const sisbenGrupos = {
  id: 'dnp_sisben_grupos',
  dataset: 'hq2v-5umk',
  nombre: 'Sisbén IV por grupo (muestra anonimizada)',
  entidad: 'DNP',
  licencia: 'CC BY-SA 4.0',
  alimenta: 'Proporción de personas en pobreza extrema (A), moderada (B), vulnerables (C) y no pobres (D)',
  nota: 'Muestra anonimizada del DNP con corte SIV_2022; las personas son estimadas con el factor de expansión. No es el listado nominal.',
  async cargar(consultar, divipola) {
    return consultar({
      id: this.dataset,
      parametros: {
        select: 'grupo,count(*) as encuestas,sum(fex) as personas,max(corte) as corte',
        where: `cod_mpio = '${divipola}'`,
        group: 'grupo',
        order: 'grupo',
        limit: 10,
      },
      interpretar(filas) {
        const grupos = filas.filter((f) => /^[A-D]$/.test(f.grupo));
        if (!grupos.length) return null;
        const por_grupo = grupos.map((f) => {
          const encuestas = Number(f.encuestas), personas = Math.round(Number(f.personas));
          if (!Number.isSafeInteger(encuestas) || encuestas < 1 || !Number.isSafeInteger(personas) || personas < 0)
            throw new Error('Conteo del Sisbén inválido.');
          return { grupo: f.grupo, encuestas, personas };
        });
        const total = por_grupo.reduce((n, g) => n + g.personas, 0);
        return {
          corte: grupos[0].corte ?? null,
          personas: total,
          encuestas: por_grupo.reduce((n, g) => n + g.encuestas, 0),
          por_grupo: por_grupo.map((g) => ({ ...g, pct: total ? Math.round((1000 * g.personas) / total) / 10 : 0 })),
        };
      },
    });
  },
};
