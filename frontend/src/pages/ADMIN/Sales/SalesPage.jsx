import { useEffect, useState } from 'react';
import ConfirmModal from '../../../components/ConfirmModal';
import CustomSelect from '../../../components/CustomSelect';
import { saleService } from '../../../services/admin/saleService';
import InvoiceIssueModal from './InvoiceIssueModal';
import SaleDetailModal from './SaleDetailModal';
import SaleReturnModal from './SaleReturnModal';
import {
  DOCUMENT_TYPE_LABELS,
  formatDateTime,
  formatMoney,
  INVOICE_STATUS_LABELS,
  REFUND_METHOD_LABELS,
  RETURN_TYPE_LABELS,
  SALE_CHANNEL_LABELS,
  SALE_STATUS_LABELS,
} from './saleHelpers';
import './sales.css';

export default function SalesPage({ onNavigate }) {
  const [activeTab, setActiveTab] = useState('sales'); // 'sales' | 'invoices' | 'returns'
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [meta, setMeta] = useState({
    branches: [],
    payment_methods: [],
    employees: [],
    channels: [],
    statuses: [],
  });

  const [sales, setSales] = useState([]);
  const [stats, setStats] = useState({
    total_sales_count: 0,
    completed_revenue: 0,
    today_revenue: 0,
    average_ticket: 0,
    total_discounts: 0,
    invoices_issued_count: 0,
    returns_count: 0,
    total_refunded_amount: 0,
  });

  const [invoices, setInvoices] = useState([]);
  const [invoiceSummary, setInvoiceSummary] = useState({
    total_count: 0,
    issued_count: 0,
    voided_count: 0,
    total_invoiced_amount: 0,
  });

  const [returnsList, setReturnsList] = useState([]);
  const [returnsSummary, setReturnsSummary] = useState({
    total_count: 0,
    total_refunded: 0,
    restocked_units: 0,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Filtros Ventas
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Filtros Facturas
  const [invSearch, setInvSearch] = useState('');
  const [invBranchId, setInvBranchId] = useState('');
  const [invType, setInvType] = useState('');
  const [invStatus, setInvStatus] = useState('');

  // Filtros Devoluciones
  const [retSearch, setRetSearch] = useState('');
  const [retBranchId, setRetBranchId] = useState('');
  const [retType, setRetType] = useState('');

  // Modales
  const [detailModal, setDetailModal] = useState({ id: null, tab: 'detail' });
  const [invoiceSaleTarget, setInvoiceSaleTarget] = useState(null);
  const [returnSaleTarget, setReturnSaleTarget] = useState(null);
  const [voidInvoiceTarget, setVoidInvoiceTarget] = useState(null);

  const loadMeta = async () => {
    try {
      const res = await saleService.getMeta();
      if (res.data) setMeta(res.data);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los catálogos.');
    }
  };

  const loadSales = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await saleService.getAll({
        search: search.trim(),
        branch_id: branchId,
        status,
        sale_channel: channel,
        payment_method_id: paymentMethodId,
        date_from: dateFrom,
        date_to: dateTo,
      });
      setSales(res.data?.items || []);
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las ventas.');
    } finally {
      setLoading(false);
    }
  };

  const loadInvoices = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await saleService.getInvoices({
        search: invSearch.trim(),
        branch_id: invBranchId,
        document_type: invType,
        status: invStatus,
      });
      setInvoices(res.data?.items || []);
      if (res.data?.summary) setInvoiceSummary(res.data.summary);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los comprobantes.');
    } finally {
      setLoading(false);
    }
  };

  const loadReturns = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await saleService.getReturns({
        search: retSearch.trim(),
        branch_id: retBranchId,
        return_type: retType,
      });
      setReturnsList(res.data?.items || []);
      if (res.data?.summary) setReturnsSummary(res.data.summary);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las devoluciones.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    if (activeTab === 'sales') loadSales();
  }, [activeTab, branchId, status, channel, paymentMethodId, dateFrom, dateTo]);

  useEffect(() => {
    if (activeTab === 'invoices') loadInvoices();
  }, [activeTab, invBranchId, invType, invStatus]);

  useEffect(() => {
    if (activeTab === 'returns') loadReturns();
  }, [activeTab, retBranchId, retType]);

  const showToast = (msg) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  const handleOpenReturnFromTable = async (saleId) => {
    try {
      const res = await saleService.getDetail(saleId);
      setReturnSaleTarget(res.data);
    } catch (err) {
      setError(err.message || 'No se pudo cargar la venta para devolución.');
    }
  };

  const handleVoidInvoice = async (inv) => {
    if (!inv) return;
    setError('');
    try {
      await saleService.voidInvoice(inv.id);
      showToast(`Comprobante ${inv.invoice_number} anulado.`);
      loadInvoices();
      loadSales();
    } catch (err) {
      setError(err.message || 'No se pudo anular el comprobante.');
    }
  };

  const clearSalesFilters = () => {
    setSearch('');
    setBranchId('');
    setStatus('');
    setChannel('');
    setPaymentMethodId('');
    setDateFrom('');
    setDateTo('');
  };

  return (
    <section className="admin-panel">
      <header className="admin-header">
        <div>
          <h1>Ventas y Facturas</h1>
          <p>
            Historial de ventas por sucursal, pagos mixtos, comprobantes imprimibles, devoluciones y anulaciones.
          </p>
        </div>
        <div className="admin-actions-row">
          <button
            type="button"
            className="admin-btn"
            onClick={() => {
              if (activeTab === 'sales') loadSales();
              if (activeTab === 'invoices') loadInvoices();
              if (activeTab === 'returns') loadReturns();
            }}
            disabled={loading}
          >
            Actualizar
          </button>
          {onNavigate && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => onNavigate('pos.sell')}
            >
              Ir al POS
            </button>
          )}
        </div>
      </header>

      {/* KPIs */}
      <div className="admin-kpi-grid">
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Ingresos Completados</span>
          <strong className="admin-kpi-value">{formatMoney(stats.completed_revenue)}</strong>
          <span className="admin-subtext">Ticket prom.: {formatMoney(stats.average_ticket)}</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Ventas de Hoy</span>
          <strong className="admin-kpi-value">{formatMoney(stats.today_revenue)}</strong>
          <span className="admin-subtext">{stats.total_sales_count} venta(s) en total</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Comprobantes Emitidos</span>
          <strong className="admin-kpi-value">{stats.invoices_issued_count}</strong>
          <span className="admin-subtext">Descuentos: {formatMoney(stats.total_discounts)}</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Devoluciones</span>
          <strong className="admin-kpi-value">{stats.returns_count}</strong>
          <span className="admin-subtext">Reembolsado: {formatMoney(stats.total_refunded_amount)}</span>
        </div>
      </div>

      {error && <div className="admin-alert">{error}</div>}
      {successMsg && <div className="sal-alert-success">{successMsg}</div>}

      {/* TABS */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'sales' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('sales')}
        >
          Ventas ({stats.total_sales_count})
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'invoices' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('invoices')}
        >
          Facturas y Comprobantes ({stats.invoices_issued_count})
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'returns' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('returns')}
        >
          Devoluciones y Cambios ({stats.returns_count})
        </button>
      </div>

      {/* ---------------- TAB 1: VENTAS ---------------- */}
      {activeTab === 'sales' && (
        <div className="admin-panel">
          <div className="sal-section">
            <div className="sal-dates-row">
              <div className="admin-field" style={{ flex: 1, minWidth: '220px' }}>
                <label>Buscar (VTA-, cliente, NIT/CI, SKU o factura)</label>
                <input
                  className="admin-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadSales();
                  }}
                  placeholder="Ej. VTA-00001, SIN NOMBRE, P0001..."
                />
              </div>
              <div className="admin-actions-row">
                <button type="button" className="admin-btn admin-btn-sm" onClick={loadSales}>
                  Buscar
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() => setFiltersOpen((prev) => !prev)}
                >
                  {filtersOpen ? 'Ocultar Filtros' : 'Más Filtros'}
                </button>
              </div>
            </div>

            {filtersOpen && (
              <>
                <div className="sal-toolbar-4">
                  <div className="admin-field">
                    <label>Sucursal</label>
                    <CustomSelect
                      value={branchId}
                      onChange={setBranchId}
                      placeholder="Todas"
                      options={[
                        { value: '', label: 'Todas las sucursales' },
                        ...(meta.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                      ]}
                    />
                  </div>
                  <div className="admin-field">
                    <label>Estado</label>
                    <CustomSelect
                      value={status}
                      onChange={setStatus}
                      placeholder="Todos"
                      options={[{ value: '', label: 'Todos los estados' }, ...(meta.statuses || [])]}
                    />
                  </div>
                  <div className="admin-field">
                    <label>Canal</label>
                    <CustomSelect
                      value={channel}
                      onChange={setChannel}
                      placeholder="Todos"
                      options={[{ value: '', label: 'Todos los canales' }, ...(meta.channels || [])]}
                    />
                  </div>
                  <div className="admin-field">
                    <label>Método de pago</label>
                    <CustomSelect
                      value={paymentMethodId}
                      onChange={setPaymentMethodId}
                      placeholder="Todos"
                      options={[
                        { value: '', label: 'Todos los métodos' },
                        ...(meta.payment_methods || []).map((m) => ({ value: String(m.id), label: m.name })),
                      ]}
                    />
                  </div>
                </div>

                <div className="sal-dates-row">
                  <div className="sal-dates-group">
                    <div className="admin-field">
                      <label>Desde</label>
                      <input type="date" className="admin-input" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
                    </div>
                    <div className="admin-field">
                      <label>Hasta</label>
                      <input type="date" className="admin-input" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
                    </div>
                  </div>
                  <button type="button" className="admin-btn admin-btn-sm admin-btn-ghost-danger" onClick={clearSalesFilters}>
                    Limpiar filtros
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Vista Escritorio */}
          <div className="admin-table-wrap sal-desktop-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Venta</th>
                  <th>Cliente / NIT</th>
                  <th>Canal / Sucursal</th>
                  <th>Pagos</th>
                  <th>Total</th>
                  <th>Comprobante</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={8} className="admin-empty">Cargando ventas...</td>
                  </tr>
                ) : sales.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="admin-empty">
                      No se encontraron ventas con los filtros actuales.
                    </td>
                  </tr>
                ) : (
                  sales.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <span className="admin-code-tag">{s.sale_number}</span>
                        <span className="admin-subtext">{formatDateTime(s.sold_at)}</span>
                      </td>
                      <td>
                        <strong>{s.customer_name_snapshot}</strong>
                        <span className="admin-subtext">
                          {s.customer_tax_id_snapshot ? `NIT/CI: ${s.customer_tax_id_snapshot}` : `${s.units_count} prenda(s)`}
                        </span>
                      </td>
                      <td>
                        <span className="sal-channel-badge">
                          {SALE_CHANNEL_LABELS[s.sale_channel] || s.sale_channel}
                        </span>
                        <span className="admin-subtext">{s.branch?.name}</span>
                      </td>
                      <td>
                        <div className="sal-payment-chips">
                          {(s.payments || []).map((p) => (
                            <span key={p.id} className="sal-payment-chip">
                              {p.name}: {formatMoney(p.amount)}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span className="admin-price-cell">{formatMoney(s.total_amount)}</span>
                        {s.discount_total > 0 && (
                          <span className="admin-subtext" style={{ color: '#2c663d' }}>
                            Desc: -{formatMoney(s.discount_total)}
                          </span>
                        )}
                      </td>
                      <td>
                        {s.invoice ? (
                          <div>
                            <span className="admin-code-tag">{s.invoice.invoice_number}</span>
                            <span className="admin-subtext">
                              {INVOICE_STATUS_LABELS[s.invoice.status] || s.invoice.status}
                            </span>
                          </div>
                        ) : (
                          <span className="admin-subtext">Sin factura</span>
                        )}
                      </td>
                      <td>
                        <span className={`sal-status-pill is-${s.status}`}>
                          {SALE_STATUS_LABELS[s.status] || s.status}
                        </span>
                      </td>
                      <td>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => setDetailModal({ id: s.id, tab: 'detail' })}
                          >
                            Ver
                          </button>
                          {!s.invoice && s.status !== 'cancelled' && (
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost"
                              onClick={() => setInvoiceSaleTarget(s)}
                            >
                              Facturar
                            </button>
                          )}
                          {(s.status === 'completed' || s.status === 'partial_refund') && (
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                              onClick={() => handleOpenReturnFromTable(s.id)}
                            >
                              Devolver
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Vista Móvil (Tarjetas) */}
          <div className="sal-mobile-list">
            {loading ? (
              <p className="admin-empty">Cargando ventas...</p>
            ) : sales.length === 0 ? (
              <p className="admin-empty">No se encontraron ventas.</p>
            ) : (
              sales.map((s) => (
                <article key={s.id} className="sal-mobile-card">
                  <div className="sal-mobile-card-top">
                    <div>
                      <span className="admin-code-tag">{s.sale_number}</span>
                      <strong style={{ display: 'block', marginTop: '0.15rem' }}>
                        {s.customer_name_snapshot}
                      </strong>
                    </div>
                    <span className={`sal-status-pill is-${s.status}`}>
                      {SALE_STATUS_LABELS[s.status] || s.status}
                    </span>
                  </div>

                  <div className="sal-mobile-card-grid">
                    <div>
                      <small>Total</small>
                      <strong>{formatMoney(s.total_amount)}</strong>
                    </div>
                    <div>
                      <small>Fecha</small>
                      <span>{formatDateTime(s.sold_at)}</span>
                    </div>
                    <div>
                      <small>Sucursal / Canal</small>
                      <span>{s.branch?.name} · {SALE_CHANNEL_LABELS[s.sale_channel] || s.sale_channel}</span>
                    </div>
                    <div>
                      <small>Comprobante</small>
                      <span>{s.invoice ? s.invoice.invoice_number : 'Sin factura'}</span>
                    </div>
                  </div>

                  <div className="sal-payment-chips">
                    {(s.payments || []).map((p) => (
                      <span key={p.id} className="sal-payment-chip">
                        {p.name}: {formatMoney(p.amount)}
                      </span>
                    ))}
                  </div>

                  <div className="sal-mobile-card-actions">
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => setDetailModal({ id: s.id, tab: 'detail' })}
                    >
                      Ver Detalle
                    </button>
                    {!s.invoice && s.status !== 'cancelled' && (
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        onClick={() => setInvoiceSaleTarget(s)}
                      >
                        Facturar
                      </button>
                    )}
                    {(s.status === 'completed' || s.status === 'partial_refund') && (
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                        onClick={() => handleOpenReturnFromTable(s.id)}
                      >
                        Devolver
                      </button>
                    )}
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* ---------------- TAB 2: FACTURAS Y COMPROBANTES ---------------- */}
      {activeTab === 'invoices' && (
        <div className="admin-panel">
          <div className="sal-section">
            <div className="sal-toolbar-4">
              <div className="admin-field">
                <label>Buscar (número, razón social, NIT o venta)</label>
                <input
                  className="admin-input"
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadInvoices();
                  }}
                  placeholder="Ej. FAC-000001..."
                />
              </div>
              <div className="admin-field">
                <label>Sucursal</label>
                <CustomSelect
                  value={invBranchId}
                  onChange={setInvBranchId}
                  placeholder="Todas"
                  options={[
                    { value: '', label: 'Todas las sucursales' },
                    ...(meta.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Tipo</label>
                <CustomSelect
                  value={invType}
                  onChange={setInvType}
                  placeholder="Todos"
                  options={[
                    { value: '', label: 'Todos' },
                    { value: 'invoice', label: 'Factura' },
                    { value: 'receipt', label: 'Recibo / Nota' },
                    { value: 'credit_note', label: 'Nota de crédito' },
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Estado</label>
                <CustomSelect
                  value={invStatus}
                  onChange={setInvStatus}
                  placeholder="Todos"
                  options={[
                    { value: '', label: 'Todos' },
                    { value: 'issued', label: 'Emitido' },
                    { value: 'voided', label: 'Anulado' },
                  ]}
                />
              </div>
            </div>
            <div className="sal-section-hint">
              Emitidos: <strong>{invoiceSummary.issued_count}</strong> · Anulados:{' '}
              <strong>{invoiceSummary.voided_count}</strong> · Total facturado:{' '}
              <strong>{formatMoney(invoiceSummary.total_invoiced_amount)}</strong>
            </div>
          </div>

          <div className="admin-table-wrap sal-desktop-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Comprobante</th>
                  <th>Venta</th>
                  <th>Razón Social / NIT</th>
                  <th>Sucursal</th>
                  <th>Total</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">Cargando comprobantes...</td>
                  </tr>
                ) : invoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">No hay comprobantes emitidos aún.</td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        <span className="admin-code-tag">{inv.invoice_number}</span>
                        <span className="admin-subtext">
                          {DOCUMENT_TYPE_LABELS[inv.document_type] || inv.document_type} · {formatDateTime(inv.issued_at)}
                        </span>
                      </td>
                      <td>
                        <span className="admin-code-tag">{inv.sale_number}</span>
                      </td>
                      <td>
                        <strong>{inv.customer_legal_name}</strong>
                        <span className="admin-subtext">NIT/CI: {inv.customer_tax_id || '0'}</span>
                      </td>
                      <td>{inv.branch_name || '—'}</td>
                      <td className="admin-price-cell">{formatMoney(inv.total_amount)}</td>
                      <td>
                        <span className={`sal-status-pill is-${inv.status}`}>
                          {INVOICE_STATUS_LABELS[inv.status] || inv.status}
                        </span>
                      </td>
                      <td>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => setDetailModal({ id: inv.sale_id, tab: 'receipt' })}
                          >
                            Imprimir
                          </button>
                          {inv.status === 'issued' && (
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                              onClick={() => setVoidInvoiceTarget(inv)}
                            >
                              Anular
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="sal-mobile-list">
            {invoices.length === 0 ? (
              <p className="admin-empty">No hay comprobantes emitidos.</p>
            ) : (
              invoices.map((inv) => (
                <article key={inv.id} className="sal-mobile-card">
                  <div className="sal-mobile-card-top">
                    <div>
                      <span className="admin-code-tag">{inv.invoice_number}</span>
                      <strong style={{ display: 'block' }}>{inv.customer_legal_name}</strong>
                    </div>
                    <span className={`sal-status-pill is-${inv.status}`}>
                      {INVOICE_STATUS_LABELS[inv.status] || inv.status}
                    </span>
                  </div>
                  <div className="sal-mobile-card-grid">
                    <div>
                      <small>Total</small>
                      <strong>{formatMoney(inv.total_amount)}</strong>
                    </div>
                    <div>
                      <small>Venta</small>
                      <span>{inv.sale_number}</span>
                    </div>
                  </div>
                  <div className="sal-mobile-card-actions">
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => setDetailModal({ id: inv.sale_id, tab: 'receipt' })}
                    >
                      Ver / Imprimir
                    </button>
                    {inv.status === 'issued' && (
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                        onClick={() => setVoidInvoiceTarget(inv)}
                      >
                        Anular
                      </button>
                    )}
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* ---------------- TAB 3: DEVOLUCIONES Y CAMBIOS ---------------- */}
      {activeTab === 'returns' && (
        <div className="admin-panel">
          <div className="sal-section">
            <div className="sal-toolbar-3">
              <div className="admin-field">
                <label>Buscar (DEV-, venta, cliente o motivo)</label>
                <input
                  className="admin-input"
                  value={retSearch}
                  onChange={(e) => setRetSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadReturns();
                  }}
                  placeholder="Ej. DEV-00001, talla..."
                />
              </div>
              <div className="admin-field">
                <label>Sucursal</label>
                <CustomSelect
                  value={retBranchId}
                  onChange={setRetBranchId}
                  placeholder="Todas"
                  options={[
                    { value: '', label: 'Todas las sucursales' },
                    ...(meta.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Tipo</label>
                <CustomSelect
                  value={retType}
                  onChange={setRetType}
                  placeholder="Todos"
                  options={[
                    { value: '', label: 'Todos los tipos' },
                    { value: 'refund', label: 'Reembolso' },
                    { value: 'exchange', label: 'Cambio' },
                    { value: 'store_credit', label: 'Crédito en tienda' },
                  ]}
                />
              </div>
            </div>
            <div className="sal-section-hint">
              Total devoluciones: <strong>{returnsSummary.total_count}</strong> · Reembolsado:{' '}
              <strong>{formatMoney(returnsSummary.total_refunded)}</strong> · Prendas reingresadas:{' '}
              <strong>{returnsSummary.restocked_units}</strong>
            </div>
          </div>

          <div className="admin-table-wrap sal-desktop-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Devolución</th>
                  <th>Venta Origen</th>
                  <th>Cliente</th>
                  <th>Tipo / Método</th>
                  <th>Prendas</th>
                  <th>Monto</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">Cargando devoluciones...</td>
                  </tr>
                ) : returnsList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">No hay devoluciones ni cambios registrados.</td>
                  </tr>
                ) : (
                  returnsList.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span className="admin-code-tag">{r.return_number}</span>
                        <span className="admin-subtext">{formatDateTime(r.returned_at)}</span>
                      </td>
                      <td>
                        <span className="admin-code-tag">{r.sale_number}</span>
                        <span className="admin-subtext">{r.branch_name}</span>
                      </td>
                      <td>
                        <strong>{r.customer_name}</strong>
                        {r.reason && <span className="admin-subtext">{r.reason}</span>}
                      </td>
                      <td>
                        <span className="sal-channel-badge">
                          {RETURN_TYPE_LABELS[r.return_type] || r.return_type}
                        </span>
                        <span className="admin-subtext">
                          {REFUND_METHOD_LABELS[r.refund_method] || r.refund_method}
                        </span>
                      </td>
                      <td>
                        {r.units_count} u. ({r.restocked_units} reingresadas)
                      </td>
                      <td className="admin-price-cell" style={{ color: 'var(--admin-danger)' }}>
                        -{formatMoney(r.total_refund_amount)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          onClick={() => setDetailModal({ id: r.sale_id, tab: 'returns' })}
                        >
                          Ver Venta
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="sal-mobile-list">
            {returnsList.length === 0 ? (
              <p className="admin-empty">No hay devoluciones registradas.</p>
            ) : (
              returnsList.map((r) => (
                <article key={r.id} className="sal-mobile-card">
                  <div className="sal-mobile-card-top">
                    <div>
                      <span className="admin-code-tag">{r.return_number}</span>
                      <strong style={{ display: 'block' }}>{r.customer_name}</strong>
                    </div>
                    <strong style={{ color: 'var(--admin-danger)' }}>
                      -{formatMoney(r.total_refund_amount)}
                    </strong>
                  </div>
                  <div className="sal-mobile-card-grid">
                    <div>
                      <small>Venta</small>
                      <span>{r.sale_number}</span>
                    </div>
                    <div>
                      <small>Tipo</small>
                      <span>{RETURN_TYPE_LABELS[r.return_type]}</span>
                    </div>
                  </div>
                  <div className="sal-mobile-card-actions">
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => setDetailModal({ id: r.sale_id, tab: 'returns' })}
                    >
                      Ver Venta
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* MODALES */}
      <SaleDetailModal
        saleId={detailModal.id}
        initialTab={detailModal.tab}
        onClose={() => setDetailModal({ id: null, tab: 'detail' })}
        onMutated={() => {
          loadSales();
          if (activeTab === 'invoices') loadInvoices();
          if (activeTab === 'returns') loadReturns();
        }}
        onOpenInvoiceModal={(saleObj) => setInvoiceSaleTarget(saleObj)}
        onOpenReturnModal={(saleObj) => setReturnSaleTarget(saleObj)}
      />

      <InvoiceIssueModal
        isOpen={Boolean(invoiceSaleTarget)}
        sale={invoiceSaleTarget}
        onClose={() => setInvoiceSaleTarget(null)}
        onIssued={(inv) => {
          showToast(`Comprobante ${inv?.invoice_number || ''} emitido.`);
          loadSales();
          if (activeTab === 'invoices') loadInvoices();
          if (detailModal.id) {
            setDetailModal((prev) => ({ id: prev.id, tab: 'receipt' }));
          }
        }}
      />

      <SaleReturnModal
        isOpen={Boolean(returnSaleTarget)}
        sale={returnSaleTarget}
        onClose={() => setReturnSaleTarget(null)}
        onCreated={(data) => {
          showToast(`Devolución ${data?.return?.return_number || ''} registrada.`);
          loadSales();
          if (activeTab === 'returns') loadReturns();
          if (detailModal.id) {
            setDetailModal({ id: detailModal.id, tab: 'returns' });
          }
        }}
      />

      <ConfirmModal
        isOpen={Boolean(voidInvoiceTarget)}
        onClose={() => setVoidInvoiceTarget(null)}
        eyebrow="Facturación"
        title="¿Anular comprobante?"
        message={`¿Seguro que deseas anular el comprobante "${voidInvoiceTarget?.invoice_number || ''}"? Esta acción no anula la venta ni modifica el inventario.`}
        confirmLabel="Anular Comprobante"
        variant="danger"
        onConfirm={() => handleVoidInvoice(voidInvoiceTarget)}
      />
    </section>
  );
}
