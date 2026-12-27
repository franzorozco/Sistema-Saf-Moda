<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\Category;
use App\Models\Coupon;
use App\Models\CouponRedemption;
use App\Models\Customer;
use App\Models\Department;
use App\Models\Discount;
use App\Models\DiscountCustomer;
use App\Models\DiscountTarget;
use App\Models\Employee;
use App\Models\Product;
use App\Models\SaleDiscount;
use App\Services\Admin\DiscountEngineService;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class DiscountController extends Controller
{
    use ApiResponse;

    private const CUSTOMER_TIERS = ['regular', 'silver', 'gold', 'vip', 'wholesale'];

    public function __construct(
        private readonly DiscountEngineService $engine
    ) {
    }

    public function meta(): JsonResponse
    {
        $branches = Branch::where('is_active', true)
            ->orderByDesc('is_main')
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'is_main']);

        $departments = Department::where('is_active', true)
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get(['id', 'code', 'name']);

        $categories = Category::where('is_active', true)
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'parent_id']);

        $products = Product::where('is_active', true)
            ->with([
                'department:id,name',
                'category:id,name',
                'product_variants' => fn ($q) => $q
                    ->where('is_active', true)
                    ->orderBy('sku')
                    ->select(['id', 'product_id', 'sku', 'variant_label', 'base_price', 'cost_price', 'is_active']),
            ])
            ->orderBy('name')
            ->get(['id', 'sku_prefix', 'name', 'product_type', 'department_id', 'category_id']);

        $variants = $products->flatMap(function (Product $p) {
            return $p->product_variants->map(fn ($v) => [
                'id' => $v->id,
                'product_id' => $p->id,
                'product_name' => $p->name,
                'product_sku_prefix' => $p->sku_prefix,
                'product_type' => $p->product_type,
                'department_name' => $p->department?->name,
                'category_name' => $p->category?->name,
                'sku' => $v->sku,
                'variant_label' => $v->variant_label ?: 'Estándar',
                'base_price' => (float) $v->base_price,
            ]);
        })->values();

        $customers = Customer::where('is_active', true)
            ->with('person:id,first_name,last_name,document_number,phone')
            ->orderByDesc('id')
            ->get(['id', 'person_id', 'customer_code', 'customer_tier'])
            ->map(fn (Customer $c) => [
                'id' => $c->id,
                'customer_code' => $c->customer_code,
                'customer_tier' => $c->customer_tier,
                'full_name' => trim(($c->person?->first_name ?? '') . ' ' . ($c->person?->last_name ?? '')) ?: $c->customer_code,
                'document_number' => $c->person?->document_number,
                'phone' => $c->person?->phone,
            ])->values();

        $employees = Employee::where('employment_status', 'active')
            ->with([
                'person:id,first_name,last_name,document_number',
                'job_position:id,name',
                'branch:id,name',
            ])
            ->orderByDesc('id')
            ->get(['id', 'person_id', 'job_position_id', 'primary_branch_id', 'employee_code'])
            ->map(fn (Employee $e) => [
                'id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name' => trim(($e->person?->first_name ?? '') . ' ' . ($e->person?->last_name ?? '')) ?: $e->employee_code,
                'position_name' => $e->job_position?->name,
                'branch_name' => $e->branch?->name,
            ])->values();

        return $this->success([
            'branches' => $branches,
            'departments' => $departments,
            'categories' => $categories,
            'products' => $products->map(fn (Product $p) => [
                'id' => $p->id,
                'sku_prefix' => $p->sku_prefix,
                'name' => $p->name,
                'product_type' => $p->product_type,
                'department_name' => $p->department?->name,
                'category_name' => $p->category?->name,
                'variants_count' => $p->product_variants->count(),
            ])->values(),
            'variants' => $variants,
            'customers' => $customers,
            'employees' => $employees,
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
        $scope = $request->query('scope', 'active');
        $search = trim((string) $request->query('search', ''));
        $discountType = $request->query('discount_type');
        $appliesTo = $request->query('applies_to');
        $branchId = $request->query('branch_id');
        $requiresCoupon = $request->query('requires_coupon');
        $statusFilter = $request->query('status');

        $query = Discount::query();

        if ($scope === 'trashed') {
            $query->onlyTrashed();
        }

        if ($discountType !== null && $discountType !== '') {
            $query->where('discount_type', $discountType);
        }

        if ($appliesTo !== null && $appliesTo !== '') {
            $query->where('applies_to', $appliesTo);
        }

        if ($requiresCoupon !== null && $requiresCoupon !== '') {
            $query->where('requires_coupon', filter_var($requiresCoupon, FILTER_VALIDATE_BOOLEAN));
        }

        if ($branchId !== null && $branchId !== '') {
            $bId = (int) $branchId;
            $query->where(function ($q) use ($bId) {
                $q->whereDoesntHave('discount_branches')
                    ->orWhereHas('discount_branches', fn ($bq) => $bq->where('branch_id', $bId));
            });
        }

        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('name', 'ilike', $like)
                    ->orWhere('code', 'ilike', $like)
                    ->orWhere('description', 'ilike', $like)
                    ->orWhereHas('coupons', fn ($cq) => $cq->where('code', 'ilike', $like));
            });
        }

        $discounts = $query
            ->orderBy('priority')
            ->orderByDesc('id')
            ->get();

        $items = $discounts->map(fn (Discount $d) => $this->formatDiscountSummary($d));

        if ($statusFilter !== null && $statusFilter !== '') {
            $items = $items->filter(fn (array $item) => $item['lifecycle_status'] === $statusFilter);
        }

        return $this->success([
            'items' => $items->values(),
            'stats' => $this->buildStats(),
        ], 'Descuentos obtenidos');
    }

    public function show(string $id): JsonResponse
    {
        $discount = Discount::withTrashed()->findOrFail($id);
        $summary = $this->formatDiscountSummary($discount);

        $coupons = Coupon::where('discount_id', $discount->id)
            ->with('customer.person:id,first_name,last_name')
            ->withCount('coupon_redemptions')
            ->orderByDesc('id')
            ->get()
            ->map(function (Coupon $c) {
                $now = now();
                $status = 'active';
                if (!$c->is_active) {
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
                    'code' => $c->code,
                    'usage_limit' => $c->usage_limit,
                    'usage_limit_per_customer' => $c->usage_limit_per_customer,
                    'times_used' => $c->times_used,
                    'redemptions_count' => $c->coupon_redemptions_count,
                    'customer_id' => $c->customer_id,
                    'customer_name' => $c->customer
                        ? trim(($c->customer->person?->first_name ?? '') . ' ' . ($c->customer->person?->last_name ?? ''))
                        : null,
                    'starts_at' => $c->starts_at?->toIso8601String(),
                    'ends_at' => $c->ends_at?->toIso8601String(),
                    'is_active' => $c->is_active,
                    'lifecycle_status' => $status,
                    'created_at' => $c->created_at?->toIso8601String(),
                ];
            })->values();

        $applications = SaleDiscount::where('discount_id', $discount->id)
            ->with([
                'sale:id,sale_number,branch_id,customer_id,customer_name_snapshot,total_amount,sold_at,status',
                'sale.branch:id,code,name',
                'coupon:id,code',
                'sale_item.product_variant:id,sku,variant_label',
            ])
            ->orderByDesc('created_at')
            ->limit(50)
            ->get()
            ->map(fn (SaleDiscount $sd) => [
                'id' => $sd->id,
                'sale_id' => $sd->sale_id,
                'sale_number' => $sd->sale?->sale_number,
                'sale_status' => $sd->sale?->status,
                'branch_name' => $sd->sale?->branch?->name,
                'customer_name' => $sd->sale?->customer_name_snapshot ?? 'SIN NOMBRE',
                'coupon_code' => $sd->coupon?->code,
                'variant_sku' => $sd->sale_item?->product_variant?->sku,
                'discount_name_snapshot' => $sd->discount_name_snapshot,
                'discount_type' => $sd->discount_type,
                'discount_value' => (float) $sd->discount_value,
                'applied_amount' => (float) $sd->applied_amount,
                'created_at' => $sd->created_at?->toIso8601String(),
            ])->values();

        return $this->success([
            'discount' => $summary,
            'coupons' => $coupons,
            'applications' => $applications,
        ], 'Detalle de descuento obtenido');
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $this->validatePayload($request);

        $discount = DB::transaction(function () use ($request, $validated) {
            $code = !empty($validated['code'])
                ? strtoupper(trim((string) $validated['code']))
                : CodeGenerator::next('discounts', 'DESC-', 4, 'code');

            $discount = Discount::create([
                'code' => $code,
                'name' => trim((string) $validated['name']),
                'description' => $validated['description'] ?? null,
                'discount_type' => $validated['discount_type'],
                'discount_value' => (float) $validated['discount_value'],
                'max_discount_amount' => $validated['max_discount_amount'] ?? null,
                'buy_quantity' => $validated['discount_type'] === 'buy_x_get_y' ? (int) ($validated['buy_quantity'] ?? 2) : null,
                'get_quantity' => $validated['discount_type'] === 'buy_x_get_y' ? (int) ($validated['get_quantity'] ?? 1) : null,
                'applies_to' => $validated['applies_to'],
                'min_purchase_amount' => (float) ($validated['min_purchase_amount'] ?? 0),
                'max_purchase_amount' => $validated['max_purchase_amount'] ?? null,
                'min_items_quantity' => (int) ($validated['min_items_quantity'] ?? 0),
                'max_uses' => $validated['max_uses'] ?? null,
                'max_uses_per_customer' => $validated['max_uses_per_customer'] ?? null,
                'times_used' => 0,
                'requires_coupon' => (bool) ($validated['requires_coupon'] ?? false),
                'is_stackable' => (bool) ($validated['is_stackable'] ?? false),
                'priority' => (int) ($validated['priority'] ?? 100),
                'starts_at' => $validated['starts_at'],
                'ends_at' => $validated['ends_at'] ?? null,
                'is_active' => (bool) ($validated['is_active'] ?? true),
                'created_by_user_id' => $request->user()?->id,
            ]);

            $this->syncRelations($discount, $validated);

            // Cupón inicial opcional
            if (!empty($validated['initial_coupon_code'])) {
                $couponCode = strtoupper(trim((string) $validated['initial_coupon_code']));
                Coupon::create([
                    'discount_id' => $discount->id,
                    'code' => $couponCode,
                    'usage_limit' => $validated['max_uses'] ?? null,
                    'usage_limit_per_customer' => (int) ($validated['max_uses_per_customer'] ?? 1),
                    'times_used' => 0,
                    'starts_at' => $discount->starts_at,
                    'ends_at' => $discount->ends_at,
                    'is_active' => $discount->is_active,
                ]);
            }

            $this->logAudit($request, $discount->id, 'INSERT', null, $discount->toArray());

            return $discount;
        });

        return $this->success([
            'discount' => $this->formatDiscountSummary($discount),
            'stats' => $this->buildStats(),
        ], 'Descuento creado correctamente', 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $discount = Discount::findOrFail($id);
        $validated = $this->validatePayload($request, $discount->id);

        DB::transaction(function () use ($request, $discount, $validated) {
            $oldValues = $discount->toArray();

            $discount->update([
                'code' => !empty($validated['code']) ? strtoupper(trim((string) $validated['code'])) : $discount->code,
                'name' => trim((string) $validated['name']),
                'description' => $validated['description'] ?? null,
                'discount_type' => $validated['discount_type'],
                'discount_value' => (float) $validated['discount_value'],
                'max_discount_amount' => $validated['max_discount_amount'] ?? null,
                'buy_quantity' => $validated['discount_type'] === 'buy_x_get_y' ? (int) ($validated['buy_quantity'] ?? 2) : null,
                'get_quantity' => $validated['discount_type'] === 'buy_x_get_y' ? (int) ($validated['get_quantity'] ?? 1) : null,
                'applies_to' => $validated['applies_to'],
                'min_purchase_amount' => (float) ($validated['min_purchase_amount'] ?? 0),
                'max_purchase_amount' => $validated['max_purchase_amount'] ?? null,
                'min_items_quantity' => (int) ($validated['min_items_quantity'] ?? 0),
                'max_uses' => $validated['max_uses'] ?? null,
                'max_uses_per_customer' => $validated['max_uses_per_customer'] ?? null,
                'requires_coupon' => (bool) ($validated['requires_coupon'] ?? false),
                'is_stackable' => (bool) ($validated['is_stackable'] ?? false),
                'priority' => (int) ($validated['priority'] ?? 100),
                'starts_at' => $validated['starts_at'],
                'ends_at' => $validated['ends_at'] ?? null,
                'is_active' => (bool) ($validated['is_active'] ?? true),
            ]);

            $this->syncRelations($discount, $validated);
            $this->logAudit($request, $discount->id, 'UPDATE', $oldValues, $discount->fresh()->toArray());
        });

        return $this->success([
            'discount' => $this->formatDiscountSummary($discount->fresh()),
            'stats' => $this->buildStats(),
        ], 'Descuento actualizado correctamente');
    }

    public function toggleActive(Request $request, string $id): JsonResponse
    {
        $discount = Discount::findOrFail($id);
        $old = ['is_active' => $discount->is_active];
        $discount->is_active = !$discount->is_active;
        $discount->save();

        $this->logAudit($request, $discount->id, 'UPDATE', $old, ['is_active' => $discount->is_active]);

        return $this->success([
            'discount' => $this->formatDiscountSummary($discount),
            'stats' => $this->buildStats(),
        ], $discount->is_active ? 'Descuento activado' : 'Descuento desactivado');
    }

    public function duplicate(Request $request, string $id): JsonResponse
    {
        $original = Discount::with([
            'discount_branches',
            'discount_targets',
            'discount_customers',
            'discount_employees',
        ])->findOrFail($id);

        $copy = DB::transaction(function () use ($request, $original) {
            $newCode = CodeGenerator::next('discounts', 'DESC-', 4, 'code');

            $clone = Discount::create([
                'code' => $newCode,
                'name' => mb_substr($original->name . ' (Copia)', 0, 150),
                'description' => $original->description,
                'discount_type' => $original->discount_type,
                'discount_value' => $original->discount_value,
                'max_discount_amount' => $original->max_discount_amount,
                'buy_quantity' => $original->buy_quantity,
                'get_quantity' => $original->get_quantity,
                'applies_to' => $original->applies_to,
                'min_purchase_amount' => $original->min_purchase_amount,
                'max_purchase_amount' => $original->max_purchase_amount,
                'min_items_quantity' => $original->min_items_quantity,
                'max_uses' => $original->max_uses,
                'max_uses_per_customer' => $original->max_uses_per_customer,
                'times_used' => 0,
                'requires_coupon' => $original->requires_coupon,
                'is_stackable' => $original->is_stackable,
                'priority' => $original->priority,
                'starts_at' => now(),
                'ends_at' => $original->ends_at && $original->ends_at->isFuture() ? $original->ends_at : null,
                'is_active' => false,
                'created_by_user_id' => $request->user()?->id,
            ]);

            if ($original->discount_branches->isNotEmpty()) {
                $clone->branches()->sync($original->discount_branches->pluck('branch_id')->all());
            }

            foreach ($original->discount_targets as $t) {
                DiscountTarget::create([
                    'discount_id' => $clone->id,
                    'department_id' => $t->department_id,
                    'category_id' => $t->category_id,
                    'product_id' => $t->product_id,
                    'variant_id' => $t->variant_id,
                ]);
            }

            foreach ($original->discount_customers as $dc) {
                DiscountCustomer::create([
                    'discount_id' => $clone->id,
                    'customer_id' => $dc->customer_id,
                    'customer_tier' => $dc->customer_tier,
                ]);
            }

            if ($original->discount_employees->isNotEmpty()) {
                $clone->employees()->sync($original->discount_employees->pluck('employee_id')->all());
            }

            $this->logAudit($request, $clone->id, 'INSERT', null, ['cloned_from' => $original->id, 'code' => $clone->code]);

            return $clone;
        });

        return $this->success([
            'discount' => $this->formatDiscountSummary($copy),
            'stats' => $this->buildStats(),
        ], 'Campaña duplicada en modo borrador (inactiva)', 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $discount = Discount::findOrFail($id);
        $old = $discount->toArray();

        $discount->is_active = false;
        $discount->save();
        $discount->delete();

        $this->logAudit($request, $discount->id, 'DELETE', $old, ['soft_deleted' => true]);

        return $this->success([
            'stats' => $this->buildStats(),
        ], 'Descuento enviado a papelera (el historial financiero en ventas permanece intacto)');
    }

    public function restore(Request $request, string $id): JsonResponse
    {
        $discount = Discount::onlyTrashed()->findOrFail($id);
        $discount->restore();

        $this->logAudit($request, $discount->id, 'UPDATE', ['deleted_at' => 'trashed'], ['restored' => true]);

        return $this->success([
            'discount' => $this->formatDiscountSummary($discount->fresh()),
            'stats' => $this->buildStats(),
        ], 'Descuento restaurado correctamente');
    }

    public function forceDestroy(Request $request, string $id): JsonResponse
    {
        $discount = Discount::withTrashed()->findOrFail($id);

        $hasCouponRedemptions = CouponRedemption::whereHas('coupon', fn ($q) => $q->where('discount_id', $discount->id))->exists();
        if ($hasCouponRedemptions) {
            return $this->error(
                'No se puede eliminar definitivamente porque tiene cupones ya redimidos en ventas históricas. Mantenlo en papelera para conservar la trazabilidad.',
                422
            );
        }

        try {
            $old = $discount->toArray();
            $discount->forceDelete();
            $this->logAudit($request, (int) $id, 'DELETE', $old, ['force_deleted' => true]);
        } catch (QueryException $e) {
            return $this->error('No se pudo eliminar definitivamente porque tiene registros vinculados.', 422);
        }

        return $this->success([
            'stats' => $this->buildStats(),
        ], 'Descuento eliminado definitivamente');
    }

    public function simulate(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'coupon_code' => ['nullable', 'string', 'max:40'],
            'at' => ['nullable', 'date'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'integer', 'exists:product_variants,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
            'items.*.unit_price' => ['nullable', 'numeric', 'min:0'],
        ]);

        $result = $this->engine->evaluate($validated);

        return $this->success($result, 'Simulación de descuentos completada');
    }

    public function history(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $discountType = $request->query('discount_type');
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        $query = SaleDiscount::query()
            ->with([
                'sale:id,sale_number,branch_id,customer_id,customer_name_snapshot,subtotal,total_amount,sold_at,status',
                'sale.branch:id,code,name',
                'discount' => fn ($q) => $q->withTrashed()->select(['id', 'code', 'name', 'is_active', 'deleted_at']),
                'coupon:id,code',
                'sale_item.product_variant:id,sku,variant_label',
            ]);

        if ($discountType !== null && $discountType !== '') {
            $query->where('discount_type', $discountType);
        }

        if ($branchId !== null && $branchId !== '') {
            $bId = (int) $branchId;
            $query->whereHas('sale', fn ($sq) => $sq->where('branch_id', $bId));
        }

        if ($dateFrom) {
            $query->whereDate('created_at', '>=', $dateFrom);
        }

        if ($dateTo) {
            $query->whereDate('created_at', '<=', $dateTo);
        }

        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('discount_name_snapshot', 'ilike', $like)
                    ->orWhereHas('sale', function ($sq) use ($like) {
                        $sq->where('sale_number', 'ilike', $like)
                            ->orWhere('customer_name_snapshot', 'ilike', $like);
                    })
                    ->orWhereHas('coupon', fn ($cq) => $cq->where('code', 'ilike', $like));
            });
        }

        $rows = $query->orderByDesc('created_at')->limit(200)->get();

        $items = $rows->map(fn (SaleDiscount $sd) => [
            'id' => $sd->id,
            'sale_id' => $sd->sale_id,
            'sale_number' => $sd->sale?->sale_number,
            'sale_status' => $sd->sale?->status,
            'branch_name' => $sd->sale?->branch?->name,
            'customer_name' => $sd->sale?->customer_name_snapshot ?? 'SIN NOMBRE',
            'discount_id' => $sd->discount_id,
            'discount_code' => $sd->discount?->code,
            'discount_exists' => $sd->discount !== null && !$sd->discount->trashed(),
            'discount_name_snapshot' => $sd->discount_name_snapshot,
            'discount_type' => $sd->discount_type,
            'discount_value' => (float) $sd->discount_value,
            'applied_amount' => (float) $sd->applied_amount,
            'coupon_code' => $sd->coupon?->code,
            'variant_sku' => $sd->sale_item?->product_variant?->sku,
            'created_at' => $sd->created_at?->toIso8601String(),
        ])->values();

        $totalSaved = round((float) $rows->sum('applied_amount'), 2);
        $count = $rows->count();
        $couponUses = $rows->whereNotNull('coupon_id')->count();

        return $this->success([
            'items' => $items,
            'summary' => [
                'applications_count' => $count,
                'total_saved_amount' => $totalSaved,
                'average_saved_amount' => $count > 0 ? round($totalSaved / $count, 2) : 0.0,
                'coupon_redemptions_count' => $couponUses,
            ],
        ], 'Historial de descuentos obtenido');
    }

    private function validatePayload(Request $request, ?int $ignoreId = null): array
    {
        $validated = $request->validate([
            'code' => [
                'nullable',
                'string',
                'max:40',
                Rule::unique('discounts', 'code')->ignore($ignoreId),
            ],
            'name' => ['required', 'string', 'max:150'],
            'description' => ['nullable', 'string', 'max:1000'],
            'discount_type' => ['required', Rule::in(['percentage', 'fixed_amount', 'buy_x_get_y', 'fixed_price'])],
            'discount_value' => ['required', 'numeric', 'min:0'],
            'max_discount_amount' => ['nullable', 'numeric', 'min:0'],
            'buy_quantity' => ['nullable', 'integer', 'min:1'],
            'get_quantity' => ['nullable', 'integer', 'min:1'],
            'applies_to' => ['required', Rule::in(['entire_order', 'departments', 'categories', 'products', 'variants'])],
            'min_purchase_amount' => ['nullable', 'numeric', 'min:0'],
            'max_purchase_amount' => ['nullable', 'numeric', 'min:0'],
            'min_items_quantity' => ['nullable', 'integer', 'min:0'],
            'max_uses' => ['nullable', 'integer', 'min:1'],
            'max_uses_per_customer' => ['nullable', 'integer', 'min:1'],
            'requires_coupon' => ['nullable', 'boolean'],
            'is_stackable' => ['nullable', 'boolean'],
            'priority' => ['nullable', 'integer', 'min:1', 'max:9999'],
            'starts_at' => ['required', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
            'is_active' => ['nullable', 'boolean'],
            'branch_ids' => ['nullable', 'array'],
            'branch_ids.*' => ['integer', 'exists:branches,id'],
            'target_ids' => ['nullable', 'array'],
            'target_ids.*' => ['integer'],
            'customer_tiers' => ['nullable', 'array'],
            'customer_tiers.*' => ['string', Rule::in(self::CUSTOMER_TIERS)],
            'customer_ids' => ['nullable', 'array'],
            'customer_ids.*' => ['integer', 'exists:customers,id'],
            'employee_ids' => ['nullable', 'array'],
            'employee_ids.*' => ['integer', 'exists:employees,id'],
            'initial_coupon_code' => [
                'nullable',
                'string',
                'max:40',
                Rule::unique('coupons', 'code'),
            ],
        ]);

        // Validaciones de negocio adicionales que coinciden con constraints de PostgreSQL
        $type = $validated['discount_type'];
        $value = (float) $validated['discount_value'];

        if ($type === 'percentage' && ($value <= 0 || $value > 100)) {
            throw ValidationException::withMessages([
                'discount_value' => ['Para un descuento porcentual el valor debe estar entre 0.01% y 100%.'],
            ]);
        }

        if ($type === 'buy_x_get_y') {
            if (empty($validated['buy_quantity']) || empty($validated['get_quantity'])) {
                throw ValidationException::withMessages([
                    'buy_quantity' => ['Indica la cantidad a comprar (X) y la cantidad de regalo/beneficio (Y).'],
                ]);
            }
            if ($value > 100) {
                throw ValidationException::withMessages([
                    'discount_value' => ['El porcentaje de descuento en las unidades de regalo (Y) debe estar entre 0 (100% gratis) y 100%.'],
                ]);
            }
        }

        $minPurchase = (float) ($validated['min_purchase_amount'] ?? 0);
        if (isset($validated['max_purchase_amount']) && $validated['max_purchase_amount'] !== null && (float) $validated['max_purchase_amount'] < $minPurchase) {
            throw ValidationException::withMessages([
                'max_purchase_amount' => ['La compra máxima no puede ser menor a la compra mínima.'],
            ]);
        }

        if ($validated['applies_to'] !== 'entire_order' && empty($validated['target_ids'])) {
            throw ValidationException::withMessages([
                'target_ids' => ['Selecciona al menos un objetivo para el alcance elegido.'],
            ]);
        }

        return $validated;
    }

    private function syncRelations(Discount $discount, array $validated): void
    {
        // 1. Sucursales (vacío = todas)
        $branchIds = collect($validated['branch_ids'] ?? [])->map(fn ($v) => (int) $v)->unique()->values()->all();
        $discount->branches()->sync($branchIds);

        // 2. Objetivos según applies_to
        $discount->discount_targets()->delete();
        $targetIds = collect($validated['target_ids'] ?? [])->map(fn ($v) => (int) $v)->unique()->values()->all();
        if ($validated['applies_to'] !== 'entire_order' && !empty($targetIds)) {
            $column = match ($validated['applies_to']) {
                'departments' => 'department_id',
                'categories' => 'category_id',
                'products' => 'product_id',
                'variants' => 'variant_id',
                default => null,
            };

            if ($column) {
                foreach ($targetIds as $targetId) {
                    DiscountTarget::create([
                        'discount_id' => $discount->id,
                        $column => $targetId,
                    ]);
                }
            }
        }

        // 3. Clientes específicos y niveles (customer_tier)
        $discount->discount_customers()->delete();
        $tiers = collect($validated['customer_tiers'] ?? [])->unique()->values()->all();
        foreach ($tiers as $tier) {
            DiscountCustomer::create([
                'discount_id' => $discount->id,
                'customer_id' => null,
                'customer_tier' => $tier,
            ]);
        }
        $customerIds = collect($validated['customer_ids'] ?? [])->map(fn ($v) => (int) $v)->unique()->values()->all();
        foreach ($customerIds as $cId) {
            DiscountCustomer::create([
                'discount_id' => $discount->id,
                'customer_id' => $cId,
                'customer_tier' => null,
            ]);
        }

        // 4. Empleados
        $employeeIds = collect($validated['employee_ids'] ?? [])->map(fn ($v) => (int) $v)->unique()->values()->all();
        $discount->employees()->sync($employeeIds);
    }

    private function formatDiscountSummary(Discount $discount): array
    {
        $discount->load([
            'branches:id,code,name',
            'discount_targets.department:id,code,name',
            'discount_targets.category:id,code,name',
            'discount_targets.product:id,sku_prefix,name,product_type',
            'discount_targets.product_variant:id,product_id,sku,variant_label,base_price',
            'discount_targets.product_variant.product:id,name',
            'discount_customers.customer.person:id,first_name,last_name',
            'employees.person:id,first_name,last_name',
            'employees.job_position:id,name',
        ]);

        $now = now();
        $lifecycle = 'live';
        if ($discount->trashed()) {
            $lifecycle = 'trashed';
        } elseif (!$discount->is_active) {
            $lifecycle = 'inactive';
        } elseif ($discount->max_uses !== null && $discount->times_used >= $discount->max_uses) {
            $lifecycle = 'exhausted';
        } elseif ($discount->ends_at && $now->gt($discount->ends_at)) {
            $lifecycle = 'expired';
        } elseif ($discount->starts_at && $now->lt($discount->starts_at)) {
            $lifecycle = 'scheduled';
        }

        $targetItems = $discount->discount_targets->map(function (DiscountTarget $t) {
            if ($t->department) {
                return ['id' => $t->department->id, 'type' => 'department', 'label' => $t->department->name, 'code' => $t->department->code];
            }
            if ($t->category) {
                return ['id' => $t->category->id, 'type' => 'category', 'label' => $t->category->name, 'code' => $t->category->code];
            }
            if ($t->product) {
                return ['id' => $t->product->id, 'type' => 'product', 'label' => $t->product->name, 'code' => $t->product->sku_prefix];
            }
            if ($t->product_variant) {
                $pName = $t->product_variant->product?->name;
                $vLabel = $t->product_variant->variant_label ?: 'Estándar';
                return [
                    'id' => $t->product_variant->id,
                    'type' => 'variant',
                    'label' => $pName ? "{$pName} · {$vLabel}" : $vLabel,
                    'code' => $t->product_variant->sku,
                ];
            }
            return null;
        })->filter()->values()->all();

        $customerTiers = $discount->discount_customers
            ->pluck('customer_tier')
            ->filter()
            ->values()
            ->all();

        $customers = $discount->discount_customers
            ->filter(fn (DiscountCustomer $dc) => $dc->customer !== null)
            ->map(fn (DiscountCustomer $dc) => [
                'id' => $dc->customer->id,
                'customer_code' => $dc->customer->customer_code,
                'customer_tier' => $dc->customer->customer_tier,
                'full_name' => trim(($dc->customer->person?->first_name ?? '') . ' ' . ($dc->customer->person?->last_name ?? '')) ?: $dc->customer->customer_code,
            ])
            ->values()
            ->all();

        $employees = $discount->employees->map(fn (Employee $e) => [
            'id' => $e->id,
            'employee_code' => $e->employee_code,
            'full_name' => trim(($e->person?->first_name ?? '') . ' ' . ($e->person?->last_name ?? '')) ?: $e->employee_code,
            'position_name' => $e->job_position?->name,
        ])->values()->all();

        $couponsCount = Coupon::where('discount_id', $discount->id)->count();
        $activeCouponsCount = Coupon::where('discount_id', $discount->id)->where('is_active', true)->count();
        $savedTotal = round((float) SaleDiscount::where('discount_id', $discount->id)->sum('applied_amount'), 2);
        $applicationsCount = SaleDiscount::where('discount_id', $discount->id)->count();

        return [
            'id' => $discount->id,
            'code' => $discount->code,
            'name' => $discount->name,
            'description' => $discount->description,
            'discount_type' => $discount->discount_type,
            'discount_value' => (float) $discount->discount_value,
            'max_discount_amount' => $discount->max_discount_amount !== null ? (float) $discount->max_discount_amount : null,
            'buy_quantity' => $discount->buy_quantity,
            'get_quantity' => $discount->get_quantity,
            'applies_to' => $discount->applies_to,
            'min_purchase_amount' => (float) $discount->min_purchase_amount,
            'max_purchase_amount' => $discount->max_purchase_amount !== null ? (float) $discount->max_purchase_amount : null,
            'min_items_quantity' => (int) $discount->min_items_quantity,
            'max_uses' => $discount->max_uses,
            'max_uses_per_customer' => $discount->max_uses_per_customer,
            'times_used' => (int) $discount->times_used,
            'requires_coupon' => (bool) $discount->requires_coupon,
            'is_stackable' => (bool) $discount->is_stackable,
            'priority' => (int) $discount->priority,
            'starts_at' => $discount->starts_at?->toIso8601String(),
            'ends_at' => $discount->ends_at?->toIso8601String(),
            'is_active' => (bool) $discount->is_active,
            'is_deleted' => $discount->trashed(),
            'lifecycle_status' => $lifecycle,
            'branches' => $discount->branches->map(fn ($b) => ['id' => $b->id, 'code' => $b->code, 'name' => $b->name])->values()->all(),
            'branch_ids' => $discount->branches->pluck('id')->all(),
            'targets' => $targetItems,
            'target_ids' => collect($targetItems)->pluck('id')->all(),
            'customer_tiers' => $customerTiers,
            'customers' => $customers,
            'customer_ids' => collect($customers)->pluck('id')->all(),
            'employees' => $employees,
            'employee_ids' => collect($employees)->pluck('id')->all(),
            'coupons_count' => $couponsCount,
            'active_coupons_count' => $activeCouponsCount,
            'applications_count' => $applicationsCount,
            'total_saved_amount' => $savedTotal,
            'created_at' => $discount->created_at?->toIso8601String(),
            'updated_at' => $discount->updated_at?->toIso8601String(),
            'deleted_at' => $discount->deleted_at?->toIso8601String(),
        ];
    }

    private function buildStats(): array
    {
        $now = now();

        $totalCampaigns = Discount::count();
        $liveNow = Discount::where('is_active', true)
            ->where('starts_at', '<=', $now)
            ->where(fn ($q) => $q->whereNull('ends_at')->orWhere('ends_at', '>=', $now))
            ->where(fn ($q) => $q->whereNull('max_uses')->orWhereColumn('times_used', '<', 'max_uses'))
            ->count();

        $scheduledCount = Discount::where('is_active', true)
            ->where('starts_at', '>', $now)
            ->count();

        $activeCoupons = Coupon::where('is_active', true)
            ->where(fn ($q) => $q->whereNull('ends_at')->orWhere('ends_at', '>=', $now))
            ->where(fn ($q) => $q->whereNull('usage_limit')->orWhereColumn('times_used', '<', 'usage_limit'))
            ->count();

        $totalSavings = round((float) SaleDiscount::sum('applied_amount'), 2);
        $totalApplications = SaleDiscount::count();
        $trashedCount = Discount::onlyTrashed()->count();

        return [
            'total_campaigns' => $totalCampaigns,
            'live_now' => $liveNow,
            'scheduled_count' => $scheduledCount,
            'active_coupons' => $activeCoupons,
            'total_applications' => $totalApplications,
            'total_savings_amount' => $totalSavings,
            'trashed_count' => $trashedCount,
        ];
    }

    private function logAudit(Request $request, int $entityId, string $action, ?array $old, ?array $new): void
    {
        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => null,
            'entity_table' => 'discounts',
            'entity_id' => $entityId,
            'action' => $action,
            'old_values' => $old,
            'new_values' => $new,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
        ]);
    }
}
