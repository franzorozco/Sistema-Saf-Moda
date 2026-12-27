import { useEffect, useState } from 'react';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';
import {
  formatBenefitBadge,
  formatMoney,
  nowDatetimeLocalValue,
} from './discountHelpers';

export default function DiscountSimulatorTab({ meta }) {
  const [branchId, setBranchId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [simDate, setSimDate] = useState(nowDatetimeLocalValue());
  const [lines, setLines] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!branchId && meta.branches?.length > 0) {
      setBranchId(String(meta.branches[0].id));
    }
    if (lines.length === 0 && meta.variants?.length > 0) {
      const first = meta.variants[0];
      setLines([
        {
          id: Date.now(),
          variant_id: String(first.id),
          quantity: 1,
          unit_price: String(first.base_price ?? 0),
        },
      ]);
    }
  }, [meta.branches, meta.variants]);

  const variantOptions = (meta.variants || []).map((v) => ({
    value: String(v.id),
    label: `${v.sku} · ${v.product_name} (${v.variant_label}) — Bs. ${Number(v.base_price || 0).toFixed(2)}`,
  }));

  const handleAddLine = () => {
    const fallback = meta.variants?.[0];
    setLines((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        variant_id: fallback ? String(fallback.id) : '',
        quantity: 1,
        unit_price: fallback ? String(fallback.base_price ?? 0) : '0',
      },
    ]);
  };

  const handleChangeLine = (lineId, field, value) => {
    setLines((prev) =>
      prev.map((ln) => {
        if (ln.id !== lineId) return ln;
        if (field === 'variant_id') {
          const found = (meta.variants || []).find((v) => String(v.id) === String(value));
          return {
            ...ln,
            variant_id: value,
            unit_price: found ? String(found.base_price ?? 0) : ln.unit_price,
          };
        }
        return { ...ln, [field]: value };
      })
    );
  };

  const handleRemoveLine = (lineId) => {
    setLines((prev) => prev.filter((ln) => ln.id !== lineId));
  };

  const handleSimulate = async (e) => {
    e.preventDefault();
    const validItems = lines
      .filter((ln) => ln.variant_id && Number(ln.quantity) > 0)
      .map((ln) => ({
        variant_id: Number(ln.variant_id),
        quantity: Number(ln.quantity),
        unit_price: ln.unit_price !== '' ? Number(ln.unit_price) : null,
      }));

    if (validItems.length === 0) {
      setError('Agrega al menos una variante al carrito de prueba.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await discountService.simulate({
        branch_id: branchId ? Number(branchId) : null,
        customer_id: customerId ? Number(customerId) : null,
        employee_id: employeeId ? Number(employeeId) : null,
        coupon_code: couponCode.trim() || null,
        at: simDate || null,
        items: validItems,
      });
      setResult(res.data);
    } catch (err) {
      setError(err.message || 'No se pudo ejecutar la simulación.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="disc-sim-layout">
      <form className="disc-sim-card" onSubmit={handleSimulate}>
        <div className="admin-panel-header">
          <div>
            <h2>Simulador de Reglas y Carrito</h2>
            <span className="admin-subtext">
              Prueba cómo se combinan tus campañas, sucursales, clientes, empleados y cupones antes de vender.
            </span>
          </div>
        </div>

        {error && <div className="admin-alert">{error}</div>}

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Sucursal</label>
            <CustomSelect
              value={branchId}
              onChange={setBranchId}
              placeholder="Seleccionar sucursal..."
              options={(meta.branches || []).map((b) => ({
                value: String(b.id),
                label: `${b.code} · ${b.name}`,
              }))}
            />
          </div>

          <div className="admin-field">
            <label>Cliente (opcional)</label>
            <CustomSelect
              value={customerId}
              onChange={setCustomerId}
              placeholder="Venta en blanco / Sin Nombre"
              options={[
                { value: '', label: 'Venta en blanco (SIN NOMBRE)' },
                ...(meta.customers || []).map((c) => ({
                  value: String(c.id),
                  label: `${c.full_name} · ${c.customer_tier?.toUpperCase()}`,
                })),
              ]}
            />
          </div>

          <div className="admin-field">
            <label>Empleado / Beneficio personal</label>
            <CustomSelect
              value={employeeId}
              onChange={setEmployeeId}
              placeholder="Ningún empleado"
              options={[
                { value: '', label: 'Sin empleado específico' },
                ...(meta.employees || []).map((e) => ({
                  value: String(e.id),
                  label: `${e.full_name} (${e.employee_code})`,
                })),
              ]}
            />
          </div>
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Código de cupón (opcional)</label>
            <input
              className="admin-input"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              placeholder="Ej. VERANO20"
            />
          </div>
          <div className="admin-field">
            <label>Fecha y hora de prueba</label>
            <input
              type="datetime-local"
              className="admin-input"
              value={simDate}
              onChange={(e) => setSimDate(e.target.value)}
            />
          </div>
        </div>

        <div className="admin-panel-header">
          <span className="disc-section-title">Prendas / Variantes en el carrito</span>
          <button type="button" className="admin-btn admin-btn-sm" onClick={handleAddLine}>
            + Agregar Variante
          </button>
        </div>

        {lines.length === 0 ? (
          <p className="admin-empty">Agrega variantes del catálogo para simular.</p>
        ) : (
          <div className="admin-form" style={{ gap: '0.6rem' }}>
            {lines.map((ln) => (
              <div key={ln.id} className="disc-sim-line">
                <div className="admin-field">
                  <label>Variante (SKU)</label>
                  <CustomSelect
                    value={ln.variant_id}
                    onChange={(val) => handleChangeLine(ln.id, 'variant_id', val)}
                    placeholder="Elegir variante..."
                    options={variantOptions}
                  />
                </div>
                <div className="admin-field">
                  <label>Cant.</label>
                  <input
                    type="number"
                    min="1"
                    className="admin-input"
                    value={ln.quantity}
                    onChange={(e) => handleChangeLine(ln.id, 'quantity', e.target.value)}
                  />
                </div>
                <div className="admin-field">
                  <label>Precio (Bs.)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="admin-input"
                    value={ln.unit_price}
                    onChange={(e) => handleChangeLine(ln.id, 'unit_price', e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                  onClick={() => handleRemoveLine(ln.id)}
                  title="Quitar"
                >
                  Quitar
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="admin-actions-row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={loading || lines.length === 0}
          >
            {loading ? 'Evaluando reglas...' : 'Evaluar Promociones'}
          </button>
        </div>
      </form>

      {/* RESULTADO */}
      <div className="disc-sim-card is-tinted">
        <div className="admin-panel-header">
          <div>
            <h2>Resultado de Evaluación</h2>
            <span className="admin-subtext">
              Cálculo exacto según prioridad, acumulabilidad y restricciones.
            </span>
          </div>
        </div>

        {!result ? (
          <p className="admin-empty">
            Configura un escenario a la izquierda y presiona <strong>Evaluar Promociones</strong> para ver qué descuentos aplican y por qué.
          </p>
        ) : (
          <div className="admin-form">
            <div className="disc-sim-totals">
              <div className="disc-sim-total-box">
                <span>Subtotal</span>
                <strong>{formatMoney(result.subtotal)}</strong>
              </div>
              <div className="disc-sim-total-box">
                <span>Ahorro ({result.savings_percent}%)</span>
                <strong style={{ color: '#2c663d' }}>-{formatMoney(result.discount_total)}</strong>
              </div>
              <div className="disc-sim-total-box is-highlight">
                <span>Total Final</span>
                <strong>{formatMoney(result.final_total)}</strong>
              </div>
            </div>

            {result.coupon && (
              <div className={result.coupon.valid ? 'disc-alert-success' : 'admin-alert'}>
                <strong>Cupón {result.coupon.code}:</strong> {result.coupon.reason}
              </div>
            )}

            <div>
              <span className="disc-section-title">
                Promociones Aplicadas ({result.applied_discounts?.length || 0})
              </span>
              {result.applied_discounts?.length === 0 ? (
                <p className="admin-subtext" style={{ marginTop: '0.4rem' }}>
                  Ninguna campaña cumplió todas las condiciones para este carrito.
                </p>
              ) : (
                <div className="admin-form" style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
                  {result.applied_discounts.map((ad) => (
                    <div key={ad.discount_id} className="disc-sim-result-item is-applied">
                      <div>
                        <strong>{ad.name}</strong>
                        <span className="admin-subtext">
                          {ad.code} · Prioridad #{ad.priority} · {formatBenefitBadge(ad)}
                          {ad.coupon_code ? ` · Cupón ${ad.coupon_code}` : ''}
                        </span>
                      </div>
                      <strong className="admin-price-cell" style={{ color: '#2c663d' }}>
                        -{formatMoney(ad.applied_amount)}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {result.lines?.length > 0 && (
              <div>
                <span className="disc-section-title">Desglose por Variante</span>
                <div className="modal-table-box" style={{ marginTop: '0.5rem' }}>
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Variante</th>
                          <th>Cant.</th>
                          <th>Subtotal</th>
                          <th>Desc.</th>
                          <th>Final</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.lines.map((ln) => (
                          <tr key={`${ln.variant_id}-${ln.line_index}`}>
                            <td>
                              <strong>{ln.product_name}</strong>
                              <span className="admin-subtext">
                                {ln.sku} · {ln.variant_label}
                              </span>
                            </td>
                            <td>{ln.quantity}</td>
                            <td>{formatMoney(ln.line_subtotal)}</td>
                            <td style={{ color: ln.discount_applied > 0 ? '#2c663d' : undefined }}>
                              {ln.discount_applied > 0 ? `-${formatMoney(ln.discount_applied)}` : '—'}
                            </td>
                            <td className="admin-price-cell">{formatMoney(ln.remaining_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {result.skipped_discounts?.length > 0 && (
              <div>
                <span className="disc-section-title">
                  Campañas Evaluadas y Descartadas ({result.skipped_discounts.length})
                </span>
                <div className="admin-form" style={{ gap: '0.4rem', marginTop: '0.5rem' }}>
                  {result.skipped_discounts.map((sk) => (
                    <div key={sk.discount_id} className="disc-sim-result-item is-skipped">
                      <div>
                        <strong>{sk.name}</strong>{' '}
                        <span className="admin-code-tag">{sk.code}</span>
                        <span className="admin-subtext">{sk.reason}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
