<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\EmployeeCommission;
use App\Models\Invoice;
use App\Models\PaymentMethod;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SaleReturn;
use App\Models\SaleReturnItem;
use App\Services\Admin\InventoryService;
use App\Services\Admin\SystemSettingsService;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class SaleController extends Controller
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
            ->orderByDesc('is_main')
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'is_main']);

        $paymentMethods = PaymentMethod::where('is_active', true)
            ->orderBy('id')
            ->get(['id', 'code', 'name', 'method_type']);

        $employees = Employee::with(['person:id,first_name,last_name', 'job_position:id,name'])
            ->orderByDesc('id')
            ->get(['id', 'person_id', 'job_position_id', 'employee_code'])
            ->map(fn (Employee $e) => [
                'id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name' => trim(($e->person?->first_name ?? '') . ' ' . ($e->person?->last_name ?? '')) ?: $e->employee_code,
                'position_name' => $e->job_position?->name,
            ])->values();

        return $this->success([
            'branches' => $branches,
            'payment_methods' => $paymentMethods,
            'employees' => $employees,
            'channels' => [
                ['value' => 'pos', 'label' => 'POS / Tienda'],
                ['value' => 'online', 'label' => 'Online'],
                ['value' => 'whatsapp', 'label' => 'WhatsApp'],
                ['value' => 'marketplace', 'label' => 'Marketplace'],
            ],
            'statuses' => [
                ['value' => 'completed', 'label' => 'Completada'],
                ['value' => 'pending', 'label' => 'Pendiente'],
                ['value' => 'partial_refund', 'label' => 'Devolución parcial'],
                ['value' => 'refunded', 'label' => 'Reembolsada'],
                ['value' => 'cancelled', 'label' => 'Anulada'],
            ],
        ], 'Metadatos de ventas obtenidos');
    }

    public function index(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $status = $request->query('status');
        $channel = $request->query('sale_channel');
        $paymentMethodId = $request->query('payment_method_id');
        $sellerEmployeeId = $request->query('seller_employee_id');
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        $query = Sale::query()
            ->with([
                'branch:id,code,name',
                'warehouse:id,code,name',
                'employee.person:id,first_name,last_name',
                'sale_items:id,sale_id,quantity,unit_cost_snapshot,line_total',
                'sale_payments.payment_method:id,code,name,method_type',
                'invoices:id,sale_id,document_type,invoice_series,invoice_number,status',
                'sale_returns:id,sale_id,total_refund_amount',
            ]);

        if ($branchId !== null && $branchId !== '') {
            $query->where('branch_id', (int) $branchId);
        }

        if ($status !== null && $status !== '') {
            $query->where('status', $status);
        }

        if ($channel !== null && $channel !== '') {
            $query->where('sale_channel', $channel);
        }

        if ($sellerEmployeeId !== null && $sellerEmployeeId !== '') {
            $query->where('seller_employee_id', (int) $sellerEmployeeId);
        }

        if ($paymentMethodId !== null && $paymentMethodId !== '') {
            $pmId = (int) $paymentMethodId;
            $query->whereHas('sale_payments', fn ($pq) => $pq->where('payment_method_id', $pmId));
        }

        if ($dateFrom) {
            $query->whereDate('sold_at', '>=', $dateFrom);
        }

        if ($dateTo) {
            $query->whereDate('sold_at', '<=', $dateTo);
        }

        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('sale_number', 'ilike', $like)
                    ->orWhere('customer_name_snapshot', 'ilike', $like)
                    ->orWhere('customer_tax_id_snapshot', 'ilike', $like)
                    ->orWhereHas('sale_items.product_variant', fn ($vq) => $vq->where('sku', 'ilike', $like))
                    ->orWhereHas('invoices', fn ($iq) => $iq->where('invoice_number', 'ilike', $like));
            });
        }

        $sales = $query->orderByDesc('sold_at')->orderByDesc('id')->limit(200)->get();
        $items = $sales->map(fn (Sale $s) => $this->formatSaleSummary($s))->values();

        return $this->success([
            'items' => $items,
            'stats' => $this->buildStats(),
        ], 'Ventas obtenidas');
    }

    public function show(string $id): JsonResponse
    {
        $sale = Sale::with([
            'branch:id,code,name,address_line,phone,city',
            'warehouse:id,code,name',
            'customer.person:id,first_name,last_name,document_number,phone,email',
            'employee.person:id,first_name,last_name',
            'cash_register_session.cash_register:id,code,name',
            'sale_items.product_variant.product:id,name,sku_prefix',
            'sale_payments.payment_method:id,code,name,method_type',
            'sale_payments.gift_card:id,code',
            'sale_discounts.coupon:id,code',
            'invoices',
            'sale_returns' => fn ($q) => $q
                ->with([
                    'sale_return_items.product_variant.product:id,name',
                    'user.person:id,first_name,last_name',
                ])
                ->orderByDesc('returned_at'),
        ])->findOrFail($id);

        // Sumar cantidades ya devueltas por sale_item_id
        $returnedByItem = DB::table('sale_return_items')
            ->join('sale_returns', 'sale_returns.id', '=', 'sale_return_items.sale_return_id')
            ->where('sale_returns.sale_id', $sale->id)
            ->groupBy('sale_return_items.sale_item_id')
            ->selectRaw('sale_return_items.sale_item_id, SUM(sale_return_items.quantity) as qty_returned')
            ->pluck('qty_returned', 'sale_item_id');

        $items = $sale->sale_items->map(function (SaleItem $si) use ($returnedByItem) {
            $returned = (int) ($returnedByItem->get($si->id) ?? 0);
            $returnable = max(0, (int) $si->quantity - $returned);
            $cost = round((float) $si->unit_cost_snapshot * (int) $si->quantity, 2);
            return [
                'id' => $si->id,
                'variant_id' => $si->variant_id,
                'sku' => $si->product_variant?->sku,
                'variant_label' => $si->product_variant?->variant_label ?: 'Estándar',
                'product_name' => $si->product_variant?->product?->name ?? 'Producto',
                'quantity' => (int) $si->quantity,
                'quantity_returned' => $returned,
                'quantity_returnable' => $returnable,
                'unit_price' => (float) $si->unit_price,
                'unit_cost_snapshot' => (float) $si->unit_cost_snapshot,
                'discount_amount' => (float) $si->discount_amount,
                'tax_amount' => (float) $si->tax_amount,
                'line_total' => (float) $si->line_total,
                'line_cost' => $cost,
                'line_margin' => round((float) $si->line_total - $cost, 2),
            ];
        })->values();

        $estimatedCost = round((float) $items->sum('line_cost'), 2);
        $totalRefunded = round((float) $sale->sale_returns->sum('total_refund_amount'), 2);
        $netRevenue = max(0.0, round((float) $sale->total_amount - $totalRefunded, 2));
        $invoice = $sale->invoices->first();

        return $this->success([
            'id' => $sale->id,
            'sale_number' => $sale->sale_number,
            'branch_id' => $sale->branch_id,
            'branch' => $sale->branch,
            'warehouse_id' => $sale->warehouse_id,
            'warehouse' => $sale->warehouse,
            'cash_register' => $sale->cash_register_session?->cash_register,
            'customer_id' => $sale->customer_id,
            'customer_name_snapshot' => $sale->customer_name_snapshot,
            'customer_tax_id_snapshot' => $sale->customer_tax_id_snapshot,
            'customer_phone' => $sale->customer?->person?->phone,
            'customer_email' => $sale->customer?->person?->email,
            'customer_code' => $sale->customer?->customer_code,
            'customer_store_credit' => $sale->customer ? (float) $sale->customer->store_credit : 0,
            'seller_employee_id' => $sale->seller_employee_id,
            'seller_name' => $sale->employee
                ? trim(($sale->employee->person?->first_name ?? '') . ' ' . ($sale->employee->person?->last_name ?? ''))
                : null,
            'sale_channel' => $sale->sale_channel,
            'status' => $sale->status,
            'subtotal' => (float) $sale->subtotal,
            'discount_total' => (float) $sale->discount_total,
            'tax_total' => (float) $sale->tax_total,
            'total_amount' => (float) $sale->total_amount,
            'total_refunded' => $totalRefunded,
            'net_revenue' => $netRevenue,
            'estimated_cost' => $estimatedCost,
            'gross_margin' => round((float) $sale->total_amount - $estimatedCost, 2),
            'currency_code' => $sale->currency_code,
            'notes' => $sale->notes,
            'sold_at' => $sale->sold_at?->toIso8601String(),
            'can_cancel' => in_array($sale->status, ['completed', 'pending'], true) && $sale->sale_returns->isEmpty(),
            'can_return' => in_array($sale->status, ['completed', 'partial_refund'], true) && $items->sum('quantity_returnable') > 0,
            'items' => $items,
            'payments' => $sale->sale_payments->map(fn ($p) => [
                'id' => $p->id,
                'payment_method_id' => $p->payment_method_id,
                'payment_method_name' => $p->payment_method?->name ?? 'Pago',
                'method_type' => $p->payment_method?->method_type,
                'gift_card_code' => $p->gift_card?->code,
                'amount' => (float) $p->amount,
                'reference_number' => $p->reference_number,
                'paid_at' => $p->paid_at?->toIso8601String(),
            ])->values(),
            'discounts' => $sale->sale_discounts->map(fn ($sd) => [
                'id' => $sd->id,
                'discount_id' => $sd->discount_id,
                'discount_name_snapshot' => $sd->discount_name_snapshot,
                'discount_type' => $sd->discount_type,
                'discount_value' => (float) $sd->discount_value,
                'applied_amount' => (float) $sd->applied_amount,
                'coupon_code' => $sd->coupon?->code,
                'created_at' => $sd->created_at?->toIso8601String(),
            ])->values(),
            'invoice' => $invoice ? [
                'id' => $invoice->id,
                'document_type' => $invoice->document_type,
                'invoice_series' => $invoice->invoice_series,
                'invoice_number' => $invoice->invoice_number,
                'customer_tax_id' => $invoice->customer_tax_id,
                'customer_legal_name' => $invoice->customer_legal_name,
                'subtotal' => (float) $invoice->subtotal,
                'tax_amount' => (float) $invoice->tax_amount,
                'total_amount' => (float) $invoice->total_amount,
                'status' => $invoice->status,
                'external_cuf' => $invoice->external_cuf,
                'issued_at' => $invoice->issued_at?->toIso8601String(),
                'voided_at' => $invoice->voided_at?->toIso8601String(),
            ] : null,
            'returns' => $sale->sale_returns->map(fn (SaleReturn $r) => [
                'id' => $r->id,
                'return_number' => $r->return_number,
                'return_type' => $r->return_type,
                'refund_method' => $r->refund_method,
                'total_refund_amount' => (float) $r->total_refund_amount,
                'reason' => $r->reason,
                'processed_by' => $r->user
                    ? trim(($r->user->person?->first_name ?? '') . ' ' . ($r->user->person?->last_name ?? ''))
                    : null,
                'returned_at' => $r->returned_at?->toIso8601String(),
                'items' => $r->sale_return_items->map(fn (SaleReturnItem $ri) => [
                    'id' => $ri->id,
                    'sale_item_id' => $ri->sale_item_id,
                    'sku' => $ri->product_variant?->sku,
                    'variant_label' => $ri->product_variant?->variant_label ?: 'Estándar',
                    'product_name' => $ri->product_variant?->product?->name ?? 'Producto',
                    'quantity' => (int) $ri->quantity,
                    'refund_amount' => (float) $ri->refund_amount,
                    'item_condition' => $ri->item_condition,
                    'restocked' => (bool) $ri->restocked,
                ])->values(),
            ])->values(),
        ], 'Detalle de venta obtenido');
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $userId = $request->user()?->id;

        $sale = DB::transaction(function () use ($id, $validated, $userId, $request) {
            $sale = Sale::with(['sale_items', 'sale_returns', 'invoices'])
                ->lockForUpdate()
                ->findOrFail($id);

            if (!in_array($sale->status, ['completed', 'pending'], true)) {
                throw ValidationException::withMessages([
                    'status' => ['Solo se pueden anular ventas en estado Completada o Pendiente.'],
                ]);
            }

            if ($sale->sale_returns->isNotEmpty()) {
                throw ValidationException::withMessages([
                    'status' => ['Esta venta ya tiene devoluciones registradas y no puede anularse por completo.'],
                ]);
            }

            foreach ($sale->sale_items as $item) {
                $this->inventoryService->applyMovement(
                    warehouseId: $sale->warehouse_id,
                    variantId: $item->variant_id,
                    movementType: 'return_in',
                    signedQuantity: (int) $item->quantity,
                    unitCost: (float) $item->unit_cost_snapshot,
                    referenceType: 'sale_cancel',
                    referenceId: $sale->id,
                    notes: mb_substr("Anulación venta {$sale->sale_number}", 0, 255),
                    userId: $userId,
                    ipAddress: $request->ip(),
                    userAgent: $request->userAgent(),
                    branchId: $sale->branch_id
                );
            }

            Invoice::where('sale_id', $sale->id)
                ->where('status', 'issued')
                ->update([
                    'status' => 'voided',
                    'voided_at' => now(),
                ]);

            EmployeeCommission::where('sale_id', $sale->id)
                ->where('status', 'pending')
                ->update(['status' => 'cancelled']);

            $oldStatus = $sale->status;
            $sale->status = 'cancelled';
            if (!empty($validated['reason'])) {
                $prefix = $sale->notes ? $sale->notes . "\n" : '';
                $sale->notes = mb_substr($prefix . 'Anulación: ' . trim((string) $validated['reason']), 0, 1000);
            }
            $sale->save();

            AuditLog::create([
                'user_id' => $userId,
                'branch_id' => $sale->branch_id,
                'entity_table' => 'sales',
                'entity_id' => $sale->id,
                'action' => 'UPDATE',
                'old_values' => ['status' => $oldStatus],
                'new_values' => ['status' => 'cancelled', 'reason' => $validated['reason'] ?? null],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
            ]);

            return $sale;
        });

        return $this->success([
            'sale_id' => $sale->id,
            'status' => $sale->status,
            'stats' => $this->buildStats(),
        ], "Venta {$sale->sale_number} anulada y stock repuesto en almacén");
    }

    public function storeReturn(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'return_type' => ['required', Rule::in(['refund', 'exchange', 'store_credit'])],
            'refund_method' => ['required', Rule::in(['cash', 'card', 'qr_transfer', 'store_credit'])],
            'reason' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.sale_item_id' => ['required', 'integer', 'exists:sale_items,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
            'items.*.item_condition' => ['required', Rule::in(['resellable', 'damaged', 'defective'])],
            'items.*.restocked' => ['nullable', 'boolean'],
        ]);

        $userId = $request->user()?->id;

        $result = DB::transaction(function () use ($id, $validated, $userId, $request) {
            $sale = Sale::with('sale_items')->lockForUpdate()->findOrFail($id);

            if (!in_array($sale->status, ['completed', 'partial_refund'], true)) {
                throw ValidationException::withMessages([
                    'status' => ['Solo se pueden registrar devoluciones sobre ventas completadas o con devolución parcial.'],
                ]);
            }

            $returnWindowDays = (int) $this->settingsService->get('return_window_days', $sale->branch_id, 0);
            if ($returnWindowDays > 0 && $sale->sold_at) {
                $daysElapsed = (int) $sale->sold_at->diffInDays(now());
                if ($daysElapsed > $returnWindowDays) {
                    throw ValidationException::withMessages([
                        'return_window' => ["El plazo máximo configurado para devoluciones es de {$returnWindowDays} día(s) y esta venta tiene {$daysElapsed} día(s)."],
                    ]);
                }
            }

            if ($validated['refund_method'] === 'store_credit' && !$sale->customer_id) {
                throw ValidationException::withMessages([
                    'refund_method' => ['Esta venta no tiene un cliente registrado. Elige otro método de reembolso o asocia un cliente primero.'],
                ]);
            }

            $saleItemsById = $sale->sale_items->keyBy('id');

            $returnedByItem = DB::table('sale_return_items')
                ->join('sale_returns', 'sale_returns.id', '=', 'sale_return_items.sale_return_id')
                ->where('sale_returns.sale_id', $sale->id)
                ->groupBy('sale_return_items.sale_item_id')
                ->selectRaw('sale_return_items.sale_item_id, SUM(sale_return_items.quantity) as qty_returned')
                ->pluck('qty_returned', 'sale_item_id');

            $totalRefund = 0.0;
            $preparedLines = [];
            $newlyReturnedTotal = 0;

            foreach ($validated['items'] as $row) {
                $siId = (int) $row['sale_item_id'];
                /** @var SaleItem|null $saleItem */
                $saleItem = $saleItemsById->get($siId);
                if (!$saleItem) {
                    throw ValidationException::withMessages([
                        'items' => ['Uno de los ítems seleccionados no pertenece a esta venta.'],
                    ]);
                }

                $qty = (int) $row['quantity'];
                $prevReturned = (int) ($returnedByItem->get($siId) ?? 0);
                $maxReturnable = (int) $saleItem->quantity - $prevReturned;

                if ($qty > $maxReturnable) {
                    throw ValidationException::withMessages([
                        'items' => ["La cantidad a devolver ({$qty}) supera el disponible para devolver ({$maxReturnable})."],
                    ]);
                }

                $unitEffective = (int) $saleItem->quantity > 0
                    ? ((float) $saleItem->line_total / (int) $saleItem->quantity)
                    : (float) $saleItem->unit_price;

                $refundAmount = round($unitEffective * $qty, 2);
                $totalRefund = round($totalRefund + $refundAmount, 2);
                $newlyReturnedTotal += $qty;

                $condition = $row['item_condition'];
                $restocked = $condition === 'resellable'
                    ? (bool) ($row['restocked'] ?? true)
                    : false;

                $preparedLines[] = [
                    'sale_item' => $saleItem,
                    'quantity' => $qty,
                    'refund_amount' => $refundAmount,
                    'item_condition' => $condition,
                    'restocked' => $restocked,
                ];
            }

            $returnNumber = CodeGenerator::next('sale_returns', 'DEV-', 5, 'return_number');

            $saleReturn = SaleReturn::create([
                'return_number' => $returnNumber,
                'sale_id' => $sale->id,
                'branch_id' => $sale->branch_id,
                'warehouse_id' => $sale->warehouse_id,
                'processed_by_user_id' => $userId,
                'return_type' => $validated['return_type'],
                'refund_method' => $validated['refund_method'],
                'total_refund_amount' => $totalRefund,
                'reason' => !empty($validated['reason']) ? trim((string) $validated['reason']) : null,
                'returned_at' => now(),
            ]);

            foreach ($preparedLines as $line) {
                SaleReturnItem::create([
                    'sale_return_id' => $saleReturn->id,
                    'sale_item_id' => $line['sale_item']->id,
                    'variant_id' => $line['sale_item']->variant_id,
                    'quantity' => $line['quantity'],
                    'refund_amount' => $line['refund_amount'],
                    'item_condition' => $line['item_condition'],
                    'restocked' => $line['restocked'],
                ]);

                if ($line['restocked']) {
                    $this->inventoryService->applyMovement(
                        warehouseId: $sale->warehouse_id,
                        variantId: $line['sale_item']->variant_id,
                        movementType: 'return_in',
                        signedQuantity: $line['quantity'],
                        unitCost: (float) $line['sale_item']->unit_cost_snapshot,
                        referenceType: 'sale_return',
                        referenceId: $saleReturn->id,
                        notes: mb_substr("Devolución {$returnNumber} de venta {$sale->sale_number}", 0, 255),
                        userId: $userId,
                        ipAddress: $request->ip(),
                        userAgent: $request->userAgent(),
                        branchId: $sale->branch_id
                    );
                }
            }

            if ($validated['refund_method'] === 'store_credit' && $sale->customer_id && $totalRefund > 0) {
                $customer = Customer::lockForUpdate()->findOrFail($sale->customer_id);
                $customer->store_credit = round((float) $customer->store_credit + $totalRefund, 2);
                $customer->save();
            }

            // Determinar si la venta quedó totalmente devuelta o parcialmente devuelta
            $totalSoldUnits = (int) $sale->sale_items->sum('quantity');
            $prevReturnedUnits = (int) $returnedByItem->sum();
            $sale->status = ($prevReturnedUnits + $newlyReturnedTotal >= $totalSoldUnits)
                ? 'refunded'
                : 'partial_refund';
            $sale->save();

            AuditLog::create([
                'user_id' => $userId,
                'branch_id' => $sale->branch_id,
                'entity_table' => 'sale_returns',
                'entity_id' => $saleReturn->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => [
                    'return_number' => $returnNumber,
                    'sale_id' => $sale->id,
                    'total_refund_amount' => $totalRefund,
                    'return_type' => $validated['return_type'],
                    'refund_method' => $validated['refund_method'],
                ],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
            ]);

            return [
                'return' => $saleReturn->load('sale_return_items.product_variant.product:id,name'),
                'sale_status' => $sale->status,
            ];
        });

        return $this->success([
            ...$result,
            'stats' => $this->buildStats(),
        ], "Devolución {$result['return']->return_number} registrada correctamente", 201);
    }

    public function returnsIndex(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $returnType = $request->query('return_type');
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        $query = SaleReturn::query()
            ->with([
                'sale:id,sale_number,customer_name_snapshot',
                'branch:id,code,name',
                'user.person:id,first_name,last_name',
                'sale_return_items.product_variant.product:id,name',
            ]);

        if ($branchId !== null && $branchId !== '') {
            $query->where('branch_id', (int) $branchId);
        }

        if ($returnType !== null && $returnType !== '') {
            $query->where('return_type', $returnType);
        }

        if ($dateFrom) {
            $query->whereDate('returned_at', '>=', $dateFrom);
        }

        if ($dateTo) {
            $query->whereDate('returned_at', '<=', $dateTo);
        }

        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('return_number', 'ilike', $like)
                    ->orWhere('reason', 'ilike', $like)
                    ->orWhereHas('sale', function ($sq) use ($like) {
                        $sq->where('sale_number', 'ilike', $like)
                            ->orWhere('customer_name_snapshot', 'ilike', $like);
                    });
            });
        }

        $rows = $query->orderByDesc('returned_at')->orderByDesc('id')->limit(200)->get();

        $items = $rows->map(fn (SaleReturn $r) => [
            'id' => $r->id,
            'return_number' => $r->return_number,
            'sale_id' => $r->sale_id,
            'sale_number' => $r->sale?->sale_number,
            'customer_name' => $r->sale?->customer_name_snapshot ?? 'SIN NOMBRE',
            'branch_name' => $r->branch?->name,
            'return_type' => $r->return_type,
            'refund_method' => $r->refund_method,
            'total_refund_amount' => (float) $r->total_refund_amount,
            'units_count' => (int) $r->sale_return_items->sum('quantity'),
            'restocked_units' => (int) $r->sale_return_items->where('restocked', true)->sum('quantity'),
            'reason' => $r->reason,
            'processed_by' => $r->user
                ? trim(($r->user->person?->first_name ?? '') . ' ' . ($r->user->person?->last_name ?? ''))
                : null,
            'returned_at' => $r->returned_at?->toIso8601String(),
        ])->values();

        return $this->success([
            'items' => $items,
            'summary' => [
                'total_count' => $rows->count(),
                'total_refunded' => round((float) $rows->sum('total_refund_amount'), 2),
                'restocked_units' => (int) $items->sum('restocked_units'),
            ],
        ], 'Devoluciones obtenidas');
    }

    private function formatSaleSummary(Sale $s): array
    {
        $invoice = $s->invoices->first();
        $estimatedCost = round((float) $s->sale_items->sum(fn ($si) => (float) $si->unit_cost_snapshot * (int) $si->quantity), 2);
        $totalRefunded = round((float) $s->sale_returns->sum('total_refund_amount'), 2);

        return [
            'id' => $s->id,
            'sale_number' => $s->sale_number,
            'branch_id' => $s->branch_id,
            'branch' => $s->branch ? ['id' => $s->branch->id, 'code' => $s->branch->code, 'name' => $s->branch->name] : null,
            'warehouse_name' => $s->warehouse?->name,
            'customer_id' => $s->customer_id,
            'customer_name_snapshot' => $s->customer_name_snapshot,
            'customer_tax_id_snapshot' => $s->customer_tax_id_snapshot,
            'seller_name' => $s->employee
                ? trim(($s->employee->person?->first_name ?? '') . ' ' . ($s->employee->person?->last_name ?? ''))
                : null,
            'sale_channel' => $s->sale_channel,
            'status' => $s->status,
            'subtotal' => (float) $s->subtotal,
            'discount_total' => (float) $s->discount_total,
            'total_amount' => (float) $s->total_amount,
            'total_refunded' => $totalRefunded,
            'estimated_cost' => $estimatedCost,
            'gross_margin' => round((float) $s->total_amount - $estimatedCost, 2),
            'items_count' => $s->sale_items->count(),
            'units_count' => (int) $s->sale_items->sum('quantity'),
            'payments' => $s->sale_payments->map(fn ($p) => [
                'id' => $p->id,
                'name' => $p->payment_method?->name ?? 'Pago',
                'method_type' => $p->payment_method?->method_type,
                'amount' => (float) $p->amount,
            ])->values()->all(),
            'invoice' => $invoice ? [
                'id' => $invoice->id,
                'document_type' => $invoice->document_type,
                'invoice_series' => $invoice->invoice_series,
                'invoice_number' => $invoice->invoice_number,
                'status' => $invoice->status,
            ] : null,
            'returns_count' => $s->sale_returns->count(),
            'sold_at' => $s->sold_at?->toIso8601String(),
        ];
    }

    private function buildStats(): array
    {
        $validSales = Sale::whereIn('status', ['completed', 'partial_refund']);
        $totalCount = Sale::count();
        $completedRevenue = round((float) (clone $validSales)->sum('total_amount'), 2);
        $validCount = (clone $validSales)->count();
        $todayRevenue = round((float) (clone $validSales)->whereDate('sold_at', today())->sum('total_amount'), 2);
        $totalDiscounts = round((float) (clone $validSales)->sum('discount_total'), 2);
        $invoicesIssued = Invoice::where('status', 'issued')->count();
        $returnsCount = SaleReturn::count();
        $totalRefunded = round((float) SaleReturn::sum('total_refund_amount'), 2);

        return [
            'total_sales_count' => $totalCount,
            'completed_revenue' => $completedRevenue,
            'today_revenue' => $todayRevenue,
            'average_ticket' => $validCount > 0 ? round($completedRevenue / $validCount, 2) : 0.0,
            'total_discounts' => $totalDiscounts,
            'invoices_issued_count' => $invoicesIssued,
            'returns_count' => $returnsCount,
            'total_refunded_amount' => $totalRefunded,
        ];
    }
}
