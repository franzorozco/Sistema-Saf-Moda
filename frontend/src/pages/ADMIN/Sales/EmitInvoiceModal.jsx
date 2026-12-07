import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { salesService } from '../../../services/admin/salesService';

export default function EmitInvoiceModal({ sale, onClose, onEmitted }) {
  const [documentType, setDocumentType] = useState('invoice');
  const [legalName, setLegalName] = useState('');
  const [taxId, setTaxId] = useState('');
  const [series, setSeries] = useState('A');
  const [externalCuf, setExternalCuf] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!sale) return;
    setDocumentType('invoice');
    setLegalName(sale.customer_name || 'SIN NOMBRE');
    setTaxId(sale.customer_tax_id || '');
    setSeries('A');
    setExternalCuf('');
    setError('');
  }, [sale]);

  const handleTypeChange = (val) => {
    setDocumentType(val);
    setSeries(val === 'invoice' ? 'A' : 'R');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!sale || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await salesService.emitInvoice(sale.id, {
        document_type: documentType,
        customer_legal_name: legalName.trim() || 'SIN NOMBRE',
        customer_tax_id: taxId.trim() || null,
        invoice_series: series.trim() || null,
        external_cuf: externalCuf.trim() || null,
      });
      onEmitted(res.data);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={!!sale}
      onClose={onClose}
      eyebrow={sale?.sale_number}
      title="Emitir Factura o Recibo"
      size="md"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="emit-invoice-form"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            {saving ? 'Emitiendo...' : 'Emitir Comprobante'}
          </button>
        </>
      }
    >
      <form id="emit-invoice-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <div className="sl-detail-box">
          <h4>Resumen de la Venta</h4>
          <span>
            Venta: <strong>{sale?.sale_number}</strong> · Total:{' '}
            <strong>Bs. {Number(sale?.total_amount || 0).toFixed(2)}</strong>
          </span>
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Tipo de Comprobante *</label>
            <CustomSelect
              value={documentType}
              onChange={handleTypeChange}
              options={[
                { value: 'invoice', label: 'Factura Fiscal (FAC)' },
                { value: 'receipt', label: 'Recibo / Nota de Venta (REC)' },
              ]}
            />
          </div>
          <div className="admin-field">
            <label>Serie</label>
            <input
              className="admin-input"
              value={series}
              onChange={(e) => setSeries(e.target.value)}
              placeholder="A"
            />
          </div>
          <div className="admin-field admin-field-full">
            <label>Razón Social / Nombre Completo *</label>
            <input
              className="admin-input"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              required
            />
          </div>
          <div className="admin-field">
            <label>NIT / CI</label>
            <input
              className="admin-input"
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              placeholder="0 / NIT o Carnet"
            />
          </div>
          <div className="admin-field">
            <label>CUF / Código Fiscal Externo (opcional)</label>
            <input
              className="admin-input"
              value={externalCuf}
              onChange={(e) => setExternalCuf(e.target.value)}
              placeholder="Opcional si proviene de SIAT"
            />
          </div>
        </div>
      </form>
    </BaseModal>
  );
}
