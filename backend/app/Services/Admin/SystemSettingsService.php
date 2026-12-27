<?php

namespace App\Services\Admin;

use App\Models\AuditLog;
use App\Models\SystemSetting;
use Illuminate\Support\Facades\DB;

class SystemSettingsService
{
    public const GROUP_LABELS = [
        'general' => 'Tienda e Identidad',
        'pos' => 'Punto de Venta y Comprobantes',
        'loyalty' => 'Fidelización y Puntos',
        'layaway' => 'Apartados y Gift Cards',
        'inventory' => 'Inventario y Devoluciones',
        'sales' => 'Impuestos y Comisiones',
    ];

    public const DEFINITIONS = [
        // TIENDA E IDENTIDAD
        'store_name' => [
            'group' => 'general',
            'label' => 'Nombre comercial de la tienda',
            'description' => 'Se muestra en el encabezado del panel, en los recibos y en las facturas.',
            'type' => 'string',
            'default' => 'SafModa',
            'is_public' => true,
        ],
        'store_tagline' => [
            'group' => 'general',
            'label' => 'Subtítulo / Eslogan',
            'description' => 'Texto breve debajo del nombre comercial en el panel administrativo.',
            'type' => 'string',
            'default' => 'Administración',
            'is_public' => true,
        ],
        'default_currency' => [
            'group' => 'general',
            'label' => 'Moneda por defecto',
            'description' => 'Código ISO de moneda para nuevas ventas y reportes.',
            'type' => 'string',
            'default' => 'BOB',
            'is_public' => true,
            'options' => [
                ['value' => 'BOB', 'label' => 'BOB — Boliviano'],
                ['value' => 'USD', 'label' => 'USD — Dólar estadounidense'],
                ['value' => 'PEN', 'label' => 'PEN — Sol peruano'],
                ['value' => 'ARS', 'label' => 'ARS — Peso argentino'],
                ['value' => 'CLP', 'label' => 'CLP — Peso chileno'],
            ],
        ],
        'currency_symbol' => [
            'group' => 'general',
            'label' => 'Símbolo monetario',
            'description' => 'Símbolo visible en precios y comprobantes (ej. Bs., $, S/).',
            'type' => 'string',
            'default' => 'Bs.',
            'is_public' => true,
        ],
        'store_phone' => [
            'group' => 'general',
            'label' => 'Teléfono principal / WhatsApp',
            'description' => 'Se imprime en el encabezado de las notas de venta y comprobantes.',
            'type' => 'string',
            'default' => '',
            'is_public' => true,
        ],
        'store_tax_id' => [
            'group' => 'general',
            'label' => 'NIT / RUC de la empresa',
            'description' => 'Identificación tributaria mostrada en los comprobantes emitidos.',
            'type' => 'string',
            'default' => '',
            'is_public' => true,
        ],
        'receipt_footer_message' => [
            'group' => 'general',
            'label' => 'Mensaje al pie del recibo',
            'description' => 'Texto de agradecimiento o política de cambios impreso al final del comprobante.',
            'type' => 'string',
            'default' => '¡Gracias por su compra en SafModa!',
            'is_public' => true,
        ],

        // POS Y COMPROBANTES
        'default_customer_name' => [
            'group' => 'pos',
            'label' => 'Nombre por defecto (venta en blanco)',
            'description' => 'Nombre que se asigna cuando el cliente no solicita datos ni cuenta.',
            'type' => 'string',
            'default' => 'SIN NOMBRE',
            'is_public' => true,
        ],
        'require_open_cash_register' => [
            'group' => 'pos',
            'label' => 'Exigir caja abierta para vender',
            'description' => 'Bloquea el registro de ventas en la sucursal si no existe una sesión de caja abierta.',
            'type' => 'boolean',
            'default' => false,
            'is_public' => true,
        ],
        'allow_manual_discount_pos' => [
            'group' => 'pos',
            'label' => 'Permitir descuentos manuales en POS',
            'description' => 'Habilita o restringe la aplicación de descuentos manuales en caja.',
            'type' => 'boolean',
            'default' => true,
            'is_public' => true,
        ],
        'max_manual_discount_percent' => [
            'group' => 'pos',
            'label' => 'Tope máximo de descuento manual (%)',
            'description' => 'Porcentaje máximo permitido para descuentos manuales en una venta.',
            'type' => 'decimal',
            'default' => 20,
            'is_public' => true,
        ],
        'auto_issue_receipt' => [
            'group' => 'pos',
            'label' => 'Emitir recibo automáticamente al vender',
            'description' => 'Genera un comprobante REC- correlativo automáticamente en cada nueva venta.',
            'type' => 'boolean',
            'default' => false,
            'is_public' => true,
        ],
        'default_invoice_series' => [
            'group' => 'pos',
            'label' => 'Serie por defecto para Facturas',
            'description' => 'Prefijo correlativo al emitir facturas formales (ej. FAC).',
            'type' => 'string',
            'default' => 'FAC',
            'is_public' => true,
        ],
        'default_receipt_series' => [
            'group' => 'pos',
            'label' => 'Serie por defecto para Recibos',
            'description' => 'Prefijo correlativo al emitir notas de venta / recibos (ej. REC).',
            'type' => 'string',
            'default' => 'REC',
            'is_public' => true,
        ],

        // FIDELIZACIÓN
        'loyalty_enabled' => [
            'group' => 'loyalty',
            'label' => 'Activar programa de puntos',
            'description' => 'Otorga puntos de fidelidad automáticamente a clientes registrados al completar compras.',
            'type' => 'boolean',
            'default' => true,
            'is_public' => true,
        ],
        'loyalty_amount_per_point' => [
            'group' => 'loyalty',
            'label' => 'Monto de compra por cada 1 punto',
            'description' => 'Ejemplo: 10 significa que el cliente gana 1 punto por cada Bs. 10 gastados.',
            'type' => 'decimal',
            'default' => 10,
            'is_public' => true,
        ],
        'loyalty_point_value' => [
            'group' => 'loyalty',
            'label' => 'Valor referencial de 1 punto',
            'description' => 'Equivalencia monetaria referencial para canjes y reportes.',
            'type' => 'decimal',
            'default' => 1,
            'is_public' => true,
        ],

        // APARTADOS Y GIFT CARDS
        'default_layaway_days' => [
            'group' => 'layaway',
            'label' => 'Días de vigencia por defecto en apartados',
            'description' => 'Plazo sugerido al crear una nueva reserva de prendas.',
            'type' => 'integer',
            'default' => 15,
            'is_public' => true,
        ],
        'layaway_min_deposit_percent' => [
            'group' => 'layaway',
            'label' => 'Adelanto / seña mínima en apartados (%)',
            'description' => 'Porcentaje mínimo del total exigido para reservar stock (0 = sin mínimo).',
            'type' => 'decimal',
            'default' => 20,
            'is_public' => true,
        ],
        'gift_card_default_expiry_days' => [
            'group' => 'layaway',
            'label' => 'Vigencia sugerida de Gift Cards (días)',
            'description' => 'Plazo predeterminado en días al emitir nuevas tarjetas de regalo (0 = sin vencimiento).',
            'type' => 'integer',
            'default' => 180,
            'is_public' => true,
        ],

        // INVENTARIO Y DEVOLUCIONES
        'default_min_stock_alert' => [
            'group' => 'inventory',
            'label' => 'Alerta de stock mínimo por defecto',
            'description' => 'Cantidad mínima sugerida para alertas de reposición en nuevos ingresos.',
            'type' => 'integer',
            'default' => 3,
            'is_public' => true,
        ],
        'allow_negative_stock' => [
            'group' => 'inventory',
            'label' => 'Permitir stock negativo',
            'description' => 'Permite registrar salidas aunque el almacén no tenga unidades registradas (no recomendado).',
            'type' => 'boolean',
            'default' => false,
            'is_public' => false,
        ],
        'return_window_days' => [
            'group' => 'inventory',
            'label' => 'Plazo máximo para devoluciones / cambios (días)',
            'description' => 'Bloquea devoluciones de ventas con mayor antigüedad (0 = sin límite de días).',
            'type' => 'integer',
            'default' => 15,
            'is_public' => true,
        ],

        // IMPUESTOS Y COMISIONES
        'default_tax_rate' => [
            'group' => 'sales',
            'label' => 'Tasa de impuesto por defecto (%)',
            'description' => 'Porcentaje referencial de impuesto aplicable al catálogo y facturación.',
            'type' => 'decimal',
            'default' => 0,
            'is_public' => true,
        ],
        'auto_calculate_commissions' => [
            'group' => 'sales',
            'label' => 'Calcular comisiones automáticamente',
            'description' => 'Genera registro de comisión al vendedor cuando se completa una venta o apartado.',
            'type' => 'boolean',
            'default' => true,
            'is_public' => false,
        ],
    ];

