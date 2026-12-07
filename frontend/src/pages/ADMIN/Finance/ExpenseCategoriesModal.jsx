import { useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import { financeService } from '../../../services/admin/financeService';

export default function ExpenseCategoriesModal({ isOpen, categories = [], onClose, onUpdated }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!code.trim() || !name.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await financeService.createExpenseCategory({
        code: code.trim(),
        name: name.trim(),
      });
      setCode('');
      setName('');
      onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (cat) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await financeService.updateExpenseCategory(cat.id, { is_active: !cat.is_active });
      onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Configuración de egresos"
      title="Categorías de Gasto"
      size="md"
      footer={
        <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
          Cerrar
        </button>
      }
    >
      <div className="admin-form">
        {error && <div className="admin-alert">{error}</div>}

        <form className="fn-cat-inline-form" onSubmit={handleCreate}>
          <div className="admin-field">
            <label>Código *</label>
            <input
              className="admin-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="MARKETING"
              required
            />
          </div>
          <div className="admin-field">
            <label>Nombre *</label>
            <input
              className="admin-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Publicidad y Redes"
              required
            />
          </div>
          <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
            + Crear
          </button>
        </form>

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nombre</th>
                <th>Estado</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className="admin-code-tag">{c.code}</span>
                  </td>
                  <td>
                    <strong>{c.name}</strong>
                  </td>
                  <td>
                    <span className={`admin-badge ${c.is_active ? 'fn-badge-in' : 'admin-badge-muted'}`}>
                      {c.is_active ? 'Activa' : 'Inactiva'}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-ghost"
                      disabled={saving}
                      onClick={() => handleToggle(c)}
                    >
                      {c.is_active ? 'Desactivar' : 'Activar'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </BaseModal>
  );
}
