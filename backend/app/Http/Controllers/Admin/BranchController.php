<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\BranchImage;
use App\Models\BranchManager;
use App\Models\CashRegister;
use App\Models\CashRegisterSession;
use App\Models\Employee;
use App\Models\Inventory;
use App\Models\Warehouse;
use App\Services\Storage\ImageStorageService;
use App\Support\CodeGenerator;
use App\Support\StoragePath;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class BranchController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly ImageStorageService $storageService)
    {
    }

    public function meta(): JsonResponse
    {
        $employees = Employee::with(['person:id,first_name,last_name,phone,email', 'job_position:id,name'])
            ->where('employment_status', 'active')
            ->orderBy('id')
            ->get()
            ->map(fn (Employee $e) => [
                'id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name' => trim(($e->person?->first_name ?? '') . ' ' . ($e->person?->last_name ?? '')) ?: $e->employee_code,
                'phone' => $e->person?->phone,
                'email' => $e->person?->email,
                'job_position' => $e->job_position?->name,
                'primary_branch_id' => $e->primary_branch_id,
            ])
            ->values();

        return $this->success([
            'employees' => $employees,
            'storage_folder' => StoragePath::directory(StoragePath::BRANCHES),
            'branch_types' => [
                ['value' => 'retail', 'label' => 'Tienda / Punto de Venta'],
                ['value' => 'hybrid', 'label' => 'Tienda + Almacén (Híbrida)'],
                ['value' => 'warehouse', 'label' => 'Almacén Central'],
                ['value' => 'online_hub', 'label' => 'Centro E-Commerce / Envíos'],
            ],
            'warehouse_types' => [
                ['value' => 'sales_floor', 'label' => 'Piso de Venta'],
                ['value' => 'backroom', 'label' => 'Trastienda / Bodega'],
                ['value' => 'central_storage', 'label' => 'Almacén Central'],
                ['value' => 'transit', 'label' => 'Tránsito'],
            ],
        ], 'Metadatos de sucursales obtenidos');
    }

    public function index(Request $request): JsonResponse
    {
        $includeDeleted = filter_var($request->query('include_deleted', false), FILTER_VALIDATE_BOOLEAN);
        $search = trim((string) $request->query('search', ''));
        $branchType = trim((string) $request->query('branch_type', ''));
        $status = trim((string) $request->query('status', ''));

        $baseQuery = Branch::query();
        if ($includeDeleted) {
            $baseQuery->withTrashed();
        }

        $query = (clone $baseQuery)->with([
            'images',
            'managers.employee.person:id,first_name,last_name,phone,email',
            'managers.employee.job_position:id,name',
            'warehouses' => fn ($q) => $q->orderByDesc('is_default')->orderBy('id'),
            'cash_registers' => fn ($q) => $q->orderBy('id'),
        ])->withCount('employees');

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(name) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(code) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(city) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(address_line) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(phone, \'\')) LIKE ?', [$needle]);
            });
        }

        if ($branchType !== '') {
            $query->where('branch_type', $branchType);
        }

        if ($status === 'active') {
            $query->where('is_active', true)->whereNull('deleted_at');
        } elseif ($status === 'inactive') {
            $query->where('is_active', false)->whereNull('deleted_at');
        } elseif ($status === 'archived') {
            $query->onlyTrashed();
        }

        $branches = $query
            ->orderByDesc('is_main')
            ->orderBy('id')
            ->get();

        $stockByWarehouse = Inventory::query()
            ->selectRaw('warehouse_id, COUNT(*) as variant_rows, COALESCE(SUM(quantity_on_hand), 0) as total_units')
            ->groupBy('warehouse_id')
            ->get()
            ->keyBy('warehouse_id');

        $openSessionsByRegister = CashRegisterSession::query()
            ->where('status', 'open')
            ->pluck('id', 'cash_register_id');

        $items = $branches->map(fn (Branch $b) => $this->formatBranch($b, $stockByWarehouse, $openSessionsByRegister))->values();

        // KPIs globales sobre sucursales no eliminadas
        $allActiveScope = Branch::query()->get();
        $archivedCount = Branch::onlyTrashed()->count();
        $warehousesTotal = Warehouse::count();
        $cashRegistersTotal = CashRegister::count();
        $totalStockUnits = (int) Inventory::sum('quantity_on_hand');

        return $this->success([
            'items' => $items,
            'stats' => [
                'total' => $allActiveScope->count(),
                'active' => $allActiveScope->where('is_active', true)->count(),
                'inactive' => $allActiveScope->where('is_active', false)->count(),
                'archived' => $archivedCount,
                'warehouses_total' => $warehousesTotal,
                'cash_registers_total' => $cashRegistersTotal,
                'total_stock_units' => $totalStockUnits,
            ],
        ], 'Sucursales obtenidas');
    }

    public function show(string $id): JsonResponse
    {
        $branch = Branch::withTrashed()
            ->with([
                'images',
                'managers.employee.person:id,first_name,last_name,phone,email',
                'managers.employee.job_position:id,name',
                'warehouses' => fn ($q) => $q->orderByDesc('is_default')->orderBy('id'),
                'cash_registers' => fn ($q) => $q->orderBy('id'),
            ])
            ->withCount('employees')
            ->findOrFail($id);

        $stockByWarehouse = Inventory::query()
            ->whereIn('warehouse_id', $branch->warehouses->pluck('id'))
            ->selectRaw('warehouse_id, COUNT(*) as variant_rows, COALESCE(SUM(quantity_on_hand), 0) as total_units')
            ->groupBy('warehouse_id')
            ->get()
            ->keyBy('warehouse_id');

        $openSessionsByRegister = CashRegisterSession::query()
            ->whereIn('cash_register_id', $branch->cash_registers->pluck('id'))
            ->where('status', 'open')
            ->pluck('id', 'cash_register_id');

        return $this->success($this->formatBranch($branch, $stockByWarehouse, $openSessionsByRegister), 'Sucursal obtenida');
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:30', 'unique:branches,code'],
            'name' => ['required', 'string', 'max:150'],
            'branch_type' => ['required', Rule::in(['retail', 'warehouse', 'hybrid', 'online_hub'])],
            'country' => ['nullable', 'string', 'max:80'],
            'state_province' => ['nullable', 'string', 'max:100'],
            'city' => ['required', 'string', 'max:100'],
            'address_line' => ['required', 'string', 'max:255'],
            'business_hours' => ['nullable', 'string', 'max:255'],
            'maps_url' => ['nullable', 'string', 'max:500'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'phone' => ['nullable', 'string', 'max:30'],
            'whatsapp' => ['nullable', 'string', 'max:30'],
            'phones' => ['nullable', 'array'],
            'phones.*.label' => ['nullable', 'string', 'max:60'],
            'phones.*.number' => ['required_with:phones', 'string', 'max:30'],
            'phones.*.is_whatsapp' => ['nullable', 'boolean'],
            'email' => ['nullable', 'email', 'max:150'],
            'opened_at' => ['nullable', 'date'],
            'is_main' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
            'create_default_warehouse' => ['nullable', 'boolean'],
            'create_default_cash_register' => ['nullable', 'boolean'],
            'managers' => ['nullable', 'array'],
            'managers.*.employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'managers.*.manager_name' => ['nullable', 'string', 'max:150'],
            'managers.*.role_label' => ['nullable', 'string', 'max:80'],
            'managers.*.phone' => ['nullable', 'string', 'max:30'],
            'managers.*.email' => ['nullable', 'email', 'max:150'],
            'managers.*.is_primary' => ['nullable', 'boolean'],
        ]);

        $code = !empty($validated['code'])
            ? strtoupper(trim($validated['code']))
            : CodeGenerator::next('branches', 'SUC-', 2, 'code');

        $isMain = !empty($validated['is_main']);
        $isActive = array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : true;
        $createWh = array_key_exists('create_default_warehouse', $validated) ? (bool) $validated['create_default_warehouse'] : true;
        $createCr = array_key_exists('create_default_cash_register', $validated)
            ? (bool) $validated['create_default_cash_register']
            : ($validated['branch_type'] !== 'warehouse');

        [$phones, $primaryPhone, $whatsapp] = $this->normalizePhones(
            $validated['phones'] ?? null,
            $validated['phone'] ?? null,
            $validated['whatsapp'] ?? null
        );

        $branch = DB::transaction(function () use ($validated, $code, $isMain, $isActive, $createWh, $createCr, $phones, $primaryPhone, $whatsapp, $request) {
            if ($isMain) {
                Branch::query()->update(['is_main' => false]);
            }

            $branch = Branch::create([
                'code' => $code,
                'name' => trim($validated['name']),
                'branch_type' => $validated['branch_type'],
                'country' => !empty($validated['country']) ? trim($validated['country']) : 'Bolivia',
                'state_province' => !empty($validated['state_province']) ? trim($validated['state_province']) : null,
                'city' => trim($validated['city']),
                'address_line' => trim($validated['address_line']),
                'business_hours' => !empty($validated['business_hours']) ? trim($validated['business_hours']) : null,
                'maps_url' => !empty($validated['maps_url']) ? trim($validated['maps_url']) : null,
                'notes' => !empty($validated['notes']) ? trim($validated['notes']) : null,
                'phone' => $primaryPhone,
                'whatsapp' => $whatsapp,
                'phones' => $phones,
                'email' => !empty($validated['email']) ? trim($validated['email']) : null,
                'opened_at' => $validated['opened_at'] ?? null,
                'is_main' => $isMain,
                'is_active' => $isActive,
            ]);

            if (array_key_exists('managers', $validated)) {
                $this->syncManagers($branch, $validated['managers'] ?? []);
            }

            if ($createWh) {
                Warehouse::create([
                    'branch_id' => $branch->id,
                    'code' => 'ALM-01',
                    'name' => ($validated['branch_type'] === 'warehouse' ? 'Almacén ' : 'Piso de Venta ') . trim($validated['name']),
                    'warehouse_type' => $validated['branch_type'] === 'warehouse' ? 'central_storage' : 'sales_floor',
                    'is_default' => true,
                    'is_active' => true,
                ]);
            }

            if ($createCr) {
                CashRegister::create([
                    'branch_id' => $branch->id,
                    'code' => 'CAJA-01',
                    'name' => 'Caja Principal ' . trim($validated['name']),
                    'is_active' => true,
                ]);
            }

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $branch->id,
                'entity_table' => 'branches',
                'entity_id' => $branch->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => $branch->toArray(),
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);

            return $branch;
        });

        return $this->show((string) $branch->id)->setStatusCode(201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $branch = Branch::withTrashed()->findOrFail($id);

        $validated = $request->validate([
            'code' => ['sometimes', 'required', 'string', 'max:30', Rule::unique('branches', 'code')->ignore($branch->id)],
            'name' => ['sometimes', 'required', 'string', 'max:150'],
            'branch_type' => ['sometimes', 'required', Rule::in(['retail', 'warehouse', 'hybrid', 'online_hub'])],
            'country' => ['nullable', 'string', 'max:80'],
            'state_province' => ['nullable', 'string', 'max:100'],
            'city' => ['sometimes', 'required', 'string', 'max:100'],
            'address_line' => ['sometimes', 'required', 'string', 'max:255'],
            'business_hours' => ['nullable', 'string', 'max:255'],
            'maps_url' => ['nullable', 'string', 'max:500'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'phone' => ['nullable', 'string', 'max:30'],
            'whatsapp' => ['nullable', 'string', 'max:30'],
            'phones' => ['nullable', 'array'],
            'phones.*.label' => ['nullable', 'string', 'max:60'],
            'phones.*.number' => ['required_with:phones', 'string', 'max:30'],
            'phones.*.is_whatsapp' => ['nullable', 'boolean'],
            'email' => ['nullable', 'email', 'max:150'],
            'opened_at' => ['nullable', 'date'],
            'is_main' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
            'managers' => ['nullable', 'array'],
            'managers.*.employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'managers.*.manager_name' => ['nullable', 'string', 'max:150'],
            'managers.*.role_label' => ['nullable', 'string', 'max:80'],
            'managers.*.phone' => ['nullable', 'string', 'max:30'],
            'managers.*.email' => ['nullable', 'email', 'max:150'],
            'managers.*.is_primary' => ['nullable', 'boolean'],
        ]);

        DB::transaction(function () use ($branch, $validated, $request) {
            $old = $branch->toArray();

            if (!empty($validated['is_main'])) {
                Branch::where('id', '!=', $branch->id)->update(['is_main' => false]);
            }

            $phonesPayload = array_key_exists('phones', $validated) ? $validated['phones'] : $branch->phones;
            $phoneRaw = array_key_exists('phone', $validated) ? $validated['phone'] : $branch->phone;
            $whatsappRaw = array_key_exists('whatsapp', $validated) ? $validated['whatsapp'] : $branch->whatsapp;

            [$phones, $primaryPhone, $whatsapp] = $this->normalizePhones($phonesPayload, $phoneRaw, $whatsappRaw);

            $branch->fill([
                'code' => isset($validated['code']) ? strtoupper(trim($validated['code'])) : $branch->code,
                'name' => isset($validated['name']) ? trim($validated['name']) : $branch->name,
                'branch_type' => $validated['branch_type'] ?? $branch->branch_type,
                'country' => array_key_exists('country', $validated) ? (trim((string) $validated['country']) ?: 'Bolivia') : $branch->country,
                'state_province' => array_key_exists('state_province', $validated) ? ($validated['state_province'] ? trim($validated['state_province']) : null) : $branch->state_province,
                'city' => isset($validated['city']) ? trim($validated['city']) : $branch->city,
                'address_line' => isset($validated['address_line']) ? trim($validated['address_line']) : $branch->address_line,
                'business_hours' => array_key_exists('business_hours', $validated) ? ($validated['business_hours'] ? trim($validated['business_hours']) : null) : $branch->business_hours,
                'maps_url' => array_key_exists('maps_url', $validated) ? ($validated['maps_url'] ? trim($validated['maps_url']) : null) : $branch->maps_url,
                'notes' => array_key_exists('notes', $validated) ? ($validated['notes'] ? trim($validated['notes']) : null) : $branch->notes,
                'phone' => $primaryPhone,
                'whatsapp' => $whatsapp,
                'phones' => $phones,
                'email' => array_key_exists('email', $validated) ? ($validated['email'] ? trim($validated['email']) : null) : $branch->email,
                'opened_at' => array_key_exists('opened_at', $validated) ? $validated['opened_at'] : $branch->opened_at,
                'is_main' => array_key_exists('is_main', $validated) ? (bool) $validated['is_main'] : $branch->is_main,
                'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : $branch->is_active,
            ]);
            $branch->save();

            if (array_key_exists('managers', $validated)) {
                $this->syncManagers($branch, $validated['managers'] ?? []);
            }

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $branch->id,
                'entity_table' => 'branches',
                'entity_id' => $branch->id,
                'action' => 'UPDATE',
                'old_values' => $old,
                'new_values' => $branch->toArray(),
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);
        });

        return $this->show((string) $branch->id);
    }

    public function updateStatus(Request $request, string $id): JsonResponse
    {
        $branch = Branch::findOrFail($id);
        $validated = $request->validate([
            'is_active' => ['required', 'boolean'],
        ]);

        if ($branch->is_main && !$validated['is_active']) {
            return $this->error('No puedes desactivar la Casa Matriz. Marca otra sucursal como principal primero.', 422);
        }

        $branch->is_active = (bool) $validated['is_active'];
        $branch->save();

        return $this->show((string) $branch->id);
    }

    public function destroy(string $id): JsonResponse
    {
        $branch = Branch::findOrFail($id);

        if ($branch->is_main) {
            return $this->error('No puedes archivar la Casa Matriz. Marca otra sucursal como principal primero.', 422);
        }

        $branch->is_active = false;
        $branch->save();
        $branch->delete();

        return $this->success(null, 'Sucursal archivada correctamente');
    }

    public function restore(string $id): JsonResponse
    {
        $branch = Branch::onlyTrashed()->findOrFail($id);
        $branch->restore();
        $branch->is_active = true;
        $branch->save();

        return $this->show((string) $branch->id);
    }

    // =========================================================================
    // GALERÍA MULTI-IMAGEN DE SUCURSALES (R2: branch/photos)
    // =========================================================================

    public function uploadImages(Request $request, string $branchId): JsonResponse
    {
        $branch = Branch::withTrashed()->findOrFail($branchId);

        $validated = $request->validate([
            'image' => ['required_without:images', 'nullable', 'image', 'max:8192'],
            'images' => ['required_without:image', 'nullable', 'array', 'min:1'],
            'images.*' => ['image', 'max:8192'],
            'caption' => ['nullable', 'string', 'max:180'],
            'is_primary' => ['nullable', 'boolean'],
        ]);

        $files = [];
        if ($request->hasFile('images')) {
            $files = $request->file('images');
        } elseif ($request->hasFile('image')) {
            $files = [$request->file('image')];
        }

        $directory = StoragePath::directory(StoragePath::BRANCHES);
        $caption = !empty($validated['caption']) ? trim($validated['caption']) : null;
        $wantPrimary = filter_var($validated['is_primary'] ?? false, FILTER_VALIDATE_BOOLEAN);

        DB::transaction(function () use ($branch, $files, $directory, $caption, $wantPrimary) {
            $existingRows = BranchImage::where('branch_id', $branch->id)
                ->orderBy('sort_order')
                ->orderBy('id')
                ->get();

            $isFirstOverall = $existingRows->isEmpty();
            $makeFirstPrimary = $wantPrimary || $isFirstOverall;

            if ($makeFirstPrimary && $existingRows->isNotEmpty()) {
                $shift = count($files);
                foreach ($existingRows as $idx => $row) {
                    $row->update([
                        'is_primary' => false,
                        'sort_order' => $shift + $idx,
                    ]);
                }
            }

            $baseOrder = $makeFirstPrimary
                ? 0
                : (((int) ($existingRows->max('sort_order') ?? -1)) + 1);

            foreach ($files as $idx => $file) {
                $storedFilename = $this->storageService->uploadFile($file, $directory);
                BranchImage::create([
                    'branch_id' => $branch->id,
                    'image_url' => $storedFilename,
                    'caption' => $caption,
                    'is_primary' => $makeFirstPrimary && $idx === 0,
                    'sort_order' => $baseOrder + $idx,
                ]);
            }
        });

        $images = BranchImage::where('branch_id', $branch->id)
            ->orderBy('sort_order')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return $this->success($images, 'Imágenes de sucursal subidas correctamente', 201);
    }

    public function reorderImages(Request $request, string $branchId): JsonResponse
    {
        $branch = Branch::withTrashed()->findOrFail($branchId);

        $validated = $request->validate([
            'ordered_ids' => ['required', 'array', 'min:1'],
            'ordered_ids.*' => ['required', 'integer'],
        ]);

        $orderedIds = array_values(array_unique(array_map('intval', $validated['ordered_ids'])));

        DB::transaction(function () use ($branch, $orderedIds) {
            $rows = BranchImage::where('branch_id', $branch->id)->get();
            $rankMap = array_flip($orderedIds);
            $fallbackRank = count($orderedIds);

            $sorted = $rows->sortBy(function (BranchImage $row) use ($rankMap, &$fallbackRank) {
                return $rankMap[$row->id] ?? ($fallbackRank++);
            })->values();

            foreach ($sorted as $idx => $row) {
                $row->update([
                    'sort_order' => $idx,
                    'is_primary' => ($idx === 0),
                ]);
            }
        });

        $images = BranchImage::where('branch_id', $branch->id)
            ->orderBy('sort_order')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return $this->success($images, 'Orden de galería actualizado');
    }

    public function setPrimaryImage(string $imageId): JsonResponse
    {
        $image = BranchImage::findOrFail($imageId);

        DB::transaction(function () use ($image) {
            $rows = BranchImage::where('branch_id', $image->branch_id)
                ->orderBy('sort_order')
                ->orderBy('id')
                ->get();

            $order = 1;
            foreach ($rows as $row) {
                if ($row->id === $image->id) {
                    $row->update(['is_primary' => true, 'sort_order' => 0]);
                } else {
                    $row->update(['is_primary' => false, 'sort_order' => $order++]);
                }
            }
        });

        $images = BranchImage::where('branch_id', $image->branch_id)
            ->orderBy('sort_order')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return $this->success($images, 'Portada de sucursal actualizada');
    }

    public function deleteImage(string $imageId): JsonResponse
    {
        $image = BranchImage::findOrFail($imageId);
        $branchId = $image->branch_id;
        $filename = $image->filename;

        DB::transaction(function () use ($image, $branchId) {
            $image->delete();

            $remaining = BranchImage::where('branch_id', $branchId)
                ->orderBy('sort_order')
                ->orderByDesc('is_primary')
                ->orderBy('id')
                ->get();

            foreach ($remaining as $idx => $row) {
                $row->update([
                    'sort_order' => $idx,
                    'is_primary' => ($idx === 0),
                ]);
            }
        });

        if ($filename !== '') {
            $directory = StoragePath::directory(StoragePath::BRANCHES);
            $this->storageService->deleteFile($directory, $filename);
        }

        $images = BranchImage::where('branch_id', $branchId)
            ->orderBy('sort_order')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return $this->success($images, 'Imagen eliminada');
    }

    // =========================================================================
    // CAJAS REGISTRADORAS POR SUCURSAL
    // =========================================================================

    public function storeCashRegister(Request $request, string $branchId): JsonResponse
    {
        $branch = Branch::findOrFail($branchId);

        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:30'],
            'name' => ['required', 'string', 'max:100'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $code = !empty($validated['code'])
            ? strtoupper(trim($validated['code']))
            : CodeGenerator::next('cash_registers', 'CAJA-', 2, 'code', ['branch_id' => $branch->id]);

        if (CashRegister::where('branch_id', $branch->id)->where('code', $code)->exists()) {
            throw ValidationException::withMessages([
                'code' => ["Ya existe una caja con el código {$code} en esta sucursal."],
            ]);
        }

        $register = CashRegister::create([
            'branch_id' => $branch->id,
            'code' => $code,
            'name' => trim($validated['name']),
            'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : true,
        ]);

        return $this->success($register, 'Caja registradora creada', 201);
    }

    public function updateCashRegister(Request $request, string $registerId): JsonResponse
    {
        $register = CashRegister::findOrFail($registerId);

        $validated = $request->validate([
            'code' => ['sometimes', 'required', 'string', 'max:30'],
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        if (isset($validated['code'])) {
            $code = strtoupper(trim($validated['code']));
            $exists = CashRegister::where('branch_id', $register->branch_id)
                ->where('code', $code)
                ->where('id', '!=', $register->id)
                ->exists();
            if ($exists) {
                throw ValidationException::withMessages([
                    'code' => ["Ya existe una caja con el código {$code} en esta sucursal."],
                ]);
            }
            $register->code = $code;
        }

        if (isset($validated['name'])) {
            $register->name = trim($validated['name']);
        }
        if (array_key_exists('is_active', $validated)) {
            $register->is_active = (bool) $validated['is_active'];
        }

        $register->save();

        return $this->success($register, 'Caja registradora actualizada');
    }

    public function destroyCashRegister(string $registerId): JsonResponse
    {
        $register = CashRegister::findOrFail($registerId);

        if ($register->cash_register_sessions()->exists()) {
            return $this->error('Esta caja ya tiene historial de turnos/aperturas. Desactívala en lugar de eliminarla.', 422);
        }

        $register->delete();

        return $this->success(null, 'Caja registradora eliminada');
    }

    // =========================================================================
    // HELPERS PRIVADOS
    // =========================================================================

    private function normalizePhones(?array $phonesInput, ?string $legacyPhone, ?string $legacyWhatsapp): array
    {
        $normalized = [];

        if (is_array($phonesInput)) {
            foreach ($phonesInput as $row) {
                $num = trim((string) ($row['number'] ?? ''));
                if ($num === '') {
                    continue;
                }
                $normalized[] = [
                    'label' => trim((string) ($row['label'] ?? 'Principal')) ?: 'Principal',
                    'number' => $num,
                    'is_whatsapp' => !empty($row['is_whatsapp']),
                ];
            }
        }

        $cleanLegacyPhone = $legacyPhone ? trim($legacyPhone) : null;
        $cleanLegacyWa = $legacyWhatsapp ? trim($legacyWhatsapp) : null;

        if (count($normalized) === 0 && $cleanLegacyPhone) {
            $normalized[] = [
                'label' => 'Principal',
                'number' => $cleanLegacyPhone,
                'is_whatsapp' => $cleanLegacyWa === $cleanLegacyPhone,
            ];
        }

        $primaryPhone = $normalized[0]['number'] ?? $cleanLegacyPhone;
        $firstWa = collect($normalized)->firstWhere('is_whatsapp', true);
        $whatsapp = $cleanLegacyWa ?: ($firstWa['number'] ?? null);

        return [$normalized, $primaryPhone, $whatsapp];
    }

    private function syncManagers(Branch $branch, array $managersInput): void
    {
        $cleaned = [];
        foreach ($managersInput as $row) {
            $empId = !empty($row['employee_id']) ? (int) $row['employee_id'] : null;
            $name = !empty($row['manager_name']) ? trim((string) $row['manager_name']) : null;
            if (!$empId && !$name) {
                continue;
            }
            $cleaned[] = [
                'employee_id' => $empId,
                'manager_name' => $name,
                'role_label' => !empty($row['role_label']) ? trim((string) $row['role_label']) : 'Encargado',
                'phone' => !empty($row['phone']) ? trim((string) $row['phone']) : null,
                'email' => !empty($row['email']) ? trim((string) $row['email']) : null,
                'is_primary' => !empty($row['is_primary']),
            ];
        }

        if (count($cleaned) > 0 && !collect($cleaned)->contains('is_primary', true)) {
            $cleaned[0]['is_primary'] = true;
        }

        BranchManager::where('branch_id', $branch->id)->delete();

        $primaryEmployeeId = null;
        $primarySeen = false;

        foreach ($cleaned as $item) {
            $isPrimary = $item['is_primary'] && !$primarySeen;
            if ($isPrimary) {
                $primarySeen = true;
                $primaryEmployeeId = $item['employee_id'];
            }

            BranchManager::create([
                'branch_id' => $branch->id,
                'employee_id' => $item['employee_id'],
                'manager_name' => $item['manager_name'],
                'role_label' => $item['role_label'],
                'phone' => $item['phone'],
                'email' => $item['email'],
                'is_primary' => $isPrimary,
            ]);
        }

        $branch->manager_employee_id = $primaryEmployeeId;
        $branch->save();
    }

    private function formatBranch(Branch $b, $stockByWarehouse, $openSessionsByRegister): array
    {
        $phones = is_array($b->phones) && count($b->phones) > 0
            ? $b->phones
            : ($b->phone ? [['label' => 'Principal', 'number' => $b->phone, 'is_whatsapp' => $b->whatsapp === $b->phone]] : []);

        $warehouses = $b->warehouses->map(function (Warehouse $w) use ($stockByWarehouse) {
            $sum = $stockByWarehouse->get($w->id);
            return [
                'id' => $w->id,
                'branch_id' => $w->branch_id,
                'code' => $w->code,
                'name' => $w->name,
                'warehouse_type' => $w->warehouse_type,
                'is_default' => (bool) $w->is_default,
                'is_active' => (bool) $w->is_active,
                'variant_rows' => (int) ($sum?->variant_rows ?? 0),
                'total_units' => (int) ($sum?->total_units ?? 0),
            ];
        })->values();

        $stockUnits = (int) $warehouses->sum('total_units');

        $cashRegisters = $b->cash_registers->map(fn (CashRegister $cr) => [
            'id' => $cr->id,
            'branch_id' => $cr->branch_id,
            'code' => $cr->code,
            'name' => $cr->name,
            'is_active' => (bool) $cr->is_active,
            'open_session_id' => $openSessionsByRegister->get($cr->id),
        ])->values();

        $managers = $b->managers->map(function (BranchManager $m) {
            $emp = $m->employee;
            $empFullName = $emp
                ? trim(($emp->person?->first_name ?? '') . ' ' . ($emp->person?->last_name ?? ''))
                : '';

            return [
                'id' => $m->id,
                'employee_id' => $m->employee_id,
                'employee_code' => $emp?->employee_code,
                'name' => $empFullName !== '' ? $empFullName : ($m->manager_name ?: 'Sin nombre'),
                'manager_name' => $m->manager_name,
                'role_label' => $m->role_label ?: 'Encargado',
                'phone' => $m->phone ?: $emp?->person?->phone,
                'email' => $m->email ?: $emp?->person?->email,
                'job_position' => $emp?->job_position?->name,
                'is_primary' => (bool) $m->is_primary,
            ];
        })->values();

        $images = $b->images->map(fn (BranchImage $img) => [
            'id' => $img->id,
            'branch_id' => $img->branch_id,
            'image_url' => $img->image_url,
            'filename' => $img->filename,
            'object_key' => $img->object_key,
            'caption' => $img->caption,
            'is_primary' => (bool) $img->is_primary,
            'sort_order' => (int) $img->sort_order,
        ])->values();

        $coverImage = $images->firstWhere('is_primary', true) ?? $images->first();

        return [
            'id' => $b->id,
            'code' => $b->code,
            'name' => $b->name,
            'branch_type' => $b->branch_type,
            'country' => $b->country,
            'state_province' => $b->state_province,
            'city' => $b->city,
            'address_line' => $b->address_line,
            'business_hours' => $b->business_hours,
            'maps_url' => $b->maps_url,
            'notes' => $b->notes,
            'phone' => $b->phone,
            'whatsapp' => $b->whatsapp,
            'phones' => $phones,
            'email' => $b->email,
            'opened_at' => $b->opened_at ? $b->opened_at->format('Y-m-d') : null,
            'is_main' => (bool) $b->is_main,
            'is_active' => (bool) $b->is_active,
            'deleted_at' => $b->deleted_at,
            'cover_image_url' => $coverImage['image_url'] ?? null,
            'images' => $images,
            'images_count' => $images->count(),
            'managers' => $managers,
            'warehouses' => $warehouses,
            'cash_registers' => $cashRegisters,
            'employees_count' => (int) ($b->employees_count ?? 0),
            'stock_units' => $stockUnits,
        ];
    }
}
