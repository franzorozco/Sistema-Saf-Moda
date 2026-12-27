<?php

namespace App\Services\Pos;

use App\Models\AuditLog;
use App\Models\CashRegisterSession;
use App\Models\Coupon;
use App\Models\CouponRedemption;
use App\Models\Customer;
use App\Models\Discount;
use App\Models\Employee;
use App\Models\EmployeeCommission;
use App\Models\Inventory;
use App\Models\Invoice;
use App\Models\LoyaltyTransaction;
use App\Models\PaymentMethod;
use App\Models\ProductVariant;
use App\Models\Sale;
use App\Models\SaleDiscount;
use App\Models\SaleItem;
use App\Models\SalePayment;
use App\Models\Warehouse;
use App\Services\Admin\InventoryService;
use App\Services\Admin\SystemSettingsService;
use App\Support\CodeGenerator;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class SaleService
{
    public function __construct(
        private readonly InventoryService $inventoryService,
        private readonly SystemSettingsService $settingsService
    ) {
    }

    public function createSale(
        array $payload,
        ?int $userId = null,
        ?string $ipAddress = null,
        ?string $userAgent = null
    ): array {
        $warehouse = Warehouse::findOrFail((int) $payload['warehouse_id']);
        $branchId = (int) ($payload['branch_id'] ?? $warehouse->branch_id);

        $defaultCustomerName = (string) $this->settingsService->get('default_customer_name', $branchId, 'SIN NOMBRE');
        $defaultCurrency = (string) $this->settingsService->get('default_currency', $branchId, 'BOB');
        $requireOpenRegister = (bool) $this->settingsService->get('require_open_cash_register', $branchId, false);
        $autoIssueReceipt = (bool) $this->settingsService->get('auto_issue_receipt', $branchId, false);
        $defaultReceiptSeries = (string) $this->settingsService->get('default_receipt_series', $branchId, 'REC');
        $loyaltyEnabled = (bool) $this->settingsService->get('loyalty_enabled', $branchId, true);
        $amountPerPoint = max(0.01, (float) $this->settingsService->get('loyalty_amount_per_point', $branchId, 10));
        $autoCommissions = (bool) $this->settingsService->get('auto_calculate_commissions', $branchId, true);

        $customer = !empty($payload['customer_id'])
            ? Customer::with('person:id,first_name,last_name,document_number')->findOrFail((int) $payload['customer_id'])
            : null;

        $customerName = !empty($payload['customer_name_snapshot'])
            ? trim((string) $payload['customer_name_snapshot'])
            : ($customer
                ? trim(($customer->person?->first_name ?? '') . ' ' . ($customer->person?->last_name ?? ''))
                : $defaultCustomerName);

        $customerTaxId = !empty($payload['customer_tax_id_snapshot'])
            ? trim((string) $payload['customer_tax_id_snapshot'])
            : ($customer?->person?->document_number ?: null);

        $sellerEmployeeId = !empty($payload['seller_employee_id']) ? (int) $payload['seller_employee_id'] : null;

        return DB::transaction(function () use (
            $payload,
            $warehouse,
            $branchId,
            $customer,
            $customerName,
            $customerTaxId,
            $sellerEmployeeId,
            $defaultCurrency,
            $requireOpenRegister,
            $autoIssueReceipt,
            $defaultReceiptSeries,
            $loyaltyEnabled,
            $amountPerPoint,
            $autoCommissions,
            $userId,
            $ipAddress,
            $userAgent
        ) {
            $openSession = CashRegisterSession::where('status', 'open')
                ->whereHas('cash_register', fn ($q) => $q->where('branch_id', $branchId))
                ->orderByDesc('id')
                ->first();

            if ($requireOpenRegister && !$openSession) {
                throw ValidationException::withMessages([
                    'cash_register' => ['La configuración exige tener una caja abierta en esta sucursal antes de registrar ventas.'],
                ]);
            }

            $subtotal = 0.0;
            $itemDiscountSum = 0.0;
            $preparedLines = [];

            foreach ($payload['items'] as $row) {
                $variantId = (int) $row['variant_id'];
                $qty = (int) $row['quantity'];
                $variant = ProductVariant::with('product:id,name')->findOrFail($variantId);

                $inv = Inventory::where('warehouse_id', $warehouse->id)
                    ->where('variant_id', $variantId)
                    ->lockForUpdate()
                    ->first();

                $available = $inv ? max(0, (int) $inv->quantity_on_hand - (int) $inv->quantity_reserved) : 0;
                if ($available < $qty) {
                    throw ValidationException::withMessages([
                        'items' => ["Stock disponible insuficiente para {$variant->sku} (disponible: {$available}, solicitado: {$qty})."],
                    ]);
                }

                $unitPrice = array_key_exists('unit_price', $row) && $row['unit_price'] !== null
                    ? round((float) $row['unit_price'], 2)
                    : round((float) $variant->base_price, 2);

                $lineDisc = round(max(0.0, (float) ($row['discount_amount'] ?? 0)), 2);
                $lineSubtotal = round($qty * $unitPrice, 2);
                $lineTotal = max(0.0, round($lineSubtotal - $lineDisc, 2));

                $subtotal += $lineSubtotal;
                $itemDiscountSum += $lineDisc;

                $preparedLines[] = [
                    'variant' => $variant,
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'unit_cost_snapshot' => round((float) $variant->cost_price, 2),
                    'discount_amount' => $lineDisc,
                    'tax_amount' => 0.0,
                    'line_total' => $lineTotal,
                ];
            }

            $globalDiscount = round(max(0.0, (float) ($payload['discount_total'] ?? 0)), 2);
            $totalDiscount = round($itemDiscountSum + $globalDiscount, 2);
            $totalAmount = max(0.0, round($subtotal - $totalDiscount, 2));

            $paymentMethodIds = collect($payload['payments'])->pluck('payment_method_id')->unique()->all();
            $methodsById = PaymentMethod::whereIn('id', $paymentMethodIds)->get()->keyBy('id');

            $tenderedTotal = 0.0;
            $storeCreditUsed = 0.0;
            $paymentsList = [];

            foreach ($payload['payments'] as $pRow) {
                $pmId = (int) $pRow['payment_method_id'];
                $pm = $methodsById->get($pmId);
                if (!$pm) {
                    throw ValidationException::withMessages([
                        'payments' => ['Método de pago inválido.'],
                    ]);
                }

                $amt = round((float) $pRow['amount'], 2);
                if ($amt <= 0) {
                    throw ValidationException::withMessages([
                        'payments' => ['Cada monto de pago debe ser mayor a cero.'],
                    ]);
                }

                if ($pm->method_type === 'store_credit') {
                    if (!$customer) {
                        throw ValidationException::withMessages([
                            'payments' => ['Selecciona un cliente para pagar con Crédito en Tienda.'],
                        ]);
                    }
                    $storeCreditUsed += $amt;
                }

                $tenderedTotal = round($tenderedTotal + $amt, 2);
                $paymentsList[] = [
                    'payment_method_id' => $pmId,
                    'method_type' => $pm->method_type,
                    'method_name' => $pm->name,
                    'amount' => $amt,
                    'reference_number' => !empty($pRow['reference_number']) ? trim((string) $pRow['reference_number']) : null,
                ];
            }

            if ($tenderedTotal + 0.01 < $totalAmount) {
                $missing = round($totalAmount - $tenderedTotal, 2);
                throw ValidationException::withMessages([
                    'payments' => ["El monto total pagado (Bs. {$tenderedTotal}) es menor al total de la venta (Bs. {$totalAmount}). Faltan Bs. {$missing}. Si es un adelanto, usa el modo Reserva / Adelanto."],
                ]);
            }

            if ($storeCreditUsed > 0 && $customer) {
                $lockedCustomer = Customer::lockForUpdate()->findOrFail($customer->id);
                if ((float) $lockedCustomer->store_credit + 0.01 < $storeCreditUsed) {
                    throw ValidationException::withMessages([
                        'payments' => ["Crédito en tienda insuficiente (disponible: Bs. {$lockedCustomer->store_credit})."],
                    ]);
                }
                $lockedCustomer->store_credit = max(0.0, round((float) $lockedCustomer->store_credit - $storeCreditUsed, 2));
                $lockedCustomer->save();
            }

            $changeAmount = max(0.0, round($tenderedTotal - $totalAmount, 2));

            // Si hubo cambio en efectivo, descontamos el cambio del pago en efectivo para que la suma de sale_payments cuadre exactamente con total_amount
            $remainingChange = $changeAmount;
            if ($remainingChange > 0) {
                for ($i = count($paymentsList) - 1; $i >= 0 && $remainingChange > 0; $i--) {
                    if ($paymentsList[$i]['method_type'] === 'cash' && $paymentsList[$i]['amount'] > $remainingChange) {
                        $paymentsList[$i]['amount'] = round($paymentsList[$i]['amount'] - $remainingChange, 2);
                        $remainingChange = 0;
                    }
                }
            }

            $saleNumber = CodeGenerator::next('sales', 'VTA-', 5, 'sale_number');

            $sale = Sale::create([
                'sale_number' => $saleNumber,
                'branch_id' => $branchId,
                'warehouse_id' => $warehouse->id,
                'cash_register_session_id' => $openSession?->id,
                'customer_id' => $customer?->id,
                'customer_name_snapshot' => mb_substr($customerName, 0, 200),
                'customer_tax_id_snapshot' => $customerTaxId ? mb_substr($customerTaxId, 0, 50) : null,
                'seller_employee_id' => $sellerEmployeeId,
                'sale_channel' => 'pos',
                'status' => 'completed',
                'subtotal' => round($subtotal, 2),
                'discount_total' => $totalDiscount,
                'tax_total' => 0.0,
                'total_amount' => $totalAmount,
                'currency_code' => substr(strtoupper($defaultCurrency), 0, 3),
                'notes' => !empty($payload['notes']) ? trim((string) $payload['notes']) : null,
                'sold_at' => now(),
            ]);

            foreach ($preparedLines as $line) {
                SaleItem::create([
                    'sale_id' => $sale->id,
                    'variant_id' => $line['variant']->id,
                    'quantity' => $line['quantity'],
                    'unit_price' => $line['unit_price'],
                    'unit_cost_snapshot' => $line['unit_cost_snapshot'],
                    'discount_amount' => $line['discount_amount'],
                    'tax_amount' => $line['tax_amount'],
                    'line_total' => $line['line_total'],
                ]);

                $this->inventoryService->applyMovement(
                    warehouseId: $warehouse->id,
                    variantId: $line['variant']->id,
                    movementType: 'sale_out',
                    signedQuantity: -$line['quantity'],
                    unitCost: $line['unit_cost_snapshot'],
                    referenceType: 'sale',
                    referenceId: $sale->id,
                    notes: mb_substr("Venta POS {$sale->sale_number} · {$customerName}", 0, 255),
                    userId: $userId,
                    ipAddress: $ipAddress,
                    userAgent: $userAgent,
                    branchId: $branchId
                );
            }

            foreach ($paymentsList as $p) {
                SalePayment::create([
                    'sale_id' => $sale->id,
                    'payment_method_id' => $p['payment_method_id'],
                    'amount' => $p['amount'],
                    'reference_number' => $p['reference_number'],
                    'paid_at' => now(),
                ]);
            }

            // Snapshots históricos inmutables de descuentos y redención de cupones (si se enviaron)
            if (!empty($payload['applied_discounts']) && is_array($payload['applied_discounts'])) {
                foreach ($payload['applied_discounts'] as $ad) {
                    $appliedAmt = round(max(0.0, (float) ($ad['applied_amount'] ?? 0)), 2);
                    if ($appliedAmt <= 0) {
                        continue;
                    }
                    $discId = !empty($ad['discount_id']) ? (int) $ad['discount_id'] : null;
                    $coupId = !empty($ad['coupon_id']) ? (int) $ad['coupon_id'] : null;

                    SaleDiscount::create([
                        'sale_id' => $sale->id,
                        'sale_item_id' => !empty($ad['sale_item_id']) ? (int) $ad['sale_item_id'] : null,
                        'discount_id' => $discId,
                        'coupon_id' => $coupId,
                        'discount_name_snapshot' => mb_substr((string) ($ad['name'] ?? 'Descuento aplicado'), 0, 150),
                        'discount_type' => (string) ($ad['discount_type'] ?? 'fixed_amount'),
                        'discount_value' => round((float) ($ad['discount_value'] ?? $appliedAmt), 2),
                        'applied_amount' => $appliedAmt,
                    ]);

                    if ($discId) {
                        Discount::where('id', $discId)->increment('times_used');
                    }

                    if ($coupId) {
                        Coupon::where('id', $coupId)->increment('times_used');
                        CouponRedemption::firstOrCreate(
                            ['coupon_id' => $coupId, 'sale_id' => $sale->id],
                            [
                                'customer_id' => $customer?->id,
                                'discount_amount' => $appliedAmt,
                                'redeemed_at' => now(),
                            ]
                        );
                    }
                }
            }

            // Puntos de fidelidad configurables desde system_settings
            if ($loyaltyEnabled && $customer && $totalAmount >= $amountPerPoint) {
                $earnedPoints = (int) floor($totalAmount / $amountPerPoint);
                if ($earnedPoints > 0) {
                    $lockedCust = Customer::lockForUpdate()->findOrFail($customer->id);
                    $lockedCust->loyalty_points = (int) $lockedCust->loyalty_points + $earnedPoints;
                    $lockedCust->save();

                    LoyaltyTransaction::create([
                        'customer_id' => $lockedCust->id,
                        'sale_id' => $sale->id,
                        'points_delta' => $earnedPoints,
                        'balance_after' => $lockedCust->loyalty_points,
                        'reason' => "Compra POS {$sale->sale_number}",
                    ]);
                }
            }

            // Comisión del vendedor si está activado en system_settings
            if ($autoCommissions && $sellerEmployeeId && $totalAmount > 0) {
                $emp = Employee::find($sellerEmployeeId);
                if ($emp && (float) $emp->commission_rate > 0) {
                    $commAmt = round($totalAmount * ((float) $emp->commission_rate / 100), 2);
                    if ($commAmt > 0) {
                        EmployeeCommission::create([
                            'employee_id' => $emp->id,
                            'sale_id' => $sale->id,
                            'commission_base' => $totalAmount,
                            'commission_rate' => $emp->commission_rate,
                            'commission_amount' => $commAmt,
                            'status' => 'pending',
                        ]);
                    }
                }
            }

            // Emisión automática de recibo si está activado en system_settings
            if ($autoIssueReceipt) {
                $series = strtoupper(trim($defaultReceiptSeries)) ?: 'REC';
                $invNumber = CodeGenerator::next(
                    'invoices',
                    $series . '-',
                    6,
                    'invoice_number',
                    ['branch_id' => $branchId, 'document_type' => 'receipt']
                );
                Invoice::create([
                    'sale_id' => $sale->id,
                    'branch_id' => $branchId,
                    'document_type' => 'receipt',
                    'invoice_series' => $series,
                    'invoice_number' => $invNumber,
                    'customer_tax_id' => $customerTaxId,
                    'customer_legal_name' => mb_substr($customerName, 0, 200),
                    'subtotal' => (float) $sale->subtotal,
                    'tax_amount' => (float) ($sale->tax_total ?? 0),
                    'total_amount' => (float) $sale->total_amount,
                    'status' => 'issued',
                    'issued_at' => now(),
                ]);
            }

            AuditLog::create([
                'user_id' => $userId,
                'branch_id' => $branchId,
                'entity_table' => 'sales',
                'entity_id' => $sale->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => [
                    'sale_number' => $sale->sale_number,
                    'total_amount' => $sale->total_amount,
                    'payments_count' => count($paymentsList),
                ],
                'ip_address' => $ipAddress,
                'user_agent' => $userAgent ? substr($userAgent, 0, 300) : null,
            ]);

            $sale->load([
                'branch:id,code,name',
                'warehouse:id,code,name',
                'sale_items.product_variant.product:id,name',
                'sale_payments.payment_method:id,code,name,method_type',
            ]);

            return [
                'type' => 'sale',
                'sale' => $sale,
                'amount_tendered' => $tenderedTotal,
                'change_amount' => $changeAmount,
            ];
        });
    }
}
