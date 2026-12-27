export const SALE_STATUS_LABELS = {
  completed: 'Completada',
  pending: 'Pendiente',
  partial_refund: 'Dev. parcial',
  refunded: 'Reembolsada',
  cancelled: 'Anulada',
};

export const SALE_CHANNEL_LABELS = {
  pos: 'POS / Tienda',
  online: 'Online',
  whatsapp: 'WhatsApp',
  marketplace: 'Marketplace',
};

export const DOCUMENT_TYPE_LABELS = {
  receipt: 'Recibo / Nota',
  invoice: 'Factura',
  credit_note: 'Nota de Crédito',
};

export const INVOICE_STATUS_LABELS = {
  issued: 'Emitido',
  voided: 'Anulado',
};

export const RETURN_TYPE_LABELS = {
  refund: 'Reembolso',
  exchange: 'Cambio',
  store_credit: 'Crédito tienda',
};

export const REFUND_METHOD_LABELS = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  qr_transfer: 'QR / Transferencia',
  store_credit: 'Crédito en tienda',
};

export const ITEM_CONDITION_LABELS = {
  resellable: 'Reventa (OK)',
  damaged: 'Dañado',
  defective: 'Defectuoso',
};

export function formatMoney(value) {
  const num = Number(value || 0);
  return `Bs. ${num.toLocaleString('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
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

export function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-BO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
