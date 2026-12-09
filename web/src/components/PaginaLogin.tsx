// /app/login: ingreso del equipo (admin, prevención, campo) y cambio de la clave temporal.
// La ciudadanía no necesita login: entra directo a /app.
import { useEffect, useState } from 'react';
import { ArrowRight, Info, KeyRound, Loader2, LockKeyhole, Users } from 'lucide-react';
import { auth, useSesion, ROL_USUARIO } from '@/lib/sesion';
import { Logo } from './BarraSuperior';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';

function Campo({ id, etiqueta, ...props }: { id: string; etiqueta: string } & React.ComponentProps<'input'>) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{etiqueta}</label>
      <Input id={id} name={id} className="h-10" {...props} />
    </div>
  );
}

const ir = (ruta: string) => window.location.assign(ruta);

export default function PaginaLogin() {
  const { sesion, setSesion } = useSesion();
  const params = new URLSearchParams(window.location.search);
  const vencida = params.get('vencida') === '1';
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Ya tiene sesión y no debe cambiar la clave: a la app.
  useEffect(() => { if (sesion?.autenticado && !sesion.debe_cambiar && params.get('cambiar') !== '1') ir('/app'); }, [sesion]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.title = 'Ingresar · Territorio Previene'; }, []);

  const cambiar = !!sesion?.autenticado && (sesion.debe_cambiar || params.get('cambiar') === '1');

  async function entrar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setEnviando(true); setError(null);
    try {
      const s = await auth.login(String(f.get('usuario') ?? ''), String(f.get('clave') ?? ''));
      setSesion(s);
      if (!s.debe_cambiar) ir('/app');
    } catch (err) {
      setError((err as Error).message);
    } finally { setEnviando(false); }
  }

  async function cambiarClave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const nueva = String(f.get('nueva') ?? '');
    if (nueva !== String(f.get('repetir') ?? '')) { setError('Las contraseñas nuevas no coinciden.'); return; }
    setEnviando(true); setError(null);
    try {
      await auth.cambiarClave(String(f.get('actual') ?? ''), nueva);
      ir('/app');
    } catch (err) {
      setError((err as Error).message);
    } finally { setEnviando(false); }
  }

  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-muted/40 px-4 py-10">
      <a href="/" className="mb-6 flex items-center gap-2 text-[1.0625rem] font-semibold tracking-tight"><Logo /> Territorio Previene</a>
      <Card className="w-full max-w-sm gap-5 rounded-xl shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            {cambiar ? <><KeyRound className="size-4.5 text-acento" aria-hidden /> Cambie su contraseña</> : <><LockKeyhole className="size-4.5 text-acento" aria-hidden /> Ingreso del equipo</>}
          </CardTitle>
          <CardDescription>
            {cambiar
              ? `${sesion?.usuario?.nombre ?? ''}${sesion?.usuario ? ` · ${ROL_USUARIO[sesion.usuario.rol].nombre}` : ''}. ${sesion?.debe_cambiar ? 'Su clave es temporal: elija una propia para continuar.' : ''}`
              : 'Prevención, campo y administración. Todo se valida en este equipo, sin internet.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {vencida && !cambiar && (
            <Alert><Info aria-hidden /><AlertDescription>Su sesión venció o fue cerrada. Ingrese de nuevo.</AlertDescription></Alert>
          )}
          {error && (
            <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>
          )}
          {sesion === null ? (
            <div className="flex justify-center py-6 text-muted-foreground"><Loader2 className="size-5 animate-spin" aria-label="Cargando" /></div>
          ) : cambiar ? (
            <form className="grid gap-4" onSubmit={cambiarClave}>
              <Campo id="actual" etiqueta={sesion.debe_cambiar ? 'Clave temporal' : 'Contraseña actual'} type="password" autoComplete="current-password" required autoFocus />
              <Campo id="nueva" etiqueta="Contraseña nueva (mínimo 10 caracteres)" type="password" autoComplete="new-password" minLength={10} required />
              <Campo id="repetir" etiqueta="Repita la contraseña nueva" type="password" autoComplete="new-password" minLength={10} required />
              <Button type="submit" className="h-10" disabled={enviando}>
                {enviando && <Loader2 className="animate-spin" aria-hidden />} Guardar y entrar
              </Button>
              <Button type="button" variant="ghost" className="text-muted-foreground" onClick={() => auth.logout().finally(() => ir(`/app/login`))}>Salir</Button>
            </form>
          ) : (
            <form className="grid gap-4" onSubmit={entrar}>
              <Campo id="usuario" etiqueta="Usuario" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
              <Campo id="clave" etiqueta="Contraseña" type="password" autoComplete="current-password" required />
              <Button type="submit" className="h-10" disabled={enviando}>
                {enviando && <Loader2 className="animate-spin" aria-hidden />} Ingresar
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
      {!cambiar && (
        <a href="/app" className="mt-5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          <Users className="size-4" aria-hidden /> Soy ciudadano: ver el riesgo de mi barrio sin ingresar <ArrowRight className="size-3.5" aria-hidden />
        </a>
      )}
      {sesion?.demo && !cambiar && (
        <p className="mt-2 max-w-sm text-center text-xs text-muted-foreground">Modo demo activo: en la app se puede cambiar de rol sin ingresar.</p>
      )}
    </div>
  );
}
