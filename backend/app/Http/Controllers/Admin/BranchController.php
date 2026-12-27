<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\CashRegister;
use App\Models\CashRegisterSession;
use App\Models\Employee;
use App\Models\Inventory;
use App\Models\ProductVariant;
use App\Models\Sale;
use App\Models\SystemSetting;
use App\Models\Warehouse;
use App\Services\Admin\SystemSettingsService;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class BranchController extends Controller
{
    use ApiResponse;

    private const BRANCH_TYPE_LABELS = [
        'retail' => 'Tienda / Retail',
        'warehouse' => 'Almacén Central',
        'hybrid' => 'Híbrida (Tienda + Almacén)',
        'online_hub' => 'Centro Online',
    ];

    public function meta(): JsonResponse
    {
        $branchTypes = collect(self::BRANCH_TYPE_LABELS)->map(fn (string $label, string $value) => [
            'value' => $value,
            'label' => $label,
        ])->values();

        $cities = Branch::query()
            ->select('city')
            ->whereNotNull('city')
            ->where('city', '!=', '')
            ->distinct()
            ->orderBy('city')
            ->pluck('city')
            ->values();

        $variants = ProductVariant::query()
            ->join('products', 'products.id', '=', 'product_variants.product_id')
            ->where('product_variants.is_active', true)
            ->whereNull('product_variants.deleted_at')
            ->where('products.is_active', true)
            ->whereNull('products.deleted_at')
            ->orderBy('products.name')
            ->orderBy('product_variants.sku')
            ->limit(250)
            ->get([
                'product_variants.id',
                'product_variants.sku',
                'product_variants.variant_label',
                'product_variants.base_price',
                'products.name as product_name',
            ])
            ->map(fn ($v) => [
                'id' => (int) $v->id,
                'sku' => $v->sku,
                'variant_label' => $v->variant_label,
                'product_name' => $v->product_name,
                'sale_price' => (float) $v->base_price,
                'label' => trim($v->product_name . ($v->variant_label ? ' — ' . $v->variant_label : '') . ' (' . $v->sku . ')'),
            ])
            ->values();

        $currencySymbol = 'Bs.';
        try {
            $settings = app(SystemSettingsService::class)->getEffective(null);
            if (!empty($settings['currency_symbol'])) {
                $currencySymbol = (string) $settings['currency_symbol'];
            }
        } catch (\Throwable) {
            $currencySymbol = 'Bs.';
        }

        return $this->success([
            'branch_types' => $branchTypes,
            'cities' => $cities,
            'variants' => $variants,
            'currency_symbol' => $currencySymbol,
        ], 'Metadatos de sucursales cargados');
    }

    public function index(Request $request): JsonResponse
    {
        $scope = $request->input('scope', 'active');
        $query = $scope === 'trashed' ? Branch::onlyTrashed() : Branch::query();

        if ($search = trim((string) $request->input('search', ''))) {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('code', 'ilike', $like)
                    ->orWhere('name', 'ilike', $like)
                    ->orWhere('city', 'ilike', $like)
                    ->orWhere('state_province', 'ilike', $like)
                    ->orWhere('address_line', 'ilike', $like)
                    ->orWhere('phone', 'ilike', $like)
                    ->orWhere('email', 'ilike', $like);
            });
        }

        if ($branchType = $request->input('branch_type')) {
            $query->where('branch_type', $branchType);
        }

        if ($city = $request->input('city')) {
            $query->where('city', $city);
        }

        if ($request->filled('is_active')) {
            $raw = strtolower((string) $request->input('is_active'));
            if (in_array($raw, ['1', 'true'], true)) {
                $query->where('is_active', true);
            } elseif (in_array($raw, ['0', 'false'], true)) {
                $query->where('is_active', false);
            }
        }

        $branches = $query
            ->orderByDesc('is_main')
            ->orderByDesc('is_active')
            ->orderBy('name')
            ->get();

        $branchIds = $branches->pluck('id')->all();

        $warehousesByBranch = collect();
        $registersByBranch = collect();
        $openSessionsByBranch = collect();
        $employeesByBranch = collect();
        $stockByBranch = collect();
        $monthSalesByBranch = collect();
        $customPricesByBranch = collect();

        if (!empty($branchIds)) {
            $warehousesByBranch = Warehouse::whereIn('branch_id', $branchIds)
                ->where('is_active', true)
                ->selectRaw('branch_id, COUNT(*) as cnt')
                ->groupBy('branch_id')
                ->pluck('cnt', 'branch_id');

            $registersByBranch = CashRegister::whereIn('branch_id', $branchIds)
                ->where('is_active', true)
                ->selectRaw('branch_id, COUNT(*) as cnt')
                ->groupBy('branch_id')
                ->pluck('cnt', 'branch_id');

            $openSessionsByBranch = CashRegisterSession::query()
                ->join('cash_registers', 'cash_registers.id', '=', 'cash_register_sessions.cash_register_id')
                ->whereIn('cash_registers.branch_id', $branchIds)
                ->where('cash_register_sessions.status', 'open')
                ->selectRaw('cash_registers.branch_id, COUNT(*) as cnt')
                ->groupBy('cash_registers.branch_id')
                ->pluck('cnt', 'cash_registers.branch_id');

            // Unique active employees per branch (primary_branch_id OR employee_branches)
            $primaryPairs = DB::table('employees')
                ->whereNull('deleted_at')
                ->where('employment_status', 'active')
                ->whereIn('primary_branch_id', $branchIds)
                ->select('primary_branch_id as branch_id', 'id as employee_id');

            $pivotPairs = DB::table('employee_branches')
                ->join('employees', 'employees.id', '=', 'employee_branches.employee_id')
                ->whereNull('employees.deleted_at')
                ->where('employees.employment_status', 'active')
                ->whereIn('employee_branches.branch_id', $branchIds)
                ->select('employee_branches.branch_id', 'employee_branches.employee_id');

            $employeesByBranch = DB::query()
                ->fromSub($primaryPairs->union($pivotPairs), 'emp_map')
                ->selectRaw('branch_id, COUNT(DISTINCT employee_id) as cnt')
                ->groupBy('branch_id')
                ->pluck('cnt', 'branch_id');

            $stockByBranch = Inventory::query()
                ->join('warehouses', 'warehouses.id', '=', 'inventories.warehouse_id')
                ->whereIn('warehouses.branch_id', $branchIds)
                ->selectRaw('warehouses.branch_id, COALESCE(SUM(inventories.quantity_on_hand), 0) as total_units')
                ->groupBy('warehouses.branch_id')
                ->pluck('total_units', 'warehouses.branch_id');

            $startOfMonth = Carbon::now()->startOfMonth();
            $monthSalesByBranch = Sale::query()
                ->whereIn('branch_id', $branchIds)
                ->where('status', 'completed')
                ->where('sold_at', '>=', $startOfMonth)
                ->selectRaw('branch_id, COALESCE(SUM(total_amount), 0) as total_amount')
                ->groupBy('branch_id')
                ->pluck('total_amount', 'branch_id');

            $customPricesByBranch = DB::table('branch_variant_prices')
                ->whereIn('branch_id', $branchIds)
                ->where('is_active', true)
                ->selectRaw('branch_id, COUNT(*) as cnt')
                ->groupBy('branch_id')
                ->pluck('cnt', 'branch_id');
        }

        $items = $branches->map(function (Branch $branch) use (
            $warehousesByBranch,
            $registersByBranch,
            $openSessionsByBranch,
            $employeesByBranch,
            $stockByBranch,
            $monthSalesByBranch,
            $customPricesByBranch
        ) {
            return [
                'id' => $branch->id,
                'code' => $branch->code,
                'name' => $branch->name,
                'branch_type' => $branch->branch_type,
                'branch_type_label' => self::BRANCH_TYPE_LABELS[$branch->branch_type] ?? $branch->branch_type,
                'country' => $branch->country,
                'state_province' => $branch->state_province,
                'city' => $branch->city,
                'address_line' => $branch->address_line,
                'phone' => $branch->phone,
                'email' => $branch->email,
                'is_main' => (bool) $branch->is_main,
                'is_active' => (bool) $branch->is_active,
                'opened_at' => $branch->opened_at?->toDateString(),
                'deleted_at' => $branch->deleted_at?->toIso8601String(),
                'created_at' => $branch->created_at?->toIso8601String(),
                'updated_at' => $branch->updated_at?->toIso8601String(),
                'warehouses_count' => (int) ($warehousesByBranch->get($branch->id) ?? 0),
                'cash_registers_count' => (int) ($registersByBranch->get($branch->id) ?? 0),
                'open_sessions_count' => (int) ($openSessionsByBranch->get($branch->id) ?? 0),
                'employees_count' => (int) ($employeesByBranch->get($branch->id) ?? 0),
                'stock_units_total' => (int) ($stockByBranch->get($branch->id) ?? 0),
                'month_sales_total' => round((float) ($monthSalesByBranch->get($branch->id) ?? 0), 2),
                'custom_prices_count' => (int) ($customPricesByBranch->get($branch->id) ?? 0),
            ];
        })->values();

        $activeBranchIds = Branch::query()->pluck('id')->all();
        $stats = [
            'total_branches' => count($activeBranchIds),
            'total_active' => Branch::where('is_active', true)->count(),
            'retail_count' => Branch::whereIn('branch_type', ['retail', 'hybrid'])->count(),
            'warehouse_count' => Branch::where('branch_type', 'warehouse')->count(),
            'total_warehouses' => empty($activeBranchIds) ? 0 : Warehouse::whereIn('branch_id', $activeBranchIds)->where('is_active', true)->count(),
            'total_registers' => empty($activeBranchIds) ? 0 : CashRegister::whereIn('branch_id', $activeBranchIds)->where('is_active', true)->count(),
            'open_sessions' => empty($activeBranchIds) ? 0 : CashRegisterSession::query()
                ->join('cash_registers', 'cash_registers.id', '=', 'cash_register_sessions.cash_register_id')
                ->whereIn('cash_registers.branch_id', $activeBranchIds)
                ->where('cash_register_sessions.status', 'open')
                ->count(),
            'trashed_count' => Branch::onlyTrashed()->count(),
        ];

        return $this->success([
            'items' => $items,
            'stats' => $stats,
        ], 'Sucursales cargadas correctamente');
    }

    public function show(int $id): JsonResponse
    {
        $branch = Branch::withTrashed()->findOrFail($id);

        $warehouses = Warehouse::where('branch_id', $branch->id)
            ->orderByDesc('is_default')
            ->orderBy('code')
            ->get();

        $warehouseIds = $warehouses->pluck('id')->all();
        $whStats = collect();
        if (!empty($warehouseIds)) {
            $whStats = Inventory::whereIn('warehouse_id', $warehouseIds)
                ->selectRaw('warehouse_id, COUNT(*) as sku_count, COALESCE(SUM(quantity_on_hand), 0) as stock_units, COALESCE(SUM(quantity_reserved), 0) as reserved_units')
                ->groupBy('warehouse_id')
                ->get()
                ->keyBy('warehouse_id');
        }

        $warehousesData = $warehouses->map(function (Warehouse $w) use ($whStats) {
            $stat = $whStats->get($w->id);
            return [
                'id' => $w->id,
                'code' => $w->code,
                'name' => $w->name,
                'warehouse_type' => $w->warehouse_type,
                'is_default' => (bool) $w->is_default,
                'is_active' => (bool) $w->is_active,
                'sku_count' => (int) ($stat->sku_count ?? 0),
                'stock_units' => (int) ($stat->stock_units ?? 0),
                'reserved_units' => (int) ($stat->reserved_units ?? 0),
            ];
        })->values();

        $cashRegisters = CashRegister::where('branch_id', $branch->id)
            ->with([
                'cash_register_sessions' => fn ($q) => $q
                    ->where('status', 'open')
                    ->with('employee.person:id,first_name,last_name')
                    ->orderByDesc('opened_at'),
            ])
            ->orderBy('code')
            ->get()
            ->map(function (CashRegister $r) {
                $session = $r->cash_register_sessions->first();
                return [
                    'id' => $r->id,
                    'code' => $r->code,
                    'name' => $r->name,
                    'is_active' => (bool) $r->is_active,
                    'open_session' => $session ? [
                        'id' => $session->id,
                        'opened_at' => $session->opened_at?->toIso8601String(),
                        'opening_amount' => (float) $session->opening_amount,
                        'opened_by' => $session->employee
                            ? trim(($session->employee->person?->first_name ?? '') . ' ' . ($session->employee->person?->last_name ?? '')) ?: $session->employee->employee_code
                            : null,
                    ] : null,
                ];
            })->values();

        $pivotEmpIds = DB::table('employee_branches')
            ->where('branch_id', $branch->id)
            ->pluck('employee_id')
            ->all();

        $employees = Employee::query()
            ->where(function ($q) use ($branch, $pivotEmpIds) {
                $q->where('primary_branch_id', $branch->id);
                if (!empty($pivotEmpIds)) {
                    $q->orWhereIn('id', $pivotEmpIds);
                }
            })
            ->with(['person:id,first_name,last_name', 'job_position:id,name'])
            ->orderByDesc('employment_status')
            ->orderBy('employee_code')
            ->get()
            ->map(function (Employee $e) use ($branch) {
                return [
                    'id' => $e->id,
                    'employee_code' => $e->employee_code,
                    'full_name' => trim(($e->person?->first_name ?? '') . ' ' . ($e->person?->last_name ?? '')) ?: $e->employee_code,
                    'job_position' => $e->job_position?->name ?? '—',
                    'employment_status' => $e->employment_status,
                    'is_primary' => (int) $e->primary_branch_id === (int) $branch->id,
                ];
            })->values();

        $variantPrices = DB::table('branch_variant_prices')
            ->join('product_variants', 'product_variants.id', '=', 'branch_variant_prices.variant_id')
            ->join('products', 'products.id', '=', 'product_variants.product_id')
            ->where('branch_variant_prices.branch_id', $branch->id)
            ->orderByDesc('branch_variant_prices.updated_at')
            ->get([
                'branch_variant_prices.branch_id',
                'branch_variant_prices.variant_id',
                'branch_variant_prices.sale_price',
                'branch_variant_prices.starts_at',
                'branch_variant_prices.ends_at',
                'branch_variant_prices.is_active',
                'branch_variant_prices.updated_at',
                'product_variants.sku',
                'product_variants.variant_label',
                'product_variants.base_price as base_sale_price',
                'products.name as product_name',
            ])
            ->map(fn ($row) => [
                'branch_id' => (int) $row->branch_id,
                'variant_id' => (int) $row->variant_id,
                'sku' => $row->sku,
                'variant_label' => $row->variant_label,
                'product_name' => $row->product_name,
                'base_sale_price' => (float) $row->base_sale_price,
                'sale_price' => (float) $row->sale_price,
                'starts_at' => $row->starts_at ? Carbon::parse($row->starts_at)->toDateString() : null,
                'ends_at' => $row->ends_at ? Carbon::parse($row->ends_at)->toDateString() : null,
                'is_active' => (bool) $row->is_active,
                'updated_at' => $row->updated_at ? Carbon::parse($row->updated_at)->toIso8601String() : null,
            ])->values();

        $startOfMonth = Carbon::now()->startOfMonth();
        $monthSales = Sale::where('branch_id', $branch->id)
            ->where('status', 'completed')
            ->where('sold_at', '>=', $startOfMonth)
            ->selectRaw('COUNT(*) as cnt, COALESCE(SUM(total_amount), 0) as total')
            ->first();

        $settingsOverridesCount = SystemSetting::where('branch_id', $branch->id)->count();
        $stockUnitsTotal = $warehousesData->sum('stock_units');

        return $this->success([
            'branch' => [
                'id' => $branch->id,
                'code' => $branch->code,
                'name' => $branch->name,
                'branch_type' => $branch->branch_type,
                'branch_type_label' => self::BRANCH_TYPE_LABELS[$branch->branch_type] ?? $branch->branch_type,
                'country' => $branch->country,
                'state_province' => $branch->state_province,
                'city' => $branch->city,
                'address_line' => $branch->address_line,
                'phone' => $branch->phone,
                'email' => $branch->email,
                'is_main' => (bool) $branch->is_main,
                'is_active' => (bool) $branch->is_active,
                'opened_at' => $branch->opened_at?->toDateString(),
                'deleted_at' => $branch->deleted_at?->toIso8601String(),
                'created_at' => $branch->created_at?->toIso8601String(),
                'updated_at' => $branch->updated_at?->toIso8601String(),
            ],
            'warehouses' => $warehousesData,
            'cash_registers' => $cashRegisters,
            'employees' => $employees,
            'variant_prices' => $variantPrices,
            'summary' => [
                'month_sales_total' => round((float) ($monthSales->total ?? 0), 2),
                'month_sales_count' => (int) ($monthSales->cnt ?? 0),
                'settings_overrides_count' => $settingsOverridesCount,
                'stock_units_total' => (int) $stockUnitsTotal,
            ],
        ], 'Detalle de sucursal cargado');
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:30', 'unique:branches,code'],
            'name' => ['required', 'string', 'max:150'],
            'branch_type' => ['nullable', Rule::in(array_keys(self::BRANCH_TYPE_LABELS))],
            'country' => ['nullable', 'string', 'max:100'],
            'state_province' => ['nullable', 'string', 'max:100'],
            'city' => ['required', 'string', 'max:100'],
            'address_line' => ['required', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:30'],
            'email' => ['nullable', 'email', 'max:150'],
            'opened_at' => ['nullable', 'date'],
            'is_main' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
            'create_default_warehouse' => ['nullable', 'boolean'],
            'create_default_register' => ['nullable', 'boolean'],
        ]);

        $code = !empty($validated['code'])
            ? strtoupper(trim($validated['code']))
            : CodeGenerator::next('branches', 'SUC-', 2, 'code');

        $branchType = $validated['branch_type'] ?? 'retail';
        $isMain = !empty($validated['is_main']);
        $isActive = array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : true;
        $createWh = array_key_exists('create_default_warehouse', $validated) ? (bool) $validated['create_default_warehouse'] : true;
        $createReg = !empty($validated['create_default_register']);

        $branch = DB::transaction(function () use ($validated, $code, $branchType, $isMain, $isActive, $createWh, $createReg, $request) {
            if ($isMain) {
                Branch::query()->update(['is_main' => false]);
            }

            $branch = Branch::create([
                'code' => $code,
                'name' => trim($validated['name']),
                'branch_type' => $branchType,
                'country' => !empty($validated['country']) ? trim($validated['country']) : 'Bolivia',
                'state_province' => !empty($validated['state_province']) ? trim($validated['state_province']) : null,
                'city' => trim($validated['city']),
                'address_line' => trim($validated['address_line']),
                'phone' => !empty($validated['phone']) ? trim($validated['phone']) : null,
                'email' => !empty($validated['email']) ? strtolower(trim($validated['email'])) : null,
                'opened_at' => $validated['opened_at'] ?? null,
                'is_main' => $isMain,
                'is_active' => $isActive,
            ]);

            if ($createWh) {
                Warehouse::create([
                    'branch_id' => $branch->id,
                    'code' => 'ALM-01',
                    'name' => ($branchType === 'warehouse' ? 'Almacén Central ' : 'Piso de Venta ') . trim($validated['name']),
                    'warehouse_type' => $branchType === 'warehouse' ? 'central_storage' : 'sales_floor',
                    'is_default' => true,
                    'is_active' => true,
                ]);
            }

            if ($createReg) {
                $regCode = 'CAJA-' . $code . '-01';
                if (CashRegister::where('code', $regCode)->exists()) {
                    $regCode = CodeGenerator::next('cash_registers', 'CAJA-', 2, 'code');
                }
                CashRegister::create([
                    'branch_id' => $branch->id,
                    'code' => $regCode,
                    'name' => 'Caja Principal — ' . trim($validated['name']),
                    'is_active' => true,
                ]);
            }

            $this->logAudit($request, $branch->id, $branch->id, 'INSERT', null, $branch->toArray());

            return $branch;
        });

        return $this->success($branch->load(['warehouses', 'cash_registers']), 'Sucursal creada correctamente', 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $branch = Branch::findOrFail($id);

        $validated = $request->validate([
            'code' => ['sometimes', 'required', 'string', 'max:30', Rule::unique('branches', 'code')->ignore($branch->id)],
            'name' => ['sometimes', 'required', 'string', 'max:150'],
            'branch_type' => ['sometimes', 'required', Rule::in(array_keys(self::BRANCH_TYPE_LABELS))],
            'country' => ['nullable', 'string', 'max:100'],
            'state_province' => ['nullable', 'string', 'max:100'],
            'city' => ['sometimes', 'required', 'string', 'max:100'],
            'address_line' => ['sometimes', 'required', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:30'],
            'email' => ['nullable', 'email', 'max:150'],
            'opened_at' => ['nullable', 'date'],
            'is_main' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $targetIsMain = array_key_exists('is_main', $validated) ? (bool) $validated['is_main'] : (bool) $branch->is_main;
        $targetIsActive = array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : (bool) $branch->is_active;

        if ($branch->is_main && !$targetIsMain) {
            $hasOtherMain = Branch::where('id', '!=', $branch->id)->where('is_main', true)->exists();
            if (!$hasOtherMain) {
                return $this->error('Debes marcar otra sucursal como principal antes de quitar esta condición.', 422);
            }
        }

        if ($targetIsMain && !$targetIsActive) {
            return $this->error('No se puede desactivar la sucursal principal.', 422);
        }

        if ($branch->is_active && !$targetIsActive && $this->hasOpenCashSessions($branch->id)) {
            return $this->error('Cierra las sesiones de caja abiertas antes de desactivar esta sucursal.', 422);
        }

        $updated = DB::transaction(function () use ($branch, $validated, $targetIsMain, $targetIsActive, $request) {
            $old = $branch->toArray();

            if ($targetIsMain) {
                Branch::where('id', '!=', $branch->id)->update(['is_main' => false]);
            }

            $branch->fill([
                'code' => isset($validated['code']) ? strtoupper(trim($validated['code'])) : $branch->code,
                'name' => isset($validated['name']) ? trim($validated['name']) : $branch->name,
                'branch_type' => $validated['branch_type'] ?? $branch->branch_type,
                'country' => array_key_exists('country', $validated)
                    ? (!empty($validated['country']) ? trim($validated['country']) : 'Bolivia')
                    : $branch->country,
                'state_province' => array_key_exists('state_province', $validated)
                    ? (!empty($validated['state_province']) ? trim($validated['state_province']) : null)
                    : $branch->state_province,
                'city' => isset($validated['city']) ? trim($validated['city']) : $branch->city,
                'address_line' => isset($validated['address_line']) ? trim($validated['address_line']) : $branch->address_line,
                'phone' => array_key_exists('phone', $validated)
                    ? (!empty($validated['phone']) ? trim($validated['phone']) : null)
                    : $branch->phone,
                'email' => array_key_exists('email', $validated)
                    ? (!empty($validated['email']) ? strtolower(trim($validated['email'])) : null)
                    : $branch->email,
                'opened_at' => array_key_exists('opened_at', $validated) ? $validated['opened_at'] : $branch->opened_at,
                'is_main' => $targetIsMain,
                'is_active' => $targetIsActive,
            ]);
            $branch->save();

            $this->logAudit($request, $branch->id, $branch->id, 'UPDATE', $old, $branch->toArray());

            return $branch;
        });

        return $this->success($updated, 'Sucursal actualizada correctamente');
    }

    public function toggleActive(Request $request, int $id): JsonResponse
    {
        $branch = Branch::findOrFail($id);

        if ($branch->is_active) {
            if ($branch->is_main) {
                return $this->error('No se puede desactivar la sucursal principal.', 422);
            }
            if ($this->hasOpenCashSessions($branch->id)) {
                return $this->error('Cierra las sesiones de caja abiertas antes de desactivar esta sucursal.', 422);
            }
        }

        $old = $branch->toArray();
        $branch->is_active = !$branch->is_active;
        $branch->save();

        $this->logAudit($request, $branch->id, $branch->id, 'UPDATE', $old, $branch->toArray());

        return $this->success(
            $branch,
            $branch->is_active ? 'Sucursal activada correctamente' : 'Sucursal desactivada correctamente'
        );
    }

    public function setMain(Request $request, int $id): JsonResponse
    {
        $branch = Branch::findOrFail($id);

        if (!$branch->is_active) {
            return $this->error('Activa la sucursal antes de marcarla como principal.', 422);
        }

        DB::transaction(function () use ($branch, $request) {
            $old = $branch->toArray();
            Branch::where('is_main', true)->update(['is_main' => false]);
            $branch->is_main = true;
            $branch->save();

            $this->logAudit($request, $branch->id, $branch->id, 'UPDATE', $old, $branch->toArray());
        });

        return $this->success($branch->fresh(), 'Sucursal marcada como principal');
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $branch = Branch::findOrFail($id);

        if ($branch->is_main) {
            return $this->error('No se puede enviar a papelera la sucursal principal.', 422);
        }

        if ($this->hasOpenCashSessions($branch->id)) {
            return $this->error('Cierra las sesiones de caja abiertas antes de eliminar esta sucursal.', 422);
        }

        $reservedUnits = (int) Inventory::query()
            ->join('warehouses', 'warehouses.id', '=', 'inventories.warehouse_id')
            ->where('warehouses.branch_id', $branch->id)
            ->sum('inventories.quantity_reserved');

        if ($reservedUnits > 0) {
            return $this->error('Esta sucursal tiene stock reservado en apartados o traslados. Libera las reservas antes de eliminarla.', 422);
        }

        DB::transaction(function () use ($branch, $request) {
            $old = $branch->toArray();
            $branch->is_active = false;
            $branch->save();
            $branch->delete();

            $this->logAudit($request, $branch->id, $branch->id, 'DELETE', $old, ['deleted_at' => now()->toIso8601String()]);
        });

        return $this->success(null, 'Sucursal enviada a la papelera');
    }

    public function restore(Request $request, int $id): JsonResponse
    {
        $branch = Branch::onlyTrashed()->findOrFail($id);

        DB::transaction(function () use ($branch, $request) {
            $old = $branch->toArray();
            $branch->restore();
            $branch->is_active = true;
            $branch->save();

            $this->logAudit($request, $branch->id, $branch->id, 'UPDATE', $old, $branch->toArray());
        });

        return $this->success($branch->fresh(), 'Sucursal restaurada correctamente');
    }

    public function upsertVariantPrice(Request $request, int $id): JsonResponse
    {
        $branch = Branch::findOrFail($id);

        $validated = $request->validate([
            'variant_id' => ['required', 'integer', 'exists:product_variants,id'],
            'sale_price' => ['required', 'numeric', 'min:0.01'],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after_or_equal:starts_at'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $variantId = (int) $validated['variant_id'];
        $payload = [
            'sale_price' => round((float) $validated['sale_price'], 2),
            'starts_at' => !empty($validated['starts_at']) ? Carbon::parse($validated['starts_at'])->startOfDay() : null,
            'ends_at' => !empty($validated['ends_at']) ? Carbon::parse($validated['ends_at'])->endOfDay() : null,
            'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : true,
            'updated_at' => now(),
        ];

        DB::table('branch_variant_prices')->updateOrInsert(
            ['branch_id' => $branch->id, 'variant_id' => $variantId],
            $payload
        );

        $this->logAudit($request, $branch->id, $variantId, 'UPDATE', null, array_merge(['branch_id' => $branch->id, 'variant_id' => $variantId], $payload), 'branch_variant_prices');

        return $this->success([
            'branch_id' => $branch->id,
            'variant_id' => $variantId,
            'sale_price' => $payload['sale_price'],
            'is_active' => $payload['is_active'],
        ], 'Precio diferenciado guardado correctamente');
    }

    public function destroyVariantPrice(Request $request, int $id, int $variantId): JsonResponse
    {
        $branch = Branch::withTrashed()->findOrFail($id);

        $deleted = DB::table('branch_variant_prices')
            ->where('branch_id', $branch->id)
            ->where('variant_id', $variantId)
            ->delete();

        if (!$deleted) {
            return $this->error('No se encontró ese precio diferenciado en esta sucursal.', 404);
        }

        $this->logAudit($request, $branch->id, $variantId, 'DELETE', ['branch_id' => $branch->id, 'variant_id' => $variantId], null, 'branch_variant_prices');

        return $this->success(null, 'Precio diferenciado eliminado');
    }

    private function hasOpenCashSessions(int $branchId): bool
    {
        return CashRegisterSession::query()
            ->join('cash_registers', 'cash_registers.id', '=', 'cash_register_sessions.cash_register_id')
            ->where('cash_registers.branch_id', $branchId)
            ->where('cash_register_sessions.status', 'open')
            ->exists();
    }

    private function logAudit(
        Request $request,
        ?int $branchId,
        int $entityId,
        string $action,
        ?array $oldValues,
        ?array $newValues,
        string $entityTable = 'branches'
    ): void {
        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $branchId,
            'entity_table' => $entityTable,
            'entity_id' => $entityId,
            'action' => $action,
            'old_values' => $oldValues,
            'new_values' => $newValues,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
        ]);
    }
}
