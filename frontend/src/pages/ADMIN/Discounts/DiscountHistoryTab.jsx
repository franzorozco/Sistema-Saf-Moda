import { useEffect, useState } from 'react';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';
import {
  DISCOUNT_TYPE_LABELS,
  DISCOUNT_TYPE_OPTIONS,
  formatDateTime,
  formatMoney,
} from './discountHelpers';

export default function DiscountHistoryTab({ branches = [] }) {
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    applications_count: 0,
    total_saved_amount: 0,
    average_saved_amount: 0,
    coupon_redemptions_count: 0,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [discountType, setDiscountType] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const loadHistory = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await discountService.getHistory({
        search: search.trim(),
        branch_id: branchId,
        discount_type: discountType,
        date_from: dateFrom,
        date_to: dateTo,
      });
      setItems(res.data?.items || []);
      if (res.data?.summary) setSummary(res.data.summary);
    } catch (err) {
      setError(err.message || 'No se pudo cargar el historial.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [branchId, discountType, dateFrom, dateTo]);

  return (
    <div className="admin-panel">
      <div className="admin-kpi-grid">
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Aplicaciones históricas</span>
          <strong className="admin-kpi-value">{summary.applications_count}</strong>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Total descontado</span>
          <strong className="admin-kpi-value">{formatMoney(summary.total_saved_amount)}</strong>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Promedio por aplicación</span>
          <strong className="admin-kpi-value">{formatMoney(summary.average_saved_amount)}</strong>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Redenciones con cupón</span>
          <strong className="admin-kpi-value">{summary.coupon_redemptions_count}</strong>
        </div>
      </div>

      <div className="disc-section">
        <div className="disc-toolbar-5">
          <div className="admin-field">
            <label>Buscar (campaña, venta, cliente o cupón)</label>
            <input
              className="admin-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadHistory();
              }}
              placeholder="Ej. VTA-00012, VERANO..."
            />
          </div>
          <div className="admin-field">
            <label>Sucursal</label>
            <CustomSelect
              value={branchId}
              onChange={setBranchId}
              placeholder="Todas"
              options={[
                { value: '', label: 'Todas las sucursales' },
                ...branches.map((b) => ({ value: String(b.id), label: b.name })),
              ]}
            />
          </div>
          <div className="admin-field">
            <label>Tipo</label>
            <CustomSelect
              value={discountType}
              onChange={setDiscountType}
              placeholder="Todos"
              options={[{ value: '', label: 'Todos los tipos' }, ...DISCOUNT_TYPE_OPTIONS]}
            />
          </div>
          <div className="admin-field">
            <label>Desde</label>
            <input
              type="date"
              className="admin-input"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label>Hasta</label>
            <input
              type="date"
              className="admin-input"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
        </div>
        <div className="admin-actions-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="disc-section-hint">
            Registro inmutable (<code>sale_discounts</code>): eliminar o desactivar una campaña nunca altera los reportes pasados.
          </span>
          <button type="button" className="admin-btn admin-btn-sm" onClick={loadHistory} disabled={loading}>
            {loading ? 'Consultando...' : 'Actualizar'}
          </button>
        </div>
      </div>

      {error && <div className="admin-alert">{error}</div>}

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Venta</th>
              <th>Sucursal</th>
              <th>Cliente</th>
              <th>Descuento (Snapshot)</th>
              <th>Cupón</th>
              <th>Monto Descontado</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="admin-empty">
                  Cargando historial...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="admin-empty">
                  No se encontraron aplicaciones de descuento con los filtros actuales.
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={row.id}>
                  <td>{formatDateTime(row.created_at)}</td>
                  <td>
                    <span className="admin-code-tag">{row.sale_number || `#${row.sale_id}`}</span>
                  </td>
                  <td>{row.branch_name || '—'}</td>
                  <td>{row.customer_name}</td>
                  <td>
                    <div className="disc-title-cell">
                      <span className="disc-title-main">
                        {row.discount_name_snapshot}
                        {!row.discount_exists && (
                          <span className="disc-mini-tag">Campaña archivada</span>
                        )}
                      </span>
                      <span className="disc-title-sub">
                        {DISCOUNT_TYPE_LABELS[row.discount_type] || row.discount_type} (
                        {row.discount_type === 'percentage'
                          ? `${row.discount_value}%`
                          : formatMoney(row.discount_value)}
                        ){row.variant_sku ? ` · SKU ${row.variant_sku}` : ''}
                      </span>
                    </div>
                  </td>
                  <td>
                    {row.coupon_code ? (
                      <span className="disc-coupon-code">{row.coupon_code}</span>
                    ) : (
                      <span className="admin-subtext">Automático</span>
                    )}
                  </td>
                  <td className="admin-price-cell" style={{ color: '#2c663d' }}>
                    -{formatMoney(row.applied_amount)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
