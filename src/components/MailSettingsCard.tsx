import { useEffect, useState, type KeyboardEvent } from 'react';

type AuthorizedFetch = (path: string, init?: RequestInit) => Promise<any>;

interface MailInfo {
  source: 'panel' | 'server' | 'none';
  host: string;
  port: number;
  user: string;
  hasPassword: boolean;
  encryptionReady: boolean;
}

interface Props {
  authorizedFetch: AuthorizedFetch;
  defaultTo?: string;
}

const inputCls = 'w-full rounded-lg border border-[var(--clinic-border)] px-3 py-2 text-sm bg-white';
const btnPrimary =
  'rounded-lg bg-[var(--clinic-primary,#1F5E5B)] text-white px-4 py-2 text-sm font-medium disabled:opacity-60';
const btnGhost =
  'rounded-lg border border-[var(--clinic-border)] bg-white px-4 py-2 text-sm font-medium disabled:opacity-60';

function stopEnter(e: KeyboardEvent) {
  if (e.key === 'Enter') e.preventDefault();
}

export default function MailSettingsCard({ authorizedFetch, defaultTo = '' }: Props) {
  const [info, setInfo] = useState<MailInfo | null>(null);
  const [mode, setMode] = useState<'gmail' | 'custom'>('gmail');
  const [host, setHost] = useState('smtp.gmail.com');
  const [port, setPort] = useState('465');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [testTo, setTestTo] = useState(defaultTo);
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'remove'>('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fail = (err: unknown, fallback: string) =>
    setMsg({ type: 'err', text: err instanceof Error ? err.message : fallback });

  const load = async () => {
    try {
      const d: MailInfo = await authorizedFetch('/api/admin/mail-settings');
      setInfo(d);
      if (d.source === 'panel') {
        setUser(d.user);
        setHost(d.host);
        setPort(String(d.port));
        setMode(d.host === 'smtp.gmail.com' ? 'gmail' : 'custom');
      }
    } catch (err) {
      fail(err, 'No se pudo cargar la configuración de correo.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!testTo && defaultTo) setTestTo(defaultTo);
  }, [defaultTo]);

  const save = async () => {
    setBusy('save');
    setMsg(null);
    try {
      const body = {
        host: mode === 'gmail' ? 'smtp.gmail.com' : host,
        port: mode === 'gmail' ? 465 : Number(port),
        user,
        pass,
      };
      await authorizedFetch('/api/admin/mail-settings', { method: 'PUT', body: JSON.stringify(body) });
      setPass('');
      setMsg({ type: 'ok', text: 'Conexión verificada y correo guardado. Los avisos saldrán desde esta cuenta.' });
      await load();
    } catch (err) {
      fail(err, 'No se pudo guardar el correo.');
    } finally {
      setBusy('');
    }
  };

  const sendTest = async () => {
    setBusy('test');
    setMsg(null);
    try {
      await authorizedFetch('/api/admin/mail-settings/test', {
        method: 'POST',
        body: JSON.stringify({ to: testTo }),
      });
      setMsg({ type: 'ok', text: `Correo de prueba enviado a ${testTo}. Revisa tu bandeja (y el spam).` });
    } catch (err) {
      fail(err, 'No se pudo enviar el correo de prueba.');
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!window.confirm('¿Quitar tu correo? Los avisos volverán a salir desde el correo del sistema.')) return;
    setBusy('remove');
    setMsg(null);
    try {
      await authorizedFetch('/api/admin/mail-settings', { method: 'DELETE' });
      setUser('');
      setPass('');
      setMsg({ type: 'ok', text: 'Correo propio eliminado.' });
      await load();
    } catch (err) {
      fail(err, 'No se pudo eliminar el correo.');
    } finally {
      setBusy('');
    }
  };

  const statusText = !info
    ? 'Cargando…'
    : info.source === 'panel'
      ? `Usando tu correo: ${info.user}`
      : info.source === 'server'
        ? 'Usando el correo del sistema (por defecto)'
        : 'Sin correo configurado: no se enviarán avisos';

  return (
    <div className="bg-white border border-[var(--clinic-border)] rounded-lg p-6 space-y-4">
      <div>
        <h2 className="font-display text-lg font-semibold">Correo de envío</h2>
        <p className="text-xs text-[var(--clinic-muted)] leading-relaxed">
          Cuenta desde la que se envían los avisos de reserva, confirmación y cancelación a tus clientes.
          Se guarda por separado con su propio botón, y la contraseña se almacena cifrada.
        </p>
      </div>

      <p className="text-sm font-medium">{statusText}</p>

      {info && !info.encryptionReady && (
        <p className="text-sm text-red-700">
          El servidor no tiene configurada la clave de cifrado, por lo que no se puede guardar un correo propio.
        </p>
      )}

      <div className="grid gap-3 max-w-lg">
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as 'gmail' | 'custom')}
          className={inputCls}
        >
          <option value="gmail">Gmail</option>
          <option value="custom">Otro proveedor (avanzado)</option>
        </select>

        {mode === 'custom' && (
          <div className="grid grid-cols-3 gap-3">
            <input
              className={`${inputCls} col-span-2`}
              placeholder="Servidor (ej. smtp.midominio.com)"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              onKeyDown={stopEnter}
            />
            <input
              className={inputCls}
              placeholder="Puerto"
              inputMode="numeric"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              onKeyDown={stopEnter}
            />
          </div>
        )}

        <input
          className={inputCls}
          type="email"
          placeholder="Correo de envío (ej. minegocio@gmail.com)"
          value={user}
          onChange={(e) => setUser(e.target.value)}
          onKeyDown={stopEnter}
          autoComplete="off"
        />
        <input
          className={inputCls}
          type="password"
          placeholder={
            info?.hasPassword && info.source === 'panel'
              ? 'Contraseña guardada (déjalo vacío para conservarla)'
              : mode === 'gmail'
                ? 'Contraseña de aplicación (16 letras)'
                : 'Contraseña del correo'
          }
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          onKeyDown={stopEnter}
          autoComplete="new-password"
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btnPrimary}
            onClick={save}
            disabled={busy !== '' || !user || (!pass && !(info?.hasPassword && info.source === 'panel'))}
          >
            {busy === 'save' ? 'Verificando…' : 'Guardar y probar conexión'}
          </button>
          {info?.source === 'panel' && (
            <button type="button" className={btnGhost} onClick={remove} disabled={busy !== ''}>
              Quitar mi correo
            </button>
          )}
        </div>
      </div>

      {info && info.source !== 'none' && (
        <div className="grid gap-2 max-w-lg">
          <label className="text-xs text-[var(--clinic-muted)]">Enviar un correo de prueba a:</label>
          <div className="flex gap-2">
            <input
              className={inputCls}
              type="email"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              onKeyDown={stopEnter}
              placeholder="tucorreo@ejemplo.com"
            />
            <button type="button" className={btnGhost} onClick={sendTest} disabled={busy !== '' || !testTo}>
              {busy === 'test' ? 'Enviando…' : 'Enviar prueba'}
            </button>
          </div>
        </div>
      )}

      {msg && (
        <p className={`text-sm ${msg.type === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>
      )}

      {mode === 'gmail' && (
        <details className="text-xs text-[var(--clinic-muted)] leading-relaxed">
          <summary className="cursor-pointer font-medium">¿Cómo obtener la contraseña de aplicación de Gmail?</summary>
          <ol className="list-decimal pl-5 mt-2 space-y-1">
            <li>Entra a tu cuenta de Google y activa la <strong>verificación en dos pasos</strong> (Seguridad).</li>
            <li>Abre <strong>myaccount.google.com/apppasswords</strong> estando en esa misma cuenta.</li>
            <li>Escribe un nombre (por ejemplo «Reservas») y pulsa Crear.</li>
            <li>Copia las 16 letras que aparecen y pégalas aquí. No es tu contraseña normal de Gmail.</li>
          </ol>
        </details>
      )}
    </div>
  );
}
