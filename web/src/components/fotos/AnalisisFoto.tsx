import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { HALLAZGOS, type Foto, type Hallazgo, type ResultadoFoto } from '@/lib/fotos';

export function AnalisisFoto({ foto, alRevisar }: { foto: Foto; alRevisar: (resultado?: ResultadoFoto) => Promise<void> }) {
  const automatico = 'descripcion' in foto.analisis ? foto.analisis : null;
  const resultado = foto.revision?.resultado ?? automatico;
  const procesando = 'estado' in foto.analisis && foto.analisis.estado === 'en_proceso';
  const sinModelo = 'estado' in foto.analisis && foto.analisis.estado === 'sin_modelo';
  const [edicion, setEdicion] = useState<ResultadoFoto | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function guardar(correccion?: ResultadoFoto) {
    setGuardando(true);
    setError('');
    try {
      await alRevisar(correccion);
      setEdicion(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la revisión.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Card className="gap-3 py-4">
      <CardHeader><CardTitle>Análisis de la foto</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">Análisis automático local; requiere verificación humana</p>
        {foto.revision && <p className="font-medium">{foto.revision.estado === 'confirmada' ? 'Confirmado por el equipo' : 'Revisión humana guardada'}</p>}
        {resultado ? (
          <>
            <p>{resultado.descripcion}</p>
            {resultado.hallazgos.length ? (
              <ul className="space-y-1">
                {resultado.hallazgos.map((h) => (
                  <li key={h.tipo}>{HALLAZGOS[h.tipo]}{!foto.revision || foto.revision.estado === 'confirmada' ? ` · Confianza ${Math.round(h.confianza * 100)} %` : ''}</li>
                ))}
              </ul>
            ) : <p>Sin hallazgos visibles registrados.</p>}
            <p>{resultado.recomendacion}</p>
            {resultado.requiere_visita && <p className="font-medium">Se recomienda una visita.</p>}
          </>
        ) : <p role="status">{procesando ? 'Analizando la foto en este equipo…'
          : sinModelo ? <>Falta descargar el modelo de visión: <code className="text-xs">node scripts/modelos-qvac.js --descargar visionpsy_nano</code>. Mientras tanto, la foto queda pendiente de revisión humana.</>
          : 'Pendiente de revisión humana.'}</p>}
        {!edicion && !procesando && (
          <Button type="button" variant="outline" onClick={() => setEdicion(resultado ?? {
            descripcion: '', recomendacion: '', requiere_visita: false, hallazgos: [],
          })}>Confirmar o corregir</Button>
        )}
        {edicion && (
          <fieldset disabled={guardando} className="space-y-3">
            <legend className="font-medium">Revisión humana</legend>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-2">Hallazgos observados</legend>
              {(Object.keys(HALLAZGOS) as Hallazgo[]).map((tipo) => (
                <label key={tipo} className="flex items-center gap-2">
                  <input type="checkbox" checked={edicion.hallazgos.some((h) => h.tipo === tipo)} onChange={(e) => setEdicion({
                    ...edicion, hallazgos: e.target.checked
                      ? [...edicion.hallazgos, { tipo, confianza: automatico?.hallazgos.find((h) => h.tipo === tipo)?.confianza ?? 1 }]
                      : edicion.hallazgos.filter((h) => h.tipo !== tipo),
                  })} />
                  {HALLAZGOS[tipo]}
                </label>
              ))}
            </fieldset>
            {(['descripcion', 'recomendacion'] as const).map((campo) => (
              <label key={campo} className="grid gap-1">
                {campo === 'descripcion' ? 'Descripción' : 'Recomendación'}
                <textarea className="rounded-md border bg-background px-2 py-1" rows={2} maxLength={600} value={edicion[campo]}
                  onChange={(e) => setEdicion({ ...edicion, [campo]: e.target.value })} />
              </label>
            ))}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={edicion.requiere_visita} onChange={(e) => setEdicion({ ...edicion, requiere_visita: e.target.checked })} />
              Se recomienda una visita
            </label>
            <div className="flex flex-wrap gap-2">
              {automatico && edicion === automatico ? (
                <Button type="button" onClick={() => void guardar()}>Confirmar análisis</Button>
              ) : (
                <Button type="button" disabled={!edicion.descripcion.trim() || !edicion.recomendacion.trim()}
                  onClick={() => void guardar(edicion)}>Guardar revisión</Button>
              )}
              <Button type="button" variant="ghost" onClick={() => { setEdicion(null); setError(''); }}>Cancelar</Button>
            </div>
          </fieldset>
        )}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
