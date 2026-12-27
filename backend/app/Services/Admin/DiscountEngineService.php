<?php

namespace App\Services\Admin;

use App\Models\Coupon;
use App\Models\CouponRedemption;
use App\Models\Customer;
use App\Models\Discount;
use App\Models\ProductVariant;
use App\Models\SaleDiscount;
use Carbon\Carbon;

class DiscountEngineService
{
    /**
     * Evalúa un carrito simulado o real contra todas las reglas activas de descuentos y cupones.
     *
     * Payload esperado:
     * - branch_id?: int|null
     * - customer_id?: int|null
     * - employee_id?: int|null
     * - coupon_code?: string|null
     * - at?: string|null (ISO date para simular fechas futuras o pasadas)
     * - items: [ { variant_id: int, quantity: int, unit_price?: float } ]
     */
    public function evaluate(array $payload): array
    {
        $now = !empty($payload['at']) ? Carbon::parse($payload['at']) : now();
        $branchId = !empty($payload['branch_id']) ? (int) $payload['branch_id'] : null;
        $customerId = !empty($payload['customer_id']) ? (int) $payload['customer_id'] : null;
        $employeeId = !empty($payload['employee_id']) ? (int) $payload['employee_id'] : null;
        $couponCode = isset($payload['coupon_code']) ? strtoupper(trim((string) $payload['coupon_code'])) : '';

        $customer = $customerId
            ? Customer::with('person:id,first_name,last_name')->find($customerId)
            : null;

        $rawItems = $payload['items'] ?? [];
        $variantIds = collect($rawItems)->pluck('variant_id')->filter()->map(fn ($v) => (int) $v)->unique()->values()->all();

        $variantsById = ProductVariant::with([
            'product:id,name,sku_prefix,department_id,category_id,product_type',
            'product.department:id,name',
            'product.category:id,name',
        ])->whereIn('id', $variantIds)->get()->keyBy('id');

        $lines = [];
        $subtotal = 0.0;
        $totalQty = 0;

        foreach ($rawItems as $idx => $row) {
            $vId = (int) ($row['variant_id'] ?? 0);
            $qty = max(1, (int) ($row['quantity'] ?? 1));
            $variant = $variantsById->get($vId);
            if (!$variant || !$variant->product) {
                continue;
            }

            $unitPrice = (isset($row['unit_price']) && $row['unit_price'] !== '' && $row['unit_price'] !== null)
                ? round(max(0, (float) $row['unit_price']), 2)
                : round((float) $variant->base_price, 2);

            $lineSubtotal = round($unitPrice * $qty, 2);
            $subtotal = round($subtotal + $lineSubtotal, 2);
            $totalQty += $qty;

            $lines[] = [
                'line_index' => $idx,
                'variant_id' => $variant->id,
                'sku' => $variant->sku,
                'variant_label' => $variant->variant_label,
                'product_id' => $variant->product_id,
                'product_name' => $variant->product->name,
                'department_id' => $variant->product->department_id,
                'category_id' => $variant->product->category_id,
                'quantity' => $qty,
                'unit_price' => $unitPrice,
                'line_subtotal' => $lineSubtotal,
                'remaining_amount' => $lineSubtotal,
                'discount_applied' => 0.0,
            ];
        }

        // 1. Validar cupón si fue ingresado
        $coupon = null;
        $couponFeedback = null;
        if ($couponCode !== '') {
            $coupon = Coupon::with('discount')
                ->whereRaw('UPPER(code) = ?', [$couponCode])
                ->first();

            if (!$coupon) {
                $couponFeedback = ['valid' => false, 'code' => $couponCode, 'reason' => 'El código de cupón no existe.'];
            } elseif (!$coupon->is_active) {
                $couponFeedback = ['valid' => false, 'code' => $couponCode, 'reason' => 'El cupón está inactivo.'];
                $coupon = null;
            } elseif ($coupon->starts_at && $now->lt($coupon->starts_at)) {
                $couponFeedback = ['valid' => false, 'code' => $couponCode, 'reason' => 'El cupón aún no inicia su vigencia.'];
                $coupon = null;
            } elseif ($coupon->ends_at && $now->gt($coupon->ends_at)) {
                $couponFeedback = ['valid' => false, 'code' => $couponCode, 'reason' => 'El cupón ya expiró.'];
                $coupon = null;
            } elseif ($coupon->usage_limit !== null && $coupon->times_used >= $coupon->usage_limit) {
                $couponFeedback = ['valid' => false, 'code' => $couponCode, 'reason' => 'El cupón alcanzó su límite máximo de usos.'];
                $coupon = null;
            } elseif ($coupon->customer_id !== null && $coupon->customer_id !== $customerId) {
                $couponFeedback = ['valid' => false, 'code' => $couponCode, 'reason' => 'Este cupón es exclusivo de otro cliente.'];
                $coupon = null;
            } elseif ($customerId !== null) {
                $usedByCustomer = CouponRedemption::where('coupon_id', $coupon->id)
                    ->where('customer_id', $customerId)
                    ->count();
                if ($usedByCustomer >= $coupon->usage_limit_per_customer) {
                    $couponFeedback = ['valid' => false, 'code' => $couponCode, 'reason' => 'El cliente ya alcanzó el límite de usos para este cupón.'];
                    $coupon = null;
                } else {
                    $couponFeedback = ['valid' => true, 'code' => $coupon->code, 'discount_id' => $coupon->discount_id, 'reason' => 'Cupón válido.'];
                }
            } else {
                $couponFeedback = ['valid' => true, 'code' => $coupon->code, 'discount_id' => $coupon->discount_id, 'reason' => 'Cupón válido.'];
            }
        }

        // 2. Cargar campañas activas ordenadas por prioridad (menor = más prioritaria)
        $discounts = Discount::with([
            'discount_branches',
            'discount_targets',
            'discount_customers',
            'discount_employees',
        ])
            ->where('is_active', true)
            ->orderBy('priority')
            ->orderBy('id')
            ->get();

        $applied = [];
        $skipped = [];
        $nonStackableApplied = false;
        $orderDiscountTotal = 0.0;

        foreach ($discounts as $discount) {
            $usesThisCoupon = $coupon && $coupon->discount_id === $discount->id;

            // Si ya se aplicó un descuento NO acumulable, omitir los siguientes
            if ($nonStackableApplied) {
                $skipped[] = $this->skippedEntry($discount, 'Ya se aplicó una promoción no acumulable de mayor prioridad.');
                continue;
            }

            // Si ya hay descuentos aplicados y este no es acumulable
            if (count($applied) > 0 && !$discount->is_stackable) {
                $skipped[] = $this->skippedEntry($discount, 'Esta promoción no es acumulable con otras ya aplicadas.');
                continue;
            }

            // Vigencia
            if ($discount->starts_at && $now->lt($discount->starts_at)) {
                $skipped[] = $this->skippedEntry($discount, 'Aún no inicia su fecha de vigencia.');
                continue;
            }
            if ($discount->ends_at && $now->gt($discount->ends_at)) {
                $skipped[] = $this->skippedEntry($discount, 'La promoción ya expiró.');
                continue;
            }

            // Requiere cupón
            if ($discount->requires_coupon && !$usesThisCoupon) {
                $skipped[] = $this->skippedEntry($discount, 'Requiere ingresar un código de cupón válido.');
                continue;
            }

            // Límites de uso global y por cliente
            if ($discount->max_uses !== null && $discount->times_used >= $discount->max_uses) {
                $skipped[] = $this->skippedEntry($discount, 'Alcanzó el límite máximo global de usos.');
                continue;
            }
            if ($discount->max_uses_per_customer !== null) {
                if (!$customerId) {
                    $skipped[] = $this->skippedEntry($discount, 'Tiene límite por cliente; selecciona un cliente para evaluarla.');
                    continue;
                }
                $custUses = SaleDiscount::where('discount_id', $discount->id)
                    ->whereHas('sale', fn ($q) => $q->where('customer_id', $customerId)->where('status', '!=', 'cancelled'))
                    ->distinct('sale_id')
                    ->count('sale_id');
                if ($custUses >= $discount->max_uses_per_customer) {
                    $skipped[] = $this->skippedEntry($discount, 'El cliente ya alcanzó el máximo de usos permitidos.');
                    continue;
                }
            }

            // Restricción por sucursal
            if ($discount->discount_branches->isNotEmpty()) {
                $allowedBranches = $discount->discount_branches->pluck('branch_id')->all();
                if (!$branchId || !in_array($branchId, $allowedBranches, true)) {
                    $skipped[] = $this->skippedEntry($discount, 'No aplica en la sucursal seleccionada.');
                    continue;
                }
            }

            // Restricción por audiencia: clientes / niveles y/o empleados
            $hasCustomerRestriction = $discount->discount_customers->isNotEmpty();
            $hasEmployeeRestriction = $discount->discount_employees->isNotEmpty();

            if ($hasCustomerRestriction || $hasEmployeeRestriction) {
                $matchesCustomer = false;
                if ($hasCustomerRestriction && $customer) {
                    $allowedCustomerIds = $discount->discount_customers->pluck('customer_id')->filter()->all();
                    $allowedTiers = $discount->discount_customers->pluck('customer_tier')->filter()->all();

                    if (in_array($customer->id, $allowedCustomerIds, true) || in_array($customer->customer_tier, $allowedTiers, true)) {
                        $matchesCustomer = true;
                    }
                }

                $matchesEmployee = false;
                if ($hasEmployeeRestriction && $employeeId) {
                    $allowedEmployeeIds = $discount->discount_employees->pluck('employee_id')->all();
                    if (in_array($employeeId, $allowedEmployeeIds, true)) {
                        $matchesEmployee = true;
                    }
                }

                // Si tiene restricciones de audiencia, debe coincidir al menos con una (cliente/tier o empleado)
                if (!$matchesCustomer && !$matchesEmployee) {
                    $reason = $hasEmployeeRestriction && !$hasCustomerRestriction
                        ? 'Exclusivo para empleados seleccionados.'
                        : ($hasCustomerRestriction && !$hasEmployeeRestriction
                            ? 'Exclusivo para clientes o niveles específicos.'
                            : 'Exclusivo para clientes/niveles o empleados seleccionados.');
                    $skipped[] = $this->skippedEntry($discount, $reason);
                    continue;
                }
            }

            // Límites de monto de compra y cantidad de prendas (a nivel orden)
            if ($subtotal < (float) $discount->min_purchase_amount) {
                $skipped[] = $this->skippedEntry($discount, "Requiere compra mínima de Bs. {$discount->min_purchase_amount}.");
                continue;
            }
            if ($discount->max_purchase_amount !== null && $subtotal > (float) $discount->max_purchase_amount) {
                $skipped[] = $this->skippedEntry($discount, "Supera la compra máxima permitida de Bs. {$discount->max_purchase_amount}.");
                continue;
            }
            if ($totalQty < (int) $discount->min_items_quantity) {
                $skipped[] = $this->skippedEntry($discount, "Requiere mínimo {$discount->min_items_quantity} prenda(s).");
                continue;
            }

            // Identificar líneas elegibles según applies_to + discount_targets
            $eligibleIndexes = $this->findEligibleLineIndexes($discount, $lines);
            if (empty($eligibleIndexes)) {
                $skipped[] = $this->skippedEntry($discount, 'Ningún producto/variante del carrito coincide con el alcance.');
                continue;
            }

            // Calcular monto descontado
            $calc = $this->calculateDiscountAmount($discount, $lines, $eligibleIndexes);
            $appliedAmount = $calc['amount'];

            if ($appliedAmount <= 0) {
                $skipped[] = $this->skippedEntry($discount, $calc['reason'] ?? 'El descuento calculado resultó en Bs. 0.00.');
                continue;
            }

            // Distribuir la deducción sobre las líneas elegibles
            foreach ($calc['line_deductions'] as $idx => $deduction) {
                $lines[$idx]['discount_applied'] = round($lines[$idx]['discount_applied'] + $deduction, 2);
                $lines[$idx]['remaining_amount'] = max(0.0, round($lines[$idx]['remaining_amount'] - $deduction, 2));
            }

            $orderDiscountTotal = round($orderDiscountTotal + $appliedAmount, 2);

            $applied[] = [
                'discount_id' => $discount->id,
                'code' => $discount->code,
                'name' => $discount->name,
                'discount_type' => $discount->discount_type,
                'discount_value' => (float) $discount->discount_value,
                'applies_to' => $discount->applies_to,
                'priority' => $discount->priority,
                'is_stackable' => $discount->is_stackable,
                'coupon_id' => $usesThisCoupon ? $coupon->id : null,
                'coupon_code' => $usesThisCoupon ? $coupon->code : null,
                'applied_amount' => $appliedAmount,
                'eligible_items_count' => count($eligibleIndexes),
            ];

            if (!$discount->is_stackable) {
                $nonStackableApplied = true;
            }
        }

        $finalTotal = max(0.0, round($subtotal - $orderDiscountTotal, 2));

        return [
            'evaluated_at' => $now->toIso8601String(),
            'subtotal' => round($subtotal, 2),
            'total_items' => $totalQty,
            'discount_total' => $orderDiscountTotal,
            'final_total' => $finalTotal,
            'savings_percent' => $subtotal > 0 ? round(($orderDiscountTotal / $subtotal) * 100, 2) : 0.0,
            'coupon' => $couponFeedback,
            'applied_discounts' => $applied,
            'skipped_discounts' => $skipped,
            'lines' => $lines,
        ];
    }

