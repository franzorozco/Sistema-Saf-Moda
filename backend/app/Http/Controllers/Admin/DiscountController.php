<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\Category;
use App\Models\Coupon;
use App\Models\Customer;
use App\Models\Department;
use App\Models\Discount;
use App\Models\DiscountTarget;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\SaleDiscount;
use App\Services\Admin\DiscountEngineService;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class DiscountController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly DiscountEngineService $engine)
    {
    }

    public function meta(): JsonResponse
    {
        $branches = Branch::where('is_active', true)
            ->orderByDesc('is_main')
            ->orderBy('id')
            ->get(['id', 'code', 'name', 'city', 'is_main']);

        $departments = Department::orderBy('name')->get(['id', 'name']);
        $categories = Category::orderBy('name')->get(['id', 'name', 'parent_id']);
        $products = Product::where('is_active', true)
            ->orderBy('name')
            ->limit(250)
            ->get(['id', 'sku_prefix', 'name', 'category_id', 'department_id']);

        $variants = ProductVariant::with('product:id,name')
            ->where('is_active', true)
            ->orderBy('id')
            ->limit(350)
            ->get(['id', 'product_id', 'sku', 'variant_label', 'base_price'])
            ->map(fn (ProductVariant $v) => [
                'id' => $v->id,
                'product_id' => $v->product_id,
                'sku' => $v->sku,
                'product_name' => $v->product?->name ?? 'Producto',
                'variant_label' => $v->variant_label ?: 'Estándar',
                'base_price' => (float) $v->base_price,
            ])->values();

        $customers = Customer::with('person:id,first_name,last_name,phone')
            ->where('is_active', true)
            ->orderByDesc('id')
            ->limit(200)
            ->get()
            ->map(fn (Customer $c) => [
                'id' => $c->id,
                'customer_code' => $c->customer_code,
                'full_name' => trim(($c->person?->first_name ?? '') . ' ' . ($c->person?->last_name ?? '')) ?: $c->customer_code,
                'customer_tier' => $c->customer_tier,
                'phone' => $c->person?->phone,
            ])->values();

        return $this->success([
            'branches' => $branches,
            'departments' => $departments,
            'categories' => $categories,
            'products' => $products,
            'variants' => $variants,
            'customers' => $customers,
            'discount_types' => [
                ['value' => 'percentage', 'label' => 'Porcentaje (%)'],
                ['value' => 'fixed_amount', 'label' => 'Monto Fijo (Bs.)'],
                ['value' => 'buy_x_get_y', 'label' => 'Lleva X, Gratis Y (2x1 / 3x2)'],
                ['value' => 'fixed_price', 'label' => 'Precio Promocional Fijo'],
            ],
            'applies_to_options' => [
                ['value' => 'entire_order', 'label' => 'Todo el Pedido / Carrito'],
                ['value' => 'departments', 'label' => 'Departamentos Específicos'],
                ['value' => 'categories', 'label' => 'Categorías Específicas'],
                ['value' => 'products', 'label' => 'Productos Específicos'],
                ['value' => 'variants', 'label' => 'Variantes Exactas (SKU)'],
            ],
            'customer_tiers' => [
                ['value' => 'regular', 'label' => 'Regular'],
                ['value' => 'silver', 'label' => 'Silver'],
                ['value' => 'gold', 'label' => 'Gold'],
                ['value' => 'vip', 'label' => 'VIP'],
                ['value' => 'wholesale', 'label' => 'Mayorista'],
            ],
        ], 'Metadatos de descuentos obtenidos');
    }

    public function index(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $type = trim((string) $request->query('discount_type', ''));
        $status = trim((string) $request->query('status', ''));
        $includeDeleted = filter_var($request->query('include_deleted', false), FILTER_VALIDATE_BOOLEAN);

        $query = Discount::query();
        if ($includeDeleted || $status === 'archived') {
            $query->withTrashed();
        }

        $query->with([
            'branches:id,code,name',
            'discount_targets.department:id,name',
            'discount_targets.category:id,name',
            'discount_targets.product:id,sku_prefix,name',
            'discount_targets.product_variant:id,sku,variant_label',
        ])->withCount('coupons');

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(name) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(code, \'\')) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(description, \'\')) LIKE ?', [$needle]);
            });
        }

        if ($type !== '') {
            $query->where('discount_type', $type);
        }

        $now = Carbon::now();
        if ($status === 'active') {
            $query->whereNull('deleted_at')
                ->where('is_active', true)
                ->where('starts_at', '<=', $now)
                ->where(fn ($q) => $q->whereNull('ends_at')->orWhere('ends_at', '>=', $now));
        } elseif ($status === 'scheduled') {
            $query->whereNull('deleted_at')
                ->where('is_active', true)
                ->where('starts_at', '>', $now);
        } elseif ($status === 'expired') {
            $query->whereNull('deleted_at')
                ->whereNotNull('ends_at')
                ->where('ends_at', '<', $now);
        } elseif ($status === 'inactive') {
            $query->whereNull('deleted_at')->where('is_active', false);
        } elseif ($status === 'archived') {
            $query->onlyTrashed();
        }

        $discounts = $query->orderBy('priority')->orderByDesc('id')->get();

        $discIds = $discounts->pluck('id')->all();
        $custRulesByDisc = DB::table('discount_customers')
            ->whereIn('discount_id', $discIds)
            ->get()
            ->groupBy('discount_id');

        $savingsByDisc = SaleDiscount::query()
            ->whereIn('discount_id', $discIds)
            ->selectRaw('discount_id, COUNT(*) as redemptions_count, COALESCE(SUM(applied_amount), 0) as total_saved')
            ->groupBy('discount_id')
            ->get()
            ->keyBy('discount_id');

        $items = $discounts->map(fn (Discount $d) => $this->formatDiscount(
            $d,
            $custRulesByDisc->get($d->id, collect()),
            $savingsByDisc->get($d->id),
            $now
        ))->values();

        $allNonDeleted = Discount::query()->get();
        $liveCount = $allNonDeleted->filter(function (Discount $d) use ($now) {
            return $d->is_active && $d->starts_at <= $now && (!$d->ends_at || $d->ends_at >= $now);
        })->count();
        $scheduledCount = $allNonDeleted->filter(fn (Discount $d) => $d->is_active && $d->starts_at > $now)->count();
        $activeCoupons = Coupon::where('is_active', true)->count();
        $totalSavedAll = round((float) SaleDiscount::sum('applied_amount'), 2);
        $totalRedemptionsAll = (int) SaleDiscount::count();

        return $this->success([
            'items' => $items,
            'stats' => [
                'total_discounts' => $allNonDeleted->count(),
                'live_discounts' => $liveCount,
                'scheduled_discounts' => $scheduledCount,
                'archived_discounts' => Discount::onlyTrashed()->count(),
                'active_coupons' => $activeCoupons,
                'total_coupons' => Coupon::count(),
                'total_redemptions' => $totalRedemptionsAll,
                'total_saved' => $totalSavedAll,
            ],
        ], 'Descuentos obtenidos');
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $this->validateDiscountPayload($request, null);

        $discount = DB::transaction(function () use ($validated, $request) {
            $code = !empty($validated['code'])
                ? strtoupper(trim($validated['code']))
                : CodeGenerator::next('discounts', 'DESC-', 4, 'code');

            $disc = Discount::create([
                'code' => $code,
                'name' => trim($validated['name']),
                'description' => !empty($validated['description']) ? trim($validated['description']) : null,
                'discount_type' => $validated['discount_type'],
                'discount_value' => $validated['discount_type'] === 'buy_x_get_y'
                    ? (float) ($validated['discount_value'] ?? 0)
                    : (float) $validated['discount_value'],
                'max_discount_amount' => isset($validated['max_discount_amount']) && $validated['max_discount_amount'] !== '' ? (float) $validated['max_discount_amount'] : null,
                'buy_quantity' => $validated['discount_type'] === 'buy_x_get_y' ? (int) ($validated['buy_quantity'] ?? 2) : null,
                'get_quantity' => $validated['discount_type'] === 'buy_x_get_y' ? (int) ($validated['get_quantity'] ?? 1) : null,
                'applies_to' => $validated['applies_to'],
                'min_purchase_amount' => (float) ($validated['min_purchase_amount'] ?? 0),
                'max_purchase_amount' => isset($validated['max_purchase_amount']) && $validated['max_purchase_amount'] !== '' ? (float) $validated['max_purchase_amount'] : null,
                'min_items_quantity' => (int) ($validated['min_items_quantity'] ?? 0),
                'max_uses' => isset($validated['max_uses']) && $validated['max_uses'] !== '' ? (int) $validated['max_uses'] : null,
                'max_uses_per_customer' => isset($validated['max_uses_per_customer']) && $validated['max_uses_per_customer'] !== '' ? (int) $validated['max_uses_per_customer'] : null,
                'requires_coupon' => !empty($validated['requires_coupon']),
                'is_stackable' => !empty($validated['is_stackable']),
                'priority' => (int) ($validated['priority'] ?? 100),
                'starts_at' => Carbon::parse($validated['starts_at']),
                'ends_at' => !empty($validated['ends_at']) ? Carbon::parse($validated['ends_at']) : null,
                'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : true,
                'created_by_user_id' => $request->user()?->id,
            ]);

            $this->syncRelations($disc, $validated);

            if (!empty($validated['initial_coupon_code'])) {
                $cCode = strtoupper(trim($validated['initial_coupon_code']));
                if (Coupon::whereRaw('UPPER(code) = ?', [$cCode])->exists()) {
                    throw ValidationException::withMessages([
                        'initial_coupon_code' => ["El código de cupón {$cCode} ya existe."],
                    ]);
                }
                Coupon::create([
                    'discount_id' => $disc->id,
                    'code' => $cCode,
                    'usage_limit' => $disc->max_uses,
                    'usage_limit_per_customer' => $disc->max_uses_per_customer ?? 1,
                    'starts_at' => $disc->starts_at,
                    'ends_at' => $disc->ends_at,
                    'is_active' => true,
                ]);
            }

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => null,
                'entity_table' => 'discounts',
                'entity_id' => $disc->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => ['code' => $disc->code, 'name' => $disc->name, 'type' => $disc->discount_type],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);

            return $disc;
        });

        return $this->success($discount->fresh(), 'Descuento creado correctamente', 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $disc = Discount::withTrashed()->findOrFail($id);
        $validated = $this->validateDiscountPayload($request, $disc->id);

        DB::transaction(function () use ($disc, $validated, $request) {
            $old = ['name' => $disc->name, 'is_active' => $disc->is_active];

            $disc->fill([
                'code' => !empty($validated['code']) ? strtoupper(trim($validated['code'])) : $disc->code,
                'name' => trim($validated['name']),
                'description' => !empty($validated['description']) ? trim($validated['description']) : null,
                'discount_type' => $validated['discount_type'],
                'discount_value' => $validated['discount_type'] === 'buy_x_get_y'
                    ? (float) ($validated['discount_value'] ?? 0)
                    : (float) $validated['discount_value'],
                'max_discount_amount' => isset($validated['max_discount_amount']) && $validated['max_discount_amount'] !== '' ? (float) $validated['max_discount_amount'] : null,
                'buy_quantity' => $validated['discount_type'] === 'buy_x_get_y' ? (int) ($validated['buy_quantity'] ?? 2) : null,
                'get_quantity' => $validated['discount_type'] === 'buy_x_get_y' ? (int) ($validated['get_quantity'] ?? 1) : null,
                'applies_to' => $validated['applies_to'],
                'min_purchase_amount' => (float) ($validated['min_purchase_amount'] ?? 0),
                'max_purchase_amount' => isset($validated['max_purchase_amount']) && $validated['max_purchase_amount'] !== '' ? (float) $validated['max_purchase_amount'] : null,
                'min_items_quantity' => (int) ($validated['min_items_quantity'] ?? 0),
                'max_uses' => isset($validated['max_uses']) && $validated['max_uses'] !== '' ? (int) $validated['max_uses'] : null,
                'max_uses_per_customer' => isset($validated['max_uses_per_customer']) && $validated['max_uses_per_customer'] !== '' ? (int) $validated['max_uses_per_customer'] : null,
                'requires_coupon' => !empty($validated['requires_coupon']),
                'is_stackable' => !empty($validated['is_stackable']),
                'priority' => (int) ($validated['priority'] ?? 100),
                'starts_at' => Carbon::parse($validated['starts_at']),
                'ends_at' => !empty($validated['ends_at']) ? Carbon::parse($validated['ends_at']) : null,
                'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : $disc->is_active,
            ]);
            $disc->save();

            $this->syncRelations($disc, $validated);

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => null,
                'entity_table' => 'discounts',
                'entity_id' => $disc->id,
                'action' => 'UPDATE',
                'old_values' => $old,
                'new_values' => ['name' => $disc->name, 'is_active' => $disc->is_active],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);
        });

        return $this->success($disc->fresh(), 'Descuento actualizado correctamente');
    }

    public function updateStatus(Request $request, string $id): JsonResponse
    {
        $disc = Discount::findOrFail($id);
        $validated = $request->validate([
            'is_active' => ['required', 'boolean'],
        ]);
        $disc->is_active = (bool) $validated['is_active'];
        $disc->save();

        return $this->success($disc, 'Estado del descuento actualizado');
    }

    public function destroy(string $id): JsonResponse
    {
        $disc = Discount::findOrFail($id);
        $disc->is_active = false;
        $disc->save();
        $disc->delete();

        return $this->success(null, 'Descuento archivado correctamente');
    }

    public function restore(string $id): JsonResponse
    {
        $disc = Discount::onlyTrashed()->findOrFail($id);
        $disc->restore();
        $disc->is_active = true;
        $disc->save();

        return $this->success($disc, 'Descuento restaurado correctamente');
    }

    // =========================================================================
    // CUPONES (INDIVIDUAL + LOTE MASIVO)
    // =========================================================================

    public function indexCoupons(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $discountId = $request->query('discount_id');
        $status = trim((string) $request->query('status', ''));

        $query = Coupon::with([
            'discount:id,code,name,discount_type,discount_value,is_active,starts_at,ends_at',
            'customer.person:id,first_name,last_name',
        ])->orderByDesc('id');

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(code) LIKE ?', [$needle])
                    ->orWhereHas('discount', fn ($dq) => $dq->whereRaw('LOWER(name) LIKE ?', [$needle]));
            });
        }

        if ($discountId !== null && $discountId !== '') {
            $query->where('discount_id', (int) $discountId);
        }

        if ($status === 'active') {
            $query->where('is_active', true);
        } elseif ($status === 'inactive') {
            $query->where('is_active', false);
        } elseif ($status === 'exhausted') {
            $query->whereNotNull('usage_limit')->whereColumn('times_used', '>=', 'usage_limit');
        }

        $coupons = $query->limit(300)->get();
        $now = Carbon::now();

        $items = $coupons->map(function (Coupon $c) use ($now) {
            $exhausted = $c->usage_limit !== null && $c->times_used >= $c->usage_limit;
            $expired = $c->ends_at && $now->gt($c->ends_at);
            $customerName = $c->customer
                ? trim(($c->customer->person?->first_name ?? '') . ' ' . ($c->customer->person?->last_name ?? ''))
                : null;

            return [
                'id' => $c->id,
                'discount_id' => $c->discount_id,
                'discount_name' => $c->discount?->name,
                'discount_type' => $c->discount?->discount_type,
                'discount_value' => (float) ($c->discount?->discount_value ?? 0),
                'code' => $c->code,
                'usage_limit' => $c->usage_limit,
                'usage_limit_per_customer' => (int) $c->usage_limit_per_customer,
                'times_used' => (int) $c->times_used,
                'customer_id' => $c->customer_id,
                'customer_name' => $customerName,
                'starts_at' => $c->starts_at?->format('Y-m-d\TH:i'),
                'ends_at' => $c->ends_at?->format('Y-m-d\TH:i'),
                'is_active' => (bool) $c->is_active,
                'is_exhausted' => $exhausted,
                'is_expired' => $expired,
            ];
        })->values();

        return $this->success([
            'items' => $items,
            'stats' => [
                'total' => $coupons->count(),
                'active' => $coupons->where('is_active', true)->count(),
                'exhausted' => $items->where('is_exhausted', true)->count(),
                'total_uses' => (int) $coupons->sum('times_used'),
            ],
        ], 'Cupones obtenidos');
    }

    public function storeCoupon(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'discount_id' => ['required', 'integer', 'exists:discounts,id'],
            'code' => ['nullable', 'string', 'max:40'],
            'usage_limit' => ['nullable', 'integer', 'min:1'],
            'usage_limit_per_customer' => ['nullable', 'integer', 'min:1'],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $code = !empty($validated['code'])
            ? strtoupper(preg_replace('/\s+/', '', trim($validated['code'])))
            : $this->generateUniqueCouponCode('SAF-');

        if (Coupon::whereRaw('UPPER(code) = ?', [$code])->exists()) {
            throw ValidationException::withMessages([
                'code' => ["El código de cupón {$code} ya está en uso."],
            ]);
        }

        $coupon = Coupon::create([
            'discount_id' => (int) $validated['discount_id'],
            'code' => $code,
            'usage_limit' => isset($validated['usage_limit']) && $validated['usage_limit'] !== '' ? (int) $validated['usage_limit'] : null,
            'usage_limit_per_customer' => (int) ($validated['usage_limit_per_customer'] ?? 1),
            'customer_id' => !empty($validated['customer_id']) ? (int) $validated['customer_id'] : null,
            'starts_at' => !empty($validated['starts_at']) ? Carbon::parse($validated['starts_at']) : null,
            'ends_at' => !empty($validated['ends_at']) ? Carbon::parse($validated['ends_at']) : null,
            'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : true,
        ]);

        return $this->success($coupon, 'Cupón creado correctamente', 201);
    }

    public function storeCouponsBatch(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'discount_id' => ['required', 'integer', 'exists:discounts,id'],
            'prefix' => ['required', 'string', 'min:2', 'max:15'],
            'quantity' => ['required', 'integer', 'min:1', 'max:100'],
            'usage_limit' => ['nullable', 'integer', 'min:1'],
            'usage_limit_per_customer' => ['nullable', 'integer', 'min:1'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
        ]);

        $prefix = strtoupper(preg_replace('/[^A-Za-z0-9\-]/', '', trim($validated['prefix'])));
        if (!str_ends_with($prefix, '-')) {
            $prefix .= '-';
        }
        $qty = (int) $validated['quantity'];

        $created = DB::transaction(function () use ($validated, $prefix, $qty) {
            $rows = [];
            for ($i = 0; $i < $qty; $i++) {
                $code = $this->generateUniqueCouponCode($prefix);
                $rows[] = Coupon::create([
                    'discount_id' => (int) $validated['discount_id'],
                    'code' => $code,
                    'usage_limit' => isset($validated['usage_limit']) && $validated['usage_limit'] !== '' ? (int) $validated['usage_limit'] : 1,
                    'usage_limit_per_customer' => (int) ($validated['usage_limit_per_customer'] ?? 1),
                    'starts_at' => !empty($validated['starts_at']) ? Carbon::parse($validated['starts_at']) : null,
                    'ends_at' => !empty($validated['ends_at']) ? Carbon::parse($validated['ends_at']) : null,
                    'is_active' => true,
                ]);
            }
            return $rows;
        });

        return $this->success($created, "Se generaron {$qty} cupones correctamente", 201);
    }

    public function updateCoupon(Request $request, string $couponId): JsonResponse
    {
        $coupon = Coupon::findOrFail($couponId);
        $validated = $request->validate([
            'is_active' => ['sometimes', 'boolean'],
            'usage_limit' => ['nullable', 'integer', 'min:1'],
            'usage_limit_per_customer' => ['nullable', 'integer', 'min:1'],
            'ends_at' => ['nullable', 'date'],
        ]);

        if (array_key_exists('is_active', $validated)) {
            $coupon->is_active = (bool) $validated['is_active'];
        }
        if (array_key_exists('usage_limit', $validated)) {
            if ($validated['usage_limit'] !== null && (int) $validated['usage_limit'] < (int) $coupon->times_used) {
                throw ValidationException::withMessages([
                    'usage_limit' => ["El límite no puede ser menor a los usos actuales ({$coupon->times_used})."],
                ]);
            }
            $coupon->usage_limit = $validated['usage_limit'] !== null ? (int) $validated['usage_limit'] : null;
        }
        if (array_key_exists('usage_limit_per_customer', $validated) && $validated['usage_limit_per_customer'] !== null) {
            $coupon->usage_limit_per_customer = (int) $validated['usage_limit_per_customer'];
        }
        if (array_key_exists('ends_at', $validated)) {
            $coupon->ends_at = $validated['ends_at'] ? Carbon::parse($validated['ends_at']) : null;
        }
        $coupon->save();

        return $this->success($coupon, 'Cupón actualizado');
    }

    public function destroyCoupon(string $couponId): JsonResponse
    {
        $coupon = Coupon::findOrFail($couponId);
        if ($coupon->times_used > 0 || $coupon->coupon_redemptions()->exists()) {
            return $this->error('Este cupón ya tiene canjes registrados. Desactívalo en lugar de eliminarlo.', 422);
        }
        $coupon->delete();

        return $this->success(null, 'Cupón eliminado');
    }

    // =========================================================================
    // SIMULADOR / VALIDADOR EN VIVO
    // =========================================================================

    public function simulate(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'customer_tier' => ['nullable', Rule::in(['regular', 'silver', 'gold', 'vip', 'wholesale'])],
            'coupon_code' => ['nullable', 'string', 'max:50'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['nullable', 'integer', 'exists:product_variants,id'],
            'items.*.product_id' => ['nullable', 'integer', 'exists:products,id'],
            'items.*.category_id' => ['nullable', 'integer', 'exists:categories,id'],
            'items.*.department_id' => ['nullable', 'integer', 'exists:departments,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
            'items.*.unit_price' => ['required', 'numeric', 'min:0'],
        ]);

        $result = $this->engine->evaluate($validated);

        return $this->success($result, 'Simulación calculada');
    }

    // =========================================================================
    // HISTORIAL DE CANJES Y DESCUENTOS APLICADOS
    // =========================================================================

    public function redemptions(Request $request): JsonResponse
    {
        $saleDiscounts = SaleDiscount::with([
            'sale:id,sale_number,branch_id,customer_name_snapshot,total_amount,sold_at',
            'sale.branch:id,code,name',
            'discount:id,code,name',
            'coupon:id,code',
        ])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(200)
            ->get()
            ->map(fn (SaleDiscount $sd) => [
                'id' => $sd->id,
                'sale_id' => $sd->sale_id,
                'sale_number' => $sd->sale?->sale_number,
                'branch_name' => $sd->sale?->branch?->name,
                'customer_name' => $sd->sale?->customer_name_snapshot,
                'discount_name' => $sd->discount_name_snapshot ?: ($sd->discount?->name ?? 'Descuento'),
                'discount_type' => $sd->discount_type,
                'discount_value' => (float) $sd->discount_value,
                'coupon_code' => $sd->coupon?->code,
                'applied_amount' => (float) $sd->applied_amount,
                'redeemed_at' => $sd->created_at ? Carbon::parse($sd->created_at)->toIso8601String() : null,
            ])->values();

        return $this->success([
            'items' => $saleDiscounts,
            'stats' => [
                'total_count' => $saleDiscounts->count(),
                'total_saved' => round((float) $saleDiscounts->sum('applied_amount'), 2),
                'with_coupon' => $saleDiscounts->whereNotNull('coupon_code')->count(),
            ],
        ], 'Historial de canjes obtenido');
    }

    // =========================================================================
    // HELPERS PRIVADOS
    // =========================================================================

    private function validateDiscountPayload(Request $request, ?int $ignoreId): array
    {
        $rules = [
            'code' => ['nullable', 'string', 'max:40', Rule::unique('discounts', 'code')->ignore($ignoreId)],
            'name' => ['required', 'string', 'max:150'],
            'description' => ['nullable', 'string', 'max:1000'],
            'discount_type' => ['required', Rule::in(['percentage', 'fixed_amount', 'buy_x_get_y', 'fixed_price'])],
            'discount_value' => ['required_unless:discount_type,buy_x_get_y', 'nullable', 'numeric', 'min:0'],
            'max_discount_amount' => ['nullable', 'numeric', 'min:0'],
            'buy_quantity' => ['required_if:discount_type,buy_x_get_y', 'nullable', 'integer', 'min:2'],
            'get_quantity' => ['required_if:discount_type,buy_x_get_y', 'nullable', 'integer', 'min:1'],
            'applies_to' => ['required', Rule::in(['entire_order', 'departments', 'categories', 'products', 'variants'])],
            'min_purchase_amount' => ['nullable', 'numeric', 'min:0'],
            'max_purchase_amount' => ['nullable', 'numeric', 'min:0'],
            'min_items_quantity' => ['nullable', 'integer', 'min:0'],
            'max_uses' => ['nullable', 'integer', 'min:1'],
            'max_uses_per_customer' => ['nullable', 'integer', 'min:1'],
            'requires_coupon' => ['nullable', 'boolean'],
            'is_stackable' => ['nullable', 'boolean'],
            'priority' => ['nullable', 'integer', 'min:1', 'max:999'],
            'starts_at' => ['required', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
            'is_active' => ['nullable', 'boolean'],
            'branch_ids' => ['nullable', 'array'],
            'branch_ids.*' => ['integer', 'exists:branches,id'],
            'target_ids' => ['nullable', 'array'],
            'target_ids.*' => ['integer'],
            'customer_tiers' => ['nullable', 'array'],
            'customer_tiers.*' => [Rule::in(['regular', 'silver', 'gold', 'vip', 'wholesale'])],
            'customer_ids' => ['nullable', 'array'],
            'customer_ids.*' => ['integer', 'exists:customers,id'],
            'initial_coupon_code' => ['nullable', 'string', 'max:40'],
        ];

        $validated = $request->validate($rules);

        if ($validated['discount_type'] === 'percentage') {
            $v = (float) ($validated['discount_value'] ?? 0);
            if ($v <= 0 || $v > 100) {
                throw ValidationException::withMessages([
                    'discount_value' => ['El porcentaje de descuento debe estar entre 0.01% y 100%.'],
                ]);
            }
        }

        if ($validated['discount_type'] === 'buy_x_get_y') {
            $buy = (int) ($validated['buy_quantity'] ?? 0);
            $get = (int) ($validated['get_quantity'] ?? 0);
            if ($get >= $buy) {
                throw ValidationException::withMessages([
                    'get_quantity' => ['Las prendas gratis (Y) deben ser menores que las prendas requeridas (X).'],
                ]);
            }
        }

        if ($validated['applies_to'] !== 'entire_order' && empty($validated['target_ids'])) {
            throw ValidationException::withMessages([
                'target_ids' => ['Selecciona al menos un elemento para el alcance elegido.'],
            ]);
        }

        return $validated;
    }

    private function syncRelations(Discount $disc, array $validated): void
    {
        $branchIds = array_values(array_unique(array_map('intval', $validated['branch_ids'] ?? [])));
        $disc->branches()->sync($branchIds);

        DiscountTarget::where('discount_id', $disc->id)->delete();
        if ($disc->applies_to !== 'entire_order') {
            $fkCol = match ($disc->applies_to) {
                'departments' => 'department_id',
                'categories' => 'category_id',
                'products' => 'product_id',
                'variants' => 'variant_id',
                default => null,
            };
            if ($fkCol) {
                $targetIds = array_values(array_unique(array_map('intval', $validated['target_ids'] ?? [])));
                foreach ($targetIds as $tid) {
                    DiscountTarget::create([
                        'discount_id' => $disc->id,
                        $fkCol => $tid,
                    ]);
                }
            }
        }

        DB::table('discount_customers')->where('discount_id', $disc->id)->delete();
        $tiers = array_values(array_unique($validated['customer_tiers'] ?? []));
        foreach ($tiers as $tier) {
            DB::table('discount_customers')->insert([
                'discount_id' => $disc->id,
                'customer_id' => null,
                'customer_tier' => $tier,
            ]);
        }
        $custIds = array_values(array_unique(array_map('intval', $validated['customer_ids'] ?? [])));
        foreach ($custIds as $cid) {
            DB::table('discount_customers')->insert([
                'discount_id' => $disc->id,
                'customer_id' => $cid,
                'customer_tier' => null,
            ]);
        }
    }

    private function generateUniqueCouponCode(string $prefix): string
    {
        for ($attempt = 0; $attempt < 30; $attempt++) {
            $candidate = $prefix . strtoupper(Str::random(6));
            if (!Coupon::whereRaw('UPPER(code) = ?', [$candidate])->exists()) {
                return $candidate;
            }
        }
        return $prefix . strtoupper(Str::random(10));
    }

    private function formatDiscount(Discount $d, $custRules, $savingsRow, Carbon $now): array
    {
        $lifecycle = 'active';
        if ($d->trashed()) {
            $lifecycle = 'archived';
        } elseif (!$d->is_active) {
            $lifecycle = 'inactive';
        } elseif ($d->starts_at && $now->lt($d->starts_at)) {
            $lifecycle = 'scheduled';
        } elseif ($d->ends_at && $now->gt($d->ends_at)) {
            $lifecycle = 'expired';
        }

        $targetIds = [];
        $targetLabels = [];
        foreach ($d->discount_targets as $t) {
            if ($t->department_id) {
                $targetIds[] = $t->department_id;
                $targetLabels[] = $t->department?->name ?? "Depto #{$t->department_id}";
            } elseif ($t->category_id) {
                $targetIds[] = $t->category_id;
                $targetLabels[] = $t->category?->name ?? "Cat #{$t->category_id}";
            } elseif ($t->product_id) {
                $targetIds[] = $t->product_id;
                $targetLabels[] = $t->product?->name ?? "Prod #{$t->product_id}";
            } elseif ($t->variant_id) {
                $targetIds[] = $t->variant_id;
                $targetLabels[] = $t->product_variant?->sku ?? "Var #{$t->variant_id}";
            }
        }

        return [
            'id' => $d->id,
            'code' => $d->code,
            'name' => $d->name,
            'description' => $d->description,
            'discount_type' => $d->discount_type,
            'discount_value' => (float) $d->discount_value,
            'max_discount_amount' => $d->max_discount_amount !== null ? (float) $d->max_discount_amount : null,
            'buy_quantity' => $d->buy_quantity,
            'get_quantity' => $d->get_quantity,
            'applies_to' => $d->applies_to,
            'min_purchase_amount' => (float) $d->min_purchase_amount,
            'max_purchase_amount' => $d->max_purchase_amount !== null ? (float) $d->max_purchase_amount : null,
            'min_items_quantity' => (int) $d->min_items_quantity,
            'max_uses' => $d->max_uses,
            'max_uses_per_customer' => $d->max_uses_per_customer,
            'times_used' => (int) $d->times_used,
            'requires_coupon' => (bool) $d->requires_coupon,
            'is_stackable' => (bool) $d->is_stackable,
            'priority' => (int) $d->priority,
            'starts_at' => $d->starts_at?->format('Y-m-d\TH:i'),
            'ends_at' => $d->ends_at?->format('Y-m-d\TH:i'),
            'is_active' => (bool) $d->is_active,
            'deleted_at' => $d->deleted_at,
            'lifecycle' => $lifecycle,
            'coupons_count' => (int) ($d->coupons_count ?? 0),
            'branch_ids' => $d->branches->pluck('id')->all(),
            'branch_names' => $d->branches->pluck('name')->all(),
            'target_ids' => $targetIds,
            'target_labels' => $targetLabels,
            'customer_tiers' => $custRules->pluck('customer_tier')->filter()->values()->all(),
            'customer_ids' => $custRules->pluck('customer_id')->filter()->map(fn ($v) => (int) $v)->values()->all(),
            'redemptions_count' => (int) ($savingsRow?->redemptions_count ?? 0),
            'total_saved' => round((float) ($savingsRow?->total_saved ?? 0), 2),
        ];
    }
}
