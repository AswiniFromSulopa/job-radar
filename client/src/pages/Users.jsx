import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Plus, Loader2, UserCog } from 'lucide-react';
import { api, timeAgo } from '../api.js';
import { Avatar, Empty, Field, Modal, Skeleton, toast } from '../components/ui.jsx';
import { useMe } from '../auth.jsx';

function UserModal({ initial, accounts, onClose, onSaved }) {
  const edit = !!initial;
  const me = useMe();
  const [f, setF] = useState({
    name: initial?.name || '', email: initial?.email || '', role: initial?.role || 'sales', isActive: initial?.is_active ?? true, password: '',
    senderAccountId: initial?.sender_account_id ? String(initial.sender_account_id) : '', senderEmail: initial?.sender_email || '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const acc = accounts.find((a) => String(a.id) === f.senderAccountId);
  const aliases = acc?.provider === 'google' ? (acc.aliases || []).filter((a) => a.verified) : [];

  const save = async () => {
    setBusy(true);
    try {
      const body = { name: f.name, email: f.email, role: f.role, isActive: f.isActive, senderAccountId: f.senderAccountId ? Number(f.senderAccountId) : null, senderEmail: f.senderEmail };
      if (f.password) body.password = f.password;
      edit ? await api.updateUser(initial.id, body) : await api.addUser({ ...body, password: f.password });
      onSaved();
    } catch (e) { toast(e.message, true); }
    setBusy(false);
  };

  return (
    <Modal open wide onClose={onClose} title={edit ? `Edit ${initial.name}` : 'Add team member'}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy}>{busy && <Loader2 size={15} className="spin" />} Save</button></>}>
      <div className="grid2">
        <Field label="Name"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Email (their login)"><input type="email" value={f.email} onChange={set('email')} /></Field>
      </div>
      <div className="grid2">
        <Field label="Role" hint={f.role === 'admin' ? 'Full access: users, mailboxes, settings, scraping, every campaign.' : 'Views data, imports, and sends email from the mailbox below. Cannot change settings or see others’ campaigns.'}>
          <select value={f.role} onChange={set('role')}><option value="sales">Sales</option><option value="admin">Admin</option></select>
        </Field>
        <Field label={edit ? 'New password' : 'Password'} hint={edit ? 'Leave blank to keep the current one. Changing it signs them out.' : 'At least 8 characters. Share it with them securely.'}>
          <input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" />
        </Field>
      </div>
      <h4 style={{ margin: '4px 0 0' }}>Sends email from</h4>
      <div className="grid2">
        <Field label="Mailbox" hint="Sales users can only send from this mailbox.">
          <select value={f.senderAccountId} onChange={(e) => setF((p) => ({ ...p, senderAccountId: e.target.value, senderEmail: '' }))}>
            <option value="">— none —</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </Field>
        {aliases.length > 0 && (
          <Field label="“Send as” address">
            <select value={f.senderEmail || acc.google_email} onChange={set('senderEmail')}>
              {aliases.map((a) => <option key={a.email} value={a.email}>{a.email}</option>)}
            </select>
          </Field>
        )}
      </div>
      {edit && (
        <label className="row gap" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={f.isActive} disabled={initial.id === me.id} onChange={set('isActive')} style={{ width: 'auto' }} />
          Account is active {initial.id === me.id && <span className="muted small">(you can’t switch off yourself)</span>}
        </label>
      )}
    </Modal>
  );
}

export default function Users() {
  const [users, setUsers] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [modal, setModal] = useState(null);
  const load = () => api.users().then(setUsers).catch((e) => toast(e.message, true));
  useEffect(() => { load(); api.accounts().then(setAccounts); }, []);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Team</h1>
          <p className="muted">Admins manage everything. Sales users work the data and send email from the mailbox you assign them.</p>
        </div>
        <button className="btn primary" onClick={() => setModal('new')}><Plus size={16} /> Add team member</button>
      </div>
      <div className="panel">
        {!users ? <Skeleton rows={4} /> : !users.length ? <Empty icon={UserCog} title="No users" /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Role</th><th>Sends from</th><th>Status</th><th>Last sign-in</th><th /></tr></thead>
              <tbody>
                {users.map((u, i) => (
                  <motion.tr key={u.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }} onClick={() => setModal(u)}>
                    <td><div className="row gap"><Avatar name={u.name} size={30} /><div><b>{u.name}</b><div className="muted small">{u.email}</div></div></div></td>
                    <td><span className={'role-chip ' + u.role}>{u.role}</span></td>
                    <td className="small">{u.sender_label ? <>{u.sender_label}<div className="muted">{u.sender_email}</div></> : <span className="muted">—</span>}</td>
                    <td><span className={'status ' + (u.is_active ? 'completed' : 'failed')}>{u.is_active ? 'active' : 'off'}</span></td>
                    <td className="muted nowrap">{u.last_login_at ? timeAgo(u.last_login_at) : 'never'}</td>
                    <td><button className="btn sm">Edit</button></td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {modal && <UserModal initial={modal === 'new' ? null : modal} accounts={accounts} onClose={() => setModal(null)} onSaved={() => { setModal(null); toast('Saved'); load(); }} />}
    </>
  );
}
