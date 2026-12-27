import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';
import { formatMoney } from './layawayHelpers';

export default function GiftCardBatchModal({ isOpen, onClose, branches = [], onGenerated }) {
  const [prefix, setPrefix] = useState('GC');
  const [quantity, setQuantity] = useState('5');
  const [initialBalance, setInitialBalance] = useState('150');
  const [issuedBranchId, setIssuedBranchId] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [createdCards, setCreatedCards] = useState([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setCreatedCards([]);
    setCopied(false);
    setPrefix('GC');
    setQuantity('5');
    setInitialBalance('150');
    setIssuedBranchId(branches[0]?.id ? String(branches[0].id) : '');
    setExpiresAt('');
  }, [isOpen, branches]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await layawayService.createGiftCardBatch({
        prefix: prefix.trim().toUpperCase() || 'GC',
        quantity: Number(quantity || 5),
        initial_balance: Number(initialBalance || 100),
        issued_branch_id: issuedBranchId ? Number(issuedBranchId) : null,
        expires_at: expiresAt || null,
      });
      setCreatedCards(res.data?.items || []);
      onGenerated?.(res.data);
    } catch (err) {
      setError(err.message || 'No se pudo generar el lote de Gift Cards.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyAll = async () => {
    const text = createdCards.map((c) => c.code).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('No se pudo copiar al portapapeles.');
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Emisión Masiva"
      title="Generar lote de Gift Cards"
      wide
      footer={
        createdCards.length > 0 ? (
          <>
            <button type="button" className="admin-btn" onClick={handleCopyAll}>
              {copied ? '¡Copiados!' : 'Copiar Todos'}
            </button>
            <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
              Finalizar
            </button>
          </>
        ) : (
          <>
            <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" form="gc-batch-form" className="admin-btn admin-btn-primary" disabled={saving}>
              {saving ? 'Generando...' : `Emitir ${quantity || 0} Gift Cards`}
            </button>
          </>
        )
      }
    >
      {createdCards.length > 0 ? (
        <div className="admin-form">
          <div className="lay-alert-success">
            Se emitieron <strong>{createdCards.length}</strong> Gift Cards de{' '}
            <strong>{formatMoney(createdCards[0]?.initial_balance)}</strong> cada una.
          </div>
          <div className="lay-batch-codes">
            {createdCards.map((c) => (
              <span key={c.id} className="lay-gc-code">
                {c.code}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <form id="gc-batch-form" className="admin-form" onSubmit={handleGenerate}>
          {error && <div className="admin-alert">{error}</div>}

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Prefijo</label>
              <input
                className="admin-input"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                maxLength={15}
                placeholder="GC"
              />
            </div>
            <div className="admin-field">
              <label>Cantidad (1 - 50) *</label>
              <input
                type="number"
                min="1"
                max="50"
                className="admin-input"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />
            </div>
            <div className="admin-field">
              <label>Saldo por tarjeta (Bs.) *</label>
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
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Sucursal emisora</label>
              <CustomSelect
                value={issuedBranchId}
                onChange={setIssuedBranchId}
                options={[
                  { value: '', label: 'Global / Todas' },
                  ...branches.map((b) => ({ value: String(b.id), label: `${b.code} · ${b.name}` })),
                ]}
              />
            </div>
            <div className="admin-field">
              <label>Vencimiento (opcional)</label>
              <input
                type="date"
                className="admin-input"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
          </div>
        </form>
      )}
    </BaseModal>
  );
}
