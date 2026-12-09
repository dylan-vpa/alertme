// Vista «Usuarios» (solo admin): crear, cambiar rol, desactivar, resetear clave y ver la auditoría.
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, History, KeyRound, Loader2, Plus, RefreshCw, UserCheck, UserX, Users } from 'lucide-react';
import { auth, ROL_USUARIO, type EntradaAuditoria, type RolUsuario, type Usuario } from '@/lib/sesion';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Alert, AlertDescription } from './ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';

const ROLES = Object.keys(ROL_USUARIO) as RolUsuario[];
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const ACCIONES: Record<string, string> = {
  login: 'Ingresó', login_fallido: 'Intento fallido', login_bloqueado: 'Bloqueado por intentos', logout: 'Salió',
  clave_cambiada: 'Cambió su contraseña', usuario_creado: 'Creó el usuario', usuario_editado: 'Editó el usuario',
  usuario_desactivado: 'Desactivó el usuario', usuario_activado: 'Activó el usuario', clave_reseteada: 'Reseteó la contraseña',
  admin_inicial: 'Admin inicial creado', admin_recuperado: 'Admin recuperado por consola',
};

function SelectorRolUsuario({ valor, alCambiar, deshabilitado, id }: { valor: RolUsuario; alCambiar: (r: RolUsuario) => void; deshabilitado?: boolean; id?: string }) {
  return (
    <Select value={valor} onValueChange={(v) => alCambiar(v as RolUsuario)} disabled={deshabilitado}>
      <SelectTrigger id={id} className="h-8 w-40" aria-label="Rol"><SelectValue /></SelectTrigger>
      <SelectContent>
        {ROLES.map((r) => <SelectItem key={r} value={r}>{ROL_USUARIO[r].nombre}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** Clave temporal: se muestra una sola vez, con botón de copiar. */
function DialogoClave({ datos, alCerrar }: { datos: { usuario: string; clave: string } | null; alCerrar: () => void }) {
  const [copiada, setCopiada] = useState(false);
  useEffect(() => setCopiada(false), [datos]);
  return (
    <Dialog open={!!datos} onOpenChange={(o) => !o && alCerrar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Clave temporal de {datos?.usuario}</DialogTitle>
          <DialogDescription>Entréguela en persona. Solo se muestra esta vez; al entrar, el usuario debe elegir una propia.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-3">
          <code className="min-w-0 flex-1 font-mono text-base tracking-wide select-all">{datos?.clave}</code>
          <Button size="sm" variant="outline" onClick={() => datos && navigator.clipboard?.writeText(datos.clave).then(() => setCopiada(true))}>
            {copiada ? <Check aria-hidden /> : <Copy aria-hidden />} {copiada ? 'Copiada' : 'Copiar'}
          </Button>
        </div>
        <DialogFooter><Button onClick={alCerrar}>Listo</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VistaUsuarios({ yo }: { yo: Usuario }) {
  const [usuarios, setUsuarios] = useState<Usuario[] | null>(null);
  const [auditoria, setAuditoria] = useState<EntradaAuditoria[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<number | 'nuevo' | null>(null);
  const [clave, setClave] = useState<{ usuario: string; clave: string } | null>(null);
  const [rolNuevo, setRolNuevo] = useState<RolUsuario>('campo');

  const cargar = useCallback(() => {
    auth.usuarios().then(setUsuarios, (e) => setError(e.message));
    auth.auditoria().then(setAuditoria, () => {});
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function accion(id: number | 'nuevo', fn: () => Promise<unknown>) {
    setOcupado(id); setError(null);
    try { await fn(); cargar(); } catch (e) { setError((e as Error).message); } finally { setOcupado(null); }
  }

  async function crear(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    await accion('nuevo', async () => {
      const r = await auth.crear({ usuario: String(f.get('usuario') ?? ''), nombre: String(f.get('nombre') ?? ''), rol: rolNuevo });
      setClave({ usuario: r.usuario.usuario, clave: r.clave_temporal });
      form.reset();
    });
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-5xl gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight"><Users className="size-5 text-acento" aria-hidden /> Usuarios y roles</h2>
            <p className="text-sm text-muted-foreground">Cuentas locales del equipo. La ciudadanía no necesita cuenta. Cada cambio queda en la auditoría.</p>
          </div>
          <Button variant="outline" size="sm" onClick={cargar}><RefreshCw aria-hidden /> Actualizar</Button>
        </div>

        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

        <Card className="gap-3 rounded-xl shadow-xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><Plus className="size-4" aria-hidden /> Nuevo usuario</CardTitle>
            <CardDescription>Se genera una clave temporal que usted entrega; el usuario la cambia al entrar.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={crear} className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1.5">
                <label htmlFor="nuevo-usuario" className="text-sm font-medium">Usuario</label>
                <Input id="nuevo-usuario" name="usuario" required pattern="[A-Za-z0-9._\-]{3,40}" placeholder="ana.perez" autoCapitalize="none" spellCheck={false} className="h-8 w-44"
                  title="De 3 a 40 caracteres: letras, números, punto, guion o guion bajo" />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="nuevo-nombre" className="text-sm font-medium">Nombre</label>
                <Input id="nuevo-nombre" name="nombre" required maxLength={120} placeholder="Ana Pérez" className="h-8 w-56" />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="nuevo-rol" className="text-sm font-medium">Rol</label>
                <SelectorRolUsuario id="nuevo-rol" valor={rolNuevo} alCambiar={setRolNuevo} />
              </div>
              <Button type="submit" size="sm" className="h-8" disabled={ocupado === 'nuevo'}>
                {ocupado === 'nuevo' ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />} Crear
              </Button>
            </form>
          </CardContent>
        </Card>

        <Tabs defaultValue="usuarios">
          <TabsList>
            <TabsTrigger value="usuarios"><Users aria-hidden /> Usuarios {usuarios && <span className="tabular-nums text-muted-foreground">({usuarios.length})</span>}</TabsTrigger>
            <TabsTrigger value="auditoria"><History aria-hidden /> Auditoría</TabsTrigger>
          </TabsList>

          <TabsContent value="usuarios">
            <Card className="rounded-xl py-0 shadow-xs">
              {usuarios === null ? (
                <div className="flex justify-center py-10 text-muted-foreground"><Loader2 className="size-5 animate-spin" aria-label="Cargando" /></div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Usuario</TableHead>
                      <TableHead>Rol</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Último ingreso</TableHead>
                      <TableHead className="pr-4 text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {usuarios.map((u) => {
                      const soyYo = u.id === yo.id;
                      return (
                        <TableRow key={u.id} className={cn(!u.activo && 'text-muted-foreground')}>
                          <TableCell className="pl-4">
                            <div className="font-medium text-foreground">{u.nombre}{soyYo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(usted)</span>}</div>
                            <div className="font-mono text-xs text-muted-foreground">{u.usuario}</div>
                          </TableCell>
                          <TableCell>
                            <SelectorRolUsuario valor={u.rol} deshabilitado={soyYo || ocupado === u.id}
                              alCambiar={(rol) => accion(u.id, () => auth.editar(u.id, { rol }))} />
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              <Badge variant={u.activo ? 'secondary' : 'outline'}>{u.activo ? 'Activo' : 'Desactivado'}</Badge>
                              {u.debe_cambiar && <Badge variant="outline">Clave temporal</Badge>}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm tabular-nums">{fecha(u.ultimo_ingreso)}</TableCell>
                          <TableCell className="pr-4">
                            <div className="flex justify-end gap-1.5">
                              <Button size="sm" variant="outline" disabled={ocupado === u.id}
                                onClick={() => accion(u.id, async () => { const r = await auth.resetear(u.id); setClave({ usuario: u.usuario, clave: r.clave_temporal }); })}>
                                <KeyRound aria-hidden /> Resetear
                              </Button>
                              <Button size="sm" variant="outline" disabled={soyYo || ocupado === u.id}
                                onClick={() => accion(u.id, () => auth.editar(u.id, { activo: !u.activo }))}>
                                {u.activo ? <><UserX aria-hidden /> Desactivar</> : <><UserCheck aria-hidden /> Activar</>}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="auditoria">
            <Card className="rounded-xl py-0 shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Cuándo</TableHead>
                    <TableHead>Quién</TableHead>
                    <TableHead>Qué</TableHead>
                    <TableHead className="pr-4">A quién</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(auditoria ?? []).map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="pl-4 text-sm tabular-nums whitespace-nowrap">{fecha(a.fecha)}</TableCell>
                      <TableCell className="font-mono text-xs">{a.actor ?? 'consola'}</TableCell>
                      <TableCell className={cn('text-sm', a.accion.includes('fallido') || a.accion.includes('bloqueado') ? 'text-destructive' : '')}>
                        {ACCIONES[a.accion] ?? a.accion}
                        {a.detalle?.rol != null && <span className="text-muted-foreground"> · rol {ROL_USUARIO[a.detalle.rol as RolUsuario]?.nombre ?? String(a.detalle.rol)}</span>}
                      </TableCell>
                      <TableCell className="pr-4 font-mono text-xs">{a.objetivo ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                  {auditoria?.length === 0 && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Sin registros.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
      <DialogoClave datos={clave} alCerrar={() => setClave(null)} />
    </div>
  );
}