    public function get(string $key, ?int $branchId = null, mixed $default = null): mixed
    {
        $def = self::DEFINITIONS[$key] ?? null;
        $fallback = $default ?? ($def['default'] ?? null);
        $type = $def['type'] ?? 'string';

        if ($branchId !== null) {
            $branchRow = SystemSetting::where('branch_id', $branchId)
                ->where('setting_key', $key)
                ->first();
            if ($branchRow !== null) {
                return $this->castValue($branchRow->setting_value, $branchRow->value_type ?: $type);
            }
        }

        $globalRow = SystemSetting::whereNull('branch_id')
            ->where('setting_key', $key)
            ->first();

        if ($globalRow !== null) {
            return $this->castValue($globalRow->setting_value, $globalRow->value_type ?: $type);
        }

        return $this->castValue($fallback, $type);
    }

    public function allForScope(?int $branchId = null): array
    {
        $globalRows = SystemSetting::whereNull('branch_id')->get()->keyBy('setting_key');
        $branchRows = $branchId !== null
            ? SystemSetting::where('branch_id', $branchId)->get()->keyBy('setting_key')
            : collect();

        $grouped = [];
        foreach (self::GROUP_LABELS as $groupKey => $groupLabel) {
            $grouped[$groupKey] = [
                'group_name' => $groupKey,
                'label' => $groupLabel,
                'items' => [],
            ];
        }

        foreach (self::DEFINITIONS as $key => $def) {
            $gRow = $globalRows->get($key);
            $bRow = $branchRows->get($key);

            $globalVal = $gRow !== null
                ? $this->castValue($gRow->setting_value, $def['type'])
                : $this->castValue($def['default'], $def['type']);

            $isOverridden = $branchId !== null && $bRow !== null;
            $effectiveVal = $isOverridden
                ? $this->castValue($bRow->setting_value, $def['type'])
                : $globalVal;

            $grouped[$def['group']]['items'][] = [
                'key' => $key,
                'group_name' => $def['group'],
                'label' => $def['label'],
                'description' => $def['description'],
                'value_type' => $def['type'],
                'options' => $def['options'] ?? null,
                'is_public' => (bool) ($def['is_public'] ?? false),
                'global_value' => $globalVal,
                'effective_value' => $effectiveVal,
                'is_overridden' => $isOverridden,
                'updated_at' => ($bRow ?? $gRow)?->updated_at,
            ];
        }

        return array_values($grouped);
    }

