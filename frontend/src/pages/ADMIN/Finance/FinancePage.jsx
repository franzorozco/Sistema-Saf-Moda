import { useEffect, useMemo, useState } from 'react';
import ConfirmModal from '../../../components/ConfirmModal';
import CustomSelect from '../../../components/CustomSelect';
import { financeService } from '../../../services/admin/financeService';
import ExpenseCategoriesModal from './ExpenseCategoriesModal';
import ExpenseFormModal from './ExpenseFormModal';
import './finance.css';

function isoDateOffset(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function firstDayOfMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' });
}

const EMPTY_OVERVIEW = {
  pnl: {
    gross_merchandise_sales: 0,
    discounts_total: 0,
    returns_total: 0,
    net_merchandise_sales: 0,
    sales_paid_liquid: 0,
    sales_paid_gift_card: 0,
    sales_paid_store_credit: 0,
    cogs: 0,
    gross_profit: 0,
    gross_margin_pct: 0,
    operating_expenses: 0,
    commissions_total: 0,
    net_operating_profit: 0,
    net_margin_pct: 0,
  },
  cashflow: {
    inflows: {
      liquid_sales: 0,
      gift_cards_sold: 0,
      active_layaway_deposits: 0,
      total_inflows: 0,
    },
    outflows: {
      operating_expenses: 0,
      supplier_purchases_paid: 0,
      cash_refunds: 0,
      commissions_paid: 0,
      total_outflows: 0,
    },
    net_cashflow: 0,
    by_payment_method: [],
  },
  gift_cards_reconciliation: {
    sold_count: 0,
    sold_amount: 0,
    redeemed_sales_count: 0,
    redeemed_amount: 0,
    active_liability_count: 0,
    active_liability_balance: 0,
    sold_list: [],
    redeemed_sales_list: [],
  },
  discounts_summary: {
    total_discounts: 0,
    discount_rate_pct: 0,
    manual_discounts: 0,
    campaign_discounts: 0,
    by_campaign: [],
  },
  liabilities: {
    gift_cards_balance: 0,
    customer_store_credit: 0,
    active_layaways_deposits: 0,
    total_customer_liabilities: 0,
  },
  by_branch: [],
  expenses_by_category: [],
  ledger: [],
};

