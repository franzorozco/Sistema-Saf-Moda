<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Coupon;
use App\Models\Discount;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class CouponController extends Controller
{
    use ApiResponse;

    public function index(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $discountId = $request->query('discount_id');
        $statusFilter = $request->query('status');

        $query = Coupon::query()
            ->with([
                'discount' => fn ($q) => $q->withTrashed()->select(['id', 'code', 'name', 'discount_type', 'discount_value', 'is_active', 'deleted_at']),
                'customer.person:id,first_name,last_name',
            ])
            ->withCount('coupon_redemptions');

        if ($discountId !== null && $discountId !== '') {
            $query->where('discount_id', (int) $discountId);
        }

        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('code', 'ilike', $like)
                    ->orWhereHas('discount', fn ($dq) => $dq->withTrashed()->where('name', 'ilike', $like)->orWhere('code', 'ilike', $like))
                    ->orWhereHas('customer.person', fn ($pq) => $pq->where('first_name', 'ilike', $like)->orWhere('last_name', 'ilike', $like));
            });
        }

        $coupons = $query->orderByDesc('id')->get();
        $items = $coupons->map(fn (Coupon $c) => $this->formatCoupon($c));

        if ($statusFilter !== null && $statusFilter !== '') {
            $items = $items->filter(fn (array $item) => $item['lifecycle_status'] === $statusFilter);
        }

        return $this->success([
            'items' => $items->values(),
            'summary' => [
                'total' => $coupons->count(),
                'active' => $coupons->where('is_active', true)->count(),
                'total_uses' => (int) $coupons->sum('times_used'),
            ],
        ], 'Cupones obtenidos');
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'discount_id' => ['required', 'integer', 'exists:discounts,id'],
            'code' => ['nullable', 'string', 'max:40', Rule::unique('coupons', 'code')],
            'usage_limit' => ['nullable', 'integer', 'min:1'],
            'usage_limit_per_customer' => ['nullable', 'integer', 'min:1'],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $discount = Discount::findOrFail((int) $validated['discount_id']);
        $code = !empty($validated['code'])
            ? strtoupper(trim((string) $validated['code']))
            : $this->generateUniqueCode('SAF-');

        $coupon = Coupon::create([
            'discount_id' => $discount->id,
            'code' => $code,
            'usage_limit' => $validated['usage_limit'] ?? null,
            'usage_limit_per_customer' => (int) ($validated['usage_limit_per_customer'] ?? 1),
            'times_used' => 0,
            'customer_id' => $validated['customer_id'] ?? null,
            'starts_at' => $validated['starts_at'] ?? $discount->starts_at,
            'ends_at' => $validated['ends_at'] ?? $discount->ends_at,
            'is_active' => (bool) ($validated['is_active'] ?? true),
        ]);

        $this->logAudit($request, $coupon->id, 'INSERT', null, $coupon->toArray());

        return $this->success(
            $this->formatCoupon($coupon->load(['discount', 'customer.person'])->loadCount('coupon_redemptions')),
            'Cupón creado correctamente',
            201
        );
    }

    public function storeBatch(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'discount_id' => ['required', 'integer', 'exists:discounts,id'],
            'prefix' => ['nullable', 'string', 'max:15'],
            'quantity' => ['required', 'integer', 'min:1', 'max:100'],
            'usage_limit' => ['nullable', 'integer', 'min:1'],
            'usage_limit_per_customer' => ['nullable', 'integer', 'min:1'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
        ]);

        $discount = Discount::findOrFail((int) $validated['discount_id']);
        $prefix = strtoupper(preg_replace('/[^A-Za-z0-9\-]/', '', (string) ($validated['prefix'] ?? 'SAF-')));
        if ($prefix !== '' && !str_ends_with($prefix, '-')) {
            $prefix .= '-';
        }
        $qty = (int) $validated['quantity'];

        $created = DB::transaction(function () use ($request, $discount, $validated, $prefix, $qty) {
            $list = [];
            for ($i = 0; $i < $qty; $i++) {
                $code = $this->generateUniqueCode($prefix);
                $coupon = Coupon::create([
                    'discount_id' => $discount->id,
                    'code' => $code,
                    'usage_limit' => $validated['usage_limit'] ?? 1,
                    'usage_limit_per_customer' => (int) ($validated['usage_limit_per_customer'] ?? 1),
                    'times_used' => 0,
                    'customer_id' => null,
                    'starts_at' => $validated['starts_at'] ?? $discount->starts_at,
                    'ends_at' => $validated['ends_at'] ?? $discount->ends_at,
                    'is_active' => true,
                ]);
                $list[] = $this->formatCoupon($coupon->load(['discount', 'customer.person'])->loadCount('coupon_redemptions'));
            }

            $this->logAudit($request, $discount->id, 'INSERT', null, [
                'batch_coupons_created' => $qty,
                'prefix' => $prefix,
                'discount_id' => $discount->id,
            ]);

            return $list;
        });

        return $this->success([
            'items' => $created,
            'count' => count($created),
        ], "{$qty} cupones generados correctamente", 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $coupon = Coupon::findOrFail($id);

        $validated = $request->validate([
            'discount_id' => ['sometimes', 'required', 'integer', 'exists:discounts,id'],
            'code' => ['sometimes', 'required', 'string', 'max:40', Rule::unique('coupons', 'code')->ignore($coupon->id)],
            'usage_limit' => ['nullable', 'integer', 'min:' . max(1, (int) $coupon->times_used)],
            'usage_limit_per_customer' => ['nullable', 'integer', 'min:1'],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $old = $coupon->toArray();
        $coupon->update([
            'discount_id' => $validated['discount_id'] ?? $coupon->discount_id,
            'code' => isset($validated['code']) ? strtoupper(trim((string) $validated['code'])) : $coupon->code,
            'usage_limit' => array_key_exists('usage_limit', $validated) ? $validated['usage_limit'] : $coupon->usage_limit,
            'usage_limit_per_customer' => (int) ($validated['usage_limit_per_customer'] ?? $coupon->usage_limit_per_customer),
            'customer_id' => array_key_exists('customer_id', $validated) ? $validated['customer_id'] : $coupon->customer_id,
            'starts_at' => array_key_exists('starts_at', $validated) ? $validated['starts_at'] : $coupon->starts_at,
            'ends_at' => array_key_exists('ends_at', $validated) ? $validated['ends_at'] : $coupon->ends_at,
            'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : $coupon->is_active,
        ]);

        $this->logAudit($request, $coupon->id, 'UPDATE', $old, $coupon->fresh()->toArray());

        return $this->success(
            $this->formatCoupon($coupon->fresh()->load(['discount', 'customer.person'])->loadCount('coupon_redemptions')),
            'Cupón actualizado correctamente'
        );
    }

    public function toggleActive(Request $request, string $id): JsonResponse
    {
        $coupon = Coupon::findOrFail($id);
        $old = ['is_active' => $coupon->is_active];
        $coupon->is_active = !$coupon->is_active;
        $coupon->save();

        $this->logAudit($request, $coupon->id, 'UPDATE', $old, ['is_active' => $coupon->is_active]);

        return $this->success(
            $this->formatCoupon($coupon->load(['discount', 'customer.person'])->loadCount('coupon_redemptions')),
            $coupon->is_active ? 'Cupón activado' : 'Cupón desactivado'
        );
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $coupon = Coupon::withCount('coupon_redemptions')->findOrFail($id);

        if ($coupon->coupon_redemptions_count > 0 || $coupon->times_used > 0) {
            return $this->error(
                'Este cupón ya fue redimido en ventas y no puede eliminarse para conservar el historial. Desactívalo en su lugar.',
                422
            );
        }

        $old = $coupon->toArray();
        $coupon->delete();

        $this->logAudit($request, (int) $id, 'DELETE', $old, null);

        return $this->success(null, 'Cupón eliminado correctamente');
    }

    private function generateUniqueCode(string $prefix = 'SAF-'): string
    {
        do {
            $candidate = $prefix . strtoupper(Str::random(6));
        } while (Coupon::where('code', $candidate)->exists());

        return $candidate;
    }

    private function formatCoupon(Coupon $c): array
    {
        $now = now();
        $status = 'active';
        if (!$c->is_active || ($c->discount && ($c->discount->trashed() || !$c->discount->is_active))) {
            $status = 'inactive';
        } elseif ($c->ends_at && $now->gt($c->ends_at)) {
            $status = 'expired';
        } elseif ($c->usage_limit !== null && $c->times_used >= $c->usage_limit) {
            $status = 'exhausted';
        } elseif ($c->starts_at && $now->lt($c->starts_at)) {
            $status = 'scheduled';
        }

        return [
            'id' => $c->id,
            'discount_id' => $c->discount_id,
            'discount_code' => $c->discount?->code,
            'discount_name' => $c->discount?->name,
            'discount_type' => $c->discount?->discount_type,
            'discount_value' => $c->discount ? (float) $c->discount->discount_value : null,
            'discount_active' => $c->discount ? ($c->discount->is_active && !$c->discount->trashed()) : false,
            'code' => $c->code,
            'usage_limit' => $c->usage_limit,
            'usage_limit_per_customer' => $c->usage_limit_per_customer,
            'times_used' => (int) $c->times_used,
            'redemptions_count' => (int) ($c->coupon_redemptions_count ?? 0),
            'customer_id' => $c->customer_id,
            'customer_name' => $c->customer
                ? trim(($c->customer->person?->first_name ?? '') . ' ' . ($c->customer->person?->last_name ?? ''))
                : null,
            'starts_at' => $c->starts_at?->toIso8601String(),
            'ends_at' => $c->ends_at?->toIso8601String(),
            'is_active' => (bool) $c->is_active,
            'lifecycle_status' => $status,
            'created_at' => $c->created_at?->toIso8601String(),
            'updated_at' => $c->updated_at?->toIso8601String(),
        ];
    }

    private function logAudit(Request $request, int $entityId, string $action, ?array $old, ?array $new): void
    {
        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => null,
            'entity_table' => 'coupons',
            'entity_id' => $entityId,
            'action' => $action,
            'old_values' => $old,
            'new_values' => $new,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
        ]);
    }
}
