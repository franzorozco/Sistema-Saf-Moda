import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';

export default function GiftCardFormModal({
  isOpen,
  onClose,
  branches = [],
  customers = [],
  onCreated,
}) {
  const [code, setCode] = useState('');
  const [initialBalance, setInitialBalance] = useState('200');
  const [issuedBranchId, setIssuedBranchId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setCode('');
    setInitialBalance('200');
    setIssuedBranchId(branches[0]?.id ? String(branches[0].id) : '');
    setCustomerId('');
    setExpiresAt('');
  }, [isOpen, branches]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (Number(initialBalance) <= 0) {
      setError('El saldo inicial debe ser mayor a Bs. 0.00.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await layawayService.createGiftCard({
        code: code.trim() ? code.trim().toUpperCase() : null,
        initial_balance: Number(initialBalance),
        issued_branch_id: issuedBranchId ? Number(issuedBranchId) : null,
        customer_id: customerId ? Number(customerId) : null,
        expires_at: expiresAt || null,
      });
      onCreated?.(res.data);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo emitir la Gift Card.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Tarjetas de Regalo"
      title="Emitir nueva Gift Card"
      wide
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="gc-form" className="admin-btn admin-btn-primary" disabled={saving}>
            {saving ? 'Emitiendo...' : 'Emitir Gift Card'}
          </button>
        </>
      }
    >
      <form id="gc-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Saldo inicial (Bs.) *</label>
            <input
              type="number"
              step="0.01"
              min="1"
              className="admin-input"
              value={initialBalance}
              onChange={(e) => setInitialBalance(e.target.value)}
              required
            />
          </div>
          <div className="admin-field">
            <label>Código personalizado (opcional)</label>
            <input
              className="admin-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Vacío = autogenerado (GC-XXXX-XXXX)"
              maxLength={40}
            />
          </div>
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Sucursal emisora</label>
            <CustomSelect
              value={issuedBranchId}
              onChange={setIssuedBranchId}
              placeholder="Seleccionar sucursal..."
              options={[
                { value: '', label: 'Global / Todas' },
                ...branches.map((b) => ({ value: String(b.id), label: `${b.code} · ${b.name}` })),
              ]}
            />
          </div>
          <div className="admin-field">
            <label>Cliente titular (opcional)</label>
            <CustomSelect
              value={customerId}
              onChange={setCustomerId}
              placeholder="Al portador (sin asignar)"
              options={[
                { value: '', label: 'Al portador (sin asignar)' },
                ...customers.map((c) => ({
                  value: String(c.id),
                  label: `${c.full_name} (${c.customer_code})`,
                })),
              ]}
            />
          </div>
        </div>

        <div className="admin-field">
          <label>Fecha de vencimiento (opcional)</label>
          <input
            type="date"
            className="admin-input"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
          />
        </div>
      </form>
    </BaseModal>
  );
}
