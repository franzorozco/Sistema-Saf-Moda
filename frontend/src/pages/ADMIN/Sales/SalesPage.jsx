import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { salesService } from '../../../services/admin/salesService';
import AdminSaleFormModal from './AdminSaleFormModal';
import EmitInvoiceModal from './EmitInvoiceModal';
import SaleDetailModal from './SaleDetailModal';
import SaleReturnModal from './SaleReturnModal';
import './sales.css';

const STATUS_META = {
  completed: { label: 'Completada', cls: 'sl-badge-completed' },
  partial_refund: { label: 'Dev. Parcial', cls: 'sl-badge-partial' },
  refunded: { label: 'Devuelta', cls: 'sl-badge-refunded' },
  cancelled: { label: 'Anulada', cls: 'sl-badge-cancelled' },
  pending: { label: 'Pendiente', cls: '' },
};

const CHANNEL_LABELS = {
  pos: 'POS',
  whatsapp: 'WhatsApp',
  online: 'Online',
  marketplace: 'Marketplace',
};

const DOC_LABELS = {
  invoice: 'Factura',
  receipt: 'Recibo',
  credit_note: 'Nota Crédito',
};

const RETURN_TYPE_LABELS = {
  refund: 'Reembolso',
  exchange: 'Cambio',
  store_credit: 'Crédito Tienda',
};

const REFUND_METHOD_LABELS = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  qr_transfer: 'QR / Transf.',
  store_credit: 'Crédito Tienda',
};

const METHOD_TYPE_OPTIONS = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'qr_transfer', label: 'QR / Transferencia' },
  { value: 'card', label: 'Tarjeta Débito/Crédito' },
  { value: 'store_credit', label: 'Crédito en Tienda' },
  { value: 'gift_card', label: 'Gift Card' },
  { value: 'other', label: 'Otro' },
];

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' });
}

