<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\PaymentMethod;
use App\Services\Admin\SystemSettingsService;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SettingsController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly SystemSettingsService $settingsService
    ) {
    }

    public function index(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id') ? (int) $request->query('branch_id') : null;

        $branches = Branch::where('is_active', true)
            ->orderByDesc('is_main')
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'is_main']);

        $paymentMethods = PaymentMethod::orderBy('id')
            ->get(['id', 'code', 'name', 'method_type', 'is_active']);

        return $this->success([
            'branch_id' => $branchId,
            'groups' => $this->settingsService->allForScope($branchId),
            'public_config' => $this->settingsService->publicConfig($branchId),
            'branches' => $branches,
            'payment_methods' => $paymentMethods,
        ], 'Configuración del sistema obtenida');
    }

    public function publicConfig(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id') ? (int) $request->query('branch_id') : null;

        return $this->success(
            $this->settingsService->publicConfig($branchId),
            'Configuración pública obtenida'
        );
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'settings' => ['required', 'array', 'min:1'],
            'settings.*.key' => ['required', 'string', 'max:100'],
            'settings.*.value' => ['nullable'],
            'settings.*.value_type' => ['nullable', Rule::in(['string', 'integer', 'decimal', 'boolean', 'json'])],
            'settings.*.group_name' => ['nullable', 'string', 'max:60'],
            'settings.*.description' => ['nullable', 'string', 'max:255'],
            'settings.*.is_public' => ['nullable', 'boolean'],
        ]);

        $branchId = isset($validated['branch_id']) ? (int) $validated['branch_id'] : null;

        $this->settingsService->upsertMany(
            items: $validated['settings'],
            branchId: $branchId,
            userId: $request->user()?->id,
            ip: $request->ip(),
            ua: $request->userAgent()
        );

        return $this->success([
            'branch_id' => $branchId,
            'groups' => $this->settingsService->allForScope($branchId),
            'public_config' => $this->settingsService->publicConfig($branchId),
        ], 'Configuración guardada y aplicada correctamente');
    }

    public function resetOverride(Request $request, string $key): JsonResponse
    {
        $branchId = (int) $request->query('branch_id', 0);
        if ($branchId <= 0) {
            return $this->error('Indica la sucursal para restaurar el valor global.', 422);
        }

        $this->settingsService->resetBranchOverride($key, $branchId);

        return $this->success([
            'branch_id' => $branchId,
            'groups' => $this->settingsService->allForScope($branchId),
            'public_config' => $this->settingsService->publicConfig($branchId),
        ], 'Se restauró el valor global para esta sucursal');
    }

    public function storePaymentMethod(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:30', Rule::unique('payment_methods', 'code')],
            'name' => ['required', 'string', 'max:80'],
            'method_type' => ['required', Rule::in(['cash', 'card', 'qr_transfer', 'store_credit', 'gift_card', 'other'])],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $pm = PaymentMethod::create([
            'code' => strtoupper(trim($validated['code'])),
            'name' => trim($validated['name']),
            'method_type' => $validated['method_type'],
            'is_active' => (bool) ($validated['is_active'] ?? true),
        ]);

        return $this->success($pm, 'Método de pago creado correctamente', 201);
    }

    public function togglePaymentMethod(string $id): JsonResponse
    {
        $pm = PaymentMethod::findOrFail($id);
        $pm->is_active = !$pm->is_active;
        $pm->save();

        return $this->success($pm, $pm->is_active ? 'Método activado' : 'Método desactivado');
    }
}
