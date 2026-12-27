import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import { discountService } from '../../../services/admin/discountService';
import {
  APPLIES_TO_LABELS,
  DISCOUNT_TYPE_LABELS,
  formatBenefitBadge,
  formatDateTime,
  formatMoney,
  LIFECYCLE_LABELS,
  TIER_LABELS,
} from './discountHelpers';

export default function DiscountDetailModal({
  discountId,
  onClose,
  onEdit,
  onCreateCouponForDiscount,
  onCreateBatchForDiscount,
}) {
  const [tab, setTab] = useState('rules'); // 'rules' | 'coupons' | 'history'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);
  const [copiedCode, setCopiedCode] = useState('');

  const loadDetail = async () => {
    if (!discountId) return;
    setLoading(true);
    setError('');
    try {
      const res = await discountService.getDetail(discountId);
      setDetail(res.data);
    } catch (err) {
      setError(err.message || 'No se pudo cargar el detalle.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!discountId) {
      setDetail(null);
      return;
    }
    setTab('rules');
    loadDetail();
  }, [discountId]);

  const handleCopy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggleCoupon = async (couponId) => {
    try {
      const res = await discountService.toggleCoupon(couponId);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              coupons: prev.coupons.map((c) => (c.id === couponId ? res.data : c)),
            }
          : prev
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const d = detail?.discount;
  const coupons = detail?.coupons || [];
  const applications = detail?.applications || [];

  return (
    <BaseModal
      isOpen={Boolean(discountId)}
      onClose={onClose}
      eyebrow={d ? `Campaña · ${d.code || 'SIN CÓDIGO'}` : 'Detalle de Campaña'}
      title={d ? d.name : 'Cargando...'}
      size="xl"
      footer={
        <>
          {d && !d.is_deleted && (
            <button
              type="button"
              className="admin-btn"
              onClick={() => {
                onClose();
                onEdit?.(d);
              }}
            >
              Editar Campaña
            </button>
          )}
          <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
            Cerrar
          </button>
        </>
      }
    >
      {error && <div className="admin-alert">{error}</div>}
      {loading && <p className="admin-empty">Cargando detalles de la campaña...</p>}

      {!loading && d && (
        <div className="admin-form">
          <div className="disc-detail-banner">
            <div>
              <div className="disc-title-main">
                <span className="disc-benefit-pill">{formatBenefitBadge(d)}</span>
                <span className={`disc-status-pill is-${d.lifecycle_status}`}>
                  {LIFECYCLE_LABELS[d.lifecycle_status] || d.lifecycle_status}
                </span>
                {d.requires_coupon && <span className="disc-mini-tag is-accent">Requiere cupón</span>}
                {d.is_stackable && <span className="disc-mini-tag">Acumulable</span>}
              </div>
              {d.description && <p className="admin-subtext">{d.description}</p>}
            </div>

            {!d.is_deleted && (
              <div className="admin-actions-row">
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() => {
                    onClose();
                    onCreateCouponForDiscount?.(d.id);
                  }}
                >
                  + Cupón
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() => {
                    onClose();
                    onCreateBatchForDiscount?.(d.id);
                  }}
                >
                  + Lote Cupones
                </button>
              </div>
            )}
          </div>

          <div className="disc-detail-kpis">
            <div className="disc-detail-kpi">
              <span>Usos registrados</span>
              <strong>
                {d.times_used}
                {d.max_uses ? ` / ${d.max_uses}` : ''}
              </strong>
            </div>
            <div className="disc-detail-kpi">
              <span>Ahorro histórico</span>
              <strong>{formatMoney(d.total_saved_amount)}</strong>
            </div>
            <div className="disc-detail-kpi">
              <span>Cupones activos</span>
              <strong>
                {d.active_coupons_count} / {d.coupons_count}
              </strong>
            </div>
            <div className="disc-detail-kpi">
              <span>Prioridad</span>
              <strong>#{d.priority}</strong>
            </div>
          </div>

          <div className="admin-tabs">
            <button
              type="button"
              className={`admin-tab ${tab === 'rules' ? 'is-active' : ''}`}
              onClick={() => setTab('rules')}
            >
              Reglas y Segmentación
            </button>
            <button
              type="button"
              className={`admin-tab ${tab === 'coupons' ? 'is-active' : ''}`}
              onClick={() => setTab('coupons')}
            >
              Cupones ({coupons.length})
            </button>
            <button
              type="button"
              className={`admin-tab ${tab === 'history' ? 'is-active' : ''}`}
              onClick={() => setTab('history')}
            >
              Historial en Ventas ({applications.length})
            </button>
          </div>

          {tab === 'rules' && (
            <div className="admin-form">
              <div className="disc-rule-grid">
                <div className="disc-rule-card">
                  <small>Tipo y Beneficio</small>
                  <strong>
                    {DISCOUNT_TYPE_LABELS[d.discount_type]} · {formatBenefitBadge(d)}
                  </strong>
                  {d.max_discount_amount != null && (
                    <span className="admin-subtext">Tope máx: {formatMoney(d.max_discount_amount)}</span>
                  )}
                </div>
                <div className="disc-rule-card">
                  <small>Vigencia</small>
                  <strong>Desde: {formatDateTime(d.starts_at)}</strong>
                  <span className="admin-subtext">
                    Hasta: {d.ends_at ? formatDateTime(d.ends_at) : 'Sin fecha de vencimiento'}
                  </span>
                </div>
                <div className="disc-rule-card">
                  <small>Mínimos y Máximos</small>
                  <strong>
                    Compra: {formatMoney(d.min_purchase_amount)}
                    {d.max_purchase_amount != null ? ` – ${formatMoney(d.max_purchase_amount)}` : '+'}
                  </strong>
                  <span className="admin-subtext">
                    Prendas mín: {d.min_items_quantity} · Por cliente:{' '}
                    {d.max_uses_per_customer ? `${d.max_uses_per_customer} uso(s)` : 'Ilimitado'}
                  </span>
                </div>
              </div>

              <div className="disc-rule-card">
                <small>Sucursales Habilitadas</small>
                {d.branches?.length > 0 ? (
                  <div className="admin-chips">
                    {d.branches.map((b) => (
                      <span key={b.id} className="admin-chip">
                        {b.code} · {b.name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <strong>Todas las sucursales activas</strong>
                )}
              </div>

              <div className="disc-rule-card">
                <small>Alcance en Catálogo ({APPLIES_TO_LABELS[d.applies_to] || d.applies_to})</small>
                {d.applies_to === 'entire_order' ? (
                  <strong>Aplica a todos los productos y conjuntos del pedido</strong>
                ) : d.targets?.length > 0 ? (
                  <div className="admin-chips">
                    {d.targets.map((t) => (
                      <span key={`${t.type}-${t.id}`} className="admin-chip">
                        {t.code ? `${t.code} · ` : ''}
                        {t.label}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="admin-subtext">Sin objetivos seleccionados.</span>
                )}
              </div>

              <div className="disc-rule-card">
                <small>Audiencia (Clientes, Niveles y Empleados)</small>
                {!d.customer_tiers?.length && !d.customers?.length && !d.employees?.length ? (
                  <strong>Todo el público (incluyendo ventas en blanco / Sin Nombre)</strong>
                ) : (
                  <div className="admin-form" style={{ gap: '0.5rem' }}>
                    {d.customer_tiers?.length > 0 && (
                      <div className="admin-chips">
                        {d.customer_tiers.map((tier) => (
                          <span key={tier} className="admin-chip">
                            Nivel: {TIER_LABELS[tier] || tier}
                          </span>
                        ))}
                      </div>
                    )}
                    {d.customers?.length > 0 && (
                      <div className="admin-chips">
                        {d.customers.map((c) => (
                          <span key={c.id} className="admin-chip">
                            Cliente: {c.full_name} ({c.customer_code})
                          </span>
                        ))}
                      </div>
                    )}
                    {d.employees?.length > 0 && (
                      <div className="admin-chips">
                        {d.employees.map((e) => (
                          <span key={e.id} className="admin-chip">
                            Empleado: {e.full_name} ({e.employee_code})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'coupons' && (
            <div className="modal-table-box">
              {coupons.length === 0 ? (
                <p className="admin-empty">Esta campaña aún no tiene cupones emitidos.</p>
              ) : (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Código</th>
                        <th>Cliente</th>
                        <th>Usos</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coupons.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <div className="disc-coupon-code-wrap">
                              <span className="disc-coupon-code">{c.code}</span>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost"
                                onClick={() => handleCopy(c.code)}
                              >
                                {copiedCode === c.code ? 'Copiado' : 'Copiar'}
                              </button>
                            </div>
                          </td>
                          <td>{c.customer_name || 'Público'}</td>
                          <td>
                            {c.times_used}
                            {c.usage_limit ? ` / ${c.usage_limit}` : ' / ∞'}
                          </td>
                          <td>
                            <span className={`disc-status-pill is-${c.lifecycle_status}`}>
                              {LIFECYCLE_LABELS[c.lifecycle_status] || c.lifecycle_status}
                            </span>
                          </td>
                          <td>
                            <label className="admin-switch" title="Activar / Desactivar">
                              <input
                                type="checkbox"
                                checked={c.is_active}
                                onChange={() => handleToggleCoupon(c.id)}
                              />
                              <span className="admin-switch-slider" />
                            </label>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="modal-table-box">
              {applications.length === 0 ? (
                <p className="admin-empty">Aún no se registran ventas con este descuento.</p>
              ) : (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Venta</th>
                        <th>Sucursal</th>
                        <th>Cliente</th>
                        <th>Cupón</th>
                        <th>Descontado</th>
                        <th>Fecha</th>
                      </tr>
                    </thead>
                    <tbody>
                      {applications.map((a) => (
                        <tr key={a.id}>
                          <td>
                            <span className="admin-code-tag">{a.sale_number || `#${a.sale_id}`}</span>
                          </td>
                          <td>{a.branch_name || '—'}</td>
                          <td>{a.customer_name}</td>
                          <td>{a.coupon_code ? <span className="disc-coupon-code">{a.coupon_code}</span> : 'Automático'}</td>
                          <td className="admin-price-cell">-{formatMoney(a.applied_amount)}</td>
                          <td>{formatDateTime(a.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </BaseModal>
  );
}
