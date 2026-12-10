// Pronóstico de respaldo con OpenWeather (API «5 day / 3 hour forecast»). Solo se usa si la integración está
// activa (Configuración → Integraciones), hay llave en OPENWEATHER_API_KEY y Open-Meteo no respondió.
// La petición lleva las coordenadas del centro de cada zona de amenaza y la llave: ningún dato personal.
// OpenWeather entrega lluvia acumulada cada 3 horas: aquí se reparte por hora (mm/h = mm en 3 h / 3),
// así que los picos cortos quedan suavizados. Sin probar con una llave real.
const URL_OW = 'https://api.openweathermap.org/data/2.5/forecast';
const HORA = 60 * 60 * 1000;
const horaIso = (ms) => new Date(ms).toISOString().slice(0, 16);

export const llaveOpenWeather = (env = process.env) => String(env.OPENWEATHER_API_KEY ?? '').trim();

/** Serie de 48 horas (misma forma que Open-Meteo) para cada zona. Lanza si alguna respuesta no sirve. */
export async function consultarOpenWeather(zonas, { fetchImpl = globalThis.fetch, ahora = Date.now(), env = process.env } = {}) {
  const llave = llaveOpenWeather(env);
  if (!llave) throw new Error('Falta OPENWEATHER_API_KEY');
  const inicio = Math.floor(ahora / HORA) * HORA;
  const series = [];
  for (const z of zonas) {
    if (!z.centroide) throw new Error('Falta el centroide de una zona');
    const url = new URL(URL_OW);
    url.search = new URLSearchParams({ lat: String(z.centroide[1]), lon: String(z.centroide[0]), units: 'metric', appid: llave });
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
    if (!res.ok) throw new Error(`OpenWeather respondió HTTP ${res.status}`);
    const lista = (await res.json())?.list;
    if (!Array.isArray(lista) || lista.length < 16) throw new Error('Pronóstico de OpenWeather incompleto');
    // Cada bloque cubre las 3 horas que terminan en `dt`.
    const bloques = lista.map((b) => ({ fin: b.dt * 1000, mm: Number(b.rain?.['3h'] ?? 0), pop: Number(b.pop), temp: Number(b.main?.temp), viento: Number(b.wind?.speed) }));
    series.push(Array.from({ length: 48 }, (_, i) => {
      const t = inicio + i * HORA;
      const b = bloques.find((x) => t < x.fin && t >= x.fin - 3 * HORA) ?? (i === 0 ? bloques[0] : null);
      const lluvia = b && Number.isFinite(b.mm) && b.mm >= 0 ? +(b.mm / 3).toFixed(2) : null;
      return {
        hora: horaIso(t - 5 * HORA),
        lluvia_mm_h: lluvia ?? 0,
        probabilidad_pct: b && Number.isFinite(b.pop) ? Math.round(100 * Math.min(1, Math.max(0, b.pop))) : null,
        temperatura_c: b && Number.isFinite(b.temp) ? b.temp : null,
        viento_km_h: b && Number.isFinite(b.viento) ? +(b.viento * 3.6).toFixed(1) : null,
        codigo_tiempo: null,
      };
    }));
  }
  return series;
}
