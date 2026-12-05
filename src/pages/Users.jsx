import React, { useState, useEffect } from 'react';
import { usersAPI } from '../api';
import toast from 'react-hot-toast';
import { Plus, Edit2, Trash2, Users as UsersIcon, Shield, User, X } from 'lucide-react';

function UserModal({ user, onSave, onClose }) {
  const [form, setForm] = useState(
    user
      ? { name: user.name, username: user.username, password: '', pin_code: user.pin_code, role: user.role }
      : { name: '', username: '', password: '', pin_code: '', role: 'kasir' }
  );
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name || !form.username || !form.pin_code || !form.role) return toast.error('Semua field wajib diisi (kecuali password saat edit)');
    if (!user && !form.password) return toast.error('Password wajib diisi untuk pengguna baru');
    if (form.pin_code.length !== 6) return toast.error('PIN harus 6 digit');

    setLoading(true);
    try {
      if (user) {
        await usersAPI.update(user.id, form);
        toast.success('Pengguna diperbarui');
      } else {
        await usersAPI.create(form);
        toast.success('Pengguna ditambahkan');
      }
      onSave();
      onClose();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-box">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-bold">{user ? 'Edit Pengguna' : 'Tambah Pengguna'}</h3>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">Nama Lengkap</label>
            <input className="input-field" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Nama pengguna" required />
          </div>
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">Username</label>
            <input className="input-field" value={form.username} onChange={e => setForm(f => ({ ...f, username: e.target.value }))} placeholder="Username login" required />
          </div>
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">
              Password {user && <span className="text-gray-400 font-normal">(kosongkan jika tidak diubah)</span>}
            </label>
            <input className="input-field" type="password" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} placeholder="Password" />
          </div>
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">PIN Admin (6 digit)</label>
            <input className="input-field font-mono tracking-widest" type="text" maxLength={6} pattern="[0-9]{6}" value={form.pin_code} onChange={e => setForm(f => ({ ...f, pin_code: e.target.value.replace(/\D/g, '') }))} placeholder="000000" required />
            <p className="text-xs text-gray-500 mt-1">PIN digunakan untuk verifikasi aksi sensitif (void transaksi)</p>
          </div>
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">Peran</label>
            <select className="input-field" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
              <option value="kasir">Kasir</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">Batal</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1">{loading ? 'Menyimpan...' : 'Simpan'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Users() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await usersAPI.list();
      setUsers(data);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleDelete = async (id, name) => {
    if (!confirm(`Hapus pengguna "${name}"?`)) return;
    try {
      await usersAPI.delete(id);
      toast.success('Pengguna dihapus');
      load();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Manajemen Pengguna</h1>
          <p className="text-gray-500 text-sm">{users.length} pengguna terdaftar</p>
        </div>
        <button onClick={() => setModal({ type: 'add' })} className="btn-primary flex items-center gap-2">
          <Plus size={18} /> Tambah Pengguna
        </button>
      </div>

      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Nama</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Username</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Peran</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">PIN</th>
                <th className="px-4 py-3 text-center font-semibold text-gray-600">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} className="text-center py-12 text-gray-400">Memuat data...</td></tr>
              ) : (
                users.map(u => (
                  <tr key={u.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium">{u.name}</td>
                    <td className="px-4 py-3 font-mono text-gray-600">{u.username}</td>
                    <td className="px-4 py-3">
                      {u.role === 'admin' ? (
                        <span className="bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded-full text-xs font-medium flex items-center gap-1 w-fit">
                          <Shield size={12} /> Admin
                        </span>
                      ) : (
                        <span className="bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full text-xs font-medium flex items-center gap-1 w-fit">
                          <User size={12} /> Kasir
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-gray-500">{'•'.repeat(6)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center gap-2">
                        <button onClick={() => setModal({ type: 'edit', user: u })} className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg">
                          <Edit2 size={16} />
                        </button>
                        <button onClick={() => handleDelete(u.id, u.name)} className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modal?.type === 'add' && <UserModal onSave={load} onClose={() => setModal(null)} />}
      {modal?.type === 'edit' && <UserModal user={modal.user} onSave={load} onClose={() => setModal(null)} />}
    </div>
  );
}
