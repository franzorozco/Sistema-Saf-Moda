import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { settingsService } from '../services/admin/settingsService';

const DEFAULT_SETTINGS = {
  store_name: 'SafModa',
  store_tagline: 'Administración',
  default_currency: 'BOB',
  currency_symbol: 'Bs.',
  store_phone: '',
  store_tax_id: '',
  receipt_footer_message: '¡Gracias por su compra en SafModa!',
  default_customer_name: 'SIN NOMBRE',
  require_open_cash_register: false,
  allow_manual_discount_pos: true,
  max_manual_discount_percent: 20,
  auto_issue_receipt: false,
  default_invoice_series: 'FAC',
  default_receipt_series: 'REC',
  loyalty_enabled: true,
  loyalty_amount_per_point: 10,
  loyalty_point_value: 1,
  default_layaway_days: 15,
  layaway_min_deposit_percent: 20,
  gift_card_default_expiry_days: 180,
  default_min_stock_alert: 3,
  return_window_days: 15,
  default_tax_rate: 0,
};

const SettingsContext = createContext({
  settings: DEFAULT_SETTINGS,
  refreshSettings: async () => {},
});

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);

  const refreshSettings = useCallback(async (branchId = '') => {
    try {
      const res = await settingsService.getPublic(branchId);
      if (res?.data && typeof res.data === 'object') {
        setSettings((prev) => ({ ...prev, ...res.data }));
      }
    } catch {
      // Fallback silencioso si el usuario aún no está autenticado
    }
  }, []);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  return (
    <SettingsContext.Provider value={{ settings, refreshSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
