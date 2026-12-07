import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';

export default function GiftCardFormModal({ isOpen, branches = [], customers = [], onClose, onCreated }) {
  const [mode, setMode] = useState('single'); // 'single' | 'batch'
  const [code, setCode] = useState('');
  const [prefix, setPrefix] = useState('SAF');
  const [quantity, setQuantity] = useState('10');
  const [initialBalance, setInitialBalance] = useState('200');
  const [branchId, setBranchId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [batchResult, setBatchResult] = useState([]);
  const [copiedAll, setCopiedAll] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setMode('single');
    setCode('');
    setPrefix('SAF');
    setQuantity('10');
    setInitialBalance('200');
    const main = branches.find((b) => b.is_main) || branches[0];
    setBranchId(main ? String(main.id) : '');
    setCustomerId('');
    setExpiresAt('');
    setBatchResult([]);
    setCopiedAll(false);
    setError('');
  }, [isOpen, branches]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      if (mode === 'single') {
        const res = await layawayService.createGiftCard({
          code: code.trim() || null,
          initial_balance: Number(initialBalance),
          issued_branch_id: branchId ? Number(branchId) : null,
          customer_id: customerId ? Number(customerId) : null,
          expires_at: expiresAt || null,
        });
        onCreated(res.data);
        onClose();
      } else {
        const res = await layawayService.createGiftCardsBatch({
          prefix: prefix.trim() || 'SAF',
          quantity: Number(quantity || 10),
          initial_balance: Number(initialBalance),
          issued_branch_id: branchId ? Number(branchId) : null,
          expires_at: expiresAt || null,
        });
        setBatchResult(res.data || []);
        onCreated();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(batchResult.map((c) => c.code).join('\n'));
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Tarjetas de regalo"
      title="Emitir Gift Card"
      size="md"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose}>
            {batchResult.length > 0 ? 'Cerrar' : 'Cancelar'}
          </button>
          {batchResult.length === 0 && (
            <button
              type="submit"
              form="gc-form"
              className="admin-btn admin-btn-primary"
              disabled={saving}
            >
              {saving
                ? 'Emitiendo...'
                : mode === 'single'
                ? 'Emitir Gift Card'
                : `Emitir ${quantity} Tarjetas`}
            </button>
          )}
        </>
      }
    >
      <div className="admin-form">
        {batchResult.length === 0 && (
          <div className="admin-tabs">
            <button
              type="button"
              className={`admin-tab ${mode === 'single' ? 'is-active' : ''}`}
              onClick={() => setMode('single')}
            >
              Tarjeta Individual
            </button>
            <button
              type="button"
              className={`admin-tab ${mode === 'batch' ? 'is-active' : ''}`}
              onClick={() => setMode('batch')}
            >
              Lote Masivo (1 - 50)
            </button>
          </div>
        )}

        {error && <div className="admin-alert">{error}</div>}

        {batchResult.length > 0 ? (
          <div className="lw-form-block">
            <div className="lw-section-head">
              <strong>Se emitieron {batchResult.length} Gift Cards</strong>
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-primary"
                onClick={handleCopyAll}
              >
                {copiedAll ? '¡Copiados!' : 'Copiar Códigos'}
              </button>
            </div>
            <div className="gc-batch-list">
              {batchResult.map((c) => (
                <span key={c.id} className="lw-code-copy">
                  {c.code}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <form id="gc-form" className="admin-form" onSubmit={handleSubmit}>
            <div className="admin-form-grid">
              {mode === 'single' ? (
                <div className="admin-field">
                  <label>Código (vacío = automático)</label>
                  <input
                    className="admin-input"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="GC-XXXX-XXXX"
                  />
                </div>
              ) : (
                <>
                  <div className="admin-field">
                    <label>Prefijo *</label>
                    <input
                      className="admin-input"
                      value={prefix}
                      onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                      required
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
                </>
              )}

              <div className="admin-field">
                <label>Saldo Inicial (Bs.) *</label>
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
                <label>Sucursal Emisora</label>
                <CustomSelect
                  value={branchId}
                  onChange={setBranchId}
                  options={[
                    { value: '', label: 'General / Todas' },
                    ...branches.map((b) => ({
                      value: String(b.id),
                      label: `${b.name} (${b.code})`,
                    })),
                  ]}
                />
              </div>

              {mode === 'single' && (
                <div className="admin-field">
                  <label>Titular / Cliente (opcional)</label>
                  <CustomSelect
                    value={customerId}
                    onChange={setCustomerId}
                    options={[
                      { value: '', label: 'Portador (sin titular fijo)' },
                      ...customers.map((c) => ({
                        value: String(c.id),
                        label: c.full_name,
                      })),
                    ]}
                  />
                </div>
              )}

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
      </div>
    </BaseModal>
  );
}
