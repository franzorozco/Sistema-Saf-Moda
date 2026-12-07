<?php

namespace App\Services\Admin;

use App\Models\Coupon;
use App\Models\CouponRedemption;
use App\Models\Customer;
use App\Models\Discount;
use App\Models\ProductVariant;
use App\Models\SaleDiscount;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class DiscountEngineService
{
    /**
     * Evalúa qué descuentos automáticos y/o cupón aplican a un carrito dado.
     *
     * @param array{
     *   branch_id?: int|null,
     *   customer_id?: int|null,
     *   customer_tier?: string|null,
     *   coupon_code?: string|null,
     *   items: array<int, array{variant_id?: int|null, product_id?: int|null, category_id?: int|null, department_id?: int|null, quantity: int, unit_price: float}>
     * } $context
     */
    public function evaluate(array $context): array
    {
        $now = Carbon::now();
        $branchId = !empty($context['branch_id']) ? (int) $context['branch_id'] : null;
        $customerId = !empty($context['customer_id']) ? (int) $context['customer_id'] : null;
        $customer = $customerId ? Customer::find($customerId) : null;
        $customerTier = $customer?->customer_tier ?: (!empty($context['customer_tier']) ? (string) $context['customer_tier'] : null);
        $couponCode = !empty($context['coupon_code']) ? strtoupper(trim((string) $context['coupon_code'])) : null;

        // Enriquecer líneas de carrito con product_id, category_id y department_id
        $variantIds = collect($context['items'])->pluck('variant_id')->filter()->unique()->all();
        $variantsById = !empty($variantIds)
            ? ProductVariant::with('product:id,name,category_id,department_id')->whereIn('id', $variantIds)->get()->keyBy('id')
            : collect();

        $lines = [];
        $cartSubtotal = 0.0;
        $totalUnits = 0;

        foreach ($context['items'] as $row) {
            $qty = max(1, (int) ($row['quantity'] ?? 1));
            $variant = !empty($row['variant_id']) ? $variantsById->get((int) $row['variant_id']) : null;
            $unitPrice = array_key_exists('unit_price', $row) && $row['unit_price'] !== null
                ? max(0.0, (float) $row['unit_price'])
                : (float) ($variant?->base_price ?? 0);

            $lineSubtotal = round($qty * $unitPrice, 2);
            $cartSubtotal = round($cartSubtotal + $lineSubtotal, 2);
            $totalUnits += $qty;

            $lines[] = [
                'variant_id' => $variant?->id ?? (!empty($row['variant_id']) ? (int) $row['variant_id'] : null),
                'product_id' => $variant?->product_id ?? (!empty($row['product_id']) ? (int) $row['product_id'] : null),
                'category_id' => $variant?->product?->category_id ?? (!empty($row['category_id']) ? (int) $row['category_id'] : null),
                'department_id' => $variant?->product?->department_id ?? (!empty($row['department_id']) ? (int) $row['department_id'] : null),
                'quantity' => $qty,
                'unit_price' => $unitPrice,
                'line_subtotal' => $lineSubtotal,
            ];
        }

        // 1. Evaluar cupón si se envió uno
        $couponResult = null;
        $couponDiscountId = null;
        if ($couponCode !== null) {
            $coupon = Coupon::with([
                'discount.branches:id',
                'discount.discount_targets',
            ])->whereRaw('UPPER(code) = ?', [$couponCode])->first();

            if (!$coupon) {
                $couponResult = ['valid' => false, 'code' => $couponCode, 'reason' => 'El código de cupón no existe.'];
            } else {
                $couponCheck = $this->validateCoupon($coupon, $customerId, $now);
                if (!$couponCheck['valid']) {
                    $couponResult = ['valid' => false, 'code' => $coupon->code, 'reason' => $couponCheck['reason']];
                } else {
                    $disc = $coupon->discount;
                    $eval = $this->evaluateSingleDiscount($disc, $lines, $cartSubtotal, $totalUnits, $branchId, $customerId, $customerTier, $now);
                    if (!$eval['applicable']) {
                        $couponResult = ['valid' => false, 'code' => $coupon->code, 'reason' => $eval['reason']];
                    } else {
                        $couponDiscountId = $disc->id;
                        $couponResult = [
                            'valid' => true,
                            'coupon_id' => $coupon->id,
                            'code' => $coupon->code,
                            'discount_id' => $disc->id,
                            'discount_name' => $disc->name,
                            'discount_type' => $disc->discount_type,
                            'discount_value' => (float) $disc->discount_value,
                            'amount' => $eval['amount'],
                            'is_stackable' => (bool) $disc->is_stackable,
                            'priority' => (int) $disc->priority,
                        ];
                    }
                }
            }
        }

        // 2. Evaluar descuentos automáticos activos (requires_coupon = false)
        $autoDiscounts = Discount::with(['branches:id', 'discount_targets'])
            ->where('is_active', true)
            ->where('requires_coupon', false)
            ->orderBy('priority')
            ->orderBy('id')
            ->get();

        $candidates = [];
        $rejected = [];

        if ($couponResult && $couponResult['valid']) {
            $candidates[] = [
                'discount_id' => $couponResult['discount_id'],
                'coupon_id' => $couponResult['coupon_id'],
                'coupon_code' => $couponResult['code'],
                'name' => $couponResult['discount_name'],
                'discount_type' => $couponResult['discount_type'],
                'discount_value' => $couponResult['discount_value'],
                'amount' => $couponResult['amount'],
                'is_stackable' => $couponResult['is_stackable'],
                'priority' => $couponResult['priority'],
                'source' => 'coupon',
            ];
        }

        foreach ($autoDiscounts as $disc) {
            if ($couponDiscountId && $disc->id === $couponDiscountId) {
                continue;
            }
            $eval = $this->evaluateSingleDiscount($disc, $lines, $cartSubtotal, $totalUnits, $branchId, $customerId, $customerTier, $now);
            if ($eval['applicable']) {
                $candidates[] = [
                    'discount_id' => $disc->id,
                    'coupon_id' => null,
                    'coupon_code' => null,
                    'name' => $disc->name,
                    'discount_type' => $disc->discount_type,
                    'discount_value' => (float) $disc->discount_value,
                    'amount' => $eval['amount'],
                    'is_stackable' => (bool) $disc->is_stackable,
                    'priority' => (int) $disc->priority,
                    'source' => 'automatic',
                ];
            } else {
                $rejected[] = [
                    'discount_id' => $disc->id,
                    'name' => $disc->name,
                    'reason' => $eval['reason'],
                ];
            }
        }

        // 3. Resolver prioridad y acumulabilidad (stackable vs non-stackable)
        usort($candidates, fn ($a, $b) => $a['priority'] <=> $b['priority'] ?: $b['amount'] <=> $a['amount']);

        $applied = [];
        $remainingCap = $cartSubtotal;
        $hasExclusive = false;

        foreach ($candidates as $cand) {
            if ($remainingCap <= 0) {
                break;
            }
            if ($hasExclusive) {
                $rejected[] = [
                    'discount_id' => $cand['discount_id'],
                    'name' => $cand['name'],
                    'reason' => 'No aplicado porque ya existe una promoción exclusiva (no acumulable) de mayor prioridad.',
                ];
                continue;
            }
            if (!$cand['is_stackable'] && count($applied) > 0) {
                $rejected[] = [
                    'discount_id' => $cand['discount_id'],
                    'name' => $cand['name'],
                    'reason' => 'Promoción no acumulable con otros descuentos ya aplicados.',
                ];
                continue;
            }

            $effective = min($remainingCap, round((float) $cand['amount'], 2));
            if ($effective <= 0) {
                continue;
            }

            $cand['applied_amount'] = $effective;
            $applied[] = $cand;
            $remainingCap = round($remainingCap - $effective, 2);

            if (!$cand['is_stackable']) {
                $hasExclusive = true;
            }
        }

        $totalDiscount = round(array_sum(array_column($applied, 'applied_amount')), 2);
        $finalTotal = max(0.0, round($cartSubtotal - $totalDiscount, 2));

        return [
            'subtotal' => $cartSubtotal,
            'total_units' => $totalUnits,
            'total_discount' => $totalDiscount,
            'final_total' => $finalTotal,
            'coupon' => $couponResult,
            'applied' => $applied,
            'rejected' => $rejected,
        ];
    }

    private function validateCoupon(Coupon $coupon, ?int $customerId, Carbon $now): array
    {
        if (!$coupon->is_active) {
            return ['valid' => false, 'reason' => 'Este cupón se encuentra desactivado.'];
        }
        if (!$coupon->discount || $coupon->discount->trashed() || !$coupon->discount->is_active) {
            return ['valid' => false, 'reason' => 'La campaña asociada a este cupón está inactiva o archivada.'];
        }
        if ($coupon->starts_at && $now->lt($coupon->starts_at)) {
            return ['valid' => false, 'reason' => 'Este cupón aún no inicia su vigencia.'];
        }
        if ($coupon->ends_at && $now->gt($coupon->ends_at)) {
            return ['valid' => false, 'reason' => 'Este cupón ha expirado.'];
        }
        if ($coupon->usage_limit !== null && $coupon->times_used >= $coupon->usage_limit) {
            return ['valid' => false, 'reason' => 'Este cupón alcanzó su límite máximo de canjes.'];
        }
        if ($coupon->customer_id !== null && (int) $coupon->customer_id !== (int) $customerId) {
            return ['valid' => false, 'reason' => 'Este cupón es personal y pertenece a otro cliente.'];
        }
        if ($customerId && $coupon->usage_limit_per_customer > 0) {
            $usedByCustomer = CouponRedemption::where('coupon_id', $coupon->id)
                ->where('customer_id', $customerId)
                ->count();
            if ($usedByCustomer >= $coupon->usage_limit_per_customer) {
                return ['valid' => false, 'reason' => 'El cliente ya alcanzó el límite de uso para este cupón.'];
            }
        }

        return ['valid' => true, 'reason' => null];
    }

    private function evaluateSingleDiscount(
        Discount $disc,
        array $lines,
        float $cartSubtotal,
        int $totalUnits,
        ?int $branchId,
        ?int $customerId,
        ?string $customerTier,
        Carbon $now
    ): array {
        if (!$disc->is_active) {
            return ['applicable' => false, 'amount' => 0.0, 'reason' => 'Descuento inactivo.'];
        }
        if ($disc->starts_at && $now->lt($disc->starts_at)) {
            return ['applicable' => false, 'amount' => 0.0, 'reason' => 'Campaña programada (aún no inicia).'];
        }
        if ($disc->ends_at && $now->gt($disc->ends_at)) {
            return ['applicable' => false, 'amount' => 0.0, 'reason' => 'Campaña vencida.'];
        }
        if ($disc->max_uses !== null && $disc->times_used >= $disc->max_uses) {
            return ['applicable' => false, 'amount' => 0.0, 'reason' => 'Límite global de usos agotado.'];
        }

        if ($customerId && $disc->max_uses_per_customer !== null) {
            $custUses = SaleDiscount::where('discount_id', $disc->id)
                ->whereHas('sale', fn ($sq) => $sq->where('customer_id', $customerId)->where('status', '!=', 'cancelled'))
                ->count();
            if ($custUses >= $disc->max_uses_per_customer) {
                return ['applicable' => false, 'amount' => 0.0, 'reason' => 'Límite de usos por cliente alcanzado.'];
            }
        }

        $branchIds = $disc->branches->pluck('id')->all();
        if (count($branchIds) > 0 && (!$branchId || !in_array($branchId, $branchIds, true))) {
            return ['applicable' => false, 'amount' => 0.0, 'reason' => 'No aplica en la sucursal seleccionada.'];
        }

        $custRules = DB::table('discount_customers')
            ->where('discount_id', $disc->id)
            ->get();

        if ($custRules->isNotEmpty()) {
            $allowedCustomerIds = $custRules->pluck('customer_id')->filter()->map(fn ($v) => (int) $v)->all();
            $allowedTiers = $custRules->pluck('customer_tier')->filter()->all();

            $matchCust = $customerId && in_array($customerId, $allowedCustomerIds, true);
            $matchTier = $customerTier && in_array($customerTier, $allowedTiers, true);

            if (!$matchCust && !$matchTier) {
                return ['applicable' => false, 'amount' => 0.0, 'reason' => 'Exclusivo para ciertos clientes o niveles (tiers).'];
            }
        }

        if ($cartSubtotal < (float) $disc->min_purchase_amount) {
            return [
                'applicable' => false,
                'amount' => 0.0,
                'reason' => 'Compra mínima requerida: Bs. ' . number_format((float) $disc->min_purchase_amount, 2),
            ];
        }
        if ($disc->max_purchase_amount !== null && $cartSubtotal > (float) $disc->max_purchase_amount) {
            return [
                'applicable' => false,
                'amount' => 0.0,
                'reason' => 'Supera el monto máximo permitido: Bs. ' . number_format((float) $disc->max_purchase_amount, 2),
            ];
        }
        if ($totalUnits < (int) $disc->min_items_quantity) {
            return [
                'applicable' => false,
                'amount' => 0.0,
                'reason' => "Requiere mínimo {$disc->min_items_quantity} prenda(s) en el carrito.",
            ];
        }

        $eligibleLines = $this->filterEligibleLines($disc, $lines);
        if (count($eligibleLines) === 0) {
            return ['applicable' => false, 'amount' => 0.0, 'reason' => 'Ninguna prenda del carrito coincide con el alcance del descuento.'];
        }

        $eligibleSubtotal = round(array_sum(array_column($eligibleLines, 'line_subtotal')), 2);
        $eligibleUnits = (int) array_sum(array_column($eligibleLines, 'quantity'));

        $amount = 0.0;
        switch ($disc->discount_type) {
            case 'percentage':
                $amount = round($eligibleSubtotal * ((float) $disc->discount_value / 100), 2);
                if ($disc->max_discount_amount !== null) {
                    $amount = min($amount, (float) $disc->max_discount_amount);
                }
                break;

            case 'fixed_amount':
                $amount = min($eligibleSubtotal, round((float) $disc->discount_value, 2));
                break;

            case 'buy_x_get_y':
                $buyQty = max(1, (int) ($disc->buy_quantity ?? 2));
                $getQty = max(1, (int) ($disc->get_quantity ?? 1));
                if ($eligibleUnits < $buyQty) {
                    return [
                        'applicable' => false,
                        'amount' => 0.0,
                        'reason' => "Requiere al menos {$buyQty} prenda(s) elegibles para aplicar promoción.",
                    ];
                }
                $unitPrices = [];
                foreach ($eligibleLines as $ln) {
                    for ($i = 0; $i < $ln['quantity']; $i++) {
                        $unitPrices[] = $ln['unit_price'];
                    }
                }
                sort($unitPrices);
                $groups = intdiv(count($unitPrices), $buyQty);
                $freeCount = min(count($unitPrices), $groups * $getQty);
                $amount = round(array_sum(array_slice($unitPrices, 0, $freeCount)), 2);
                if ($disc->max_discount_amount !== null) {
                    $amount = min($amount, (float) $disc->max_discount_amount);
                }
                break;

            case 'fixed_price':
                $targetPrice = max(0.0, (float) $disc->discount_value);
                $savings = 0.0;
                foreach ($eligibleLines as $ln) {
                    if ($ln['unit_price'] > $targetPrice) {
                        $savings += ($ln['unit_price'] - $targetPrice) * $ln['quantity'];
                    }
                }
                $amount = round($savings, 2);
                break;
        }

        if ($amount <= 0) {
            return ['applicable' => false, 'amount' => 0.0, 'reason' => 'El descuento calculado resulta en Bs. 0.00.'];
        }

        return ['applicable' => true, 'amount' => $amount, 'reason' => null];
    }

    private function filterEligibleLines(Discount $disc, array $lines): array
    {
        if ($disc->applies_to === 'entire_order') {
            return $lines;
        }

        $targets = $disc->discount_targets;
        if ($targets->isEmpty()) {
            return [];
        }

        $deptIds = $targets->pluck('department_id')->filter()->map(fn ($v) => (int) $v)->all();
        $catIds = $targets->pluck('category_id')->filter()->map(fn ($v) => (int) $v)->all();
        $prodIds = $targets->pluck('product_id')->filter()->map(fn ($v) => (int) $v)->all();
        $varIds = $targets->pluck('variant_id')->filter()->map(fn ($v) => (int) $v)->all();

        return array_values(array_filter($lines, function ($ln) use ($disc, $deptIds, $catIds, $prodIds, $varIds) {
            return match ($disc->applies_to) {
                'departments' => $ln['department_id'] && in_array($ln['department_id'], $deptIds, true),
                'categories' => $ln['category_id'] && in_array($ln['category_id'], $catIds, true),
                'products' => $ln['product_id'] && in_array($ln['product_id'], $prodIds, true),
                'variants' => $ln['variant_id'] && in_array($ln['variant_id'], $varIds, true),
                default => false,
            };
        }));
    }
}
