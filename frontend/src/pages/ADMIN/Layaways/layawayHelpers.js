export const LAYAWAY_STATUS_LABELS = {
  active: 'Activo',
  overdue: 'Vencido',
  expiring_soon: 'Por vencer',
  completed: 'Liquidado',
  expired: 'Expirado',
  cancelled: 'Cancelado',
};

export const GIFT_CARD_STATUS_LABELS = {
  active: 'Activa',
  depleted: 'Agotada',
  expired: 'Vencida',
  cancelled: 'Anulada',
};

export const GIFT_CARD_TX_LABELS = {
  issue: 'Emisión',
  redeem: 'Canje / Uso',
  refund: 'Reembolso / Recarga',
  adjustment: 'Ajuste manual',
};

export function formatMoney(value) {
  const num = Number(value || 0);
  return `Bs. ${num.toLocaleString('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-BO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-BO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function defaultExpiryDateInput(days = 15) {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, Number(days || 15)));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toDateInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