function isoDateOffset(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function firstDayOfMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function SalesPage() {
  const [activeTab, setActiveTab] = useState('sales'); // 'sales' | 'invoices' | 'returns' | 'payment-methods'
  const [meta, setMeta] = useState({
    branches: [],
    payment_methods: [],
    employees: [],
    customers: [],
    channels: [],
    statuses: [],
  });

  // Datos de cada pestaña
  const [sales, setSales] = useState([]);
  const [salesStats, setSalesStats] = useState({
    total_sales: 0,
    valid_sales: 0,
    voided_sales: 0,
    gross_revenue: 0,
    refunded_total: 0,
    net_revenue: 0,
    gross_cost: 0,
    gross_profit: 0,
    margin_pct: 0,
    avg_ticket: 0,
    payments_by_method: [],
  });

  const [invoices, setInvoices] = useState([]);
  const [invoiceStats, setInvoiceStats] = useState({
    total: 0,
    issued_count: 0,
    voided_count: 0,
    issued_amount: 0,
    credit_notes_amount: 0,
  });

  const [returnsList, setReturnsList] = useState([]);
  const [returnStats, setReturnStats] = useState({
    total_returns: 0,
    total_refunded: 0,
    total_units: 0,
    restocked_units: 0,
  });

  const [paymentMethods, setPaymentMethods] = useState([]);

  // Filtros
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('');
  const [sellerFilter, setSellerFilter] = useState('');
  const [datePreset, setDatePreset] = useState('all'); // 'today' | '7d' | 'month' | 'all' | 'custom'
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [returnTypeFilter, setReturnTypeFilter] = useState('');

  // Form nuevo método de pago
  const [pmCode, setPmCode] = useState('');
  const [pmName, setPmName] = useState('');
  const [pmType, setPmType] = useState('qr_transfer');

  // Modales
  const [createOpen, setCreateOpen] = useState(false);
  const [detailSaleId, setDetailSaleId] = useState(null);
  const [emitInvoiceSale, setEmitInvoiceSale] = useState(null);
  const [returnSaleId, setReturnSaleId] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [voidReason, setVoidReason] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadMeta = async () => {
    try {
      const res = await salesService.getMeta();
      setMeta(res.data || {});
    } catch (err) {
      setError(err.message);
    }
  };

  const loadSales = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await salesService.getAll({
        search: search.trim(),
        branch_id: branchId,
        status: statusFilter,
        sale_channel: channelFilter,
        payment_method_id: paymentMethodFilter,
        seller_employee_id: sellerFilter,
        date_from: dateFrom,
        date_to: dateTo,
      });
      setSales(res.data?.items || []);
      if (res.data?.stats) setSalesStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadInvoices = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await salesService.getInvoices({
        search: search.trim(),
        branch_id: branchId,
        document_type: docTypeFilter,
        status: statusFilter,
      });
      setInvoices(res.data?.items || []);
      if (res.data?.stats) setInvoiceStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadReturns = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await salesService.getReturns({
        search: search.trim(),
        branch_id: branchId,
        return_type: returnTypeFilter,
      });
      setReturnsList(res.data?.items || []);
      if (res.data?.stats) setReturnStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadPaymentMethods = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await salesService.getPaymentMethods();
      setPaymentMethods(res.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  const refreshActiveTab = () => {
    if (activeTab === 'sales') loadSales();
    else if (activeTab === 'invoices') loadInvoices();
    else if (activeTab === 'returns') loadReturns();
    else if (activeTab === 'payment-methods') loadPaymentMethods();
  };

  useEffect(() => {
    refreshActiveTab();
  }, [
    activeTab,
    branchId,
    statusFilter,
    channelFilter,
    paymentMethodFilter,
    sellerFilter,
    dateFrom,
    dateTo,
    docTypeFilter,
    returnTypeFilter,
  ]);

  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    if (preset === 'today') {
      const t = isoDateOffset(0);
      setDateFrom(t);
      setDateTo(t);
    } else if (preset === '7d') {
      setDateFrom(isoDateOffset(6));
      setDateTo(isoDateOffset(0));
    } else if (preset === 'month') {
      setDateFrom(firstDayOfMonth());
      setDateTo(isoDateOffset(0));
    } else {
      setDateFrom('');
      setDateTo('');
    }
  };

  const handleExportCsv = () => {
    if (sales.length === 0) return;
    const headers = [
      'Numero',
      'Fecha',
      'Sucursal',
      'Canal',
      'Cliente',
      'NIT/CI',
      'Vendedor',
      'Estado',
      'Subtotal',
      'Descuento',
      'Total',
      'Devuelto',
      'Neto',
      'Costo',
      'Utilidad',
      'Comprobante',
    ];
    const rows = sales.map((s) => [
      s.sale_number,
      formatDateTime(s.sold_at),
      s.branch_name || '',
      s.sale_channel,
      s.customer_name || '',
      s.customer_tax_id || '',
      s.seller_name || '',
      STATUS_META[s.status]?.label || s.status,
      Number(s.subtotal).toFixed(2),
      Number(s.discount_total).toFixed(2),
      Number(s.total_amount).toFixed(2),
      Number(s.returned_amount).toFixed(2),
      Number(s.net_amount).toFixed(2),
      Number(s.cost_total).toFixed(2),
      Number(s.profit_estimated).toFixed(2),
      s.invoice?.invoice_number || '',
    ]);

    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `safmoda-ventas-${isoDateOffset(0)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmVoid = async (e) => {
    e.preventDefault();
    if (!voidTarget || !voidReason.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await salesService.voidSale(voidTarget.id, voidReason.trim());
      setVoidTarget(null);
      setVoidReason('');
      setDetailSaleId(null);
      refreshActiveTab();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleVoidInvoiceFromTable = async (invoiceId) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await salesService.voidInvoice(invoiceId);
      loadInvoices();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddPaymentMethod = async (e) => {
    e.preventDefault();
    if (!pmCode.trim() || !pmName.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await salesService.createPaymentMethod({
        code: pmCode.trim(),
        name: pmName.trim(),
        method_type: pmType,
        is_active: true,
      });
      setPmCode('');
      setPmName('');
      await Promise.all([loadPaymentMethods(), loadMeta()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePaymentMethod = async (pm) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await salesService.updatePaymentMethod(pm.id, { is_active: !pm.is_active });
      await Promise.all([loadPaymentMethods(), loadMeta()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <header className="admin-header">
        <div>
          <h1>Ventas y Facturas</h1>
          <p>Control gerencial de ventas, rentabilidad, comprobantes fiscales, devoluciones y medios de pago.</p>
        </div>
        <div className="admin-actions-row">
          {activeTab === 'sales' && (
            <button
              type="button"
              className="admin-btn"
              disabled={sales.length === 0}
              onClick={handleExportCsv}
            >
              Exportar CSV
            </button>
          )}
          <button
            type="button"
            className="admin-btn"
            onClick={() => setFiltersOpen((prev) => !prev)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M3 4h18l-7 8v6l-4 2v-8L3 4z" strokeLinejoin="round" />
            </svg>
            Filtros
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => setCreateOpen(true)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            Nueva Venta Admin
          </button>
        </div>
      </header>

      {/* Pestañas principales */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'sales' ? 'is-active' : ''}`}
          onClick={() => {
            setActiveTab('sales');
            setStatusFilter('');
          }}
        >
          Libro de Ventas
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'invoices' ? 'is-active' : ''}`}
          onClick={() => {
            setActiveTab('invoices');
            setStatusFilter('');
          }}
        >
          Facturas y Comprobantes
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'returns' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('returns')}
        >
          Devoluciones y Cambios
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'payment-methods' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('payment-methods')}
        >
          Métodos de Pago
        </button>
      </div>

      {/* KPIs según pestaña */}
      {activeTab === 'sales' && (
        <>
          <section className="admin-kpi-grid">
            {loading ? (
              <>
                <div className="sl-skeleton-kpi" />
                <div className="sl-skeleton-kpi" />
                <div className="sl-skeleton-kpi" />
                <div className="sl-skeleton-kpi" />
              </>
            ) : (
              <>
                <article className="admin-kpi-card">
                  <span className="admin-kpi-label">Ingresos Netos</span>
                  <strong className="admin-kpi-value">Bs. {salesStats.net_revenue.toFixed(2)}</strong>
                  {salesStats.refunded_total > 0 && (
                    <span className="admin-subtext">
                      Devuelto: -Bs. {salesStats.refunded_total.toFixed(2)}
                    </span>
                  )}
                </article>
                <article className="admin-kpi-card">
                  <span className="admin-kpi-label">Utilidad Bruta Estimada</span>
                  <strong className="admin-kpi-value">Bs. {salesStats.gross_profit.toFixed(2)}</strong>
                  <span className="admin-subtext">Margen promedio: {salesStats.margin_pct}%</span>
                </article>
                <article className="admin-kpi-card">
                  <span className="admin-kpi-label">Ventas Válidas / Anuladas</span>
                  <strong className="admin-kpi-value">
                    {salesStats.valid_sales} / {salesStats.voided_sales}
                  </strong>
                  <span className="admin-subtext">Total listado: {salesStats.total_sales}</span>
                </article>
                <article className="admin-kpi-card">
                  <span className="admin-kpi-label">Ticket Promedio</span>
                  <strong className="admin-kpi-value">Bs. {salesStats.avg_ticket.toFixed(2)}</strong>
                  <span className="admin-subtext">Costo mercadería: Bs. {salesStats.gross_cost.toFixed(2)}</span>
                </article>
              </>
            )}
          </section>

          {!loading && (salesStats.payments_by_method || []).length > 0 && (
            <div className="sl-method-strip">
              <span className="sl-method-strip-title">Recaudación por método:</span>
              {salesStats.payments_by_method.map((pm) => (
                <span key={pm.name} className="sl-method-chip">
                  <span>{pm.name}</span>
                  <strong>Bs. {Number(pm.total).toFixed(2)}</strong>
                  <span className="admin-subtext">({pm.count})</span>
                </span>
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === 'invoices' && (
        <section className="admin-kpi-grid">
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Comprobantes Emitidos</span>
            <strong className="admin-kpi-value">{invoiceStats.issued_count}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Monto Facturado / Recibos</span>
            <strong className="admin-kpi-value">Bs. {invoiceStats.issued_amount.toFixed(2)}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Notas de Crédito</span>
            <strong className="admin-kpi-value">Bs. {invoiceStats.credit_notes_amount.toFixed(2)}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Anulados</span>
            <strong className="admin-kpi-value">{invoiceStats.voided_count}</strong>
          </article>
        </section>
      )}

      {activeTab === 'returns' && (
        <section className="admin-kpi-grid">
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Devoluciones Registradas</span>
            <strong className="admin-kpi-value">{returnStats.total_returns}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Total Reembolsado</span>
            <strong className="admin-kpi-value">Bs. {returnStats.total_refunded.toFixed(2)}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Prendas Devueltas</span>
            <strong className="admin-kpi-value">{returnStats.total_units} u.</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Reingresadas a Stock</span>
            <strong className="admin-kpi-value">{returnStats.restocked_units} u.</strong>
          </article>
        </section>
      )}

      {error && <div className="admin-alert">{error}</div>}

      {/* Filtros desplegables */}
      {filtersOpen && activeTab !== 'payment-methods' && (
        <div className="admin-toolbar">
          <input
            className="admin-input"
            placeholder="Buscar Nº venta, comprobante, cliente, NIT o SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') refreshActiveTab();
            }}
          />
          <CustomSelect
            value={branchId}
            onChange={setBranchId}
            options={[
              { value: '', label: 'Todas las sucursales' },
              ...(meta.branches || []).map((b) => ({
                value: String(b.id),
                label: `${b.name} (${b.code})`,
              })),
            ]}
          />

          {activeTab === 'sales' && (
            <>
              <CustomSelect
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: '', label: 'Todos los estados' },
                  ...(meta.statuses || []),
                ]}
              />
              <CustomSelect
                value={channelFilter}
                onChange={setChannelFilter}
                options={[
                  { value: '', label: 'Todos los canales' },
                  ...(meta.channels || []),
                ]}
              />
              <CustomSelect
                value={paymentMethodFilter}
                onChange={setPaymentMethodFilter}
                options={[
                  { value: '', label: 'Todos los métodos de pago' },
                  ...(meta.payment_methods || []).map((pm) => ({
                    value: String(pm.id),
                    label: pm.name,
                  })),
                ]}
              />
              <CustomSelect
                value={sellerFilter}
                onChange={setSellerFilter}
                options={[
                  { value: '', label: 'Todos los vendedores' },
                  ...(meta.employees || []).map((e) => ({
                    value: String(e.id),
                    label: e.full_name,
                  })),
                ]}
              />
              <input
                type="date"
                className="admin-input"
                value={dateFrom}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateFrom(e.target.value);
                }}
              />
              <input
                type="date"
                className="admin-input"
                value={dateTo}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateTo(e.target.value);
                }}
              />
              <div className="sl-date-presets">
                <button
                  type="button"
                  className={`sl-preset-btn ${datePreset === 'today' ? 'is-active' : ''}`}
                  onClick={() => applyDatePreset('today')}
                >
                  Hoy
                </button>
                <button
                  type="button"
                  className={`sl-preset-btn ${datePreset === '7d' ? 'is-active' : ''}`}
                  onClick={() => applyDatePreset('7d')}
                >
                  7 días
                </button>
                <button
                  type="button"
                  className={`sl-preset-btn ${datePreset === 'month' ? 'is-active' : ''}`}
                  onClick={() => applyDatePreset('month')}
                >
                  Este mes
                </button>
                <button
                  type="button"
                  className={`sl-preset-btn ${datePreset === 'all' ? 'is-active' : ''}`}
                  onClick={() => applyDatePreset('all')}
                >
                  Todo
                </button>
              </div>
            </>
          )}

          {activeTab === 'invoices' && (
            <>
              <CustomSelect
                value={docTypeFilter}
                onChange={setDocTypeFilter}
                options={[
                  { value: '', label: 'Todos los tipos' },
                  { value: 'invoice', label: 'Facturas' },
                  { value: 'receipt', label: 'Recibos' },
                  { value: 'credit_note', label: 'Notas de Crédito' },
                ]}
              />
              <CustomSelect
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: '', label: 'Todos los estados' },
                  { value: 'issued', label: 'Emitidos' },
                  { value: 'voided', label: 'Anulados' },
                ]}
              />
            </>
          )}

          {activeTab === 'returns' && (
            <CustomSelect
              value={returnTypeFilter}
              onChange={setReturnTypeFilter}
              options={[
                { value: '', label: 'Todos los tipos' },
                { value: 'refund', label: 'Reembolso' },
                { value: 'store_credit', label: 'Crédito en Tienda' },
                { value: 'exchange', label: 'Cambio' },
              ]}
            />
          )}

          <button type="button" className="admin-btn admin-btn-primary" onClick={refreshActiveTab}>
            Buscar
          </button>
        </div>
      )}

      {/* TAB 1: LIBRO DE VENTAS */}
      {activeTab === 'sales' && (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            {loading ? (
              <div>
                <div className="sl-skeleton-row" />
                <div className="sl-skeleton-row" />
                <div className="sl-skeleton-row" />
              </div>
            ) : sales.length === 0 ? (
              <p className="admin-empty">
                No se encontraron ventas con los filtros actuales. Puedes registrar una desde el POS o usando &quot;Nueva Venta Admin&quot;.
              </p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Venta / Fecha</th>
                    <th>Sucursal / Canal</th>
                    <th>Cliente</th>
                    <th>Prendas</th>
                    <th>Pagos</th>
                    <th>Total / Margen</th>
                    <th>Comprobante</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map((s) => {
                    const st = STATUS_META[s.status] || { label: s.status, cls: '' };
                    const canVoid = s.status === 'completed' && s.returns_count === 0;
                    const canReturn = !['cancelled', 'refunded'].includes(s.status);
                    return (
                      <tr key={s.id}>
                        <td>
                          <span className="admin-code-tag">{s.sale_number}</span>
                          <span className="admin-subtext">{formatDateTime(s.sold_at)}</span>
                        </td>
                        <td>
                          <strong>{s.branch_name || '—'}</strong>
                          <span className="admin-subtext">
                            <span className="sl-badge-channel">
                              {CHANNEL_LABELS[s.sale_channel] || s.sale_channel}
                            </span>{' '}
                            {s.cash_register_name ? `· ${s.cash_register_name}` : ''}
                          </span>
                        </td>
                        <td>
                          <strong>{s.customer_name}</strong>
                          <span className="admin-subtext">
                            {s.customer_tax_id ? `NIT/CI: ${s.customer_tax_id}` : 'Sin NIT/CI'}
                            {s.seller_name ? ` · Vend: ${s.seller_name}` : ''}
                          </span>
                        </td>
                        <td>
                          <strong>{s.units_count} u.</strong>
                          <span className="admin-subtext">{s.items_count} línea(s)</span>
                        </td>
                        <td>
                          <div className="sl-payment-pills">
                            {(s.payments || []).map((p) => (
                              <span key={p.id} className="sl-payment-pill">
                                <strong>{p.method_name}:</strong> Bs. {Number(p.amount).toFixed(2)}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <strong className="admin-price-cell">
                            Bs. {Number(s.net_amount).toFixed(2)}
                          </strong>
                          {s.status !== 'cancelled' && (
                            <span
                              className={`admin-subtext ${
                                s.profit_estimated >= 0 ? 'sl-profit-pos' : 'sl-profit-neg'
                              }`}
                            >
                              Utilidad: Bs. {Number(s.profit_estimated).toFixed(2)}
                            </span>
                          )}
                        </td>
                        <td>
                          {s.invoice ? (
                            <>
                              <span className="admin-code-tag">{s.invoice.invoice_number}</span>
                              <span className="admin-subtext">
                                {DOC_LABELS[s.invoice.document_type] || s.invoice.document_type}
                              </span>
                            </>
                          ) : (
                            <span className="admin-subtext">Sin emitir</span>
                          )}
                        </td>
                        <td>
                          <span className={`admin-badge ${st.cls}`}>{st.label}</span>
                        </td>
                        <td>
                          <div className="admin-actions-row">
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost"
                              onClick={() => setDetailSaleId(s.id)}
                            >
                              Detalle
                            </button>
                            {s.status !== 'cancelled' && !s.invoice && (
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost"
                                onClick={() => setEmitInvoiceSale(s)}
                              >
                                Facturar
                              </button>
                            )}
                            {canReturn && (
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost"
                                onClick={() => setReturnSaleId(s.id)}
                              >
                                Devolver
                              </button>
                            )}
                            {canVoid && (
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                                onClick={() => {
                                  setVoidTarget(s);
                                  setVoidReason('');
                                }}
                              >
                                Anular
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: FACTURAS Y COMPROBANTES */}
      {activeTab === 'invoices' && (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            {loading ? (
              <div className="sl-skeleton-row" />
            ) : invoices.length === 0 ? (
              <p className="admin-empty">Aún no hay facturas ni comprobantes emitidos.</p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Comprobante</th>
                    <th>Tipo</th>
                    <th>Venta Origen</th>
                    <th>Razón Social / NIT</th>
                    <th>Sucursal</th>
                    <th>Emisión</th>
                    <th>Total</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        <span className="admin-code-tag">{inv.invoice_number}</span>
                        {inv.invoice_series && (
                          <span className="admin-subtext">Serie {inv.invoice_series}</span>
                        )}
                      </td>
                      <td>{DOC_LABELS[inv.document_type] || inv.document_type}</td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          onClick={() => setDetailSaleId(inv.sale_id)}
                        >
                          {inv.sale_number}
                        </button>
                      </td>
                      <td>
                        <strong>{inv.customer_legal_name}</strong>
                        <span className="admin-subtext">NIT/CI: {inv.customer_tax_id || '0'}</span>
                      </td>
                      <td>{inv.branch_name || '—'}</td>
                      <td>{formatDateTime(inv.issued_at)}</td>
                      <td className="admin-price-cell">Bs. {Number(inv.total_amount).toFixed(2)}</td>
                      <td>
                        <span
                          className={`admin-badge ${
                            inv.status === 'issued' ? 'sl-badge-completed' : 'sl-badge-cancelled'
                          }`}
                        >
                          {inv.status === 'issued' ? 'Emitida' : 'Anulada'}
                        </span>
                      </td>
                      <td>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => setDetailSaleId(inv.sale_id)}
                          >
                            Ver / Imprimir
                          </button>
                          {inv.status === 'issued' && (
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                              disabled={saving}
                              onClick={() => handleVoidInvoiceFromTable(inv.id)}
                            >
                              Anular
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: DEVOLUCIONES Y CAMBIOS */}
      {activeTab === 'returns' && (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            {loading ? (
              <div className="sl-skeleton-row" />
            ) : returnsList.length === 0 ? (
              <p className="admin-empty">No hay devoluciones ni cambios registrados.</p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Nº Devolución</th>
                    <th>Venta / Cliente</th>
                    <th>Sucursal</th>
                    <th>Tipo / Reembolso</th>
                    <th>Prendas</th>
                    <th>Motivo</th>
                    <th>Total Devuelto</th>
                  </tr>
                </thead>
                <tbody>
                  {returnsList.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span className="admin-code-tag">{r.return_number}</span>
                        <span className="admin-subtext">{formatDateTime(r.returned_at)}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          onClick={() => setDetailSaleId(r.sale_id)}
                        >
                          {r.sale_number}
                        </button>
                        <span className="admin-subtext">{r.customer_name}</span>
                      </td>
                      <td>
                        <strong>{r.branch_name}</strong>
                        <span className="admin-subtext">{r.warehouse_name}</span>
                      </td>
                      <td>
                        <strong>{RETURN_TYPE_LABELS[r.return_type] || r.return_type}</strong>
                        <span className="admin-subtext">
                          {REFUND_METHOD_LABELS[r.refund_method] || r.refund_method}
                        </span>
                      </td>
                      <td>
                        <strong>{r.units_count} u.</strong>
                        <span className="admin-subtext">Reingresadas: {r.restocked_units} u.</span>
                      </td>
                      <td>{r.reason}</td>
                      <td className="admin-price-cell">
                        Bs. {Number(r.total_refund_amount).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB 4: MÉTODOS DE PAGO */}
      {activeTab === 'payment-methods' && (
        <section className="admin-panel">
          <form className="sl-inline-pm-form" onSubmit={handleAddPaymentMethod}>
            <div className="admin-field">
              <label>Código *</label>
              <input
                className="admin-input"
                value={pmCode}
                onChange={(e) => setPmCode(e.target.value)}
                placeholder="Ej. QR_BNB"
                required
              />
            </div>
            <div className="admin-field">
              <label>Nombre del Método *</label>
              <input
                className="admin-input"
                value={pmName}
                onChange={(e) => setPmName(e.target.value)}
                placeholder="Ej. QR Banco Ganadero"
                required
              />
            </div>
            <div className="admin-field">
              <label>Categoría *</label>
              <CustomSelect value={pmType} onChange={setPmType} options={METHOD_TYPE_OPTIONS} />
            </div>
            <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
              + Agregar Método
            </button>
          </form>

          <div className="admin-table-wrap">
            {loading ? (
              <div className="sl-skeleton-row" />
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Método de Pago</th>
                    <th>Tipo</th>
                    <th>Transacciones</th>
                    <th>Volumen Procesado</th>
                    <th>Estado</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {paymentMethods.map((pm) => (
                    <tr key={pm.id}>
                      <td>
                        <span className="admin-code-tag">{pm.code}</span>
                      </td>
                      <td>
                        <strong>{pm.name}</strong>
                      </td>
                      <td>
                        {METHOD_TYPE_OPTIONS.find((o) => o.value === pm.method_type)?.label ||
                          pm.method_type}
                      </td>
                      <td>{pm.tx_count}</td>
                      <td className="admin-price-cell">Bs. {Number(pm.total_amount).toFixed(2)}</td>
                      <td>
                        <span className={`admin-badge ${pm.is_active ? 'sl-badge-completed' : 'admin-badge-muted'}`}>
                          {pm.is_active ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          disabled={saving}
                          onClick={() => handleTogglePaymentMethod(pm)}
                        >
                          {pm.is_active ? 'Desactivar' : 'Activar'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* Modales */}
      <AdminSaleFormModal
        isOpen={createOpen}
        meta={meta}
        onClose={() => setCreateOpen(false)}
        onCreated={() => refreshActiveTab()}
      />

      <SaleDetailModal
        saleId={detailSaleId}
        onClose={() => setDetailSaleId(null)}
        onOpenEmitInvoice={(s) => setEmitInvoiceSale(s)}
        onOpenReturn={(id) => setReturnSaleId(id)}
        onOpenVoid={(s) => {
          setVoidTarget(s);
          setVoidReason('');
        }}
        onUpdated={() => refreshActiveTab()}
      />

      <EmitInvoiceModal
        sale={emitInvoiceSale}
        onClose={() => setEmitInvoiceSale(null)}
        onEmitted={() => {
          refreshActiveTab();
          if (detailSaleId) {
            const current = detailSaleId;
            setDetailSaleId(null);
            setTimeout(() => setDetailSaleId(current), 50);
          }
        }}
      />

      <SaleReturnModal
        saleId={returnSaleId}
        onClose={() => setReturnSaleId(null)}
        onReturned={() => {
          refreshActiveTab();
          if (detailSaleId) {
            const current = detailSaleId;
            setDetailSaleId(null);
            setTimeout(() => setDetailSaleId(current), 50);
          }
        }}
      />

      {/* Modal de Anulación con Motivo Obligatorio */}
      <BaseModal
        isOpen={!!voidTarget}
        onClose={() => setVoidTarget(null)}
        eyebrow={voidTarget?.sale_number}
        title="Anular Venta Completa"
        size="md"
        footer={
          <>
            <button
              type="button"
              className="admin-btn"
              onClick={() => setVoidTarget(null)}
              disabled={saving}
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="void-sale-form"
              className="admin-btn admin-btn-danger"
              disabled={saving || voidReason.trim().length < 3}
            >
              {saving ? 'Anulando...' : 'Confirmar Anulación'}
            </button>
          </>
        }
      >
        <form id="void-sale-form" className="admin-form" onSubmit={handleConfirmVoid}>
          <div className="admin-alert">
            Al anular la venta <strong>{voidTarget?.sale_number}</strong> se reingresarán todas las
            prendas al inventario, se revertirán puntos/crédito en tienda usados, se cancelarán
            comisiones pendientes y se anularán las facturas emitidas.
          </div>
          <div className="admin-field">
            <label>Motivo de Anulación *</label>
            <textarea
              className="admin-textarea"
              rows="3"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Ej. Error de digitación en caja, cliente desistió antes del despacho..."
              required
            />
          </div>
        </form>
      </BaseModal>
    </>
  );
}