export default function FinancePage() {
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'reconciliation' | 'expenses' | 'ledger' | 'sessions'
  const [meta, setMeta] = useState({
    branches: [],
    payment_methods: [],
    expense_categories: [],
  });

  // Filtros globales de fecha y sucursal
  const [branchId, setBranchId] = useState('');
  const [datePreset, setDatePreset] = useState('month');
  const [dateFrom, setDateFrom] = useState(firstDayOfMonth());
  const [dateTo, setDateTo] = useState(isoDateOffset(0));

  // Datos
  const [overview, setOverview] = useState(EMPTY_OVERVIEW);
  const [expenses, setExpenses] = useState([]);
  const [expenseStats, setExpenseStats] = useState({ count: 0, total_amount: 0 });
  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseCatFilter, setExpenseCatFilter] = useState('');

  const [ledgerTypeFilter, setLedgerTypeFilter] = useState('all'); // 'all' | 'in' | 'out' | 'gc' | 'noncash'
  const [sessions, setSessions] = useState([]);
  const [sessionStats, setSessionStats] = useState({
    total: 0,
    open_count: 0,
    closed_count: 0,
    total_difference: 0,
  });

  // Modales
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [deleteExpenseTarget, setDeleteExpenseTarget] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadMeta = async () => {
    try {
      const res = await financeService.getMeta();
      setMeta(res.data || { branches: [], payment_methods: [], expense_categories: [] });
    } catch (err) {
      setError(err.message);
    }
  };

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await financeService.getOverview({
        branch_id: branchId,
        date_from: dateFrom,
        date_to: dateTo,
      });
      setOverview(res.data || EMPTY_OVERVIEW);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadExpenses = async () => {
    setLoading(true);
    setError('');
    try {
      const [expRes, ovRes] = await Promise.all([
        financeService.getExpenses({
          search: expenseSearch.trim(),
          branch_id: branchId,
          expense_category_id: expenseCatFilter,
          date_from: dateFrom,
          date_to: dateTo,
        }),
        financeService.getOverview({ branch_id: branchId, date_from: dateFrom, date_to: dateTo }),
      ]);
      setExpenses(expRes.data?.items || []);
      if (expRes.data?.stats) setExpenseStats(expRes.data.stats);
      if (ovRes.data) setOverview(ovRes.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadSessions = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await financeService.getCashSessions({
        branch_id: branchId,
        date_from: dateFrom,
        date_to: dateTo,
      });
      setSessions(res.data?.items || []);
      if (res.data?.stats) setSessionStats(res.data.stats);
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
    if (activeTab === 'expenses') loadExpenses();
    else if (activeTab === 'sessions') loadSessions();
    else loadOverview();
  };

  useEffect(() => {
    refreshActiveTab();
  }, [activeTab, branchId, dateFrom, dateTo, expenseCatFilter]);

  const applyPreset = (preset) => {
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

  const filteredLedger = useMemo(() => {
    const list = overview.ledger || [];
    if (ledgerTypeFilter === 'all') return list;
    if (ledgerTypeFilter === 'in') return list.filter((l) => l.direction === 'in');
    if (ledgerTypeFilter === 'out') return list.filter((l) => l.direction === 'out');
    if (ledgerTypeFilter === 'gc') return list.filter((l) => l.type === 'gift_card_sold');
    if (ledgerTypeFilter === 'noncash') return list.filter((l) => !l.affects_cash);
    return list;
  }, [overview.ledger, ledgerTypeFilter]);

  const handleExportLedgerCsv = () => {
    if (filteredLedger.length === 0) return;
    const headers = ['Fecha', 'Concepto', 'Referencia', 'Sucursal', 'Detalle', 'Metodo', 'Afecta Caja', 'Tipo', 'Monto'];
    const rows = filteredLedger.map((r) => [
      formatDateTime(r.date),
      r.category_label,
      r.reference,
      r.branch_name,
      r.description,
      r.payment_method,
      r.affects_cash ? 'Si' : 'No (Canje)',
      r.direction === 'in' ? 'Entrada' : r.direction === 'out' ? 'Salida' : 'Informativo',
      Number(r.amount).toFixed(2),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `safmoda-tesoreria-${isoDateOffset(0)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmDeleteExpense = async () => {
    if (!deleteExpenseTarget || saving) return;
    setSaving(true);
    setError('');
    try {
      await financeService.deleteExpense(deleteExpenseTarget.id);
      setDeleteExpenseTarget(null);
      loadExpenses();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const { pnl, cashflow, gift_cards_reconciliation: gcRec, discounts_summary: discSum, liabilities } = overview;

  return (
    <>
      <header className="admin-header">
        <div>
          <h1>Finanzas y Tesorería</h1>
          <p>Estado de resultados, flujo de caja real, conciliación de Gift Cards, descuentos y gastos operativos.</p>
        </div>
        <div className="admin-actions-row">
          {activeTab === 'ledger' && (
            <button
              type="button"
              className="admin-btn"
              disabled={filteredLedger.length === 0}
              onClick={handleExportLedgerCsv}
            >
              Exportar Libro CSV
            </button>
          )}
          {activeTab === 'expenses' && (
            <button type="button" className="admin-btn" onClick={() => setCatModalOpen(true)}>
              Categorías de Gasto
            </button>
          )}
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => {
              setEditingExpense(null);
              setExpenseModalOpen(true);
            }}
          >
            + Registrar Gasto
          </button>
        </div>
      </header>

      {/* Barra global de filtros de período y sucursal */}
      <div className="fn-date-bar">
        <div className="fn-date-controls">
          <div className="admin-field">
            <label>Sucursal</label>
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
          </div>
          <div className="admin-field">
            <label>Desde</label>
            <input
              type="date"
              className="admin-input"
              value={dateFrom}
              onChange={(e) => {
                setDatePreset('custom');
                setDateFrom(e.target.value);
              }}
            />
          </div>
          <div className="admin-field">
            <label>Hasta</label>
            <input
              type="date"
              className="admin-input"
              value={dateTo}
              onChange={(e) => {
                setDatePreset('custom');
                setDateTo(e.target.value);
              }}
            />
          </div>
        </div>

        <div className="fn-date-presets">
          <button
            type="button"
            className={`fn-preset-btn ${datePreset === 'today' ? 'is-active' : ''}`}
            onClick={() => applyPreset('today')}
          >
            Hoy
          </button>
          <button
            type="button"
            className={`fn-preset-btn ${datePreset === '7d' ? 'is-active' : ''}`}
            onClick={() => applyPreset('7d')}
          >
            7 días
          </button>
          <button
            type="button"
            className={`fn-preset-btn ${datePreset === 'month' ? 'is-active' : ''}`}
            onClick={() => applyPreset('month')}
          >
            Este mes
          </button>
          <button
            type="button"
            className={`fn-preset-btn ${datePreset === 'all' ? 'is-active' : ''}`}
            onClick={() => applyPreset('all')}
          >
            Histórico completo
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'overview' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          Resumen P&amp;L y Flujo de Caja
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'reconciliation' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('reconciliation')}
        >
          Gift Cards y Descuentos
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'expenses' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('expenses')}
        >
          Gastos Operativos
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'ledger' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('ledger')}
        >
          Libro de Tesorería
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'sessions' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('sessions')}
        >
          Arqueos y Cajas
        </button>
      </div>

      {error && <div className="admin-alert">{error}</div>}

      {/* TAB 1: RESUMEN EJECUTIVO P&L Y FLUJO DE CAJA */}
      {activeTab === 'overview' && (
        <>
          <section className="admin-kpi-grid">
            {loading ? (
              <>
                <div className="fn-skeleton-kpi" />
                <div className="fn-skeleton-kpi" />
                <div className="fn-skeleton-kpi" />
                <div className="fn-skeleton-kpi" />
              </>
            ) : (
              <>
                <article className="admin-kpi-card">
                  <span className="admin-kpi-label">Flujo de Caja Neto</span>
                  <strong className="admin-kpi-value">
                    Bs. {Number(cashflow.net_cashflow).toFixed(2)}
                  </strong>
                  <span className="admin-subtext">
                    Entradas: Bs. {Number(cashflow.inflows.total_inflows).toFixed(2)} · Salidas: Bs. {Number(cashflow.outflows.total_outflows).toFixed(2)}
                  </span>
                </article>
                <article className="admin-kpi-card">
                  <span className="admin-kpi-label">Ventas Netas Mercadería</span>
                  <strong className="admin-kpi-value">
                    Bs. {Number(pnl.net_merchandise_sales).toFixed(2)}
                  </strong>
                  <span className="admin-subtext">
                    Canje Gift Cards: Bs. {Number(pnl.sales_paid_gift_card).toFixed(2)} · Desc: Bs. {Number(pnl.discounts_total).toFixed(2)}
                  </span>
                </article>
                <article className="admin-kpi-card">
                  <span className="admin-kpi-label">Gift Cards Vendidas (Separado)</span>
                  <strong className="admin-kpi-value">
                    Bs. {Number(cashflow.inflows.gift_cards_sold).toFixed(2)}
                  </strong>
                  <span className="admin-subtext">
                    {gcRec.sold_count} tarjeta(s) · Ingreso diferido
                  </span>
                </article>
                <article className="admin-kpi-card">
                  <span className="admin-kpi-label">Utilidad Neta Operativa</span>
                  <strong className="admin-kpi-value">
                    Bs. {Number(pnl.net_operating_profit).toFixed(2)}
                  </strong>
                  <span className="admin-subtext">
                    Margen bruto: {pnl.gross_margin_pct}% · Neto: {pnl.net_margin_pct}%
                  </span>
                </article>
              </>
            )}
          </section>

          <div className="fn-accounting-note">
            <strong>Criterio Contable Saf Moda:</strong> Las <strong>Gift Cards vendidas</strong> ingresan
            a caja en una línea separada y <strong>no inflan las ventas de mercadería</strong> hasta que se
            canjean por prendas. Cuando una venta se paga con <strong>Gift Card</strong> o{' '}
            <strong>Crédito en Tienda</strong>, sí cuenta como venta de mercadería en el Estado de
            Resultados, pero <strong>no vuelve a sumarse al Flujo de Caja</strong> (evitando doble conteo).
          </div>

          <div className="fn-statement-grid">
            {/* Estado de Resultados (P&L) */}
            <article className="fn-statement-card">
              <div className="fn-statement-head">
                <h3>Estado de Resultados (Mercadería)</h3>
                <span className="admin-subtext">Sin venta de Gift Cards</span>
              </div>
              <div className="fn-stmt-row">
                <span>Ventas Brutas de Mercadería</span>
                <span>Bs. {Number(pnl.gross_merchandise_sales).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-sub">
                <span>(-) Descuentos y Cupones Aplicados</span>
                <span className="fn-amt-neg">- Bs. {Number(pnl.discounts_total).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-sub">
                <span>(-) Devoluciones del Período</span>
                <span className="fn-amt-neg">- Bs. {Number(pnl.returns_total).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-divider">
                <span>(=) Ventas Netas de Mercadería</span>
                <span>Bs. {Number(pnl.net_merchandise_sales).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-sub">
                <span>· Cobradas con Efectivo / QR / Tarjeta</span>
                <span>Bs. {Number(pnl.sales_paid_liquid).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-sub">
                <span>· Pagadas con Gift Card (Canje)</span>
                <span className="fn-amt-info">Bs. {Number(pnl.sales_paid_gift_card).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-sub">
                <span>· Pagadas con Crédito en Tienda</span>
                <span className="fn-amt-info">Bs. {Number(pnl.sales_paid_store_credit).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row">
                <span>(-) Costo de Mercadería Vendida (COGS)</span>
                <span className="fn-amt-neg">- Bs. {Number(pnl.cogs).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-divider">
                <span>(=) Utilidad Bruta ({pnl.gross_margin_pct}%)</span>
                <span>Bs. {Number(pnl.gross_profit).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row">
                <span>(-) Gastos Operativos</span>
                <span className="fn-amt-neg">- Bs. {Number(pnl.operating_expenses).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row">
                <span>(-) Comisiones de Vendedores</span>
                <span className="fn-amt-neg">- Bs. {Number(pnl.commissions_total).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-total">
                <span>Utilidad Neta Operativa</span>
                <span className={pnl.net_operating_profit >= 0 ? 'fn-amt-pos' : 'fn-amt-neg'}>
                  Bs. {Number(pnl.net_operating_profit).toFixed(2)}
                </span>
              </div>
            </article>

            {/* Flujo de Caja Real (Tesorería) */}
            <article className="fn-statement-card">
              <div className="fn-statement-head">
                <h3>Flujo de Caja Real (Tesorería)</h3>
                <span className="admin-subtext">Dinero real entrante y saliente</span>
              </div>
              <div className="fn-stmt-row">
                <span>(+) Cobros Líquidos por Ventas</span>
                <span className="fn-amt-pos">Bs. {Number(cashflow.inflows.liquid_sales).toFixed(2)}</span>
              </div>
              {(cashflow.by_payment_method || []).map((pm) => (
                <div key={pm.name} className="fn-stmt-row is-sub">
                  <span>· {pm.name} ({pm.count} op.)</span>
                  <span>Bs. {Number(pm.amount).toFixed(2)}</span>
                </div>
              ))}
              <div className="fn-stmt-row is-highlight">
                <span>(+) Venta / Emisión de Gift Cards (Separado)</span>
                <span className="fn-amt-pos">+ Bs. {Number(cashflow.inflows.gift_cards_sold).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row">
                <span>(+) Adelantos de Apartados Activos</span>
                <span className="fn-amt-pos">+ Bs. {Number(cashflow.inflows.active_layaway_deposits).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-divider">
                <span>(=) Total Entradas Reales a Caja</span>
                <span className="fn-amt-pos">Bs. {Number(cashflow.inflows.total_inflows).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row">
                <span>(-) Gastos Operativos Pagados</span>
                <span className="fn-amt-neg">- Bs. {Number(cashflow.outflows.operating_expenses).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row">
                <span>(-) Compras a Proveedores Pagadas</span>
                <span className="fn-amt-neg">- Bs. {Number(cashflow.outflows.supplier_purchases_paid).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row">
                <span>(-) Devoluciones en Dinero</span>
                <span className="fn-amt-neg">- Bs. {Number(cashflow.outflows.cash_refunds).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row">
                <span>(-) Comisiones Pagadas</span>
                <span className="fn-amt-neg">- Bs. {Number(cashflow.outflows.commissions_paid).toFixed(2)}</span>
              </div>
              <div className="fn-stmt-row is-total">
                <span>Flujo de Caja Neto del Período</span>
                <span className={cashflow.net_cashflow >= 0 ? 'fn-amt-pos' : 'fn-amt-neg'}>
                  Bs. {Number(cashflow.net_cashflow).toFixed(2)}
                </span>
              </div>
            </article>
          </div>

          {/* Pasivos con clientes */}
          <section className="fn-liabilities-grid">
            <article className="fn-liability-card">
              <span>Saldo Gift Cards por Canjear</span>
              <strong>Bs. {Number(liabilities.gift_cards_balance).toFixed(2)}</strong>
            </article>
            <article className="fn-liability-card">
              <span>Crédito en Tienda de Clientes</span>
              <strong>Bs. {Number(liabilities.customer_store_credit).toFixed(2)}</strong>
            </article>
            <article className="fn-liability-card">
              <span>Adelantos en Apartados Activos</span>
              <strong>Bs. {Number(liabilities.active_layaways_deposits).toFixed(2)}</strong>
            </article>
            <article className="fn-liability-card">
              <span>Total Pasivos con Clientes</span>
              <strong>Bs. {Number(liabilities.total_customer_liabilities).toFixed(2)}</strong>
            </article>
          </section>

          {/* Comparativa por sucursal */}
          <section className="admin-panel">
            <div className="fn-panel-subhead">
              <h3>Resumen Financiero por Sucursal</h3>
            </div>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Sucursal</th>
                    <th>Ventas</th>
                    <th>Ventas Netas Mercadería</th>
                    <th>Gift Cards Vendidas</th>
                    <th>Gastos Operativos</th>
                    <th>Flujo Neto</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview.by_branch || []).map((b) => (
                    <tr key={b.branch_id}>
                      <td>
                        <strong>{b.branch_name}</strong>
                        <span className="admin-subtext">{b.branch_code}</span>
                      </td>
                      <td>{b.sales_count}</td>
                      <td>Bs. {Number(b.net_sales).toFixed(2)}</td>
                      <td className="fn-amt-info">Bs. {Number(b.gift_cards_sold).toFixed(2)}</td>
                      <td className="fn-amt-neg">Bs. {Number(b.expenses).toFixed(2)}</td>
                      <td className={b.net_cashflow >= 0 ? 'fn-amt-pos' : 'fn-amt-neg'}>
                        Bs. {Number(b.net_cashflow).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* TAB 2: CONCILIACIÓN GIFT CARDS Y DESCUENTOS */}
      {activeTab === 'reconciliation' && (
        <div className="fn-stack">
          <section className="admin-kpi-grid">
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Gift Cards Vendidas (Separado)</span>
              <strong className="admin-kpi-value">Bs. {Number(gcRec.sold_amount).toFixed(2)}</strong>
              <span className="admin-subtext">{gcRec.sold_count} tarjeta(s) emitida(s)</span>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Ventas Pagadas con Gift Card</span>
              <strong className="admin-kpi-value">Bs. {Number(gcRec.redeemed_amount).toFixed(2)}</strong>
              <span className="admin-subtext">{gcRec.redeemed_sales_count} venta(s) canjeada(s)</span>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Pasivo Gift Cards Circulante</span>
              <strong className="admin-kpi-value">
                Bs. {Number(gcRec.active_liability_balance).toFixed(2)}
              </strong>
              <span className="admin-subtext">{gcRec.active_liability_count} tarjetas con saldo</span>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Descuentos Otorgados</span>
              <strong className="admin-kpi-value">Bs. {Number(discSum.total_discounts).toFixed(2)}</strong>
              <span className="admin-subtext">
                {discSum.discount_rate_pct}% s/ ventas brutas · Campañas: Bs. {Number(discSum.campaign_discounts).toFixed(2)}
              </span>
            </article>
          </section>

          {/* Gift Cards Vendidas (Separadas) */}
          <section className="admin-panel">
            <div className="fn-panel-subhead">
              <h3>1. Gift Cards Vendidas / Emitidas (Ingreso Separado de Prendas)</h3>
              <span className="admin-badge fn-badge-gc">
                Total Vendido: Bs. {Number(gcRec.sold_amount).toFixed(2)}
              </span>
            </div>
            <div className="admin-table-wrap">
              {(gcRec.sold_list || []).length === 0 ? (
                <p className="admin-empty">No se emitieron Gift Cards en el período seleccionado.</p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Código Gift Card</th>
                      <th>Fecha Emisión</th>
                      <th>Sucursal</th>
                      <th>Titular</th>
                      <th>Monto Vendido</th>
                      <th>Saldo Restante</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gcRec.sold_list.map((gc, idx) => (
                      <tr key={`${gc.code}-${idx}`}>
                        <td>
                          <span className="admin-code-tag">{gc.code}</span>
                        </td>
                        <td>{formatDateTime(gc.issued_at)}</td>
                        <td>{gc.branch_name}</td>
                        <td>{gc.customer_name}</td>
                        <td className="admin-price-cell">Bs. {Number(gc.amount_sold).toFixed(2)}</td>
                        <td>Bs. {Number(gc.current_balance).toFixed(2)}</td>
                        <td>
                          <span className="admin-badge">{gc.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          {/* Ventas Pagadas con Gift Card */}
          <section className="admin-panel">
            <div className="fn-panel-subhead">
              <h3>2. Ventas Pagadas con Gift Card (Canjes — No suman doble a caja)</h3>
              <span className="admin-badge fn-badge-info">
                Total Canjeado: Bs. {Number(gcRec.redeemed_amount).toFixed(2)}
              </span>
            </div>
            <div className="admin-table-wrap">
              {(gcRec.redeemed_sales_list || []).length === 0 ? (
                <p className="admin-empty">No hay ventas pagadas con Gift Card en este período.</p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Venta</th>
                      <th>Fecha</th>
                      <th>Gift Card Usada</th>
                      <th>Cliente / Sucursal</th>
                      <th>Pagado con GC</th>
                      <th>Total Venta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gcRec.redeemed_sales_list.map((rs) => (
                      <tr key={rs.sale_id}>
                        <td>
                          <span className="admin-code-tag">{rs.sale_number}</span>
                        </td>
                        <td>{formatDateTime(rs.sold_at)}</td>
                        <td>
                          <span className="admin-code-tag">{rs.gift_card_codes}</span>
                        </td>
                        <td>
                          <strong>{rs.customer_name}</strong>
                          <span className="admin-subtext">{rs.branch_name}</span>
                        </td>
                        <td className="fn-amt-info">Bs. {Number(rs.gift_card_amount).toFixed(2)}</td>
                        <td className="admin-price-cell">Bs. {Number(rs.sale_total).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          {/* Descuentos */}
          <section className="admin-panel">
            <div className="fn-panel-subhead">
              <h3>3. Desglose de Descuentos y Cupones</h3>
              <span className="admin-subtext">
                Manuales: Bs. {Number(discSum.manual_discounts).toFixed(2)} · Campañas/Cupones: Bs. {Number(discSum.campaign_discounts).toFixed(2)}
              </span>
            </div>
            <div className="admin-table-wrap">
              {(discSum.by_campaign || []).length === 0 ? (
                <p className="admin-empty">
                  No hubo descuentos de campañas registrados en este período (Manuales: Bs. {Number(discSum.manual_discounts).toFixed(2)}).
                </p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Campaña / Cupón</th>
                      <th>Aplicaciones</th>
                      <th>Monto Descontado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {discSum.by_campaign.map((c) => (
                      <tr key={c.name}>
                        <td>
                          <strong>{c.name}</strong>
                        </td>
                        <td>{c.uses}</td>
                        <td className="fn-amt-neg">- Bs. {Number(c.saved_amount).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: GASTOS OPERATIVOS */}
      {activeTab === 'expenses' && (
        <div className="fn-stack">
          <section className="admin-kpi-grid">
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Gastos Registrados</span>
              <strong className="admin-kpi-value">{expenseStats.count}</strong>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Total Egresos Operativos</span>
              <strong className="admin-kpi-value">
                Bs. {Number(expenseStats.total_amount).toFixed(2)}
              </strong>
            </article>
          </section>

          {(overview.expenses_by_category || []).length > 0 && (
            <div className="fn-cat-bars">
              {overview.expenses_by_category.map((ec) => (
                <div key={ec.category_id} className="fn-cat-item">
                  <div className="fn-cat-head">
                    <strong>{ec.category_name}</strong>
                    <span>
                      Bs. {Number(ec.amount).toFixed(2)} ({ec.pct}%)
                    </span>
                  </div>
                  <progress className="fn-progress" value={ec.pct} max="100" />
                </div>
              ))}
            </div>
          )}

          <div className="admin-toolbar">
            <input
              className="admin-input"
              placeholder="Buscar Nº gasto, descripción, proveedor o factura..."
              value={expenseSearch}
              onChange={(e) => setExpenseSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadExpenses();
              }}
            />
            <CustomSelect
              value={expenseCatFilter}
              onChange={setExpenseCatFilter}
              options={[
                { value: '', label: 'Todas las categorías' },
                ...(meta.expense_categories || []).map((c) => ({
                  value: String(c.id),
                  label: c.name,
                })),
              ]}
            />
            <button type="button" className="admin-btn admin-btn-primary" onClick={loadExpenses}>
              Buscar
            </button>
          </div>

          <section className="admin-panel">
            <div className="admin-table-wrap">
              {loading ? (
                <div className="fn-skeleton-row" />
              ) : expenses.length === 0 ? (
                <p className="admin-empty">
                  No hay gastos registrados en este período. Usa &quot;+ Registrar Gasto&quot; para añadir alquileres, servicios o envíos.
                </p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Nº Gasto / Fecha</th>
                      <th>Categoría</th>
                      <th>Sucursal</th>
                      <th>Descripción / Proveedor</th>
                      <th>Método</th>
                      <th>Monto</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((exp) => (
                      <tr key={exp.id}>
                        <td>
                          <span className="admin-code-tag">{exp.expense_number}</span>
                          <span className="admin-subtext">{exp.expense_date}</span>
                        </td>
                        <td>
                          <strong>{exp.category_name}</strong>
                        </td>
                        <td>{exp.branch_name}</td>
                        <td>
                          <strong>{exp.description}</strong>
                          {(exp.vendor_name || exp.receipt_number) && (
                            <span className="admin-subtext">
                              {[exp.vendor_name, exp.receipt_number ? `Doc: ${exp.receipt_number}` : null]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </td>
                        <td>{exp.payment_method_name}</td>
                        <td className="fn-amt-neg">- Bs. {Number(exp.amount).toFixed(2)}</td>
                        <td>
                          <div className="admin-actions-row">
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost"
                              onClick={() => {
                                setEditingExpense(exp);
                                setExpenseModalOpen(true);
                              }}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                              onClick={() => setDeleteExpenseTarget(exp)}
                            >
                              Eliminar
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: LIBRO DE TESORERÍA UNIFICADO */}
      {activeTab === 'ledger' && (
        <div className="fn-stack">
          <div className="fn-date-presets">
            <button
              type="button"
              className={`fn-preset-btn ${ledgerTypeFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setLedgerTypeFilter('all')}
            >
              Todos ({(overview.ledger || []).length})
            </button>
            <button
              type="button"
              className={`fn-preset-btn ${ledgerTypeFilter === 'in' ? 'is-active' : ''}`}
              onClick={() => setLedgerTypeFilter('in')}
            >
              Entradas Reales
            </button>
            <button
              type="button"
              className={`fn-preset-btn ${ledgerTypeFilter === 'out' ? 'is-active' : ''}`}
              onClick={() => setLedgerTypeFilter('out')}
            >
              Salidas Reales
            </button>
            <button
              type="button"
              className={`fn-preset-btn ${ledgerTypeFilter === 'gc' ? 'is-active' : ''}`}
              onClick={() => setLedgerTypeFilter('gc')}
            >
              Gift Cards Vendidas
            </button>
            <button
              type="button"
              className={`fn-preset-btn ${ledgerTypeFilter === 'noncash' ? 'is-active' : ''}`}
              onClick={() => setLedgerTypeFilter('noncash')}
            >
              Canjes (No mueven caja)
            </button>
          </div>

          <section className="admin-panel">
            <div className="admin-table-wrap">
              {loading ? (
                <div className="fn-skeleton-row" />
              ) : filteredLedger.length === 0 ? (
                <p className="admin-empty">Sin movimientos financieros registrados para este filtro.</p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Concepto</th>
                      <th>Referencia</th>
                      <th>Sucursal / Detalle</th>
                      <th>Método</th>
                      <th>¿Afecta Caja?</th>
                      <th>Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLedger.map((row) => (
                      <tr key={row.id}>
                        <td>{formatDateTime(row.date)}</td>
                        <td>
                          <span
                            className={`admin-badge ${
                              row.type === 'gift_card_sold'
                                ? 'fn-badge-gc'
                                : row.direction === 'in'
                                ? 'fn-badge-in'
                                : row.direction === 'out'
                                ? 'fn-badge-out'
                                : 'fn-badge-info'
                            }`}
                          >
                            {row.category_label}
                          </span>
                        </td>
                        <td>
                          <span className="admin-code-tag">{row.reference}</span>
                        </td>
                        <td>
                          <strong>{row.branch_name}</strong>
                          <span className="admin-subtext">{row.description}</span>
                        </td>
                        <td>{row.payment_method}</td>
                        <td>{row.affects_cash ? 'Sí (Flujo real)' : 'No (Canje)'}</td>
                        <td
                          className={
                            row.direction === 'in'
                              ? 'fn-amt-pos'
                              : row.direction === 'out'
                              ? 'fn-amt-neg'
                              : 'fn-amt-info'
                          }
                        >
                          {row.direction === 'in' ? '+' : row.direction === 'out' ? '-' : ''} Bs.{' '}
                          {Number(row.amount).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: ARQUEOS Y TURNOS DE CAJA */}
      {activeTab === 'sessions' && (
        <div className="fn-stack">
          <section className="admin-kpi-grid">
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Turnos Listados</span>
              <strong className="admin-kpi-value">{sessionStats.total}</strong>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Cajas Abiertas</span>
              <strong className="admin-kpi-value">{sessionStats.open_count}</strong>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Cajas Cerradas</span>
              <strong className="admin-kpi-value">{sessionStats.closed_count}</strong>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Diferencia Acumulada Arqueos</span>
              <strong className="admin-kpi-value">
                Bs. {Number(sessionStats.total_difference).toFixed(2)}
              </strong>
            </article>
          </section>

          <section className="admin-panel">
            <div className="admin-table-wrap">
              {loading ? (
                <div className="fn-skeleton-row" />
              ) : sessions.length === 0 ? (
                <p className="admin-empty">
                  Aún no hay turnos/arqueos de caja registrados desde el POS.
                </p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Caja / Sucursal</th>
                      <th>Cajero</th>
                      <th>Apertura / Cierre</th>
                      <th>Monto Inicial</th>
                      <th>Esperado / Contado</th>
                      <th>Diferencia</th>
                      <th>Operaciones</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.cash_register_name}</strong>
                          <span className="admin-subtext">
                            {s.cash_register_code} · {s.branch_name}
                          </span>
                        </td>
                        <td>{s.employee_name}</td>
                        <td>
                          <span>{formatDateTime(s.opened_at)}</span>
                          <span className="admin-subtext">
                            {s.closed_at ? formatDateTime(s.closed_at) : 'En curso'}
                          </span>
                        </td>
                        <td>Bs. {Number(s.opening_amount).toFixed(2)}</td>
                        <td>
                          {s.expected_amount !== null ? (
                            <>
                              <span>Esp: Bs. {Number(s.expected_amount).toFixed(2)}</span>
                              <span className="admin-subtext">
                                Cont: Bs. {Number(s.counted_amount || 0).toFixed(2)}
                              </span>
                            </>
                          ) : (
                            <span className="admin-subtext">—</span>
                          )}
                        </td>
                        <td
                          className={
                            (s.difference_amount || 0) < 0
                              ? 'fn-amt-neg'
                              : (s.difference_amount || 0) > 0
                              ? 'fn-amt-pos'
                              : ''
                          }
                        >
                          {s.difference_amount !== null
                            ? `Bs. ${Number(s.difference_amount).toFixed(2)}`
                            : '—'}
                        </td>
                        <td>
                          <span className="admin-subtext">
                            {s.sales_count} vta · {s.layaway_payments_count} res · {s.expenses_count} gas
                          </span>
                        </td>
                        <td>
                          <span
                            className={`admin-badge ${
                              s.status === 'open' ? 'fn-badge-gc' : 'fn-badge-in'
                            }`}
                          >
                            {s.status === 'open' ? 'Abierta' : 'Cerrada'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Modales */}
      <ExpenseFormModal
        isOpen={expenseModalOpen}
        expense={editingExpense}
        meta={meta}
        onClose={() => setExpenseModalOpen(false)}
        onSaved={() => refreshActiveTab()}
      />

      <ExpenseCategoriesModal
        isOpen={catModalOpen}
        categories={meta.expense_categories}
        onClose={() => setCatModalOpen(false)}
        onUpdated={() => {
          loadMeta();
          refreshActiveTab();
        }}
      />

      <ConfirmModal
        isOpen={!!deleteExpenseTarget}
        onClose={() => setDeleteExpenseTarget(null)}
        onConfirm={handleConfirmDeleteExpense}
        title="Eliminar Gasto"
        message={`¿Seguro que deseas eliminar el gasto "${deleteExpenseTarget?.expense_number || ''}" por Bs. ${Number(deleteExpenseTarget?.amount || 0).toFixed(2)}?`}
        confirmText="Eliminar"
        loading={saving}
      />
    </>
  );
}
