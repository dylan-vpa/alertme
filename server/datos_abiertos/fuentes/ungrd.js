const PERIODO = { desde: '2025-01-01', hasta: '2025-12-31' };

export const ungrd = {
  id: 'ungrd_emergencias',
  dataset: '2343-nuqp',
  nombre: 'Emergencias registradas por la UNGRD',
  entidad: 'UNGRD',
  licencia: 'CC BY 4.0',
  alimenta: 'Historial municipal de emergencias de 2025',
  async cargar(consultar, divipola) {
    return consultar({
      id: this.dataset,
      parametros: {
        select: 'evento,count(*) as total',
        where: `codificaci_n_segun_divipola = ${Number(divipola)} AND fecha >= '${PERIODO.desde}T00:00:00' AND fecha < '2026-01-01T00:00:00'`,
        group: 'evento',
        order: 'total DESC, evento',
        limit: 500,
      },
      interpretar(filas) {
        if (!filas.length) return null;
        if (filas.length >= 500) throw new Error('Desglose de emergencias incompleto.');
        const por_evento = filas.map(({ evento, total }) => {
          const cantidad = Number(total);
          if (!Number.isSafeInteger(cantidad) || cantidad < 1) throw new Error('Conteo de emergencias inválido.');
          const tipo = typeof evento === 'string' && /^[\p{L}\s/()_-]{1,80}$/u.test(evento) ? evento.trim() : 'SIN CLASIFICAR';
          return { tipo, cantidad };
        });
        return {
          ...PERIODO, por_evento,
          eventos: por_evento.reduce((n, e) => n + e.cantidad, 0),
          inundaciones: por_evento.filter((e) => /^inundaci[oó]n(?:es)?$/i.test(e.tipo)).reduce((n, e) => n + e.cantidad, 0),
        };
      },
    });
  },
};
