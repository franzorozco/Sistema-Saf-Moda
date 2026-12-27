<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\CashRegisterSession;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\EmployeeCommission;
use App\Models\GiftCard;
use App\Models\GiftCardTransaction;
use App\Models\Inventory;
use App\Models\Layaway;
use App\Models\LayawayItem;
use App\Models\LayawayPayment;
use App\Models\LoyaltyTransaction;
use App\Models\PaymentMethod;
use App\Models\ProductVariant;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SalePayment;
use App\Models\SystemSetting;
use App\Models\Warehouse;
use App\Services\Admin\InventoryService;
use App\Services\Admin\SystemSettingsService;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class LayawayController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly InventoryService $inventoryService,
        private readonly SystemSettingsService $settingsService
    ) {
    }

    public function meta(): JsonResponse
    {
        $branches = Branch::where('is_active', true)
            ->with(['warehouses' => fn ($q) => $q->where('is_active', true)->orderByDesc('is_default')->orderBy('name')])
            ->orderByDesc('is_main')
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'is_main']);

        $customers = Customer::where('is_active', true)
            ->with('person:id,first_name,last_name,document_number,phone')
            ->orderByDesc('id')
            ->get(['id', 'person_id', 'customer_code', 'customer_tier', 'store_credit'])
            ->map(fn (Customer $c) => [
                'id' => $c->id,
                'customer_code' => $c->customer_code,
                'customer_tier' => $c->customer_tier,
                'store_credit' => (float) $c->store_credit,
                'full_name' => trim(($c->person?->first_name ?? '') . ' ' . ($c->person?->last_name ?? '')) ?: $c->customer_code,
                'document_number' => $c->person?->document_number,
                'phone' => $c->person?->phone,
            ])->values();

        $employees = Employee::where('employment_status', 'active')
            ->with(['person:id,first_name,last_name', 'job_position:id,name'])
            ->orderByDesc('id')
            ->get(['id', 'person_id', 'job_position_id', 'employee_code'])
            ->map(fn (Employee $e) => [
                'id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name' => trim(($e->person?->first_name ?? '') . ' ' . ($e->person?->last_name ?? '')) ?: $e->employee_code,
                'position_name' => $e->job_position?->name,
            ])->values();

        $paymentMethods = PaymentMethod::where('is_active', true)
            ->orderBy('id')
            ->get(['id', 'code', 'name', 'method_type']);

        $inventories = Inventory::with([
            'product_variant:id,product_id,sku,variant_label,base_price,cost_price,is_active',
            'product_variant.product:id,name,sku_prefix,product_type,is_active',
        ])
            ->whereRaw('(quantity_on_hand - quantity_reserved) > 0')
            ->get()
            ->filter(fn (Inventory $i) => $i->product_variant && $i->product_variant->is_active && $i->product_variant->product && $i->product_variant->product->is_active)
            ->map(fn (Inventory $i) => [
                'warehouse_id' => $i->warehouse_id,
                'variant_id' => $i->variant_id,
                'sku' => $i->product_variant->sku,
                'variant_label' => $i->product_variant->variant_label ?: 'Estándar',
                'product_name' => $i->product_variant->product->name,
                'base_price' => (float) $i->product_variant->base_price,
                'quantity_on_hand' => (int) $i->quantity_on_hand,
                'quantity_reserved' => (int) $i->quantity_reserved,
                'quantity_available' => max(0, (int) $i->quantity_on_hand - (int) $i->quantity_reserved),
            ])->values();

        $defaultDays = (int) (SystemSetting::whereNull('branch_id')
            ->where('setting_key', 'default_layaway_days')
            ->value('setting_value') ?: 15);

        return $this->success([
            'branches' => $branches,
            'customers' => $customers,
            'employees' => $employees,
            'payment_methods' => $paymentMethods,
            'stock_items' => $inventories,
            'default_layaway_days' => max(1, $defaultDays),
        ], 'Metadatos de apartados obtenidos');
    }

    public function index(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $status = $request->query('status');
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        $query = Layaway::query()
            ->with([
                'branch:id,code,name',
                'warehouse:id,code,name',
                'customer.person:id,first_name,last_name,document_number,phone',
                'employee.person:id,first_name,last_name',
                'sale:id,sale_number',
                'layaway_items.product_variant.product:id,name',
                'layaway_payments.payment_method:id,code,name,method_type',
            ]);

        if ($branchId !== null && $branchId !== '') {
            $query->where('branch_id', (int) $branchId);
        }

        if ($status === 'overdue') {
            $query->where('status', 'active')->where('expires_at', '<', now());
        } elseif ($status === 'expiring_soon') {
            $query->where('status', 'active')
                ->where('expires_at', '>=', now())
                ->where('expires_at', '<=', now()->addDays(3));
        } elseif ($status !== null && $status !== '') {
            $query->where('status', $status);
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
                $q->where('layaway_number', 'ilike', $like)
                    ->orWhere('notes', 'ilike', $like)
                    ->orWhereHas('customer', function ($cq) use ($like) {
                        $cq->where('customer_code', 'ilike', $like)
                            ->orWhereHas('person', function ($pq) use ($like) {
                                $pq->where('first_name', 'ilike', $like)
                                    ->orWhere('last_name', 'ilike', $like)
                                    ->orWhere('document_number', 'ilike', $like)
                                    ->orWhere('phone', 'ilike', $like);
                            });
                    })
                    ->orWhereHas('layaway_items.product_variant', fn ($vq) => $vq->where('sku', 'ilike', $like));
            });
        }

        $layaways = $query->orderByDesc('id')->limit(150)->get();
        $items = $layaways->map(fn (Layaway $l) => $this->formatLayaway($l))->values();

        return $this->success([
            'items' => $items,
            'stats' => $this->buildStats(),
        ], 'Apartados obtenidos');
    }

    public function show(string $id): JsonResponse
    {
        $layaway = Layaway::with([
            'branch:id,code,name',
            'warehouse:id,code,name',
            'customer.person:id,first_name,last_name,document_number,phone,email',
            'employee.person:id,first_name,last_name',
            'sale:id,sale_number,sold_at,total_amount',
            'layaway_items.product_variant.product:id,name,sku_prefix',
            'layaway_payments.payment_method:id,code,name,method_type',
            'layaway_payments.user.person:id,first_name,last_name',
        ])->findOrFail($id);

        return $this->success($this->formatLayaway($layaway), 'Detalle de apartado obtenido');
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'warehouse_id' => ['required', 'integer', 'exists:warehouses,id'],
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'seller_employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'expires_at' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'integer', 'exists:product_variants,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:9999'],
            'items.*.unit_price' => ['nullable', 'numeric', 'min:0'],
            'payments' => ['required', 'array', 'min:1'],
            'payments.*.payment_method_id' => ['required', 'integer', 'exists:payment_methods,id'],
            'payments.*.amount' => ['required', 'numeric', 'gt:0'],
            'payments.*.reference_number' => ['nullable', 'string', 'max:100'],
            'payments.*.gift_card_code' => ['nullable', 'string', 'max:40'],
        ], [
            'customer_id.required' => 'Selecciona un cliente para registrar el apartado.',
        ]);

        $warehouse = Warehouse::findOrFail((int) $validated['warehouse_id']);
        $branchId = (int) ($validated['branch_id'] ?? $warehouse->branch_id);
        $userId = $request->user()?->id;

        $groupedItems = collect($validated['items'])
            ->groupBy('variant_id')
            ->map(function ($group, $variantId) {
                $first = $group->first();
                return [
                    'variant_id' => (int) $variantId,
                    'quantity' => (int) $group->sum('quantity'),
                    'unit_price' => $first['unit_price'] ?? null,
                ];
            })->values();

        $layaway = DB::transaction(function () use ($validated, $warehouse, $branchId, $groupedItems, $userId, $request) {
            $customer = Customer::with('person:id,first_name,last_name')->lockForUpdate()->findOrFail((int) $validated['customer_id']);

            $openSession = CashRegisterSession::where('status', 'open')
                ->whereHas('cash_register', fn ($q) => $q->where('branch_id', $branchId))
                ->orderByDesc('id')
                ->first();

            $totalAmount = 0.0;
            $preparedItems = [];

            foreach ($groupedItems as $row) {
                $variant = ProductVariant::findOrFail($row['variant_id']);
                $qty = $row['quantity'];

                $inv = Inventory::where('warehouse_id', $warehouse->id)
                    ->where('variant_id', $variant->id)
                    ->lockForUpdate()
                    ->first();

                $available = $inv ? max(0, (int) $inv->quantity_on_hand - (int) $inv->quantity_reserved) : 0;
                if ($available < $qty) {
                    throw ValidationException::withMessages([
                        'items' => ["Stock disponible insuficiente para {$variant->sku} (disponible: {$available}, solicitado: {$qty})."],
                    ]);
                }

                $unitPrice = ($row['unit_price'] !== null && $row['unit_price'] !== '')
                    ? round((float) $row['unit_price'], 2)
                    : round((float) $variant->base_price, 2);

                $lineTotal = round($qty * $unitPrice, 2);
                $totalAmount = round($totalAmount + $lineTotal, 2);

                $preparedItems[] = [
                    'inventory' => $inv,
                    'variant' => $variant,
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'line_total' => $lineTotal,
                ];
            }

            if ($totalAmount <= 0) {
                throw ValidationException::withMessages(['items' => ['El monto total del apartado debe ser mayor a Bs. 0.00.']]);
            }

            $processedPayments = $this->processIncomingPayments($validated['payments'], $customer, $totalAmount, true);
            $paidAmount = $processedPayments['total_paid'];

            $minDepositPct = max(0.0, (float) $this->settingsService->get('layaway_min_deposit_percent', $branchId, 0));
            if ($minDepositPct > 0) {
                $minRequired = round($totalAmount * ($minDepositPct / 100), 2);
                if ($paidAmount + 0.01 < $minRequired) {
                    throw ValidationException::withMessages([
                        'payments' => ["Según la configuración, el adelanto mínimo es del {$minDepositPct}% (Bs. {$minRequired})."],
                    ]);
                }
            }

            $defaultDays = (int) $this->settingsService->get('default_layaway_days', $branchId, 15);

            $expiresAt = !empty($validated['expires_at'])
                ? Carbon::parse($validated['expires_at'])->endOfDay()
                : now()->addDays(max(1, $defaultDays))->endOfDay();

            $layawayNumber = CodeGenerator::next('layaways', 'RES-', 5, 'layaway_number');

            $layaway = Layaway::create([
                'layaway_number' => $layawayNumber,
                'branch_id' => $branchId,
                'warehouse_id' => $warehouse->id,
                'customer_id' => $customer->id,
                'seller_employee_id' => !empty($validated['seller_employee_id']) ? (int) $validated['seller_employee_id'] : null,
                'total_amount' => $totalAmount,
                'paid_amount' => $paidAmount,
                'status' => 'active',
                'expires_at' => $expiresAt,
                'notes' => !empty($validated['notes']) ? trim((string) $validated['notes']) : null,
            ]);

            foreach ($preparedItems as $item) {
                LayawayItem::create([
                    'layaway_id' => $layaway->id,
                    'variant_id' => $item['variant']->id,
                    'quantity' => $item['quantity'],
                    'unit_price' => $item['unit_price'],
                    'line_total' => $item['line_total'],
                ]);

                $inv = $item['inventory'];
                $inv->quantity_reserved = (int) $inv->quantity_reserved + $item['quantity'];
                $inv->updated_at = now();
                $inv->save();
            }

            foreach ($processedPayments['payments'] as $p) {
                LayawayPayment::create([
                    'layaway_id' => $layaway->id,
                    'payment_method_id' => $p['payment_method_id'],
                    'cash_register_session_id' => $openSession?->id,
                    'amount' => $p['amount'],
                    'reference_number' => $p['reference_number'],
                    'received_by_user_id' => $userId,
                    'paid_at' => now(),
                ]);
            }

            $this->logAudit($request, $layaway->id, $branchId, 'INSERT', null, [
                'layaway_number' => $layaway->layaway_number,
                'total_amount' => $totalAmount,
                'paid_amount' => $paidAmount,
            ]);

            return $layaway->fresh([
                'branch:id,code,name',
                'warehouse:id,code,name',
                'customer.person:id,first_name,last_name,document_number,phone',
                'employee.person:id,first_name,last_name',
                'sale:id,sale_number',
                'layaway_items.product_variant.product:id,name',
                'layaway_payments.payment_method:id,code,name,method_type',
            ]);
        });

        return $this->success([
            'layaway' => $this->formatLayaway($layaway),
            'stats' => $this->buildStats(),
        ], 'Apartado registrado y stock reservado', 201);
    }

    public function addPayment(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'payments' => ['required', 'array', 'min:1'],
            'payments.*.payment_method_id' => ['required', 'integer', 'exists:payment_methods,id'],
            'payments.*.amount' => ['required', 'numeric', 'gt:0'],
            'payments.*.reference_number' => ['nullable', 'string', 'max:100'],
            'payments.*.gift_card_code' => ['nullable', 'string', 'max:40'],
        ]);

        $userId = $request->user()?->id;

        $layaway = DB::transaction(function () use ($id, $validated, $userId, $request) {
            $layaway = Layaway::with(['layaway_items.product_variant', 'customer.person'])
                ->lockForUpdate()
                ->findOrFail($id);

            if ($layaway->status !== 'active') {
                throw ValidationException::withMessages([
                    'status' => ['Solo se pueden registrar abonos en apartados activos.'],
                ]);
            }

            $customer = Customer::lockForUpdate()->findOrFail($layaway->customer_id);
            $remaining = round((float) $layaway->total_amount - (float) $layaway->paid_amount, 2);

            $processed = $this->processIncomingPayments($validated['payments'], $customer, $remaining, false);
            $addedAmount = $processed['total_paid'];

            $openSession = CashRegisterSession::where('status', 'open')
                ->whereHas('cash_register', fn ($q) => $q->where('branch_id', $layaway->branch_id))
                ->orderByDesc('id')
                ->first();

            foreach ($processed['payments'] as $p) {
                LayawayPayment::create([
                    'layaway_id' => $layaway->id,
                    'payment_method_id' => $p['payment_method_id'],
                    'cash_register_session_id' => $openSession?->id,
                    'amount' => $p['amount'],
                    'reference_number' => $p['reference_number'],
                    'received_by_user_id' => $userId,
                    'paid_at' => now(),
                ]);
            }

            $newPaid = round((float) $layaway->paid_amount + $addedAmount, 2);
            $layaway->paid_amount = min((float) $layaway->total_amount, $newPaid);

            // Si completó el saldo -> liquidar y convertir a Venta real
            if ($layaway->paid_amount + 0.01 >= (float) $layaway->total_amount) {
                $customerName = trim(($layaway->customer?->person?->first_name ?? '') . ' ' . ($layaway->customer?->person?->last_name ?? '')) ?: 'CLIENTE';
                $saleNumber = CodeGenerator::next('sales', 'VTA-', 5, 'sale_number');

                $sale = Sale::create([
                    'sale_number' => $saleNumber,
                    'branch_id' => $layaway->branch_id,
                    'warehouse_id' => $layaway->warehouse_id,
                    'cash_register_session_id' => $openSession?->id,
                    'customer_id' => $layaway->customer_id,
                    'customer_name_snapshot' => mb_substr($customerName, 0, 200),
                    'customer_tax_id_snapshot' => $layaway->customer?->person?->document_number,
                    'seller_employee_id' => $layaway->seller_employee_id,
                    'sale_channel' => 'pos',
                    'status' => 'completed',
                    'subtotal' => $layaway->total_amount,
                    'discount_total' => 0,
                    'tax_total' => 0,
                    'total_amount' => $layaway->total_amount,
                    'currency_code' => 'BOB',
                    'notes' => "Liquidación de apartado {$layaway->layaway_number}",
                    'sold_at' => now(),
                ]);

                foreach ($layaway->layaway_items as $li) {
                    $inv = Inventory::where('warehouse_id', $layaway->warehouse_id)
                        ->where('variant_id', $li->variant_id)
                        ->lockForUpdate()
                        ->first();

                    if ($inv) {
                        $inv->quantity_reserved = max(0, (int) $inv->quantity_reserved - (int) $li->quantity);
                        $inv->updated_at = now();
                        $inv->save();
                    }

                    SaleItem::create([
                        'sale_id' => $sale->id,
                        'variant_id' => $li->variant_id,
                        'quantity' => $li->quantity,
                        'unit_price' => $li->unit_price,
                        'unit_cost_snapshot' => round((float) ($li->product_variant?->cost_price ?? 0), 2),
                        'discount_amount' => 0,
                        'tax_amount' => 0,
                        'line_total' => $li->line_total,
                    ]);

                    $this->inventoryService->applyMovement(
                        warehouseId: $layaway->warehouse_id,
                        variantId: $li->variant_id,
                        movementType: 'sale_out',
                        signedQuantity: -(int) $li->quantity,
                        unitCost: (float) ($li->product_variant?->cost_price ?? 0),
                        referenceType: 'sale',
                        referenceId: $sale->id,
                        notes: mb_substr("Entrega apartado {$layaway->layaway_number} -> {$sale->sale_number}", 0, 255),
                        userId: $userId,
                        ipAddress: $request->ip(),
                        userAgent: $request->userAgent(),
                        branchId: $layaway->branch_id
                    );
                }

                $allPayments = LayawayPayment::where('layaway_id', $layaway->id)->get();
                foreach ($allPayments as $lp) {
                    SalePayment::create([
                        'sale_id' => $sale->id,
                        'payment_method_id' => $lp->payment_method_id,
                        'amount' => $lp->amount,
                        'reference_number' => $lp->reference_number,
                        'paid_at' => $lp->paid_at,
                    ]);
                }

                // Puntos de fidelidad configurables desde system_settings al completar el apartado
                $loyaltyEnabled = (bool) $this->settingsService->get('loyalty_enabled', $layaway->branch_id, true);
                $amountPerPoint = max(0.01, (float) $this->settingsService->get('loyalty_amount_per_point', $layaway->branch_id, 10));
                if ($loyaltyEnabled && (float) $layaway->total_amount >= $amountPerPoint) {
                    $earnedPoints = (int) floor((float) $layaway->total_amount / $amountPerPoint);
                    if ($earnedPoints > 0) {
                        $customer->loyalty_points = (int) $customer->loyalty_points + $earnedPoints;
                        $customer->save();

                        LoyaltyTransaction::create([
                            'customer_id' => $customer->id,
                            'sale_id' => $sale->id,
                            'points_delta' => $earnedPoints,
                            'balance_after' => $customer->loyalty_points,
                            'reason' => "Liquidación apartado {$layaway->layaway_number}",
                        ]);
                    }
                }

                // Comisión al vendedor si está activado en system_settings
                $autoCommissions = (bool) $this->settingsService->get('auto_calculate_commissions', $layaway->branch_id, true);
                if ($autoCommissions && $layaway->seller_employee_id) {
                    $emp = Employee::find($layaway->seller_employee_id);
                    if ($emp && (float) $emp->commission_rate > 0) {
                        $commAmt = round((float) $layaway->total_amount * ((float) $emp->commission_rate / 100), 2);
                        if ($commAmt > 0) {
                            EmployeeCommission::create([
                                'employee_id' => $emp->id,
                                'sale_id' => $sale->id,
                                'commission_base' => $layaway->total_amount,
                                'commission_rate' => $emp->commission_rate,
                                'commission_amount' => $commAmt,
                                'status' => 'pending',
                            ]);
                        }
                    }
                }

                $layaway->sale_id = $sale->id;
                $layaway->status = 'completed';
                $layaway->completed_at = now();
            }

            $layaway->save();

            return $layaway->fresh([
                'branch:id,code,name',
                'warehouse:id,code,name',
                'customer.person:id,first_name,last_name,document_number,phone,email',
                'employee.person:id,first_name,last_name',
                'sale:id,sale_number,sold_at,total_amount',
                'layaway_items.product_variant.product:id,name,sku_prefix',
                'layaway_payments.payment_method:id,code,name,method_type',
                'layaway_payments.user.person:id,first_name,last_name',
            ]);
        });

        $msg = $layaway->status === 'completed'
            ? "Apartado liquidado y convertido en venta {$layaway->sale?->sale_number}"
            : 'Abono registrado correctamente';

        return $this->success([
            'layaway' => $this->formatLayaway($layaway),
            'stats' => $this->buildStats(),
        ], $msg);
    }

    public function extend(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'expires_at' => ['required', 'date', 'after_or_equal:today'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $layaway = Layaway::findOrFail($id);
        if ($layaway->status !== 'active') {
            return $this->error('Solo se puede extender el plazo de apartados activos.', 422);
        }

        $old = ['expires_at' => $layaway->expires_at?->toIso8601String(), 'notes' => $layaway->notes];
        $layaway->expires_at = Carbon::parse($validated['expires_at'])->endOfDay();
        if (array_key_exists('notes', $validated)) {
            $layaway->notes = $validated['notes'] ? trim((string) $validated['notes']) : null;
        }
        $layaway->save();

        $this->logAudit($request, $layaway->id, $layaway->branch_id, 'UPDATE', $old, [
            'expires_at' => $layaway->expires_at->toIso8601String(),
        ]);

        return $this->success([
            'layaway' => $this->formatLayaway($layaway->fresh([
                'branch:id,code,name',
                'warehouse:id,code,name',
                'customer.person:id,first_name,last_name,document_number,phone',
                'employee.person:id,first_name,last_name',
                'sale:id,sale_number',
                'layaway_items.product_variant.product:id,name',
                'layaway_payments.payment_method:id,code,name,method_type',
            ])),
            'stats' => $this->buildStats(),
        ], 'Plazo del apartado extendido correctamente');
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'refund_to_store_credit' => ['nullable', 'boolean'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $refundToCredit = (bool) ($validated['refund_to_store_credit'] ?? false);

        $layaway = DB::transaction(function () use ($id, $refundToCredit, $validated, $request) {
            $layaway = Layaway::with('layaway_items')->lockForUpdate()->findOrFail($id);

            if ($layaway->status !== 'active') {
                throw ValidationException::withMessages([
                    'status' => ['Solo se pueden cancelar apartados activos.'],
                ]);
            }

            foreach ($layaway->layaway_items as $li) {
                $inv = Inventory::where('warehouse_id', $layaway->warehouse_id)
                    ->where('variant_id', $li->variant_id)
                    ->lockForUpdate()
                    ->first();

                if ($inv) {
                    $inv->quantity_reserved = max(0, (int) $inv->quantity_reserved - (int) $li->quantity);
                    $inv->updated_at = now();
                    $inv->save();
                }
            }

            if ($refundToCredit && (float) $layaway->paid_amount > 0) {
                $customer = Customer::lockForUpdate()->findOrFail($layaway->customer_id);
                $customer->store_credit = round((float) $customer->store_credit + (float) $layaway->paid_amount, 2);
                $customer->save();
            }

            $layaway->status = 'cancelled';
            $layaway->cancelled_at = now();
            if (!empty($validated['reason'])) {
                $prefix = $layaway->notes ? $layaway->notes . "\n" : '';
                $layaway->notes = mb_substr($prefix . 'Cancelación: ' . trim((string) $validated['reason']), 0, 1000);
            }
            $layaway->save();

            $this->logAudit($request, $layaway->id, $layaway->branch_id, 'UPDATE', ['status' => 'active'], [
                'status' => 'cancelled',
                'refund_to_store_credit' => $refundToCredit,
                'refunded_amount' => $refundToCredit ? (float) $layaway->paid_amount : 0,
            ]);

            return $layaway->fresh([
                'branch:id,code,name',
                'warehouse:id,code,name',
                'customer.person:id,first_name,last_name,document_number,phone',
                'employee.person:id,first_name,last_name',
                'sale:id,sale_number',
                'layaway_items.product_variant.product:id,name',
                'layaway_payments.payment_method:id,code,name,method_type',
            ]);
        });

        $msg = $refundToCredit
            ? 'Apartado cancelado, stock liberado y adelanto abonado a Crédito en Tienda del cliente'
            : 'Apartado cancelado y stock liberado';

        return $this->success([
            'layaway' => $this->formatLayaway($layaway),
            'stats' => $this->buildStats(),
        ], $msg);
    }

    public function expireOverdue(Request $request): JsonResponse
    {
        $refundToCredit = (bool) $request->input('refund_to_store_credit', false);

        $count = DB::transaction(function () use ($refundToCredit, $request) {
            $overdue = Layaway::with('layaway_items')
                ->where('status', 'active')
                ->where('expires_at', '<', now())
                ->lockForUpdate()
                ->get();

            foreach ($overdue as $layaway) {
                foreach ($layaway->layaway_items as $li) {
                    $inv = Inventory::where('warehouse_id', $layaway->warehouse_id)
                        ->where('variant_id', $li->variant_id)
                        ->lockForUpdate()
                        ->first();
                    if ($inv) {
                        $inv->quantity_reserved = max(0, (int) $inv->quantity_reserved - (int) $li->quantity);
                        $inv->updated_at = now();
                        $inv->save();
                    }
                }

                if ($refundToCredit && (float) $layaway->paid_amount > 0) {
                    $customer = Customer::lockForUpdate()->find($layaway->customer_id);
                    if ($customer) {
                        $customer->store_credit = round((float) $customer->store_credit + (float) $layaway->paid_amount, 2);
                        $customer->save();
                    }
                }

                $layaway->status = 'expired';
                $layaway->save();

                $this->logAudit($request, $layaway->id, $layaway->branch_id, 'UPDATE', ['status' => 'active'], [
                    'status' => 'expired',
                    'released_stock' => true,
                ]);
            }

            return $overdue->count();
        });

        return $this->success([
            'expired_count' => $count,
            'stats' => $this->buildStats(),
        ], $count > 0 ? "{$count} apartado(s) vencido(s) liberados correctamente" : 'No había apartados vencidos por liberar');
    }

    private function processIncomingPayments(array $rawPayments, Customer $customer, float $limitAmount, bool $strictlyLessThanLimit): array
    {
        $methodIds = collect($rawPayments)->pluck('payment_method_id')->unique()->all();
        $methodsById = PaymentMethod::whereIn('id', $methodIds)->get()->keyBy('id');

        $totalPaid = 0.0;
        $storeCreditUsed = 0.0;
        $list = [];

        foreach ($rawPayments as $pRow) {
            $pm = $methodsById->get((int) $pRow['payment_method_id']);
            if (!$pm) {
                throw ValidationException::withMessages(['payments' => ['Método de pago inválido.']]);
            }

            $amt = round((float) $pRow['amount'], 2);
            $ref = !empty($pRow['reference_number']) ? trim((string) $pRow['reference_number']) : null;

            if ($pm->method_type === 'store_credit') {
                $storeCreditUsed = round($storeCreditUsed + $amt, 2);
            } elseif ($pm->method_type === 'gift_card') {
                $gcCode = strtoupper(trim((string) ($pRow['gift_card_code'] ?? $ref ?? '')));
                if ($gcCode === '') {
                    throw ValidationException::withMessages(['payments' => ['Ingresa el código de la Gift Card en referencia.']]);
                }
                $gc = GiftCard::whereRaw('UPPER(code) = ?', [$gcCode])->lockForUpdate()->first();
                if (!$gc || $gc->status !== 'active') {
                    throw ValidationException::withMessages(['payments' => ["La Gift Card {$gcCode} no existe o no está activa."]]);
                }
                if ($gc->expires_at && now()->gt($gc->expires_at)) {
                    throw ValidationException::withMessages(['payments' => ["La Gift Card {$gcCode} ya expiró."]]);
                }
                if ((float) $gc->current_balance + 0.01 < $amt) {
                    throw ValidationException::withMessages(['payments' => ["Saldo insuficiente en Gift Card {$gcCode} (disponible: Bs. {$gc->current_balance})."]]);
                }
                $gc->current_balance = max(0.0, round((float) $gc->current_balance - $amt, 2));
                if ($gc->current_balance <= 0) {
                    $gc->status = 'depleted';
                }
                $gc->save();

                GiftCardTransaction::create([
                    'gift_card_id' => $gc->id,
                    'sale_id' => null,
                    'transaction_type' => 'redeem',
                    'amount_delta' => -$amt,
                    'balance_after' => $gc->current_balance,
                ]);

                $ref = $gc->code;
            }

            $totalPaid = round($totalPaid + $amt, 2);
            $list[] = [
                'payment_method_id' => $pm->id,
                'amount' => $amt,
                'reference_number' => $ref,
            ];
        }

        if ($strictlyLessThanLimit && $totalPaid >= $limitAmount) {
            throw ValidationException::withMessages([
                'payments' => ["El adelanto (Bs. {$totalPaid}) cubre o supera el total (Bs. {$limitAmount}). Para cobrar el 100% de inmediato, registra una venta directa en POS."],
            ]);
        }

        if (!$strictlyLessThanLimit && $totalPaid - 0.01 > $limitAmount) {
            throw ValidationException::withMessages([
                'payments' => ["El abono (Bs. {$totalPaid}) supera el saldo pendiente (Bs. {$limitAmount})."],
            ]);
        }

        if ($storeCreditUsed > 0) {
            if ((float) $customer->store_credit + 0.01 < $storeCreditUsed) {
                throw ValidationException::withMessages([
                    'payments' => ["Crédito en tienda insuficiente (disponible: Bs. {$customer->store_credit})."],
                ]);
            }
            $customer->store_credit = max(0.0, round((float) $customer->store_credit - $storeCreditUsed, 2));
            $customer->save();
        }

        return [
            'total_paid' => $totalPaid,
            'payments' => $list,
        ];
    }

    private function formatLayaway(Layaway $l): array
    {
        $now = now();
        $isOverdue = $l->status === 'active' && $l->expires_at && $now->gt($l->expires_at);
        $daysRemaining = $l->expires_at ? (int) $now->diffInDays($l->expires_at, false) : null;
        $total = (float) $l->total_amount;
        $paid = (float) $l->paid_amount;
        $balance = max(0.0, round($total - $paid, 2));
        $progress = $total > 0 ? min(100, round(($paid / $total) * 100, 1)) : 0;

        return [
            'id' => $l->id,
            'layaway_number' => $l->layaway_number,
            'branch_id' => $l->branch_id,
            'branch' => $l->branch ? ['id' => $l->branch->id, 'code' => $l->branch->code, 'name' => $l->branch->name] : null,
            'warehouse_id' => $l->warehouse_id,
            'warehouse' => $l->warehouse ? ['id' => $l->warehouse->id, 'code' => $l->warehouse->code, 'name' => $l->warehouse->name] : null,
            'customer_id' => $l->customer_id,
            'customer' => $l->customer ? [
                'id' => $l->customer->id,
                'customer_code' => $l->customer->customer_code,
                'store_credit' => (float) ($l->customer->store_credit ?? 0),
                'full_name' => trim(($l->customer->person?->first_name ?? '') . ' ' . ($l->customer->person?->last_name ?? '')) ?: $l->customer->customer_code,
                'phone' => $l->customer->person?->phone,
                'document_number' => $l->customer->person?->document_number,
            ] : null,
            'seller_employee_id' => $l->seller_employee_id,
            'seller_name' => $l->employee
                ? trim(($l->employee->person?->first_name ?? '') . ' ' . ($l->employee->person?->last_name ?? ''))
                : null,
            'sale_id' => $l->sale_id,
            'sale_number' => $l->sale?->sale_number,
            'total_amount' => $total,
            'paid_amount' => $paid,
            'balance_due' => $balance,
            'progress_percent' => $progress,
            'status' => $l->status,
            'is_overdue' => $isOverdue,
            'days_remaining' => $daysRemaining,
            'expires_at' => $l->expires_at?->toIso8601String(),
            'completed_at' => $l->completed_at?->toIso8601String(),
            'cancelled_at' => $l->cancelled_at?->toIso8601String(),
            'notes' => $l->notes,
            'created_at' => $l->created_at?->toIso8601String(),
            'items' => $l->layaway_items->map(fn (LayawayItem $li) => [
                'id' => $li->id,
                'variant_id' => $li->variant_id,
                'sku' => $li->product_variant?->sku,
                'variant_label' => $li->product_variant?->variant_label ?: 'Estándar',
                'product_name' => $li->product_variant?->product?->name ?? 'Producto',
                'quantity' => (int) $li->quantity,
                'unit_price' => (float) $li->unit_price,
                'line_total' => (float) $li->line_total,
            ])->values()->all(),
            'payments' => $l->layaway_payments->map(fn (LayawayPayment $lp) => [
                'id' => $lp->id,
                'payment_method_id' => $lp->payment_method_id,
                'payment_method_name' => $lp->payment_method?->name ?? 'Pago',
                'method_type' => $lp->payment_method?->method_type,
                'amount' => (float) $lp->amount,
                'reference_number' => $lp->reference_number,
                'received_by' => $lp->user
                    ? trim(($lp->user->person?->first_name ?? '') . ' ' . ($lp->user->person?->last_name ?? ''))
                    : null,
                'paid_at' => $lp->paid_at?->toIso8601String(),
            ])->values()->all(),
        ];
    }

    private function buildStats(): array
    {
        $activeQuery = Layaway::where('status', 'active');
        $activeCount = (clone $activeQuery)->count();
        $overdueCount = (clone $activeQuery)->where('expires_at', '<', now())->count();
        $totalReservedValue = round((float) (clone $activeQuery)->sum('total_amount'), 2);
        $totalCollectedActive = round((float) (clone $activeQuery)->sum('paid_amount'), 2);
        $totalBalanceDue = max(0.0, round($totalReservedValue - $totalCollectedActive, 2));
        $completedCount = Layaway::where('status', 'completed')->count();

        $activeGiftCards = GiftCard::where('status', 'active')
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>=', now()));

        return [
            'active_count' => $activeCount,
            'overdue_count' => $overdueCount,
            'total_reserved_value' => $totalReservedValue,
            'total_collected_active' => $totalCollectedActive,
            'total_balance_due' => $totalBalanceDue,
            'completed_count' => $completedCount,
            'active_gift_cards_count' => (clone $activeGiftCards)->count(),
            'active_gift_cards_balance' => round((float) (clone $activeGiftCards)->sum('current_balance'), 2),
        ];
    }

    private function logAudit(Request $request, int $entityId, ?int $branchId, string $action, ?array $old, ?array $new): void
    {
        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $branchId,
            'entity_table' => 'layaways',
            'entity_id' => $entityId,
            'action' => $action,
            'old_values' => $old,
            'new_values' => $new,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
        ]);
    }
}
