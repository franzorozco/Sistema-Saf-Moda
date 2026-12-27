import { useEffect, useState } from 'react';
import ConfirmModal from '../../../components/ConfirmModal';
import CustomSelect from '../../../components/CustomSelect';
import { financeService } from '../../../services/admin/financeService';
import ExpenseFormModal from './ExpenseFormModal';
import {
  firstDayOfMonthInput,
  formatDate,
  formatDateTime,
  formatMoney,
  SESSION_STATUS_LABELS,
  todayDateInput,
} from './financeHelpers';
import SessionDetailModal from './SessionDetailModal';
import SessionOpenModal from './SessionOpenModal';
import './finances.css';

export default function FinancesPage() {
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'registers' | 'expenses' | 'categories'

  const [meta, setMeta] = useState({
    branches: [],
    employees: [],
    payment_methods: [],
    expense_categories: [],
    cash_registers: [],
    open_sessions: [],
  });

  const [overview, setOverview] = useState({
    sales_revenue: 0,
    sales_count: 0,
    layaway_payments_revenue: 0,
    total_inflows: 0,
    expenses_total: 0,
    expenses_count: 0,
    refunds_total: 0,
    net_cash_flow: 0,
    open_sessions_count: 0,
    inflows_by_method: [],
    expenses_by_category: [],
  });

  const [sessions, setSessions] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [expenseSummary, setExpenseSummary] = useState({ count: 0, total_amount: 0 });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Filtros globales / overview
  const [ovBranchId, setOvBranchId] = useState('');
  const [ovDateFrom, setOvDateFrom] = useState(firstDayOfMonthInput());
  const [ovDateTo, setOvDateTo] = useState(todayDateInput());

  // Filtros sesiones
  const [sessBranchId, setSessBranchId] = useState('');
  const [sessStatus, setSessStatus] = useState('');

  // Filtros gastos
  const [expSearch, setExpSearch] = useState('');
  const [expBranchId, setExpBranchId] = useState('');
  const [expCatId, setExpCatId] = useState('');
  const [expPmId, setExpPmId] = useState('');
  const [expDateFrom, setExpDateFrom] = useState(firstDayOfMonthInput());
  const [expDateTo, setExpDateTo] = useState(todayDateInput());

  // Nueva caja registradora
  const [regBranchId, setRegBranchId] = useState('');
  const [regCode, setRegCode] = useState('');
  const [regName, setRegName] = useState('');
  const [regSaving, setRegSaving] = useState(false);

  // Nueva categoría de gasto
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSaving, setCatSaving] = useState(false);

  // Modales
  const [openModal, setOpenModal] = useState(false);
  const [detailSessionId, setDetailSessionId] = useState(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [deleteExpenseTarget, setDeleteExpenseTarget] = useState(null);

  const showToast = (msg) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  const loadMeta = async () => {
    try {
      const res = await financeService.getMeta();
      if (res.data) {
        setMeta(res.data);
        if (!regBranchId && res.data.branches?.[0]?.id) {
          setRegBranchId(String(res.data.branches[0].id));
        }
      }
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los datos financieros.');
    }
  };

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await financeService.getOverview({
        branch_id: ovBranchId,
        date_from: ovDateFrom,
        date_to: ovDateTo,
      });
      if (res.data) setOverview(res.data);
    } catch (err) {
      setError(err.message || 'No se pudo cargar el resumen.');
    } finally {
      setLoading(false);
    }
  };

  const loadSessions = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await financeService.getSessions({
        branch_id: sessBranchId,
        status: sessStatus,
      });
      setSessions(res.data || []);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las sesiones.');
    } finally {
      setLoading(false);
    }
  };

  const loadExpenses = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await financeService.getExpenses({
        search: expSearch.trim(),
        branch_id: expBranchId,
        expense_category_id: expCatId,
        payment_method_id: expPmId,
        date_from: expDateFrom,
        date_to: expDateTo,
      });
      setExpenses(res.data?.items || []);
      if (res.data?.summary) setExpenseSummary(res.data.summary);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los gastos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    loadOverview();
  }, [ovBranchId, ovDateFrom, ovDateTo]);

  useEffect(() => {
    if (activeTab === 'registers') loadSessions();
  }, [activeTab, sessBranchId, sessStatus]);

  useEffect(() => {
    if (activeTab === 'expenses') loadExpenses();
  }, [activeTab, expBranchId, expCatId, expPmId, expDateFrom, expDateTo]);

  const handleCreateRegister = async (e) => {
    e.preventDefault();
    if (!regBranchId || !regCode.trim() || !regName.trim() || regSaving) return;
    setRegSaving(true);
    setError('');
    try {
      await financeService.createCashRegister({
        branch_id: Number(regBranchId),
        code: regCode.trim().toUpperCase(),
        name: regName.trim(),
      });
      setRegCode('');
      setRegName('');
      showToast('Caja registradora creada.');
      loadMeta();
    } catch (err) {
      setError(err.message || 'No se pudo crear la caja.');
    } finally {
      setRegSaving(false);
    }
  };

  const handleToggleRegister = async (reg) => {
    setError('');
    try {
      const res = await financeService.toggleCashRegister(reg.id);
      showToast(res.message || 'Caja actualizada.');
      loadMeta();
    } catch (err) {
      setError(err.message || 'No se pudo cambiar el estado de la caja.');
    }
  };

  const handleDeleteExpense = async (exp) => {
    if (!exp) return;
    setError('');
    try {
      await financeService.deleteExpense(exp.id);
      showToast('Gasto eliminado correctamente.');
      loadExpenses();
      loadOverview();
    } catch (err) {
      setError(err.message || 'No se pudo eliminar el gasto.');
    }
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    if (!catCode.trim() || !catName.trim() || catSaving) return;
    setCatSaving(true);
    setError('');
    try {
      await financeService.createExpenseCategory({
        code: catCode.trim().toUpperCase(),
        name: catName.trim(),
        description: catDesc.trim() || null,
      });
      setCatCode('');
      setCatName('');
      setCatDesc('');
      showToast('Categoría de gasto creada.');
      loadMeta();
    } catch (err) {
      setError(err.message || 'No se pudo crear la categoría.');
    } finally {
      setCatSaving(false);
    }
  };

  const handleToggleCategory = async (cat) => {
    setError('');
    try {
      const res = await financeService.toggleExpenseCategory(cat.id);
      showToast(res.message || 'Categoría actualizada.');
      loadMeta();
    } catch (err) {
      setError(err.message || 'No se pudo actualizar la categoría.');
    }
  };

  const maxInflow = Math.max(1, ...(overview.inflows_by_method || []).map((i) => i.total));
  const maxExpense = Math.max(1, ...(overview.expenses_by_category || []).map((i) => i.total));

  return (
    <section className="admin-panel">
      <header className="admin-header">
        <div>
          <h1>Cajas y Gastos</h1>
          <p>
            Flujo de caja, aperturas/cierres con arqueo de efectivo, gastos operativos y categorías por sucursal.
          </p>
        </div>
        <div className="admin-actions-row">
          <button type="button" className="admin-btn" onClick={() => setOpenModal(true)}>
            + Abrir Caja
          </button>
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

      {/* KPIs */}
      <div className="admin-kpi-grid">
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Ingresos del Período</span>
          <strong className="admin-kpi-value">{formatMoney(overview.total_inflows)}</strong>
          <span className="admin-subtext">
            Ventas: {formatMoney(overview.sales_revenue)} · Señas: {formatMoney(overview.layaway_payments_revenue)}
          </span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Gastos Operativos</span>
          <strong className="admin-kpi-value">{formatMoney(overview.expenses_total)}</strong>
          <span className="admin-subtext">
            {overview.expenses_count} gasto(s) · Dev.: {formatMoney(overview.refunds_total)}
          </span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Flujo Neto</span>
          <strong
            className="admin-kpi-value"
            style={{ color: overview.net_cash_flow >= 0 ? '#2c663d' : 'var(--admin-danger)' }}
          >
            {formatMoney(overview.net_cash_flow)}
          </strong>
          <span className="admin-subtext">Ingresos − Gastos − Reembolsos</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Cajas Abiertas</span>
          <strong className="admin-kpi-value">{overview.open_sessions_count}</strong>
          <span className="admin-subtext">de {meta.cash_registers?.length || 0} caja(s) registrada(s)</span>
        </div>
      </div>

      {error && <div className="admin-alert">{error}</div>}
      {successMsg && <div className="fin-alert-success">{successMsg}</div>}

      {/* TABS */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'overview' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          Resumen Financiero
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'registers' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('registers')}
        >
          Cajas y Arqueos ({overview.open_sessions_count} abierta)
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'expenses' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('expenses')}
        >
          Gastos Operativos ({overview.expenses_count})
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'categories' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('categories')}
        >
          Categorías de Gastos
        </button>
      </div>

      {/* ---------------- TAB 1: RESUMEN ---------------- */}
      {activeTab === 'overview' && (
        <div className="admin-panel">
          <div className="fin-section">
            <div className="fin-toolbar-3">
              <div className="admin-field">
                <label>Sucursal</label>
                <CustomSelect
                  value={ovBranchId}
                  onChange={setOvBranchId}
                  options={[
                    { value: '', label: 'Todas las sucursales' },
                    ...(meta.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Desde</label>
                <input
                  type="date"
                  className="admin-input"
                  value={ovDateFrom}
                  onChange={(e) => setOvDateFrom(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label>Hasta</label>
                <input
                  type="date"
                  className="admin-input"
                  value={ovDateTo}
                  onChange={(e) => setOvDateTo(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="fin-overview-grid">
            <div className="fin-card">
              <h2>Ingresos por Método de Pago</h2>
              {(overview.inflows_by_method || []).length === 0 ? (
                <p className="admin-empty">Sin ingresos registrados en este período.</p>
              ) : (
                <div className="fin-bar-list">
                  {overview.inflows_by_method.map((m) => (
                    <div key={m.id} className="fin-bar-item">
                      <div className="fin-bar-labels">
                        <span>
                          <strong>{m.name}</strong> ({m.count})
                        </span>
                        <strong>{formatMoney(m.total)}</strong>
                      </div>
                      <div className="fin-bar-track">
                        <div
                          className="fin-bar-fill"
                          style={{ width: `${Math.max(4, (m.total / maxInflow) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="fin-card">
              <h2>Gastos por Categoría</h2>
              {(overview.expenses_by_category || []).length === 0 ? (
                <p className="admin-empty">Sin gastos registrados en este período.</p>
              ) : (
                <div className="fin-bar-list">
                  {overview.expenses_by_category.map((c) => (
                    <div key={c.id} className="fin-bar-item">
                      <div className="fin-bar-labels">
                        <span>
                          <strong>{c.name}</strong> ({c.count})
                        </span>
                        <strong style={{ color: 'var(--admin-danger)' }}>{formatMoney(c.total)}</strong>
                      </div>
                      <div className="fin-bar-track">
                        <div
                          className="fin-bar-fill is-expense"
                          style={{ width: `${Math.max(4, (c.total / maxExpense) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 2: CAJAS Y ARQUEOS ---------------- */}
      {activeTab === 'registers' && (
        <div className="admin-panel">
          <div className="fin-section">
            <div className="fin-section-head">
              <h4 className="fin-section-title">Cajas Registradoras</h4>
            </div>

            <form className="fin-inline-form" onSubmit={handleCreateRegister}>
              <div className="admin-field">
                <label>Código *</label>
                <input
                  className="admin-input"
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value.toUpperCase())}
                  placeholder="CAJA-02"
                  maxLength={30}
                  required
                />
              </div>
              <div className="admin-field">
                <label>Nombre *</label>
                <input
                  className="admin-input"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Caja Planta Alta"
                  maxLength={100}
                  required
                />
              </div>
              <div className="admin-field">
                <label>Sucursal *</label>
                <CustomSelect
                  value={regBranchId}
                  onChange={setRegBranchId}
                  options={(meta.branches || []).map((b) => ({
                    value: String(b.id),
                    label: `${b.code} · ${b.name}`,
                  }))}
                />
              </div>
              <button type="submit" className="admin-btn admin-btn-primary" disabled={regSaving}>
                {regSaving ? 'Creando...' : '+ Crear Caja'}
              </button>
            </form>

            <div className="fin-registers-grid">
              {(meta.cash_registers || []).map((r) => (
                <article key={r.id} className={`fin-register-card ${r.is_open ? 'is-open' : ''}`}>
                  <div className="fin-register-top">
                    <div>
                      <span className="admin-code-tag">{r.code}</span>
                      <strong style={{ display: 'block', marginTop: '0.15rem' }}>{r.name}</strong>
                      <span className="admin-subtext">{r.branch_name}</span>
                    </div>
                    <span className={`fin-status-pill is-${r.is_open ? 'open' : 'closed'}`}>
                      {r.is_open ? 'Abierta' : 'Cerrada'}
                    </span>
                  </div>

                  {r.is_open && r.open_session && (
                    <span className="admin-subtext">
                      Responsable: <strong>{r.open_session.employee_name}</strong> · Fondo:{' '}
                      {formatMoney(r.open_session.opening_amount)}
                    </span>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                    <label className="admin-switch" title="Activar / Desactivar caja">
                      <input
                        type="checkbox"
                        checked={r.is_active}
                        onChange={() => handleToggleRegister(r)}
                      />
                      <span className="admin-switch-slider" />
                    </label>
                    {r.is_open && r.open_session ? (
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-primary"
                        onClick={() => setDetailSessionId(r.open_session.id)}
                      >
                        Arqueo / Cerrar
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        disabled={!r.is_active}
                        onClick={() => setOpenModal(true)}
                      >
                        Abrir
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="fin-section">
            <div className="fin-section-head">
              <h4 className="fin-section-title">Historial de Sesiones y Arqueos</h4>
              <div className="admin-actions-row">
                <div style={{ minWidth: '170px' }}>
                  <CustomSelect
                    value={sessBranchId}
                    onChange={setSessBranchId}
                    placeholder="Sucursal"
                    options={[
                      { value: '', label: 'Todas las sucursales' },
                      ...(meta.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                    ]}
                  />
                </div>
                <div style={{ minWidth: '140px' }}>
                  <CustomSelect
                    value={sessStatus}
                    onChange={setSessStatus}
                    placeholder="Estado"
                    options={[
                      { value: '', label: 'Todos' },
                      { value: 'open', label: 'Abiertas' },
                      { value: 'closed', label: 'Cerradas' },
                    ]}
                  />
                </div>
              </div>
            </div>

            <div className="admin-table-wrap fin-desktop-table">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Caja / Sucursal</th>
                    <th>Responsable</th>
                    <th>Apertura / Cierre</th>
                    <th>Fondo</th>
                    <th>Esperado</th>
                    <th>Contado / Dif.</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="admin-empty">Sin sesiones de caja registradas.</td>
                    </tr>
                  ) : (
                    sessions.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.register_name}</strong>
                          <span className="admin-subtext">{s.branch_name}</span>
                        </td>
                        <td>{s.employee_name}</td>
                        <td>
                          <span>{formatDateTime(s.opened_at)}</span>
                          <span className="admin-subtext">
                            {s.closed_at ? `Cierre: ${formatDateTime(s.closed_at)}` : 'En curso'}
                          </span>
                        </td>
                        <td>{formatMoney(s.opening_amount)}</td>
                        <td className="admin-price-cell">{formatMoney(s.expected_amount)}</td>
                        <td>
                          {s.counted_amount !== null ? (
                            <div>
                              <strong>{formatMoney(s.counted_amount)}</strong>
                              <span
                                className={`admin-subtext ${
                                  s.difference_amount > 0
                                    ? 'fin-diff-pos'
                                    : s.difference_amount < 0
                                      ? 'fin-diff-neg'
                                      : ''
                                }`}
                              >
                                Dif: {s.difference_amount > 0 ? '+' : ''}
                                {formatMoney(s.difference_amount)}
                              </span>
                            </div>
                          ) : (
                            <span className="admin-subtext">—</span>
                          )}
                        </td>
                        <td>
                          <span className={`fin-status-pill is-${s.status}`}>
                            {SESSION_STATUS_LABELS[s.status] || s.status}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => setDetailSessionId(s.id)}
                          >
                            {s.status === 'open' ? 'Arqueo / Cerrar' : 'Ver'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="fin-mobile-list">
              {sessions.length === 0 ? (
                <p className="admin-empty">Sin sesiones registradas.</p>
              ) : (
                sessions.map((s) => (
                  <article key={s.id} className="fin-mobile-card">
                    <div className="fin-register-top">
                      <div>
                        <strong>{s.register_name}</strong>
                        <span className="admin-subtext">{s.employee_name} · {s.branch_name}</span>
                      </div>
                      <span className={`fin-status-pill is-${s.status}`}>
                        {SESSION_STATUS_LABELS[s.status]}
                      </span>
                    </div>
                    <div className="fin-arqueo-row">
                      <span>Esperado:</span>
                      <strong>{formatMoney(s.expected_amount)}</strong>
                    </div>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => setDetailSessionId(s.id)}
                    >
                      {s.status === 'open' ? 'Arqueo / Cerrar Caja' : 'Ver Arqueo'}
                    </button>
                  </article>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 3: GASTOS ---------------- */}
      {activeTab === 'expenses' && (
        <div className="admin-panel">
          <div className="fin-section">
            <div className="fin-toolbar-5">
              <div className="admin-field">
                <label>Buscar (GAS-, descripción, proveedor)</label>
                <input
                  className="admin-input"
                  value={expSearch}
                  onChange={(e) => setExpSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadExpenses();
                  }}
                  placeholder="Ej. GAS-00001, bolsas..."
                />
              </div>
              <div className="admin-field">
                <label>Sucursal</label>
                <CustomSelect
                  value={expBranchId}
                  onChange={setExpBranchId}
                  options={[
                    { value: '', label: 'Todas' },
                    ...(meta.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Categoría</label>
                <CustomSelect
                  value={expCatId}
                  onChange={setExpCatId}
                  options={[
                    { value: '', label: 'Todas' },
                    ...(meta.expense_categories || []).map((c) => ({ value: String(c.id), label: c.name })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Desde</label>
                <input type="date" className="admin-input" value={expDateFrom} onChange={(e) => setExpDateFrom(e.target.value)} />
              </div>
              <div className="admin-field">
                <label>Hasta</label>
                <input type="date" className="admin-input" value={expDateTo} onChange={(e) => setExpDateTo(e.target.value)} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span className="admin-subtext">
                {expenseSummary.count} gasto(s) · Total: <strong>{formatMoney(expenseSummary.total_amount)}</strong>
              </span>
              <button type="button" className="admin-btn admin-btn-sm" onClick={loadExpenses}>
                Buscar
              </button>
            </div>
          </div>

          <div className="admin-table-wrap fin-desktop-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Código / Fecha</th>
                  <th>Categoría</th>
                  <th>Descripción / Proveedor</th>
                  <th>Sucursal / Método</th>
                  <th>Monto</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="admin-empty">Cargando gastos...</td>
                  </tr>
                ) : expenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="admin-empty">No se encontraron gastos en este período.</td>
                  </tr>
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id}>
                      <td>
                        <span className="admin-code-tag">{exp.expense_number}</span>
                        <span className="admin-subtext">{formatDate(exp.expense_date)}</span>
                      </td>
                      <td>
                        <span className="admin-badge">{exp.category_name}</span>
                      </td>
                      <td>
                        <strong>{exp.description}</strong>
                        <span className="admin-subtext">
                          {exp.vendor_name || 'Sin proveedor'}
                          {exp.receipt_number ? ` · Comp: ${exp.receipt_number}` : ''}
                        </span>
                      </td>
                      <td>
                        <span>{exp.branch_name}</span>
                        <span className="admin-subtext">
                          {exp.payment_method_name}
                          {exp.register_name ? ` · ${exp.register_name}` : ''}
                        </span>
                      </td>
                      <td className="admin-price-cell" style={{ color: 'var(--admin-danger)' }}>
                        -{formatMoney(exp.amount)}
                      </td>
                      <td>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            disabled={exp.session_status === 'closed'}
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
                            disabled={exp.session_status === 'closed'}
                            onClick={() => setDeleteExpenseTarget(exp)}
                          >
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="fin-mobile-list">
            {expenses.length === 0 ? (
              <p className="admin-empty">No hay gastos registrados.</p>
            ) : (
              expenses.map((exp) => (
                <article key={exp.id} className="fin-mobile-card">
                  <div className="fin-register-top">
                    <div>
                      <span className="admin-code-tag">{exp.expense_number}</span>
                      <strong style={{ display: 'block' }}>{exp.description}</strong>
                      <span className="admin-subtext">{exp.category_name} · {formatDate(exp.expense_date)}</span>
                    </div>
                    <strong style={{ color: 'var(--admin-danger)' }}>
                      -{formatMoney(exp.amount)}
                    </strong>
                  </div>
                  <div className="admin-actions-row">
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      disabled={exp.session_status === 'closed'}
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
                      disabled={exp.session_status === 'closed'}
                      onClick={() => setDeleteExpenseTarget(exp)}
                    >
                      Eliminar
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* ---------------- TAB 4: CATEGORÍAS DE GASTOS ---------------- */}
      {activeTab === 'categories' && (
        <div className="fin-section">
          <div className="fin-section-head">
            <h4 className="fin-section-title">Categorías de Gastos Operativos</h4>
          </div>

          <form className="fin-inline-form" onSubmit={handleCreateCategory}>
            <div className="admin-field">
              <label>Código *</label>
              <input
                className="admin-input"
                value={catCode}
                onChange={(e) => setCatCode(e.target.value.toUpperCase())}
                placeholder="CLEANING"
                maxLength={30}
                required
              />
            </div>
            <div className="admin-field">
              <label>Nombre *</label>
              <input
                className="admin-input"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Limpieza e Insumos"
                maxLength={100}
                required
              />
            </div>
            <div className="admin-field">
              <label>Descripción</label>
              <input
                className="admin-input"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Opcional"
              />
            </div>
            <button type="submit" className="admin-btn admin-btn-primary" disabled={catSaving}>
              {catSaving ? 'Creando...' : '+ Agregar'}
            </button>
          </form>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Nombre</th>
                  <th>Descripción</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {(meta.expense_categories || []).map((c) => (
                  <tr key={c.id}>
                    <td><span className="admin-code-tag">{c.code}</span></td>
                    <td><strong>{c.name}</strong></td>
                    <td>{c.description || '—'}</td>
                    <td>
                      <label className="admin-switch" title="Activar / Desactivar">
                        <input
                          type="checkbox"
                          checked={Boolean(c.is_active)}
                          onChange={() => handleToggleCategory(c)}
                        />
                        <span className="admin-switch-slider" />
                      </label>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODALES */}
      <SessionOpenModal
        isOpen={openModal}
        onClose={() => setOpenModal(false)}
        registers={meta.cash_registers || []}
        employees={meta.employees || []}
        onOpened={() => {
          showToast('Sesión de caja abierta correctamente.');
          loadMeta();
          loadOverview();
          if (activeTab === 'registers') loadSessions();
        }}
      />

      <SessionDetailModal
        sessionId={detailSessionId}
        onClose={() => setDetailSessionId(null)}
        onClosed={() => {
          loadMeta();
          loadOverview();
          loadSessions();
        }}
      />

      <ExpenseFormModal
        isOpen={expenseModalOpen}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpense(null);
        }}
        expense={editingExpense}
        meta={meta}
        onSaved={(_, isEdit) => {
          showToast(isEdit ? 'Gasto actualizado.' : 'Gasto registrado correctamente.');
          loadOverview();
          if (activeTab === 'expenses') loadExpenses();
        }}
      />

      <ConfirmModal
        isOpen={Boolean(deleteExpenseTarget)}
        onClose={() => setDeleteExpenseTarget(null)}
        eyebrow="Gastos"
        title="¿Eliminar gasto?"
        message={`¿Seguro que deseas eliminar el gasto "${deleteExpenseTarget?.expense_number || ''}" por ${formatMoney(deleteExpenseTarget?.amount)}?`}
        confirmLabel="Eliminar"
        variant="danger"
        onConfirm={() => handleDeleteExpense(deleteExpenseTarget)}
      />
    </section>
  );
}
