import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { saleService } from '../../../services/admin/saleService';
import { formatMoney } from './saleHelpers';

const SERIES_BY_TYPE = {
  receipt: 'REC',
  invoice: 'FAC',
  credit_note: 'NC',
};

export default function InvoiceIssueModal({ isOpen, sale, onClose, onIssued }) {
  const [documentType, setDocumentType] = useState('invoice');
  const [invoiceSeries, setInvoiceSeries] = useState('FAC');
  const [customerLegalName, setCustomerLegalName] = useState('SIN NOMBRE');
  const [customerTaxId, setCustomerTaxId] = useState('');
  const [externalCuf, setExternalCuf] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !sale) return;
    setError('');
    setDocumentType('invoice');
    setInvoiceSeries('FAC');
    setCustomerLegalName(sale.customer_name_snapshot || 'SIN NOMBRE');
    setCustomerTaxId(sale.customer_tax_id_snapshot || '');
    setExternalCuf('');
  }, [isOpen, sale]);

  const handleTypeChange = (nextType) => {
    setDocumentType(nextType);
    setInvoiceSeries(SERIES_BY_TYPE[nextType] || 'FAC');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!sale) return;
    if (!customerLegalName.trim()) {
      setError('La razón social o nombre es obligatorio.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await saleService.issueInvoice(sale.id, {
        document_type: documentType,
        invoice_series: invoiceSeries.trim().toUpperCase() || SERIES_BY_TYPE[documentType],
        customer_legal_name: customerLegalName.trim(),
        customer_tax_id: customerTaxId.trim() || null,
        external_cuf: externalCuf.trim() || null,
      });
      onIssued?.(res.data);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo emitir el comprobante.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={Boolean(isOpen && sale)}
      onClose={onClose}
      eyebrow={sale ? `Comprobante · ${sale.sale_number}` : 'Emisión'}
      title="Emitir comprobante / factura"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="invoice-issue-form" className="admin-btn admin-btn-primary" disabled={saving}>
            {saving ? 'Emitiendo...' : 'Emitir Comprobante'}
          </button>
        </>
      }
    >
      <form id="invoice-issue-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <div className="sal-meta-grid">
          <div className="sal-meta-item">
            <small>Venta</small>
            <strong>{sale?.sale_number}</strong>
          </div>
          <div className="sal-meta-item">
            <small>Total a facturar</small>
            <strong>{formatMoney(sale?.total_amount)}</strong>
          </div>
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Tipo de documento *</label>
            <CustomSelect
              value={documentType}
              onChange={handleTypeChange}
              options={[
                { value: 'invoice', label: 'Factura' },
                { value: 'receipt', label: 'Recibo / Nota de venta' },
                { value: 'credit_note', label: 'Nota de crédito' },
              ]}
            />
          </div>
          <div className="admin-field">
            <label>Serie</label>
            <input
              className="admin-input"
              value={invoiceSeries}
              onChange={(e) => setInvoiceSeries(e.target.value.toUpperCase())}
              maxLength={20}
              placeholder="FAC"
            />
          </div>
        </div>

        <div className="admin-field">
          <label>Nombre / Razón social *</label>
          <input
            className="admin-input"
            value={customerLegalName}
            onChange={(e) => setCustomerLegalName(e.target.value)}
            required
            placeholder="SIN NOMBRE"
          />
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>NIT / CI (opcional)</label>
            <input
              className="admin-input"
              value={customerTaxId}
              onChange={(e) => setCustomerTaxId(e.target.value)}
              placeholder="0 o número de documento"
            />
          </div>
          <div className="admin-field">
            <label>CUF / Código externo (opcional)</label>
            <input
              className="admin-input"
              value={externalCuf}
              onChange={(e) => setExternalCuf(e.target.value)}
              placeholder="Opcional"
            />
          </div>
        </div>
      </form>
    </BaseModal>
  );
}