    public function publicConfig(?int $branchId = null): array
    {
        $result = [];
        foreach (self::DEFINITIONS as $key => $def) {
            if (!empty($def['is_public'])) {
                $result[$key] = $this->get($key, $branchId);
            }
        }
        return $result;
    }

    public function upsertMany(
        array $items,
        ?int $branchId = null,
        ?int $userId = null,
        ?string $ip = null,
        ?string $ua = null
    ): void {
        DB::transaction(function () use ($items, $branchId, $userId, $ip, $ua) {
            foreach ($items as $item) {
                $key = trim((string) ($item['key'] ?? ''));
                if ($key === '') {
                    continue;
                }

                $def = self::DEFINITIONS[$key] ?? null;
                $type = $def['type'] ?? ($item['value_type'] ?? 'string');
                $group = $def['group'] ?? ($item['group_name'] ?? 'general');
                $desc = $def['description'] ?? ($item['description'] ?? null);
                $isPublic = $def ? (bool) ($def['is_public'] ?? false) : (bool) ($item['is_public'] ?? false);

                $storedValue = $this->serializeValue($item['value'] ?? null, $type);

                $query = SystemSetting::where('setting_key', $key);
                if ($branchId === null) {
                    $query->whereNull('branch_id');
                } else {
                    $query->where('branch_id', $branchId);
                }

                $existing = $query->first();
                if ($existing) {
                    $old = $existing->setting_value;
                    $existing->update([
                        'group_name' => $group,
                        'setting_value' => $storedValue,
                        'value_type' => $type,
                        'description' => $desc ? mb_substr($desc, 0, 255) : null,
                        'is_public' => $isPublic,
                    ]);
                    if ($old !== $storedValue) {
                        $this->logChange($existing->id, $branchId, $userId, 'UPDATE', [$key => $old], [$key => $storedValue], $ip, $ua);
                    }
                } else {
                    $created = SystemSetting::create([
                        'branch_id' => $branchId,
                        'group_name' => $group,
                        'setting_key' => $key,
                        'setting_value' => $storedValue,
                        'value_type' => $type,
                        'description' => $desc ? mb_substr($desc, 0, 255) : null,
                        'is_public' => $isPublic,
                    ]);
                    $this->logChange($created->id, $branchId, $userId, 'INSERT', null, [$key => $storedValue], $ip, $ua);
                }
            }
        });
    }

