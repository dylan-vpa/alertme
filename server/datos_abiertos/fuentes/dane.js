// Viviendas estimadas 2018-2035 con base en el CNPV 2018 del DANE, publicadas por la Gobernación del Atlántico.
// Solo cubre los municipios del Atlántico: en otro departamento queda «sin datos para el municipio».
const ANIO = /^_(\d{4})$/;

export const viviendasDane = {
  id: 'dane_viviendas',
  dataset: '3rqn-95jx',
  nombre: 'Viviendas estimadas (DANE, CNPV 2018)',
  entidad: 'Gobernación del Atlántico con base en el DANE',
  licencia: 'CC BY-SA 4.0',
  alimenta: 'Número de viviendas del municipio este año, para dimensionar la exposición',
  nota: 'Proyección 2018-2035 publicada por la Gobernación del Atlántico; solo municipios del Atlántico.',
  async cargar(consultar, divipola, { anio = new Date().getFullYear() } = {}) {
    return consultar({
      id: this.dataset,
      parametros: { where: `c_digo_municipio = '${divipola}'`, limit: 5 },
      interpretar(filas) {
        const total = filas.find((f) => /^total$/i.test(String(f.rea ?? '').trim()));
        if (!total) return null;
        const serie = Object.entries(total).flatMap(([k, v]) => {
          const m = k.match(ANIO);
          return m && Number.isSafeInteger(Number(v)) ? [[Number(m[1]), Number(v)]] : [];
        }).sort((a, b) => a[0] - b[0]);
        if (!serie.length) throw new Error('Serie de viviendas inválida.');
        const elegido = serie.find(([a]) => a === anio) ?? serie.at(-1);
        const cabecera = filas.find((f) => /^cabecera$/i.test(String(f.rea ?? '').trim()))?.[`_${elegido[0]}`];
        return {
          anio: elegido[0], viviendas: elegido[1],
          viviendas_cabecera: Number.isSafeInteger(Number(cabecera)) ? Number(cabecera) : null,
          anio_final: serie.at(-1)[0], viviendas_anio_final: serie.at(-1)[1],
        };
      },
    });
  },
};
