import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldCheck, Users, X } from 'lucide-react';
import { changePassword, fetchSessionInfo } from './auth.js';
import { createUser, editUser, getUser, listUsers, userAction, userAudit } from './users-api.js';

const fieldClass = 'mt-1 w-full min-h-11 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800';
const primary = 'min-h-10 rounded-xl bg-[#4E0D0D] px-4 py-2 text-sm font-semibold text-[#E5C787] disabled:opacity-50';
const secondary = 'min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-[#4E0D0D] disabled:opacity-50';
const blank = () => ({ first_name: '', last_name: '', username: '', email: '', password: '', password_confirmation: '', is_active: true });
const actionNames = {
  create: 'Creación', edit: 'Edición', activate: 'Activación', deactivate: 'Desactivación',
  archive: 'Baja', reset_password: 'Restablecimiento', change_password: 'Cambio de contraseña',
};
const dateLabel = value => value ? new Date(value).toLocaleString('es-CO', { timeZone: 'America/Bogota' }) : 'Sin registro';

function Field({ label, ...props }) {
  return <label className="block text-xs font-bold text-[#3D0808]">{label}<input className={fieldClass} {...props} /></label>;
}

function Notice({ error, message }) {
  return error
    ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p>
    : message ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p> : null;
}

export function RequiredPasswordChange({ onLogout, onSuccess }) {
  const [form, setForm] = useState({ current_password: '', password: '', password_confirmation: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const update = key => event => setForm({ ...form, [key]: event.target.value });
  const submit = async event => {
    event.preventDefault();
    setError('');
    if (!changed && form.password !== form.password_confirmation) { setError('Las contraseñas no coinciden.'); return; }
    setSaving(true);
    try {
      if (!changed) {
        await changePassword(form);
        setChanged(true);
        setForm({ current_password: '', password: '', password_confirmation: '' });
      }
      await onSuccess();
    } catch (failure) { setError(failure.message || 'No se pudo completar el cambio.'); }
    finally { setSaving(false); }
  };
  return <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#3D0808] via-[#4E0D0D] to-[#2B0606] p-4" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
    <div className="w-full max-w-md space-y-4 rounded-3xl border border-[#C9A461]/50 bg-[#FDF9F2] p-6 shadow-2xl sm:p-8">
      <h1 className="text-3xl font-semibold text-[#4E0D0D]" style={{ fontFamily: "'Playfair Display', serif" }}>ATA Cocina Oculta</h1>
      <h2 className="font-bold text-[#3D0808]">Cambio obligatorio de contraseña</h2>
      <p className="text-sm text-stone-600">Actualiza tu contraseña temporal para acceder al panel.</p>
      <Notice error={error} />
      <form onSubmit={submit} className="space-y-3">
        {!changed && <>
          <Field label="Contraseña actual" type="password" autoComplete="current-password" required value={form.current_password} onChange={update('current_password')} />
          <Field label="Nueva contraseña" type="password" autoComplete="new-password" required value={form.password} onChange={update('password')} />
          <Field label="Confirmar nueva contraseña" type="password" autoComplete="new-password" required value={form.password_confirmation} onChange={update('password_confirmation')} />
        </>}
        <button className={primary + ' w-full'} disabled={saving}>{saving ? 'Guardando…' : changed ? 'Continuar al panel' : 'Cambiar contraseña'}</button>
      </form>
      <button type="button" className={secondary + ' w-full'} onClick={onLogout} disabled={saving}>Cerrar sesión</button>
    </div>
  </div>;
}

export function UsersAdmin({ onSessionExpired }) {
  const [users, setUsers] = useState([]);
  const [counts, setCounts] = useState({ active: 0, inactive: 0 });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState(blank);
  const [temporary, setTemporary] = useState('');
  const [auditRows, setAuditRows] = useState(null);
  const [auditCursor, setAuditCursor] = useState(null);
  const [refresh, setRefresh] = useState(0);

  const handleError = async failure => {
    setError(failure.message || 'No se pudo completar la operación.');
    if (failure.status === 401 || failure.status === 403) {
      try {
        const session = await fetchSessionInfo();
        if (!session.authenticated || !session.is_superuser || session.must_change_password) onSessionExpired();
      } catch { /* El error de conexión permanece visible. */ }
    }
  };
  useEffect(() => {
    let active = true;
    setLoading(true);
    listUsers().then(data => {
      if (active) { setUsers(data.users); setCounts(data.counts); }
    }).catch(failure => { if (active) handleError(failure); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  const open = (kind, user = null) => {
    setError(''); setMessage('');
    setForm(user ? { ...blank(), first_name: user.first_name, last_name: user.last_name, username: user.username, email: user.email, is_active: user.is_active } : blank());
    setDialog({ kind, user });
  };
  const close = () => { setDialog(null); setForm(blank()); setTemporary(''); setError(''); };
  const update = key => event => setForm({ ...form, [key]: event.target.value });
  const save = async event => {
    event.preventDefault();
    setError(''); setMessage('');
    if ((dialog.kind === 'create' || dialog.kind === 'reset') && form.password !== form.password_confirmation) {
      setError('Las contraseñas no coinciden.'); return;
    }
    setSaving(true);
    try {
      const fields = { first_name: form.first_name, last_name: form.last_name, username: form.username, email: form.email };
      if (dialog.kind === 'create') {
        await createUser({ ...fields, password: form.password, password_confirmation: form.password_confirmation, is_active: form.is_active });
      } else if (dialog.kind === 'edit') {
        await editUser(dialog.user.id, fields);
      } else if (dialog.kind === 'reset') {
        await userAction(dialog.user.id, 'reset-password', { password: form.password, password_confirmation: form.password_confirmation });
      }
      setRefresh(value => value + 1);
      if (dialog.kind === 'create' || dialog.kind === 'reset') {
        setTemporary(form.password);
        setForm(blank());
        setDialog({ kind: 'temporary' });
      } else { close(); setMessage('Administrador actualizado.'); }
    } catch (failure) { await handleError(failure); }
    finally { setSaving(false); }
  };
  const act = async (user, action, label) => {
    if (!window.confirm('¿Confirmas ' + label + ' para ' + user.username + '?')) return;
    setError(''); setMessage(''); setSaving(true);
    try {
      await userAction(user.id, action);
      setMessage('Operación completada.'); setRefresh(value => value + 1);
    } catch (failure) { await handleError(failure); }
    finally { setSaving(false); }
  };
  const details = async user => {
    setError(''); setSaving(true);
    try { open('details', await getUser(user.id)); }
    catch (failure) { await handleError(failure); }
    finally { setSaving(false); }
  };
  const showAudit = async (before = null) => {
    setError(''); setSaving(true);
    if (!before) { setAuditRows([]); setAuditCursor(null); }
    try {
      const page = await userAudit(before);
      setAuditRows(previous => before ? [...(previous || []), ...page.results] : page.results);
      setAuditCursor(page.next_before);
    }
    catch (failure) { await handleError(failure); }
    finally { setSaving(false); }
  };
  const filtered = users.filter(user => {
    const matches = [user.full_name, user.first_name, user.last_name, user.username, user.email].join(' ').toLocaleLowerCase('es').includes(search.trim().toLocaleLowerCase('es'));
    return matches && (!status || user.is_active === (status === 'active'));
  });
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="flex items-center gap-2 text-lg font-bold text-[#3D0808]"><Users className="h-5 w-5" /> Usuarios y accesos</h3><p className="text-sm text-stone-600">Administradores del restaurante y su historial de acceso.</p></div>
      <button className={primary} onClick={() => open('create')}>Crear administrador</button>
    </div>
    <Notice error={error} message={message} />
    <div className="grid grid-cols-2 gap-3">{[['Activos', counts.active], ['Inactivos', counts.inactive]].map(([label, count]) =>
      <div key={label} className="rounded-2xl border border-[#C9A461]/40 bg-[#FDF9F2] p-4"><p className="text-xs text-stone-600">{label}</p><p className="text-2xl font-bold text-[#3D0808]">{count}</p></div>)}</div>
    <div className="flex flex-wrap gap-3">
      <input aria-label="Buscar usuarios" className={fieldClass + ' sm:flex-1 sm:w-auto'} placeholder="Buscar nombre, usuario o correo" value={search} onChange={event => setSearch(event.target.value)} />
      <select aria-label="Filtrar estado" className={fieldClass + ' sm:w-44'} value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">Todos los estados</option><option value="active">Activo</option><option value="inactive">Inactivo</option>
      </select>
      <button className={secondary} onClick={() => setRefresh(value => value + 1)} disabled={loading}><RefreshCw className="mr-1 inline h-4 w-4" /> Actualizar</button>
    </div>
    {loading && <p role="status" className="text-sm text-stone-600">Cargando usuarios…</p>}
    {!loading && !filtered.length && <p className="rounded-xl bg-white p-4 text-sm text-stone-600">No hay usuarios para estos filtros.</p>}
    {!loading && <div className="grid gap-3 xl:grid-cols-2">{filtered.map(user => <article key={user.id} className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h4 className="break-words font-bold text-[#3D0808]">{user.full_name || user.username}</h4><p className="break-all text-xs text-stone-600">{user.username} · {user.email}</p></div>
        <span className={'rounded-full px-2 py-1 text-xs font-semibold ' + (user.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-600')}>{user.is_active ? 'Activo' : 'Inactivo'}</span>
      </div>
      <p className="mt-2 text-xs text-stone-600">{user.role}{user.is_archived ? ' · Baja lógica' : ''}{user.must_change_password ? ' · Cambio de contraseña pendiente' : ''}</p>
      <p className="mt-1 text-xs text-stone-500">Creado {dateLabel(user.date_joined)} · Último acceso {dateLabel(user.last_login)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={secondary} onClick={() => details(user)} disabled={saving}>Detalles</button>
        {!user.is_superuser && !user.is_archived && <>
          <button className={secondary} onClick={() => open('edit', user)} disabled={saving}>Editar</button>
          <button className={secondary} onClick={() => act(user, user.is_active ? 'deactivate' : 'activate', user.is_active ? 'desactivar la cuenta' : 'activar la cuenta')} disabled={saving}>{user.is_active ? 'Desactivar' : 'Activar'}</button>
          <button className={secondary} onClick={() => open('reset', user)} disabled={saving}>Restablecer contraseña</button>
          <button className={secondary} onClick={() => act(user, 'archive', 'dar de baja la cuenta')} disabled={saving}>Dar de baja</button>
        </>}
        {user.is_superuser && <span className="inline-flex items-center gap-1 text-xs text-[#4E0D0D]"><ShieldCheck className="h-4 w-4" /> Cuenta protegida</span>}
      </div>
    </article>)}</div>}
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <button className={secondary} onClick={() => showAudit()} disabled={saving}>Consultar historial de acciones</button>
      {auditRows && <div className="mt-3 space-y-2">{auditRows.length ? auditRows.map(row => <p key={row.id} className="border-b border-stone-100 py-2 text-xs text-stone-700">{dateLabel(row.created_at)} · {row.actor_username} · {actionNames[row.action] || row.action} · {row.target_username} · {row.result === 'success' ? 'Correcto' : row.result}</p>) : <p className="text-sm text-stone-500">Sin acciones registradas.</p>}</div>}
      {auditCursor && <button className={secondary + ' mt-3'} onClick={() => showAudit(auditCursor)} disabled={saving}>Cargar acciones anteriores</button>}
    </section>
    {dialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Gestión de administrador">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#FDF9F2] p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between gap-2"><h4 className="font-bold text-[#3D0808]">{{ create: 'Crear administrador', edit: 'Editar administrador', reset: 'Restablecer contraseña', details: 'Detalle de cuenta', temporary: 'Contraseña temporal' }[dialog.kind]}</h4><button aria-label="Cerrar" onClick={close} disabled={saving} className="p-2"><X className="h-4 w-4" /></button></div>
        <Notice error={error} />
        {dialog.kind === 'temporary' ? <div className="space-y-3"><p className="flex items-center gap-2 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" /> Operación guardada.</p><p className="text-xs text-stone-600">Copia esta contraseña temporal ahora. No volverá a mostrarse.</p><p className="break-all rounded-xl bg-white p-3 font-mono text-sm">{temporary}</p><button className={primary} onClick={close}>Entendido</button></div>
          : dialog.kind === 'details' ? <div className="space-y-2 text-sm text-stone-700"><p>{dialog.user.full_name || dialog.user.username}</p><p>{dialog.user.username} · {dialog.user.email}</p><p>{dialog.user.role} · {dialog.user.is_active ? 'Activo' : 'Inactivo'}</p><p>Creación {dateLabel(dialog.user.date_joined)}</p><p>Último acceso {dateLabel(dialog.user.last_login)}</p></div>
          : <form onSubmit={save} className="space-y-3">
            {dialog.kind !== 'reset' && <>
              <Field label="Nombre" required value={form.first_name} onChange={update('first_name')} />
              <Field label="Apellido" required value={form.last_name} onChange={update('last_name')} />
              <Field label="Nombre de usuario" required autoComplete="off" value={form.username} onChange={update('username')} />
              <Field label="Correo electrónico" type="email" required value={form.email} onChange={update('email')} />
            </>}
            {(dialog.kind === 'create' || dialog.kind === 'reset') && <>
              <Field label="Contraseña temporal" type="password" autoComplete="new-password" required value={form.password} onChange={update('password')} />
              <Field label="Confirmar contraseña temporal" type="password" autoComplete="new-password" required value={form.password_confirmation} onChange={update('password_confirmation')} />
            </>}
            {dialog.kind === 'create' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_active} onChange={event => setForm({ ...form, is_active: event.target.checked })} /> Cuenta activa</label>}
            <button className={primary} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
          </form>}
      </div>
    </div>}
  </div>;
}