    public function resetBranchOverride(string $key, int $branchId): bool
    {
        return SystemSetting::where('branch_id', $branchId)
            ->where('setting_key', $key)
            ->delete() > 0;
    }

    private function castValue(mixed $value, string $type): mixed
    {
        if ($value === null) {
            return match ($type) {
                'boolean' => false,
                'integer' => 0,
                'decimal' => 0.0,
                'json' => [],
                default => '',
            };
        }

        return match ($type) {
            'boolean' => filter_var($value, FILTER_VALIDATE_BOOLEAN),
            'integer' => (int) $value,
            'decimal' => (float) $value,
            'json' => is_array($value) ? $value : (json_decode((string) $value, true) ?? []),
            default => (string) $value,
        };
    }

    private function serializeValue(mixed $value, string $type): string
    {
        return match ($type) {
            'boolean' => filter_var($value, FILTER_VALIDATE_BOOLEAN) ? 'true' : 'false',
            'integer' => (string) (int) $value,
            'decimal' => (string) round((float) $value, 2),
            'json' => is_string($value) ? $value : (json_encode($value) ?: '{}'),
            default => trim((string) ($value ?? '')),
        };
    }

    private function logChange(
        int $entityId,
        ?int $branchId,
        ?int $userId,
        string $action,
        ?array $old,
        ?array $new,
        ?string $ip,
        ?string $ua
    ): void {
        AuditLog::create([
            'user_id' => $userId,
            'branch_id' => $branchId,
            'entity_table' => 'system_settings',
            'entity_id' => $entityId,
            'action' => $action,
            'old_values' => $old,
            'new_values' => $new,
            'ip_address' => $ip,
            'user_agent' => $ua ? substr($ua, 0, 300) : null,
        ]);
    }
}
