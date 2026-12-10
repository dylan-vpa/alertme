import { useId } from 'react';
import { Clock, CloudRain, Droplets, Thermometer, Wind } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { avisoDesactualizado, etiquetaClima, nombreFuenteClima, numeroClima, type ClimaZona } from '@/lib/clima';

const tonos = {
  normal: 'bg-muted text-foreground',
  vigilancia: 'border-alerta/40 bg-alerta/10 text-foreground',
  alerta: 'border-destructive/40 bg-destructive/10 text-foreground',
};
const cantidad = (v: number | null | undefined, unidad: string) => v == null ? 'Sin dato' : `${numeroClima.format(v)} ${unidad}`;
const hora = (v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)} a las ${v.slice(11)}`;

export function TarjetaClimaZona({ zona }: { zona: ClimaZona }) {
  const id = useId();
  const aviso = avisoDesactualizado(zona);
  const maximo = zona.max_24h_mm_h;
  const umbral = zona.umbral_mm_h;
  const escala = Math.max(maximo ?? 0, umbral ?? 0, 1);
  const serie = zona.horas.slice(0, 24);
  const comparacion = zona.pct_umbral === null ? 'Comparación con el umbral sin dato' : `${zona.pct_umbral} % del umbral de ${cantidad(umbral, 'mm/h')}`;
  const pico = zona.hora_pico ? `Pico el ${hora(zona.hora_pico)}` : 'Sin pico de lluvia registrado';
  const tituloGrafica = aviso ? 'Lluvia en las 24 horas del último pronóstico guardado' : 'Lluvia en las próximas 24 horas';

  return (
    <Card aria-labelledby={id} className="gap-4 rounded-2xl">
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle id={id} className="text-base">{zona.nombre_zona}</CardTitle>
          <Badge variant="outline" className={maximo === null ? tonos.normal : tonos[zona.estado]}>{etiquetaClima(zona)}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">{zona.fuente === 'muestra' ? 'Datos de muestra en la fecha de la demo' : `Pronóstico de ${nombreFuenteClima(zona.fuente)}`}</p>
        {aviso && <p role="status" className="rounded-2xl border border-alerta/40 bg-alerta/10 px-3 py-2 text-sm">{aviso}. Puede estar desactualizado.</p>}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <dl className="grid grid-cols-2 gap-3">
          <div><dt className="flex items-center gap-1.5 text-muted-foreground"><CloudRain className="size-4" aria-hidden="true" />{aviso ? 'Lluvia en la hora del último dato' : 'Lluvia en la última hora'}</dt><dd className="num font-medium">{cantidad(zona.actual?.lluvia_mm_h, 'mm/h')}</dd></div>
          <div><dt className="flex items-center gap-1.5 text-muted-foreground"><Droplets className="size-4" aria-hidden="true" />Probabilidad máxima</dt><dd className="num font-medium">{cantidad(zona.probabilidad_max_pct, '%')}</dd></div>
          {zona.actual?.temperatura_c != null && <div><dt className="flex items-center gap-1.5 text-muted-foreground"><Thermometer className="size-4" aria-hidden="true" />Temperatura</dt><dd>{cantidad(zona.actual.temperatura_c, '°C')}</dd></div>}
          {zona.actual?.viento_km_h != null && <div><dt className="flex items-center gap-1.5 text-muted-foreground"><Wind className="size-4" aria-hidden="true" />Viento</dt><dd>{cantidad(zona.actual.viento_km_h, 'km/h')}</dd></div>}
        </dl>
        <figure className="space-y-2 rounded-2xl border bg-muted/35 p-3">
          <figcaption className="font-medium">{tituloGrafica}</figcaption>
          {maximo === null ? <p className="text-muted-foreground">Serie de lluvia sin datos para esta zona.</p> : (
            <>
              <svg className="w-full" viewBox="0 0 240 76" role="img" aria-labelledby={`${id}-titulo ${id}-desc`}>
                <title id={`${id}-titulo`}>{tituloGrafica}</title>
                <desc id={`${id}-desc`}>{`Precipitación por hora en milímetros. ${pico}. Máximo de ${cantidad(maximo, 'mm/h')}. ${comparacion}.`}</desc>
                <line x1="0" x2="240" y1="72" y2="72" className="stroke-border" />
                {serie.map((h, i) => {
                  if (h.lluvia_mm_h == null) return null;
                  const alto = 68 * h.lluvia_mm_h / escala;
                  return <rect key={h.hora} x={i * 10 + 1} y={72 - alto} width="8" height={alto} rx="1" className="fill-acento"><title>{`${hora(h.hora)} · ${cantidad(h.lluvia_mm_h, 'mm/h')}`}</title></rect>;
                })}
                {umbral != null && umbral > 0 && <line x1="0" x2="240" y1={72 - 68 * umbral / escala} y2={72 - 68 * umbral / escala} className="stroke-alerta" strokeDasharray="3 2" />}
              </svg>
              <div className="num flex justify-between text-xs text-muted-foreground"><span>{serie[0]?.hora.slice(11)}</span><span>{serie.at(-1)?.hora.slice(11)}</span></div>
            </>
          )}
        </figure>
        <div className="space-y-1">
          <p className="flex items-center gap-1.5"><Clock className="size-4" aria-hidden="true" />{pico}{zona.hora_pico && ' (hora de Colombia)'}</p>
          <p className="text-muted-foreground">Máximo en 6 h: {cantidad(zona.max_6h_mm_h, 'mm/h')} · En 24 h: {cantidad(maximo, 'mm/h')}</p>
          <p className="text-muted-foreground">{comparacion}</p>
        </div>
      </CardContent>
    </Card>
  );
}
