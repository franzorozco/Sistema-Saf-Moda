import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { financeService } from '../../../services/admin/financeService';

export default function SessionOpenModal({ isOpen, onClose, registers = [], employees = [], onOpened }) {
  const [cashRegisterId, setCashRegisterId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [openingAmount, setOpeningAmount] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const availableRegisters = registers.filter((r) => r.is_active && !r.is_open);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setCashRegisterId(availableRegisters[0]?.id ? String(availableRegisters[0].id) : '');
    setEmployeeId(employees[0]?.id ? String(employees[0].id) : '');
    setOpeningAmount('0');
  }, [isOpen, registers, employees]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!cashRegisterId || !employeeId) {
      setError('Selecciona la caja y el empleado responsable.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await financeService.openSession({
        cash_register_id: Number(cashRegisterId),
        employee_id: Number(employeeId),
        opening_amount: Number(openingAmount || 0),
      });
      onOpened?.(res.data);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo abrir la sesión de caja.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Apertura de Caja"
      title="Abrir sesión de caja"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="open-session-form"
            className="admin-btn admin-btn-primary"
            disabled={saving || availableRegisters.length === 0 || employees.length === 0}
          >
            {saving ? 'Abriendo...' : 'Abrir Caja'}
          </button>
        </>
      }
    >
      <form id="open-session-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        {availableRegisters.length === 0 ? (
          <div className="admin-alert">
            Todas las cajas activas ya tienen una sesión abierta o no hay cajas creadas.
          </div>
        ) : (
          <>
            <div className="admin-field">
              <label>Caja registradora *</label>
              <CustomSelect
                value={cashRegisterId}
                onChange={setCashRegisterId}
                options={availableRegisters.map((r) => ({
                  value: String(r.id),
                  label: `${r.code} · ${r.name} (${r.branch_name})`,
                }))}
              />
            </div>

            <div className="admin-field">
              <label>Empleado responsable *</label>
              <CustomSelect
                value={employeeId}
                onChange={setEmployeeId}
                emptyText="No hay empleados activos registrados"
                options={employees.map((e) => ({
                  value: String(e.id),
                  label: `${e.full_name} (${e.employee_code})`,
                }))}
              />
            </div>

            <div className="admin-field">
              <label>Fondo inicial en efectivo (Bs.) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={openingAmount}
                onChange={(e) => setOpeningAmount(e.target.value)}
                required
              />
            </div>
          </>
        )}
      </form>
    </BaseModal>
  );
}
