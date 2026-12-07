<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\CashRegisterSession;
use App\Models\Customer;
use App\Models\Employee;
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
use App\Models\Warehouse;
use App\Services\Admin\InventoryService;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class LayawayGiftCardController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly InventoryService $inventoryService)
    {
    }

    public function meta(): JsonResponse
    {
        $branches = Branch::with(['warehouses' => fn ($q) => $q->where('is_active', true)->orderByDesc('is_default')->orderBy('id')])
            ->where('is_active', true)
            ->orderByDesc('is_main')
            ->orderBy('id')
            ->get()
            ->map(fn (Branch $b) => [
                'id' => $b->id,
                'code' => $b->code,
                'name' => $b->name,
                'city' => $b->city,
                'address_line' => $b->address_line,
                'phone' => $b->phone,
                'is_main' => (bool) $b->is_main,
                'warehouses' => $b->warehouses->map(fn (Warehouse $w) => [
                    'id' => $w->id,
                    'code' => $w->code,
                    'name' => $w->name,
                    'is_default' => (bool) $w->is_default,
                ])->values(),
            ])->values();

        $paymentMethods = PaymentMethod::where('is_active', true)->orderBy('id')->get();

        $employees = Employee::with(['person:id,first_name,last_name', 'job_position:id,name'])
            ->where('employment_status', 'active')
            ->orderBy('id')
            ->get()
            ->map(fn (Employee $e) => [
                'id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name' => trim(($e->person?->first_name ?? '') . ' ' . ($e->person?->last_name ?? '')) ?: $e->employee_code,
                'job_position' => $e->job_position?->name,
            ])->values();

        $customers = Customer::with('person:id,first_name,last_name,phone,document_number')
            ->where('is_active', true)
            ->orderByDesc('id')
            ->limit(250)
            ->get()
            ->map(fn (Customer $c) => [
                'id' => $c->id,
                'customer_code' => $c->customer_code,
                'full_name' => trim(($c->person?->first_name ?? '') . ' ' . ($c->person?->last_name ?? '')) ?: $c->customer_code,
                'phone' => $c->person?->phone,
                'document_number' => $c->person?->document_number,
                'store_credit' => (float) $c->store_credit,
                'customer_tier' => $c->customer_tier,
            ])->values();

        return $this->success([
            'branches' => $branches,
            'payment_methods' => $paymentMethods,
            'employees' => $employees,
            'customers' => $customers,
        ], 'Metadatos de apartados y gift cards obtenidos');
    }

    public function warehouseCatalog(Request $request): JsonResponse
    {
        $warehouseId = (int) $request->query('warehouse_id', 0);
        if ($warehouseId <= 0) {
            return $this->success([], 'Sin almacén seleccionado');
        }

        $rows = Inventory::with('product_variant.product:id,name,sku_prefix,is_active')
            ->where('warehouse_id', $warehouseId)
            ->whereRaw('(quantity_on_hand - quantity_reserved) > 0')
            ->orderBy('id')
            ->get()
            ->filter(fn (Inventory $inv) => $inv->product_variant && $inv->product_variant->is_active)
            ->map(function (Inventory $inv) {
                $v = $inv->product_variant;
                return [
                    'variant_id' => $v->id,
                    'sku' => $v->sku,
                    'product_name' => $v->product?->name ?? 'Producto',
                    'variant_label' => $v->variant_label ?: 'Estándar',
                    'base_price' => (float) $v->base_price,
                    'available' => max(0, (int) $inv->quantity_on_hand - (int) $inv->quantity_reserved),
                ];
            })
            ->values();

        return $this->success($rows, 'Catálogo con stock disponible obtenido');
    }

    // =========================================================================
    // APARTADOS / RESERVAS
    // =========================================================================

    public function indexLayaways(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $status = trim((string) $request->query('status', ''));
        $expiryFilter = trim((string) $request->query('expiry_filter', ''));

        $now = Carbon::now();

        $query = Layaway::with([
            'branch:id,code,name,city,address_line,phone',
            'warehouse:id,code,name',
            'customer.person:id,first_name,last_name,phone,document_number',
            'employee.person:id,first_name,last_name',
            'sale:id,sale_number',
            'layaway_items.product_variant.product:id,name',
            'layaway_payments.payment_method:id,code,name,method_type',
        ])->orderByDesc('id');

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(layaway_number) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(notes, \'\')) LIKE ?', [$needle])
                    ->orWhereHas('customer.person', fn ($pq) => $pq
                        ->whereRaw('LOWER(first_name) LIKE ?', [$needle])
                        ->orWhereRaw('LOWER(last_name) LIKE ?', [$needle])
                        ->orWhereRaw('LOWER(COALESCE(phone, \'\')) LIKE ?', [$needle])
                        ->orWhereRaw('LOWER(COALESCE(document_number, \'\')) LIKE ?', [$needle]))
                    ->orWhereHas('layaway_items.product_variant', fn ($vq) => $vq->whereRaw('LOWER(sku) LIKE ?', [$needle]));
            });
        }

        if ($branchId !== null && $branchId !== '' && $branchId !== 'all') {
            $query->where('branch_id', (int) $branchId);
        }

        if ($status !== '' && $status !== 'all') {
            $query->where('status', $status);
        }

        if ($expiryFilter === 'overdue') {
            $query->where('status', 'active')->where('expires_at', '<', $now);
        } elseif ($expiryFilter === 'expiring_soon') {
            $query->where('status', 'active')
                ->where('expires_at', '>=', $now)
                ->where('expires_at', '<=', (clone $now)->addDays(3)->endOfDay());
        }

        $layaways = $query->limit(200)->get();

        $items = $layaways->map(fn (Layaway $l) => $this->formatLayaway($l, $now))->values();

        // KPIs globales sobre apartados
        $all = Layaway::all();
        $activeRows = $all->where('status', 'active');
        $overdueActive = $activeRows->filter(fn (Layaway $l) => $l->expires_at && $now->gt($l->expires_at))->count();
        $expiringSoon = $activeRows->filter(function (Layaway $l) use ($now) {
            if (!$l->expires_at) {
                return false;
            }
            return $l->expires_at >= $now && $l->expires_at <= (clone $now)->addDays(3)->endOfDay();
        })->count();

        $totalCommitted = round((float) $activeRows->sum('total_amount'), 2);
        $totalPaidActive = round((float) $activeRows->sum('paid_amount'), 2);
        $totalBalanceDue = max(0.0, round($totalCommitted - $totalPaidActive, 2));

        return $this->success([
            'items' => $items,
            'stats' => [
                'total' => $all->count(),
                'active' => $activeRows->count(),
                'completed' => $all->where('status', 'completed')->count(),
                'expired' => $all->where('status', 'expired')->count(),
                'cancelled' => $all->where('status', 'cancelled')->count(),
                'overdue_active' => $overdueActive,
                'expiring_soon' => $expiringSoon,
                'total_committed' => $totalCommitted,
                'total_paid' => $totalPaidActive,
                'total_balance_due' => $totalBalanceDue,
            ],
        ], 'Apartados obtenidos');
    }

    public function showLayaway(string $id): JsonResponse
    {
        $layaway = Layaway::with([
            'branch:id,code,name,city,address_line,phone',
            'warehouse:id,code,name',
            'customer.person:id,first_name,last_name,phone,email,document_number',
            'employee.person:id,first_name,last_name',
            'sale:id,sale_number,total_amount,sold_at',
            'layaway_items.product_variant.product:id,name,sku_prefix',
            'layaway_payments.payment_method:id,code,name,method_type',
            'layaway_payments.user:id,username',
        ])->findOrFail($id);

        return $this->success($this->formatLayaway($layaway, Carbon::now(), true), 'Detalle de apartado obtenido');
    }

    public function storeLayaway(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'warehouse_id' => ['required', 'integer', 'exists:warehouses,id'],
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'seller_employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'expires_at' => ['nullable', 'date'],
            'discount_total' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'integer', 'exists:product_variants,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:9999'],
            'items.*.unit_price' => ['nullable', 'numeric', 'min:0'],
            'payments' => ['required', 'array', 'min:1'],
            'payments.*.payment_method_id' => ['required', 'integer', 'exists:payment_methods,id'],
            'payments.*.amount' => ['required', 'numeric', 'gt:0'],
            'payments.*.reference_number' => ['nullable', 'string', 'max:100'],
        ], [
            'customer_id.required' => 'Debes seleccionar un cliente para registrar el apartado.',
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
            })
            ->values();

        $layaway = DB::transaction(function () use ($validated, $warehouse, $branchId, $groupedItems, $userId, $request) {
            $customer = Customer::with('person:id,first_name,last_name')->lockForUpdate()->findOrFail((int) $validated['customer_id']);

            $openSession = CashRegisterSession::where('status', 'open')
                ->whereHas('cash_register', fn ($q) => $q->where('branch_id', $branchId))
                ->orderByDesc('id')
                ->first();

            $subtotal = 0.0;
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

                $unitPrice = $row['unit_price'] !== null
                    ? round((float) $row['unit_price'], 2)
                    : round((float) $variant->base_price, 2);

                $lineTotal = round($qty * $unitPrice, 2);
                $subtotal += $lineTotal;

                $preparedItems[] = [
                    'inventory' => $inv,
                    'variant' => $variant,
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'line_total' => $lineTotal,
                ];
            }

            $globalDiscount = round(max(0.0, (float) ($validated['discount_total'] ?? 0)), 2);
            $totalAmount = max(0.01, round($subtotal - $globalDiscount, 2));

            $paymentMethodIds = collect($validated['payments'])->pluck('payment_method_id')->unique()->all();
            $methodsById = PaymentMethod::whereIn('id', $paymentMethodIds)->get()->keyBy('id');

            $paidAmount = 0.0;
            $storeCreditUsed = 0.0;
            $paymentsList = [];

            foreach ($validated['payments'] as $pRow) {
                $pm = $methodsById->get((int) $pRow['payment_method_id']);
                if (!$pm) {
                    throw ValidationException::withMessages(['payments' => ['Método de pago inválido.']]);
                }
                $amt = round((float) $pRow['amount'], 2);
                if ($pm->method_type === 'store_credit') {
                    $storeCreditUsed += $amt;
                }
                $paidAmount = round($paidAmount + $amt, 2);
                $paymentsList[] = [
                    'payment_method_id' => $pm->id,
                    'amount' => $amt,
                    'reference_number' => !empty($pRow['reference_number']) ? trim((string) $pRow['reference_number']) : null,
                ];
            }

            if ($paidAmount >= $totalAmount) {
                throw ValidationException::withMessages([
                    'payments' => ["El adelanto (Bs. {$paidAmount}) cubre el 100% del total (Bs. {$totalAmount}). Regístrala en Ventas o POS."],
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

            $expiresAt = !empty($validated['expires_at'])
                ? Carbon::parse($validated['expires_at'])->endOfDay()
                : now()->addDays(15)->endOfDay();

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
                'notes' => !empty($validated['notes']) ? trim($validated['notes']) : null,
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

            foreach ($paymentsList as $p) {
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

            AuditLog::create([
                'user_id' => $userId,
                'branch_id' => $branchId,
                'entity_table' => 'layaways',
                'entity_id' => $layaway->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => [
                    'layaway_number' => $layaway->layaway_number,
                    'customer_id' => $customer->id,
                    'total_amount' => $totalAmount,
                    'paid_amount' => $paidAmount,
                ],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);

            return $layaway;
        });

        return $this->showLayaway((string) $layaway->id)->setStatusCode(201);
    }

    public function addLayawayPayment(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'payments' => ['required', 'array', 'min:1'],
            'payments.*.payment_method_id' => ['required', 'integer', 'exists:payment_methods,id'],
            'payments.*.amount' => ['required', 'numeric', 'gt:0'],
            'payments.*.reference_number' => ['nullable', 'string', 'max:100'],
        ]);

        $userId = $request->user()?->id;

        DB::transaction(function () use ($id, $validated, $userId, $request) {
            $layaway = Layaway::with(['layaway_items.product_variant', 'customer.person'])
                ->lockForUpdate()
                ->findOrFail($id);

            if ($layaway->status !== 'active') {
                throw ValidationException::withMessages([
                    'status' => ['Solo se pueden registrar abonos en apartados activos.'],
                ]);
            }

            $remaining = round((float) $layaway->total_amount - (float) $layaway->paid_amount, 2);
            $addedAmount = round(collect($validated['payments'])->sum('amount'), 2);

            if ($addedAmount - 0.01 > $remaining) {
                throw ValidationException::withMessages([
                    'payments' => ["El abono (Bs. {$addedAmount}) supera el saldo pendiente (Bs. {$remaining})."],
                ]);
            }

            $paymentMethodIds = collect($validated['payments'])->pluck('payment_method_id')->unique()->all();
            $methodsById = PaymentMethod::whereIn('id', $paymentMethodIds)->get()->keyBy('id');

            $storeCreditUsed = 0.0;
            foreach ($validated['payments'] as $pRow) {
                $pm = $methodsById->get((int) $pRow['payment_method_id']);
                if ($pm && $pm->method_type === 'store_credit') {
                    $storeCreditUsed += round((float) $pRow['amount'], 2);
                }
            }

            if ($storeCreditUsed > 0) {
                $lockedCustomer = Customer::lockForUpdate()->findOrFail($layaway->customer_id);
                if ((float) $lockedCustomer->store_credit + 0.01 < $storeCreditUsed) {
                    throw ValidationException::withMessages([
                        'payments' => ["Crédito en tienda insuficiente (disponible: Bs. {$lockedCustomer->store_credit})."],
                    ]);
                }
                $lockedCustomer->store_credit = max(0.0, round((float) $lockedCustomer->store_credit - $storeCreditUsed, 2));
                $lockedCustomer->save();
            }

            $openSession = CashRegisterSession::where('status', 'open')
                ->whereHas('cash_register', fn ($q) => $q->where('branch_id', $layaway->branch_id))
                ->orderByDesc('id')
                ->first();

            foreach ($validated['payments'] as $pRow) {
                LayawayPayment::create([
                    'layaway_id' => $layaway->id,
                    'payment_method_id' => (int) $pRow['payment_method_id'],
                    'cash_register_session_id' => $openSession?->id,
                    'amount' => round((float) $pRow['amount'], 2),
                    'reference_number' => !empty($pRow['reference_number']) ? trim((string) $pRow['reference_number']) : null,
                    'received_by_user_id' => $userId,
                    'paid_at' => now(),
                ]);
            }

            $newPaid = round((float) $layaway->paid_amount + $addedAmount, 2);
            $layaway->paid_amount = min((float) $layaway->total_amount, $newPaid);

            // Liquidación completa -> Venta + liberación de reserva + salida física de stock + puntos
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

                // Puntos de fidelidad (1 punto por cada Bs. 10)
                if ($layaway->customer_id && (float) $layaway->total_amount >= 10) {
                    $earned = (int) floor((float) $layaway->total_amount / 10);
                    if ($earned > 0) {
                        $cust = Customer::lockForUpdate()->find($layaway->customer_id);
                        if ($cust) {
                            $cust->loyalty_points = (int) $cust->loyalty_points + $earned;
                            $cust->save();
                            LoyaltyTransaction::create([
                                'customer_id' => $cust->id,
                                'sale_id' => $sale->id,
                                'points_delta' => $earned,
                                'balance_after' => $cust->loyalty_points,
                                'reason' => "Liquidación apartado {$layaway->layaway_number}",
                            ]);
                        }
                    }
                }

                $layaway->sale_id = $sale->id;
                $layaway->status = 'completed';
                $layaway->completed_at = now();
            }

            $layaway->save();

            AuditLog::create([
                'user_id' => $userId,
                'branch_id' => $layaway->branch_id,
                'entity_table' => 'layaways',
                'entity_id' => $layaway->id,
                'action' => 'UPDATE',
                'old_values' => null,
                'new_values' => [
                    'added_payment' => $addedAmount,
                    'paid_amount' => $layaway->paid_amount,
                    'status' => $layaway->status,
                    'sale_id' => $layaway->sale_id,
                ],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);
        });

        return $this->showLayaway($id);
    }

    public function extendLayaway(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'expires_at' => ['required', 'date', 'after_or_equal:today'],
            'reason' => ['nullable', 'string', 'max:400'],
        ]);

        $layaway = Layaway::findOrFail($id);
        if ($layaway->status !== 'active') {
            return $this->error('Solo puedes extender el plazo de apartados activos.', 422);
        }

        $oldDate = $layaway->expires_at?->toDateString();
        $newDate = Carbon::parse($validated['expires_at'])->endOfDay();

        $layaway->expires_at = $newDate;
        if (!empty($validated['reason'])) {
            $reason = trim($validated['reason']);
            $layaway->notes = trim(($layaway->notes ? $layaway->notes . "\n" : '') . "[PRÓRROGA hasta {$newDate->format('Y-m-d')}]: {$reason}");
        }
        $layaway->save();

        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $layaway->branch_id,
            'entity_table' => 'layaways',
            'entity_id' => $layaway->id,
            'action' => 'UPDATE',
            'old_values' => ['expires_at' => $oldDate],
            'new_values' => ['expires_at' => $newDate->toDateString()],
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
        ]);

        return $this->showLayaway($id);
    }

    public function cancelLayaway(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'refund_to_store_credit' => ['nullable', 'boolean'],
        ]);

        $refundToCredit = filter_var($validated['refund_to_store_credit'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $reason = trim($validated['reason']);

        DB::transaction(function () use ($id, $reason, $refundToCredit, $request) {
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
                $customer = Customer::lockForUpdate()->find($layaway->customer_id);
                if ($customer) {
                    $customer->store_credit = round((float) $customer->store_credit + (float) $layaway->paid_amount, 2);
                    $customer->save();
                }
            }

            $layaway->status = 'cancelled';
            $layaway->cancelled_at = now();
            $tag = $refundToCredit ? '[CANCELADA · ABONO A CRÉDITO EN TIENDA]' : '[CANCELADA]';
            $layaway->notes = trim(($layaway->notes ? $layaway->notes . "\n" : '') . "{$tag}: {$reason}");
            $layaway->save();

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $layaway->branch_id,
                'entity_table' => 'layaways',
                'entity_id' => $layaway->id,
                'action' => 'UPDATE',
                'old_values' => ['status' => 'active'],
                'new_values' => [
                    'status' => 'cancelled',
                    'reason' => $reason,
                    'refund_to_store_credit' => $refundToCredit,
                ],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);
        });

        return $this->showLayaway($id);
    }

    public function expireOverdueLayaways(Request $request): JsonResponse
    {
        $now = Carbon::now();

        $expiredCount = DB::transaction(function () use ($now, $request) {
            $overdue = Layaway::with('layaway_items')
                ->where('status', 'active')
                ->where('expires_at', '<', $now)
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

                $layaway->status = 'expired';
                $layaway->notes = trim(($layaway->notes ? $layaway->notes . "\n" : '') . '[VENCIDA]: Plazo expirado y stock liberado automáticamente.');
                $layaway->save();

                AuditLog::create([
                    'user_id' => $request->user()?->id,
                    'branch_id' => $layaway->branch_id,
                    'entity_table' => 'layaways',
                    'entity_id' => $layaway->id,
                    'action' => 'UPDATE',
                    'old_values' => ['status' => 'active'],
                    'new_values' => ['status' => 'expired'],
                    'ip_address' => $request->ip(),
                    'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
                ]);
            }

            return $overdue->count();
        });

        return $this->success(['expired_count' => $expiredCount], "Se procesaron {$expiredCount} apartado(s) vencido(s)");
    }

    // =========================================================================
    // GIFT CARDS / TARJETAS DE REGALO
    // =========================================================================

    public function indexGiftCards(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $status = trim((string) $request->query('status', ''));

        $query = GiftCard::with([
            'customer.person:id,first_name,last_name,phone',
            'branch:id,code,name',
            'user:id,username',
        ])->withCount('gift_card_transactions')->orderByDesc('id');

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(code) LIKE ?', [$needle])
                    ->orWhereHas('customer.person', fn ($pq) => $pq
                        ->whereRaw('LOWER(first_name) LIKE ?', [$needle])
                        ->orWhereRaw('LOWER(last_name) LIKE ?', [$needle]));
            });
        }

        if ($branchId !== null && $branchId !== '' && $branchId !== 'all') {
            $query->where('issued_branch_id', (int) $branchId);
        }

        if ($status !== '' && $status !== 'all') {
            $query->where('status', $status);
        }

        $cards = $query->limit(250)->get();
        $items = $cards->map(fn (GiftCard $gc) => $this->formatGiftCard($gc))->values();

        $all = GiftCard::all();
        $totalIssued = round((float) $all->sum('initial_balance'), 2);
        $totalCurrent = round((float) $all->where('status', '!=', 'cancelled')->sum('current_balance'), 2);
        $totalRedeemed = max(0.0, round($totalIssued - $totalCurrent, 2));

        return $this->success([
            'items' => $items,
            'stats' => [
                'total' => $all->count(),
                'active' => $all->where('status', 'active')->count(),
                'depleted' => $all->where('status', 'depleted')->count(),
                'expired' => $all->where('status', 'expired')->count(),
                'cancelled' => $all->where('status', 'cancelled')->count(),
                'total_issued_amount' => $totalIssued,
                'total_current_balance' => $totalCurrent,
                'total_redeemed_amount' => $totalRedeemed,
            ],
        ], 'Gift Cards obtenidas');
    }

    public function showGiftCard(string $id): JsonResponse
    {
        $gc = GiftCard::with([
            'customer.person:id,first_name,last_name,phone,email',
            'branch:id,code,name',
            'user:id,username',
            'gift_card_transactions.sale:id,sale_number',
        ])->findOrFail($id);

        $data = $this->formatGiftCard($gc);
        $data['transactions'] = $gc->gift_card_transactions
            ->sortByDesc('id')
            ->values()
            ->map(fn (GiftCardTransaction $tx) => [
                'id' => $tx->id,
                'transaction_type' => $tx->transaction_type,
                'amount_delta' => (float) $tx->amount_delta,
                'balance_after' => (float) $tx->balance_after,
                'sale_id' => $tx->sale_id,
                'sale_number' => $tx->sale?->sale_number,
                'created_at' => $tx->created_at ? Carbon::parse($tx->created_at)->toIso8601String() : null,
            ])->values();

        return $this->success($data, 'Detalle de Gift Card obtenido');
    }

    public function storeGiftCard(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:40'],
            'initial_balance' => ['required', 'numeric', 'gt:0', 'max:100000'],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'issued_branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'expires_at' => ['nullable', 'date'],
        ]);

        $code = !empty($validated['code'])
            ? strtoupper(preg_replace('/\s+/', '', trim($validated['code'])))
            : $this->generateUniqueGiftCardCode('GC-');

        if (GiftCard::whereRaw('UPPER(code) = ?', [$code])->exists()) {
            throw ValidationException::withMessages([
                'code' => ["Ya existe una Gift Card con el código {$code}."],
            ]);
        }

        $balance = round((float) $validated['initial_balance'], 2);

        $gc = DB::transaction(function () use ($validated, $code, $balance, $request) {
            $card = GiftCard::create([
                'code' => $code,
                'customer_id' => !empty($validated['customer_id']) ? (int) $validated['customer_id'] : null,
                'issued_branch_id' => !empty($validated['issued_branch_id']) ? (int) $validated['issued_branch_id'] : null,
                'initial_balance' => $balance,
                'current_balance' => $balance,
                'status' => 'active',
                'expires_at' => !empty($validated['expires_at']) ? Carbon::parse($validated['expires_at'])->endOfDay() : null,
                'issued_by_user_id' => $request->user()?->id,
            ]);

            GiftCardTransaction::create([
                'gift_card_id' => $card->id,
                'sale_id' => null,
                'transaction_type' => 'issue',
                'amount_delta' => $balance,
                'balance_after' => $balance,
            ]);

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $card->issued_branch_id,
                'entity_table' => 'gift_cards',
                'entity_id' => $card->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => ['code' => $card->code, 'initial_balance' => $balance],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);

            return $card;
        });

        return $this->showGiftCard((string) $gc->id)->setStatusCode(201);
    }

    public function storeGiftCardsBatch(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'prefix' => ['required', 'string', 'min:2', 'max:12'],
            'quantity' => ['required', 'integer', 'min:1', 'max:50'],
            'initial_balance' => ['required', 'numeric', 'gt:0', 'max:100000'],
            'issued_branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'expires_at' => ['nullable', 'date'],
        ]);

        $prefix = strtoupper(preg_replace('/[^A-Za-z0-9\-]/', '', trim($validated['prefix'])));
        if (!str_ends_with($prefix, '-')) {
            $prefix .= '-';
        }
        $qty = (int) $validated['quantity'];
        $balance = round((float) $validated['initial_balance'], 2);

        $created = DB::transaction(function () use ($validated, $prefix, $qty, $balance, $request) {
            $rows = [];
            for ($i = 0; $i < $qty; $i++) {
                $code = $this->generateUniqueGiftCardCode($prefix);
                $card = GiftCard::create([
                    'code' => $code,
                    'customer_id' => null,
                    'issued_branch_id' => !empty($validated['issued_branch_id']) ? (int) $validated['issued_branch_id'] : null,
                    'initial_balance' => $balance,
                    'current_balance' => $balance,
                    'status' => 'active',
                    'expires_at' => !empty($validated['expires_at']) ? Carbon::parse($validated['expires_at'])->endOfDay() : null,
                    'issued_by_user_id' => $request->user()?->id,
                ]);

                GiftCardTransaction::create([
                    'gift_card_id' => $card->id,
                    'sale_id' => null,
                    'transaction_type' => 'issue',
                    'amount_delta' => $balance,
                    'balance_after' => $balance,
                ]);

                $rows[] = $card;
            }
            return $rows;
        });

        return $this->success($created, "Se emitieron {$qty} Gift Cards correctamente", 201);
    }

    public function adjustGiftCard(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'transaction_type' => ['required', Rule::in(['redeem', 'refund', 'adjustment'])],
            'amount' => ['required', 'numeric', 'gt:0'],
            'direction' => ['nullable', Rule::in(['credit', 'debit'])],
        ]);

        $txType = $validated['transaction_type'];
        $amount = round((float) $validated['amount'], 2);
        $direction = $validated['direction'] ?? ($txType === 'redeem' ? 'debit' : 'credit');

        DB::transaction(function () use ($id, $txType, $amount, $direction, $request) {
            $card = GiftCard::lockForUpdate()->findOrFail($id);

            if ($card->status === 'cancelled') {
                throw ValidationException::withMessages([
                    'status' => ['Esta Gift Card está anulada y no admite movimientos.'],
                ]);
            }
            if ($card->expires_at && Carbon::now()->gt($card->expires_at)) {
                throw ValidationException::withMessages([
                    'status' => ['Esta Gift Card está vencida.'],
                ]);
            }

            $delta = match ($txType) {
                'redeem' => -$amount,
                'refund' => $amount,
                'adjustment' => $direction === 'debit' ? -$amount : $amount,
            };

            $oldBalance = (float) $card->current_balance;
            $newBalance = round($oldBalance + $delta, 2);

            if ($newBalance < 0) {
                throw ValidationException::withMessages([
                    'amount' => ["Saldo insuficiente en la Gift Card (disponible: Bs. {$oldBalance})."],
                ]);
            }

            // Respetar CHECK (current_balance <= initial_balance) si hubo recarga por encima del monto inicial
            if ($newBalance > (float) $card->initial_balance) {
                $card->initial_balance = $newBalance;
            }

            $card->current_balance = $newBalance;
            $card->status = $newBalance <= 0 ? 'depleted' : 'active';
            $card->save();

            GiftCardTransaction::create([
                'gift_card_id' => $card->id,
                'sale_id' => null,
                'transaction_type' => $txType,
                'amount_delta' => $delta,
                'balance_after' => $newBalance,
            ]);

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $card->issued_branch_id,
                'entity_table' => 'gift_cards',
                'entity_id' => $card->id,
                'action' => 'UPDATE',
                'old_values' => ['current_balance' => $oldBalance],
                'new_values' => ['current_balance' => $newBalance, 'tx_type' => $txType],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);
        });

        return $this->showGiftCard($id);
    }

    public function updateGiftCardStatus(Request $request, string $id): JsonResponse
    {
        $card = GiftCard::findOrFail($id);
        $validated = $request->validate([
            'status' => ['required', Rule::in(['active', 'cancelled', 'expired'])],
        ]);

        if ($validated['status'] === 'active' && (float) $card->current_balance <= 0) {
            return $this->error('Una Gift Card con saldo Bs. 0.00 no puede reactivarse sin recargar saldo primero.', 422);
        }

        $oldStatus = $card->status;
        $card->status = $validated['status'];
        $card->save();

        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $card->issued_branch_id,
            'entity_table' => 'gift_cards',
            'entity_id' => $card->id,
            'action' => 'UPDATE',
            'old_values' => ['status' => $oldStatus],
            'new_values' => ['status' => $card->status],
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
        ]);

        return $this->showGiftCard($id);
    }

    // =========================================================================
    // HELPERS PRIVADOS
    // =========================================================================

    private function generateUniqueGiftCardCode(string $prefix): string
    {
        for ($i = 0; $i < 30; $i++) {
            $candidate = $prefix . strtoupper(Str::random(4)) . '-' . strtoupper(Str::random(4));
            if (!GiftCard::whereRaw('UPPER(code) = ?', [$candidate])->exists()) {
                return $candidate;
            }
        }
        return $prefix . strtoupper(Str::random(10));
    }

    private function formatLayaway(Layaway $l, Carbon $now, bool $fullDetail = false): array
    {
        $total = (float) $l->total_amount;
        $paid = (float) $l->paid_amount;
        $balanceDue = $l->balance_due !== null ? (float) $l->balance_due : max(0.0, round($total - $paid, 2));
        $progressPct = $total > 0 ? min(100, (int) round(($paid / $total) * 100)) : 0;

        $isOverdue = $l->status === 'active' && $l->expires_at && $now->gt($l->expires_at);
        $daysLeft = $l->expires_at ? (int) $now->copy()->startOfDay()->diffInDays($l->expires_at->copy()->startOfDay(), false) : null;

        $customerName = $l->customer
            ? trim(($l->customer->person?->first_name ?? '') . ' ' . ($l->customer->person?->last_name ?? ''))
            : 'Cliente';

        $sellerName = $l->employee
            ? trim(($l->employee->person?->first_name ?? '') . ' ' . ($l->employee->person?->last_name ?? ''))
            : null;

        $items = $l->layaway_items->map(fn (LayawayItem $it) => [
            'id' => $it->id,
            'variant_id' => $it->variant_id,
            'sku' => $it->product_variant?->sku,
            'product_name' => $it->product_variant?->product?->name ?? 'Prenda',
            'variant_label' => $it->product_variant?->variant_label ?: 'Estándar',
            'quantity' => (int) $it->quantity,
            'unit_price' => (float) $it->unit_price,
            'line_total' => (float) $it->line_total,
        ])->values();

        $payments = $l->layaway_payments->sortByDesc('id')->values()->map(fn (LayawayPayment $p) => [
            'id' => $p->id,
            'payment_method_id' => $p->payment_method_id,
            'method_name' => $p->payment_method?->name ?? 'Pago',
            'method_type' => $p->payment_method?->method_type ?? 'other',
            'amount' => (float) $p->amount,
            'reference_number' => $p->reference_number,
            'received_by' => $fullDetail ? ($p->user?->username ?? 'Sistema') : null,
            'paid_at' => $p->paid_at?->toIso8601String(),
        ])->values();

        return [
            'id' => $l->id,
            'layaway_number' => $l->layaway_number,
            'branch_id' => $l->branch_id,
            'branch_name' => $l->branch?->name,
            'branch_address' => $l->branch?->address_line,
            'branch_city' => $l->branch?->city,
            'branch_phone' => $l->branch?->phone,
            'warehouse_id' => $l->warehouse_id,
            'warehouse_name' => $l->warehouse?->name,
            'customer_id' => $l->customer_id,
            'customer_name' => $customerName,
            'customer_phone' => $l->customer?->person?->phone,
            'customer_document' => $l->customer?->person?->document_number,
            'customer_email' => $fullDetail ? $l->customer?->person?->email : null,
            'seller_name' => $sellerName,
            'sale_id' => $l->sale_id,
            'sale_number' => $l->sale?->sale_number,
            'total_amount' => $total,
            'paid_amount' => $paid,
            'balance_due' => $balanceDue,
            'progress_pct' => $progressPct,
            'status' => $l->status,
            'expires_at' => $l->expires_at?->toIso8601String(),
            'expires_date' => $l->expires_at?->format('Y-m-d'),
            'is_overdue' => $isOverdue,
            'days_left' => $daysLeft,
            'completed_at' => $l->completed_at?->toIso8601String(),
            'cancelled_at' => $l->cancelled_at?->toIso8601String(),
            'created_at' => $l->created_at?->toIso8601String(),
            'notes' => $l->notes,
            'items_count' => $items->count(),
            'units_count' => (int) $items->sum('quantity'),
            'payments_count' => $payments->count(),
            'items' => $items,
            'payments' => $payments,
        ];
    }

    private function formatGiftCard(GiftCard $gc): array
    {
        $customerName = $gc->customer
            ? trim(($gc->customer->person?->first_name ?? '') . ' ' . ($gc->customer->person?->last_name ?? ''))
            : null;
        $initial = (float) $gc->initial_balance;
        $current = (float) $gc->current_balance;
        $remainingPct = $initial > 0 ? min(100, (int) round(($current / $initial) * 100)) : 0;

        return [
            'id' => $gc->id,
            'code' => $gc->code,
            'customer_id' => $gc->customer_id,
            'customer_name' => $customerName,
            'customer_phone' => $gc->customer?->person?->phone,
            'issued_branch_id' => $gc->issued_branch_id,
            'branch_name' => $gc->branch?->name,
            'initial_balance' => $initial,
            'current_balance' => $current,
            'remaining_pct' => $remainingPct,
            'status' => $gc->status,
            'expires_at' => $gc->expires_at?->format('Y-m-d'),
            'issued_by' => $gc->user?->username ?? 'Admin',
            'transactions_count' => (int) ($gc->gift_card_transactions_count ?? 0),
            'created_at' => $gc->created_at?->toIso8601String(),
        ];
    }
}