    private function findEligibleLineIndexes(Discount $discount, array $lines): array
    {
        if ($discount->applies_to === 'entire_order') {
            return array_keys($lines);
        }

        $targets = $discount->discount_targets;
        if ($targets->isEmpty()) {
            return [];
        }

        $deptIds = $targets->pluck('department_id')->filter()->all();
        $catIds = $targets->pluck('category_id')->filter()->all();
        $prodIds = $targets->pluck('product_id')->filter()->all();
        $varIds = $targets->pluck('variant_id')->filter()->all();

        $matched = [];
        foreach ($lines as $idx => $line) {
            $ok = match ($discount->applies_to) {
                'departments' => in_array($line['department_id'], $deptIds, true),
                'categories' => in_array($line['category_id'], $catIds, true),
                'products' => in_array($line['product_id'], $prodIds, true),
                'variants' => in_array($line['variant_id'], $varIds, true),
                default => false,
            };
            if ($ok && $line['remaining_amount'] > 0) {
                $matched[] = $idx;
            }
        }

        return $matched;
    }

    private function calculateDiscountAmount(Discount $discount, array $lines, array $eligibleIndexes): array
    {
        $eligibleSubtotal = 0.0;
        $eligibleQty = 0;
        foreach ($eligibleIndexes as $idx) {
            $eligibleSubtotal = round($eligibleSubtotal + $lines[$idx]['remaining_amount'], 2);
            $eligibleQty += $lines[$idx]['quantity'];
        }

        if ($eligibleSubtotal <= 0) {
            return ['amount' => 0.0, 'line_deductions' => [], 'reason' => 'Sin monto elegible restante.'];
        }

        $rawAmount = 0.0;
        $deductions = [];

        switch ($discount->discount_type) {
            case 'percentage':
                $rawAmount = round($eligibleSubtotal * ((float) $discount->discount_value / 100), 2);
                if ($discount->max_discount_amount !== null) {
                    $rawAmount = min($rawAmount, round((float) $discount->max_discount_amount, 2));
                }
                $rawAmount = min($rawAmount, $eligibleSubtotal);
                $deductions = $this->distributeProportionally($lines, $eligibleIndexes, $eligibleSubtotal, $rawAmount);
                break;

            case 'fixed_amount':
                $rawAmount = min(round((float) $discount->discount_value, 2), $eligibleSubtotal);
                if ($discount->max_discount_amount !== null) {
                    $rawAmount = min($rawAmount, round((float) $discount->max_discount_amount, 2));
                }
                $deductions = $this->distributeProportionally($lines, $eligibleIndexes, $eligibleSubtotal, $rawAmount);
                break;

            case 'fixed_price':
                // Precio promocional fijo por cada unidad elegible (si el precio regular es mayor al precio fijo)
                $promoPrice = round((float) $discount->discount_value, 2);
                foreach ($eligibleIndexes as $idx) {
                    $effectiveUnit = $lines[$idx]['remaining_amount'] / max(1, $lines[$idx]['quantity']);
                    if ($effectiveUnit > $promoPrice) {
                        $lineSave = round(($effectiveUnit - $promoPrice) * $lines[$idx]['quantity'], 2);
                        $lineSave = min($lineSave, $lines[$idx]['remaining_amount']);
                        $deductions[$idx] = $lineSave;
                        $rawAmount = round($rawAmount + $lineSave, 2);
                    }
                }
                if ($discount->max_discount_amount !== null && $rawAmount > (float) $discount->max_discount_amount) {
                    $capped = round((float) $discount->max_discount_amount, 2);
                    $deductions = $this->distributeProportionally($lines, $eligibleIndexes, $eligibleSubtotal, $capped);
                    $rawAmount = $capped;
                }
                if ($rawAmount <= 0) {
                    return ['amount' => 0.0, 'line_deductions' => [], 'reason' => 'El precio de las prendas ya es menor o igual al precio fijo promocional.'];
                }
                break;

            case 'buy_x_get_y':
                $buyQty = max(1, (int) ($discount->buy_quantity ?? 2));
                $getQty = max(1, (int) ($discount->get_quantity ?? 1));
                $bundleSize = $buyQty + $getQty;

                if ($eligibleQty < $bundleSize) {
                    return [
                        'amount' => 0.0,
                        'line_deductions' => [],
                        'reason' => "Requiere llevar al menos {$bundleSize} unidades elegibles (Compra {$buyQty} + Lleva {$getQty}).",
                    ];
                }

                // Expandimos unidades ordenadas por precio ascendente (se descuentan las más económicas)
                $units = [];
                foreach ($eligibleIndexes as $idx) {
                    $unitRemaining = $lines[$idx]['remaining_amount'] / max(1, $lines[$idx]['quantity']);
                    for ($u = 0; $u < $lines[$idx]['quantity']; $u++) {
                        $units[] = ['idx' => $idx, 'price' => $unitRemaining];
                    }
                }
                usort($units, fn ($a, $b) => $a['price'] <=> $b['price']);

                $freeUnitsCount = (int) floor($eligibleQty / $bundleSize) * $getQty;
                // Si discount_value está entre 1 y 100 se aplica ese % a las unidades de regalo; si es 0, 100% gratis
                $pctOff = ((float) $discount->discount_value > 0 && (float) $discount->discount_value <= 100)
                    ? (float) $discount->discount_value
                    : 100.0;

                for ($i = 0; $i < $freeUnitsCount && $i < count($units); $i++) {
                    $u = $units[$i];
                    $save = round($u['price'] * ($pctOff / 100), 2);
                    $deductions[$u['idx']] = round(($deductions[$u['idx']] ?? 0.0) + $save, 2);
                    $rawAmount = round($rawAmount + $save, 2);
                }

                if ($discount->max_discount_amount !== null && $rawAmount > (float) $discount->max_discount_amount) {
                    $capped = round((float) $discount->max_discount_amount, 2);
                    $deductions = $this->distributeProportionally($lines, $eligibleIndexes, $eligibleSubtotal, $capped);
                    $rawAmount = $capped;
                }
                break;
        }

        return [
            'amount' => round($rawAmount, 2),
            'line_deductions' => $deductions,
        ];
    }

    private function distributeProportionally(array $lines, array $eligibleIndexes, float $eligibleSubtotal, float $totalToDistribute): array
    {
        $deductions = [];
        $distributed = 0.0;
        $lastIdx = end($eligibleIndexes);

        foreach ($eligibleIndexes as $idx) {
            if ($idx === $lastIdx) {
                $share = max(0.0, round($totalToDistribute - $distributed, 2));
            } else {
                $ratio = $eligibleSubtotal > 0 ? ($lines[$idx]['remaining_amount'] / $eligibleSubtotal) : 0;
                $share = round($totalToDistribute * $ratio, 2);
            }
            $share = min($share, $lines[$idx]['remaining_amount']);
            $deductions[$idx] = $share;
            $distributed = round($distributed + $share, 2);
        }

        return $deductions;
    }

    private function skippedEntry(Discount $discount, string $reason): array
    {
        return [
            'discount_id' => $discount->id,
            'code' => $discount->code,
            'name' => $discount->name,
            'discount_type' => $discount->discount_type,
            'reason' => $reason,
        ];
    }
}
