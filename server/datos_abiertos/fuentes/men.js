// Población en edad escolar (5 a 16 años) por municipio, que el MEN publica con las proyecciones del DANE.
export const poblacionEscolar = {
  id: 'men_poblacion_escolar',
  dataset: 'nudc-7mev',
  nombre: 'Población de 5 a 16 años',
  entidad: 'Ministerio de Educación con proyecciones del DANE',
  licencia: 'CC BY-SA 4.0',
  alimenta: 'Niños y adolescentes del municipio, para planear avisos en colegios',
  async cargar(consultar, divipola) {
    return consultar({
      id: this.dataset,
      parametros: {
        select: 'a_o,poblaci_n_5_16,tasa_matriculaci_n_5_16',
        where: `c_digo_municipio = '${divipola}'`,
        order: 'a_o DESC',
        limit: 1,
      },
      interpretar([fila]) {
        if (!fila) return null;
        const anio = Number(fila.a_o), poblacion = Number(fila.poblaci_n_5_16);
        if (!Number.isSafeInteger(anio) || !Number.isSafeInteger(poblacion) || poblacion < 0)
          throw new Error('Población escolar inválida.');
        const tasa = Number(fila.tasa_matriculaci_n_5_16);
        return { anio, poblacion_5_16: poblacion, tasa_matricula_pct: Number.isFinite(tasa) ? tasa : null };
      },
    });
  },
};
