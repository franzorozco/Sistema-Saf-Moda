<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\EmployeeCommission;
use App\Models\GiftCard;
use App\Models\GiftCardTransaction;
use App\Models\Inventory;
use App\Models\Invoice;
use App\Models\LoyaltyTransaction;
use App\Models\PaymentMethod;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SalePayment;
use App\Models\SaleReturn;
use App\Models\SaleReturnItem;
use App\Models\Warehouse;
use App\Services\Admin\InventoryService;
use App\Services\Pos\SaleService;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class SalesController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly SaleService $saleService,
        private readonly InventoryService $inventoryService
    ) {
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

        $paymentMethods = PaymentMethod::orderBy('id')->get();

        $employees = Employee::with(['person:id,first_name,last_name', 'job_position:id,name'])
            ->where('employment_status', 'active')
            ->orderBy('id')
            ->get()
            ->map(fn (Employee $e) => [
                'id' => $e->id,
                'employee_code' => $e->employee_code,
                'full_name' => trim(($e->person?->first_name ?? '') . ' ' . ($e->person?->last_name ?? '')) ?: $e->employee_code,
                'job_position' => $e->job_position?->name,
                'primary_branch_id' => $e->primary_branch_id,
            ])->values();

        $customers = Customer::with('person:id,first_name,last_name,document_number,phone')
            ->where('is_active', true)
            ->orderByDesc('id')
            ->limit(250)
            ->get()
            ->map(fn (Customer $c) => [
                'id' => $c->id,
                'customer_code' => $c->customer_code,
                'full_name' => trim(($c->person?->first_name ?? '') . ' ' . ($c->person?->last_name ?? '')) ?: $c->customer_code,
                'document_number' => $c->person?->document_number,
                'phone' => $c->person?->phone,
                'store_credit' => (float) $c->store_credit,
                'loyalty_points' => (int) $c->loyalty_points,
            ])->values();

        return $this->success([
            'branches' => $branches,
            'payment_methods' => $paymentMethods,
            'employees' => $employees,
            'customers' => $customers,
            'channels' => [
                ['value' => 'pos', 'label' => 'Punto de Venta (POS)'],
                ['value' => 'whatsapp', 'label' => 'WhatsApp'],
                ['value' => 'online', 'label' => 'Tienda Online'],
                ['value' => 'marketplace', 'label' => 'Marketplace'],
            ],
            'statuses' => [
                ['value' => 'completed', 'label' => 'Completada'],
                ['value' => 'partial_refund', 'label' => 'Devolución Parcial'],
                ['value' => 'refunded', 'label' => 'Devuelta'],
                ['value' => 'cancelled', 'label' => 'Anulada'],
                ['value' => 'pending', 'label' => 'Pendiente'],
            ],
        ], 'Metadatos de ventas obtenidos');
    }

    public function warehouseCatalog(Request $request): JsonResponse
    {
        $warehouseId = (int) $request->query('warehouse_id', 0);
        if ($warehouseId <= 0) {
            return $this->success([], 'Sin almacén seleccionado');
        }

        $rows = Inventory::with([
            'product_variant.product:id,name,sku_prefix,is_active',
        ])
            ->where('warehouse_id', $warehouseId)
            ->whereRaw('(quantity_on_hand - quantity_reserved) > 0')
            ->orderBy('id')
            ->get()
            ->filter(fn (Inventory $inv) => $inv->product_variant && $inv->product_variant->is_active)
            ->map(function (Inventory $inv) {
                $v = $inv->product_variant;
                $available = max(0, (int) $inv->quantity_on_hand - (int) $inv->quantity_reserved);
                return [
                    'variant_id' => $v->id,
                    'sku' => $v->sku,
                    'product_name' => $v->product?->name ?? 'Producto',
                    'variant_label' => $v->variant_label ?: 'Estándar',
                    'base_price' => (float) $v->base_price,
                    'cost_price' => (float) $v->cost_price,
                    'available' => $available,
                ];
            })
            ->values();

        return $this->success($rows, 'Catálogo con stock obtenido');
    }

    public function index(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $status = trim((string) $request->query('status', ''));
        $channel = trim((string) $request->query('sale_channel', ''));
        $paymentMethodId = $request->query('payment_method_id');
        $sellerId = $request->query('seller_employee_id');
        $dateFrom = trim((string) $request->query('date_from', ''));
        $dateTo = trim((string) $request->query('date_to', ''));

        $query = Sale::with([
            'branch:id,code,name,city',
            'warehouse:id,code,name',
            'employee.person:id,first_name,last_name',
            'customer.person:id,first_name,last_name,phone',
            'cash_register_session.cash_register:id,code,name',
            'sale_items',
            'sale_payments.payment_method:id,code,name,method_type',
            'invoices' => fn ($q) => $q->orderByDesc('id'),
            'sale_returns',
        ])->orderByDesc('sold_at')->orderByDesc('id');

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(sale_number) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(customer_name_snapshot) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(customer_tax_id_snapshot, \'\')) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(notes, \'\')) LIKE ?', [$needle])
                    ->orWhereHas('invoices', fn ($iq) => $iq->whereRaw('LOWER(invoice_number) LIKE ?', [$needle]))
                    ->orWhereHas('sale_items.product_variant', fn ($vq) => $vq->whereRaw('LOWER(sku) LIKE ?', [$needle]));
            });
        }

        if ($branchId !== null && $branchId !== '' && $branchId !== 'all') {
            $query->where('branch_id', (int) $branchId);
        }

        if ($status !== '') {
            $query->where('status', $status);
        }

        if ($channel !== '') {
            $query->where('sale_channel', $channel);
        }

        if ($paymentMethodId !== null && $paymentMethodId !== '') {
            $query->whereHas('sale_payments', fn ($pq) => $pq->where('payment_method_id', (int) $paymentMethodId));
        }

        if ($sellerId !== null && $sellerId !== '') {
            $query->where('seller_employee_id', (int) $sellerId);
        }

        if ($dateFrom !== '') {
            $query->where('sold_at', '>=', Carbon::parse($dateFrom)->startOfDay());
        }

        if ($dateTo !== '') {
            $query->where('sold_at', '<=', Carbon::parse($dateTo)->endOfDay());
        }

        $sales = $query->limit(200)->get();

        // Calcular KPIs gerenciales sobre el conjunto filtrado
        $grossRevenue = 0.0;
        $refundedTotal = 0.0;
        $grossCost = 0.0;
        $validSalesCount = 0;
        $voidedCount = 0;
        $paymentsByMethod = [];

        $items = $sales->map(function (Sale $s) use (
            &$grossRevenue,
            &$refundedTotal,
            &$grossCost,
            &$validSalesCount,
            &$voidedCount,
            &$paymentsByMethod
        ) {
            $unitsCount = (int) $s->sale_items->sum('quantity');
            $costTotal = round((float) $s->sale_items->sum(fn (SaleItem $i) => $i->quantity * $i->unit_cost_snapshot), 2);
            $returnedAmount = round((float) $s->sale_returns->sum('total_refund_amount'), 2);
            $netSaleAmount = max(0.0, round((float) $s->total_amount - $returnedAmount, 2));
            $profit = $s->status === 'cancelled' ? 0.0 : round($netSaleAmount - $costTotal, 2);

            if ($s->status === 'cancelled') {
                $voidedCount++;
            } else {
                $validSalesCount++;
                $grossRevenue += (float) $s->total_amount;
                $refundedTotal += $returnedAmount;
                $grossCost += $costTotal;

                foreach ($s->sale_payments as $p) {
                    $mName = $p->payment_method?->name ?? 'Otro';
                    $mType = $p->payment_method?->method_type ?? 'other';
                    if (!isset($paymentsByMethod[$mName])) {
                        $paymentsByMethod[$mName] = ['name' => $mName, 'method_type' => $mType, 'total' => 0.0, 'count' => 0];
                    }
                    $paymentsByMethod[$mName]['total'] = round($paymentsByMethod[$mName]['total'] + (float) $p->amount, 2);
                    $paymentsByMethod[$mName]['count']++;
                }
            }

            $activeInvoice = $s->invoices->firstWhere('status', 'issued') ?? $s->invoices->first();
            $sellerName = $s->employee
                ? trim(($s->employee->person?->first_name ?? '') . ' ' . ($s->employee->person?->last_name ?? ''))
                : null;

            return [
                'id' => $s->id,
                'sale_number' => $s->sale_number,
                'branch_id' => $s->branch_id,
                'branch_name' => $s->branch?->name,
                'branch_code' => $s->branch?->code,
                'warehouse_id' => $s->warehouse_id,
                'warehouse_name' => $s->warehouse?->name,
                'cash_register_name' => $s->cash_register_session?->cash_register?->name,
                'customer_id' => $s->customer_id,
                'customer_name' => $s->customer_name_snapshot,
                'customer_tax_id' => $s->customer_tax_id_snapshot,
                'seller_employee_id' => $s->seller_employee_id,
                'seller_name' => $sellerName,
                'sale_channel' => $s->sale_channel,
                'status' => $s->status,
                'subtotal' => (float) $s->subtotal,
                'discount_total' => (float) $s->discount_total,
                'tax_total' => (float) $s->tax_total,
                'total_amount' => (float) $s->total_amount,
                'returned_amount' => $returnedAmount,
                'net_amount' => $s->status === 'cancelled' ? 0.0 : $netSaleAmount,
                'cost_total' => $costTotal,
                'profit_estimated' => $profit,
                'items_count' => $s->sale_items->count(),
                'units_count' => $unitsCount,
                'currency_code' => $s->currency_code,
                'notes' => $s->notes,
                'sold_at' => $s->sold_at?->toIso8601String(),
                'payments' => $s->sale_payments->map(fn (SalePayment $p) => [
                    'id' => $p->id,
                    'payment_method_id' => $p->payment_method_id,
                    'method_name' => $p->payment_method?->name ?? 'Pago',
                    'method_type' => $p->payment_method?->method_type ?? 'other',
                    'amount' => (float) $p->amount,
                    'reference_number' => $p->reference_number,
                ])->values(),
                'invoice' => $activeInvoice ? [
                    'id' => $activeInvoice->id,
                    'document_type' => $activeInvoice->document_type,
                    'invoice_number' => $activeInvoice->invoice_number,
                    'status' => $activeInvoice->status,
                ] : null,
                'returns_count' => $s->sale_returns->count(),
            ];
        })->values();

        $netRevenue = max(0.0, round($grossRevenue - $refundedTotal, 2));
        $grossProfit = round($netRevenue - $grossCost, 2);
        $marginPct = $netRevenue > 0 ? round(($grossProfit / $netRevenue) * 100, 1) : 0.0;
        $avgTicket = $validSalesCount > 0 ? round($netRevenue / $validSalesCount, 2) : 0.0;

        return $this->success([
            'items' => $items,
            'stats' => [
                'total_sales' => $sales->count(),
                'valid_sales' => $validSalesCount,
                'voided_sales' => $voidedCount,
                'gross_revenue' => round($grossRevenue, 2),
                'refunded_total' => round($refundedTotal, 2),
                'net_revenue' => $netRevenue,
                'gross_cost' => round($grossCost, 2),
                'gross_profit' => $grossProfit,
                'margin_pct' => $marginPct,
                'avg_ticket' => $avgTicket,
                'payments_by_method' => array_values($paymentsByMethod),
            ],
        ], 'Ventas obtenidas');
    }

    public function show(string $id): JsonResponse
    {
        $sale = Sale::with([
            'branch:id,code,name,city,address_line,phone,email',
            'warehouse:id,code,name',
            'customer.person:id,first_name,last_name,phone,email,document_number',
            'employee.person:id,first_name,last_name',
            'cash_register_session.cash_register:id,code,name',
            'sale_items.product_variant.product:id,name,sku_prefix',
            'sale_items.sale_return_items',
            'sale_payments.payment_method:id,code,name,method_type',
            'invoices' => fn ($q) => $q->orderByDesc('id'),
            'sale_returns.sale_return_items.product_variant.product:id,name',
            'sale_returns.user:id,username,email',
            'employee_commissions.employee.person:id,first_name,last_name',
        ])->findOrFail($id);

        $items = $sale->sale_items->map(function (SaleItem $item) {
            $returnedQty = (int) $item->sale_return_items->sum('quantity');
            $returnableQty = max(0, (int) $item->quantity - $returnedQty);
            $costLine = round($item->quantity * $item->unit_cost_snapshot, 2);
            $marginLine = round((float) $item->line_total - $costLine, 2);

            return [
                'id' => $item->id,
                'variant_id' => $item->variant_id,
                'sku' => $item->product_variant?->sku,
                'product_name' => $item->product_variant?->product?->name ?? 'Producto',
                'variant_label' => $item->product_variant?->variant_label ?: 'Estándar',
                'quantity' => (int) $item->quantity,
                'returned_qty' => $returnedQty,
                'returnable_qty' => $returnableQty,
                'unit_price' => (float) $item->unit_price,
                'unit_cost_snapshot' => (float) $item->unit_cost_snapshot,
                'discount_amount' => (float) $item->discount_amount,
                'tax_amount' => (float) $item->tax_amount,
                'line_total' => (float) $item->line_total,
                'cost_line' => $costLine,
                'margin_line' => $marginLine,
            ];
        })->values();

        $totalCost = round((float) $items->sum('cost_line'), 2);
        $totalReturned = round((float) $sale->sale_returns->sum('total_refund_amount'), 2);
        $netTotal = $sale->status === 'cancelled' ? 0.0 : max(0.0, round((float) $sale->total_amount - $totalReturned, 2));

        $sellerName = $sale->employee
            ? trim(($sale->employee->person?->first_name ?? '') . ' ' . ($sale->employee->person?->last_name ?? ''))
            : null;

        return $this->success([
            'id' => $sale->id,
            'sale_number' => $sale->sale_number,
            'status' => $sale->status,
            'sale_channel' => $sale->sale_channel,
            'sold_at' => $sale->sold_at?->toIso8601String(),
            'currency_code' => $sale->currency_code,
            'subtotal' => (float) $sale->subtotal,
            'discount_total' => (float) $sale->discount_total,
            'tax_total' => (float) $sale->tax_total,
            'total_amount' => (float) $sale->total_amount,
            'returned_amount' => $totalReturned,
            'net_amount' => $netTotal,
            'cost_total' => $totalCost,
            'profit_estimated' => $sale->status === 'cancelled' ? 0.0 : round($netTotal - $totalCost, 2),
            'notes' => $sale->notes,
            'branch' => $sale->branch,
            'warehouse' => $sale->warehouse,
            'cash_register' => $sale->cash_register_session?->cash_register,
            'customer_id' => $sale->customer_id,
            'customer_name' => $sale->customer_name_snapshot,
            'customer_tax_id' => $sale->customer_tax_id_snapshot,
            'customer_phone' => $sale->customer?->person?->phone,
            'customer_email' => $sale->customer?->person?->email,
            'seller_name' => $sellerName,
            'items' => $items,
            'payments' => $sale->sale_payments->map(fn (SalePayment $p) => [
                'id' => $p->id,
                'payment_method_id' => $p->payment_method_id,
                'method_name' => $p->payment_method?->name ?? 'Pago',
                'method_type' => $p->payment_method?->method_type ?? 'other',
                'amount' => (float) $p->amount,
                'reference_number' => $p->reference_number,
                'paid_at' => $p->paid_at?->toIso8601String(),
            ])->values(),
            'invoices' => $sale->invoices->map(fn (Invoice $inv) => [
                'id' => $inv->id,
                'document_type' => $inv->document_type,
                'invoice_series' => $inv->invoice_series,
                'invoice_number' => $inv->invoice_number,
                'customer_tax_id' => $inv->customer_tax_id,
                'customer_legal_name' => $inv->customer_legal_name,
                'subtotal' => (float) $inv->subtotal,
                'tax_amount' => (float) $inv->tax_amount,
                'total_amount' => (float) $inv->total_amount,
                'status' => $inv->status,
                'issued_at' => $inv->issued_at?->toIso8601String(),
                'voided_at' => $inv->voided_at?->toIso8601String(),
                'external_cuf' => $inv->external_cuf,
            ])->values(),
            'returns' => $sale->sale_returns->map(fn (SaleReturn $r) => [
                'id' => $r->id,
                'return_number' => $r->return_number,
                'return_type' => $r->return_type,
                'refund_method' => $r->refund_method,
                'total_refund_amount' => (float) $r->total_refund_amount,
                'reason' => $r->reason,
                'returned_at' => $r->returned_at?->toIso8601String(),
                'processed_by' => $r->user?->username ?? 'Sistema',
                'items' => $r->sale_return_items->map(fn (SaleReturnItem $ri) => [
                    'id' => $ri->id,
                    'sku' => $ri->product_variant?->sku,
                    'product_name' => $ri->product_variant?->product?->name,
                    'variant_label' => $ri->product_variant?->variant_label,
                    'quantity' => (int) $ri->quantity,
                    'refund_amount' => (float) $ri->refund_amount,
                    'item_condition' => $ri->item_condition,
                    'restocked' => (bool) $ri->restocked,
                ])->values(),
            ])->values(),
            'commissions' => $sale->employee_commissions->map(fn (EmployeeCommission $c) => [
                'id' => $c->id,
                'employee_name' => trim(($c->employee?->person?->first_name ?? '') . ' ' . ($c->employee?->person?->last_name ?? '')),
                'commission_rate' => (float) $c->commission_rate,
                'commission_amount' => (float) $c->commission_amount,
                'status' => $c->status,
            ])->values(),
        ], 'Detalle de venta obtenido');
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'warehouse_id' => ['required', 'integer', 'exists:warehouses,id'],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'customer_name_snapshot' => ['nullable', 'string', 'max:200'],
            'customer_tax_id_snapshot' => ['nullable', 'string', 'max:50'],
            'seller_employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'sale_channel' => ['nullable', Rule::in(['pos', 'online', 'whatsapp', 'marketplace'])],
            'discount_total' => ['nullable', 'numeric', 'min:0'],
            'coupon_code' => ['nullable', 'string', 'max:50'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'issue_document_type' => ['nullable', Rule::in(['none', 'receipt', 'invoice'])],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'integer', 'exists:product_variants,id'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:9999'],
            'items.*.unit_price' => ['nullable', 'numeric', 'min:0'],
            'items.*.discount_amount' => ['nullable', 'numeric', 'min:0'],
            'payments' => ['required', 'array', 'min:1'],
            'payments.*.payment_method_id' => ['required', 'integer', 'exists:payment_methods,id'],
            'payments.*.amount' => ['required', 'numeric', 'gt:0'],
            'payments.*.reference_number' => ['nullable', 'string', 'max:100'],
            'payments.*.gift_card_id' => ['nullable', 'integer', 'exists:gift_cards,id'],
            'payments.*.gift_card_code' => ['nullable', 'string', 'max:50'],
        ]);

        $result = $this->saleService->createSale(
            payload: $validated,
            userId: $request->user()?->id,
            ipAddress: $request->ip(),
            userAgent: $request->userAgent()
        );

        $sale = $result['sale'];
        $docType = $validated['issue_document_type'] ?? 'none';

        if (in_array($docType, ['receipt', 'invoice'], true)) {
            $this->createInvoiceRecord(
                sale: $sale,
                documentType: $docType,
                legalName: $sale->customer_name_snapshot ?: 'SIN NOMBRE',
                taxId: $sale->customer_tax_id_snapshot,
                series: $docType === 'invoice' ? 'A' : 'R',
                externalCuf: null,
                userId: $request->user()?->id,
                ipAddress: $request->ip(),
                userAgent: $request->userAgent()
            );
        }

        return $this->show((string) $sale->id)->setStatusCode(201);
    }

    public function updateNotes(Request $request, string $id): JsonResponse
    {
        $sale = Sale::findOrFail($id);
        $validated = $request->validate([
            'notes' => ['nullable', 'string', 'max:1500'],
        ]);

        $old = $sale->notes;
        $sale->notes = !empty($validated['notes']) ? trim($validated['notes']) : null;
        $sale->save();

        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $sale->branch_id,
            'entity_table' => 'sales',
            'entity_id' => $sale->id,
            'action' => 'UPDATE',
            'old_values' => ['notes' => $old],
            'new_values' => ['notes' => $sale->notes],
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
        ]);

        return $this->show((string) $sale->id);
    }

    public function voidSale(Request $request, string $id): JsonResponse
    {
        $sale = Sale::with(['sale_items', 'sale_payments.payment_method', 'invoices', 'sale_returns', 'loyalty_transactions', 'employee_commissions'])
            ->findOrFail($id);

        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        if ($sale->status === 'cancelled') {
            return $this->error('Esta venta ya fue anulada previamente.', 422);
        }

        if (in_array($sale->status, ['refunded', 'partial_refund'], true) || $sale->sale_returns->isNotEmpty()) {
            return $this->error('Esta venta ya tiene devoluciones registradas. Gestiona el saldo restante mediante devolución.', 422);
        }

        $reason = trim($validated['reason']);

        DB::transaction(function () use ($sale, $reason, $request) {
            // 1. Devolver stock al almacén origen vía InventoryService
            foreach ($sale->sale_items as $item) {
                $this->inventoryService->applyMovement(
                    warehouseId: $sale->warehouse_id,
                    variantId: $item->variant_id,
                    movementType: 'return_in',
                    signedQuantity: (int) $item->quantity,
                    unitCost: (float) $item->unit_cost_snapshot,
                    referenceType: 'sale_void',
                    referenceId: $sale->id,
                    notes: mb_substr("Anulación venta {$sale->sale_number}: {$reason}", 0, 255),
                    userId: $request->user()?->id,
                    ipAddress: $request->ip(),
                    userAgent: $request->userAgent(),
                    branchId: $sale->branch_id
                );
            }

            // 2. Revertir crédito en tienda si se usó como pago
            $storeCreditPaid = (float) $sale->sale_payments
                ->filter(fn (SalePayment $p) => $p->payment_method?->method_type === 'store_credit')
                ->sum('amount');

            if ($storeCreditPaid > 0 && $sale->customer_id) {
                $customer = Customer::lockForUpdate()->find($sale->customer_id);
                if ($customer) {
                    $customer->store_credit = round((float) $customer->store_credit + $storeCreditPaid, 2);
                    $customer->save();
                }
            }

            // 2b. Reembolsar saldo a Gift Cards usadas en la venta anulada
            foreach ($sale->sale_payments->whereNotNull('gift_card_id') as $gcPay) {
                $gc = GiftCard::lockForUpdate()->find($gcPay->gift_card_id);
                if ($gc) {
                    $refundAmt = round((float) $gcPay->amount, 2);
                    $newBal = round((float) $gc->current_balance + $refundAmt, 2);
                    if ($newBal > (float) $gc->initial_balance) {
                        $gc->initial_balance = $newBal;
                    }
                    $gc->current_balance = $newBal;
                    if ($gc->status === 'depleted' && $newBal > 0) {
                        $gc->status = 'active';
                    }
                    $gc->save();

                    GiftCardTransaction::create([
                        'gift_card_id' => $gc->id,
                        'sale_id' => $sale->id,
                        'transaction_type' => 'refund',
                        'amount_delta' => $refundAmt,
                        'balance_after' => $newBal,
                    ]);
                }
            }

            // 3. Revertir puntos de fidelidad ganados por esta venta
            $earnedPoints = (int) $sale->loyalty_transactions->sum('points_delta');
            if ($earnedPoints > 0 && $sale->customer_id) {
                $customer = Customer::lockForUpdate()->find($sale->customer_id);
                if ($customer) {
                    $delta = -min($earnedPoints, (int) $customer->loyalty_points);
                    if ($delta !== 0) {
                        $customer->loyalty_points = max(0, (int) $customer->loyalty_points + $delta);
                        $customer->save();
                        LoyaltyTransaction::create([
                            'customer_id' => $customer->id,
                            'sale_id' => $sale->id,
                            'points_delta' => $delta,
                            'balance_after' => $customer->loyalty_points,
                            'reason' => "Reverso por anulación {$sale->sale_number}",
                        ]);
                    }
                }
            }

            // 4. Cancelar comisiones pendientes o aprobadas no pagadas
            EmployeeCommission::where('sale_id', $sale->id)
                ->whereIn('status', ['pending', 'approved'])
                ->update(['status' => 'cancelled']);

            // 5. Anular comprobantes / facturas emitidas
            Invoice::where('sale_id', $sale->id)
                ->where('status', 'issued')
                ->update([
                    'status' => 'voided',
                    'voided_at' => now(),
                ]);

            // 6. Marcar venta como anulada
            $oldStatus = $sale->status;
            $sale->status = 'cancelled';
            $sale->notes = trim(($sale->notes ? $sale->notes . "\n" : '') . "[ANULADA]: {$reason}");
            $sale->save();

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $sale->branch_id,
                'entity_table' => 'sales',
                'entity_id' => $sale->id,
                'action' => 'UPDATE',
                'old_values' => ['status' => $oldStatus],
                'new_values' => ['status' => 'cancelled', 'reason' => $reason],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);
        });

        return $this->show((string) $sale->id);
    }

    // =========================================================================
    // DEVOLUCIONES Y CAMBIOS
    // =========================================================================

    public function indexReturns(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id');
        $returnType = trim((string) $request->query('return_type', ''));
        $search = trim((string) $request->query('search', ''));

        $query = SaleReturn::with([
            'sale:id,sale_number,customer_name_snapshot,total_amount',
            'branch:id,code,name',
            'warehouse:id,code,name',
            'user:id,username,email',
            'sale_return_items.product_variant.product:id,name',
        ])->orderByDesc('returned_at')->orderByDesc('id');

        if ($branchId !== null && $branchId !== '' && $branchId !== 'all') {
            $query->where('branch_id', (int) $branchId);
        }

        if ($returnType !== '') {
            $query->where('return_type', $returnType);
        }

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(return_number) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(reason, \'\')) LIKE ?', [$needle])
                    ->orWhereHas('sale', fn ($sq) => $sq->whereRaw('LOWER(sale_number) LIKE ?', [$needle])
                        ->orWhereRaw('LOWER(customer_name_snapshot) LIKE ?', [$needle]));
            });
        }

        $returns = $query->limit(150)->get();

        $items = $returns->map(fn (SaleReturn $r) => [
            'id' => $r->id,
            'return_number' => $r->return_number,
            'sale_id' => $r->sale_id,
            'sale_number' => $r->sale?->sale_number,
            'customer_name' => $r->sale?->customer_name_snapshot,
            'branch_name' => $r->branch?->name,
            'warehouse_name' => $r->warehouse?->name,
            'return_type' => $r->return_type,
            'refund_method' => $r->refund_method,
            'total_refund_amount' => (float) $r->total_refund_amount,
            'reason' => $r->reason,
            'returned_at' => $r->returned_at?->toIso8601String(),
            'processed_by' => $r->user?->username ?? 'Admin',
            'units_count' => (int) $r->sale_return_items->sum('quantity'),
            'restocked_units' => (int) $r->sale_return_items->where('restocked', true)->sum('quantity'),
            'items' => $r->sale_return_items->map(fn (SaleReturnItem $ri) => [
                'id' => $ri->id,
                'sku' => $ri->product_variant?->sku,
                'product_name' => $ri->product_variant?->product?->name,
                'variant_label' => $ri->product_variant?->variant_label,
                'quantity' => (int) $ri->quantity,
                'refund_amount' => (float) $ri->refund_amount,
                'item_condition' => $ri->item_condition,
                'restocked' => (bool) $ri->restocked,
            ])->values(),
        ])->values();

        return $this->success([
            'items' => $items,
            'stats' => [
                'total_returns' => $returns->count(),
                'total_refunded' => round((float) $returns->sum('total_refund_amount'), 2),
                'total_units' => (int) $items->sum('units_count'),
                'restocked_units' => (int) $items->sum('restocked_units'),
            ],
        ], 'Devoluciones obtenidas');
    }

    public function storeReturn(Request $request, string $saleId): JsonResponse
    {
        $sale = Sale::with(['sale_items.sale_return_items', 'invoices'])->findOrFail($saleId);

        if (in_array($sale->status, ['cancelled', 'refunded'], true)) {
            return $this->error('No se pueden registrar devoluciones en una venta anulada o ya devuelta por completo.', 422);
        }

        $validated = $request->validate([
            'return_type' => ['required', Rule::in(['refund', 'exchange', 'store_credit'])],
            'refund_method' => ['required', Rule::in(['cash', 'card', 'qr_transfer', 'store_credit'])],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'issue_credit_note' => ['nullable', 'boolean'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.sale_item_id' => ['required', 'integer'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
            'items.*.item_condition' => ['required', Rule::in(['resellable', 'damaged', 'defective'])],
        ]);

        if (($validated['refund_method'] === 'store_credit' || $validated['return_type'] === 'store_credit') && !$sale->customer_id) {
            throw ValidationException::withMessages([
                'refund_method' => ['Para reembolsar como Crédito en Tienda la venta debe tener un cliente registrado.'],
            ]);
        }

        $saleItemsById = $sale->sale_items->keyBy('id');
        $preparedLines = [];
        $totalRefund = 0.0;

        foreach ($validated['items'] as $row) {
            $item = $saleItemsById->get((int) $row['sale_item_id']);
            if (!$item) {
                throw ValidationException::withMessages([
                    'items' => ['Uno de los ítems seleccionados no pertenece a esta venta.'],
                ]);
            }

            $alreadyReturned = (int) $item->sale_return_items->sum('quantity');
            $remaining = max(0, (int) $item->quantity - $alreadyReturned);
            $qty = (int) $row['quantity'];

            if ($qty > $remaining) {
                throw ValidationException::withMessages([
                    'items' => ["Cantidad a devolver ({$qty}) supera el saldo retornable ({$remaining}) del ítem #{$item->id}."],
                ]);
            }

            // Proporcional al total neto de la línea
            $unitNet = $item->quantity > 0 ? ((float) $item->line_total / (int) $item->quantity) : (float) $item->unit_price;
            $lineRefund = round($unitNet * $qty, 2);
            $totalRefund = round($totalRefund + $lineRefund, 2);

            $preparedLines[] = [
                'sale_item' => $item,
                'quantity' => $qty,
                'refund_amount' => $lineRefund,
                'item_condition' => $row['item_condition'],
                'restocked' => $row['item_condition'] === 'resellable',
            ];
        }

        $saleReturn = DB::transaction(function () use ($sale, $validated, $preparedLines, $totalRefund, $request) {
            $returnNumber = CodeGenerator::next('sale_returns', 'DEV-', 5, 'return_number');

            $ret = SaleReturn::create([
                'return_number' => $returnNumber,
                'sale_id' => $sale->id,
                'branch_id' => $sale->branch_id,
                'warehouse_id' => $sale->warehouse_id,
                'processed_by_user_id' => $request->user()?->id,
                'return_type' => $validated['return_type'],
                'refund_method' => $validated['refund_method'],
                'total_refund_amount' => $totalRefund,
                'reason' => trim($validated['reason']),
                'returned_at' => now(),
            ]);

            foreach ($preparedLines as $line) {
                $item = $line['sale_item'];

                SaleReturnItem::create([
                    'sale_return_id' => $ret->id,
                    'sale_item_id' => $item->id,
                    'variant_id' => $item->variant_id,
                    'quantity' => $line['quantity'],
                    'refund_amount' => $line['refund_amount'],
                    'item_condition' => $line['item_condition'],
                    'restocked' => $line['restocked'],
                ]);

                if ($line['restocked']) {
                    $this->inventoryService->applyMovement(
                        warehouseId: $sale->warehouse_id,
                        variantId: $item->variant_id,
                        movementType: 'return_in',
                        signedQuantity: $line['quantity'],
                        unitCost: (float) $item->unit_cost_snapshot,
                        referenceType: 'sale_return',
                        referenceId: $ret->id,
                        notes: mb_substr("Devolución {$ret->return_number} · Venta {$sale->sale_number}", 0, 255),
                        userId: $request->user()?->id,
                        ipAddress: $request->ip(),
                        userAgent: $request->userAgent(),
                        branchId: $sale->branch_id
                    );
                }
            }

            // Si es crédito en tienda, abonar al saldo del cliente
            if (($validated['refund_method'] === 'store_credit' || $validated['return_type'] === 'store_credit') && $sale->customer_id) {
                $customer = Customer::lockForUpdate()->findOrFail($sale->customer_id);
                $customer->store_credit = round((float) $customer->store_credit + $totalRefund, 2);
                $customer->save();
            }

            // Determinar si la venta queda en partial_refund o refunded
            $sale->load('sale_items.sale_return_items');
            $allReturned = $sale->sale_items->every(function (SaleItem $si) {
                return (int) $si->sale_return_items->sum('quantity') >= (int) $si->quantity;
            });

            $sale->status = $allReturned ? 'refunded' : 'partial_refund';
            $sale->save();

            if ($allReturned) {
                EmployeeCommission::where('sale_id', $sale->id)
                    ->whereIn('status', ['pending', 'approved'])
                    ->update(['status' => 'cancelled']);
            }

            // Nota de crédito opcional en invoices
            if (!empty($validated['issue_credit_note'])) {
                $ncNumber = CodeGenerator::next('invoices', 'NC-', 5, 'invoice_number');
                Invoice::create([
                    'sale_id' => $sale->id,
                    'branch_id' => $sale->branch_id,
                    'document_type' => 'credit_note',
                    'invoice_series' => 'NC',
                    'invoice_number' => $ncNumber,
                    'customer_tax_id' => $sale->customer_tax_id_snapshot,
                    'customer_legal_name' => $sale->customer_name_snapshot ?: 'SIN NOMBRE',
                    'subtotal' => $totalRefund,
                    'tax_amount' => 0.0,
                    'total_amount' => $totalRefund,
                    'status' => 'issued',
                    'issued_at' => now(),
                ]);
            }

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $sale->branch_id,
                'entity_table' => 'sale_returns',
                'entity_id' => $ret->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => [
                    'return_number' => $ret->return_number,
                    'sale_number' => $sale->sale_number,
                    'total_refund_amount' => $totalRefund,
                    'sale_new_status' => $sale->status,
                ],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);

            return $ret;
        });

        return $this->success($saleReturn, 'Devolución registrada correctamente', 201);
    }

    // =========================================================================
    // FACTURAS Y COMPROBANTES
    // =========================================================================

    public function indexInvoices(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id');
        $docType = trim((string) $request->query('document_type', ''));
        $status = trim((string) $request->query('status', ''));
        $search = trim((string) $request->query('search', ''));

        $query = Invoice::with([
            'sale:id,sale_number,status,sold_at',
            'branch:id,code,name',
        ])->orderByDesc('issued_at')->orderByDesc('id');

        if ($branchId !== null && $branchId !== '' && $branchId !== 'all') {
            $query->where('branch_id', (int) $branchId);
        }

        if ($docType !== '') {
            $query->where('document_type', $docType);
        }

        if ($status !== '') {
            $query->where('status', $status);
        }

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(invoice_number) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(customer_legal_name) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(customer_tax_id, \'\')) LIKE ?', [$needle])
                    ->orWhereHas('sale', fn ($sq) => $sq->whereRaw('LOWER(sale_number) LIKE ?', [$needle]));
            });
        }

        $invoices = $query->limit(200)->get();

        $items = $invoices->map(fn (Invoice $inv) => [
            'id' => $inv->id,
            'sale_id' => $inv->sale_id,
            'sale_number' => $inv->sale?->sale_number,
            'sale_status' => $inv->sale?->status,
            'branch_id' => $inv->branch_id,
            'branch_name' => $inv->branch?->name,
            'document_type' => $inv->document_type,
            'invoice_series' => $inv->invoice_series,
            'invoice_number' => $inv->invoice_number,
            'customer_tax_id' => $inv->customer_tax_id,
            'customer_legal_name' => $inv->customer_legal_name,
            'subtotal' => (float) $inv->subtotal,
            'tax_amount' => (float) $inv->tax_amount,
            'total_amount' => (float) $inv->total_amount,
            'status' => $inv->status,
            'issued_at' => $inv->issued_at?->toIso8601String(),
            'voided_at' => $inv->voided_at?->toIso8601String(),
            'external_cuf' => $inv->external_cuf,
        ])->values();

        $issued = $invoices->where('status', 'issued');

        return $this->success([
            'items' => $items,
            'stats' => [
                'total' => $invoices->count(),
                'issued_count' => $issued->count(),
                'voided_count' => $invoices->where('status', 'voided')->count(),
                'issued_amount' => round((float) $issued->whereIn('document_type', ['invoice', 'receipt'])->sum('total_amount'), 2),
                'credit_notes_amount' => round((float) $issued->where('document_type', 'credit_note')->sum('total_amount'), 2),
            ],
        ], 'Comprobantes obtenidos');
    }

    public function emitInvoice(Request $request, string $saleId): JsonResponse
    {
        $sale = Sale::findOrFail($saleId);

        if ($sale->status === 'cancelled') {
            return $this->error('No se puede emitir comprobante para una venta anulada.', 422);
        }

        $validated = $request->validate([
            'document_type' => ['required', Rule::in(['receipt', 'invoice'])],
            'customer_legal_name' => ['required', 'string', 'max:200'],
            'customer_tax_id' => ['nullable', 'string', 'max:50'],
            'invoice_series' => ['nullable', 'string', 'max:20'],
            'external_cuf' => ['nullable', 'string', 'max:120'],
        ]);

        $alreadyActive = Invoice::where('sale_id', $sale->id)
            ->where('document_type', $validated['document_type'])
            ->where('status', 'issued')
            ->exists();

        if ($alreadyActive) {
            return $this->error('Esta venta ya cuenta con un comprobante vigente de ese tipo. Anúlalo primero si deseas reemitirlo.', 422);
        }

        $invoice = $this->createInvoiceRecord(
            sale: $sale,
            documentType: $validated['document_type'],
            legalName: trim($validated['customer_legal_name']),
            taxId: !empty($validated['customer_tax_id']) ? trim($validated['customer_tax_id']) : null,
            series: !empty($validated['invoice_series']) ? strtoupper(trim($validated['invoice_series'])) : ($validated['document_type'] === 'invoice' ? 'A' : 'R'),
            externalCuf: !empty($validated['external_cuf']) ? trim($validated['external_cuf']) : null,
            userId: $request->user()?->id,
            ipAddress: $request->ip(),
            userAgent: $request->userAgent()
        );

        return $this->success($invoice, 'Comprobante emitido correctamente', 201);
    }

    public function voidInvoice(Request $request, string $invoiceId): JsonResponse
    {
        $invoice = Invoice::findOrFail($invoiceId);

        if ($invoice->status === 'voided') {
            return $this->error('El comprobante ya se encuentra anulado.', 422);
        }

        $invoice->status = 'voided';
        $invoice->voided_at = now();
        $invoice->save();

        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $invoice->branch_id,
            'entity_table' => 'invoices',
            'entity_id' => $invoice->id,
            'action' => 'UPDATE',
            'old_values' => ['status' => 'issued'],
            'new_values' => ['status' => 'voided', 'invoice_number' => $invoice->invoice_number],
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
        ]);

        return $this->success($invoice, 'Comprobante anulado correctamente');
    }

    // =========================================================================
    // MÉTODOS DE PAGO (ADMINISTRACIÓN)
    // =========================================================================

    public function indexPaymentMethods(): JsonResponse
    {
        $totals = SalePayment::query()
            ->selectRaw('payment_method_id, COUNT(*) as tx_count, COALESCE(SUM(amount), 0) as total_amount')
            ->groupBy('payment_method_id')
            ->get()
            ->keyBy('payment_method_id');

        $items = PaymentMethod::orderBy('id')->get()->map(function (PaymentMethod $pm) use ($totals) {
            $t = $totals->get($pm->id);
            return [
                'id' => $pm->id,
                'code' => $pm->code,
                'name' => $pm->name,
                'method_type' => $pm->method_type,
                'is_active' => (bool) $pm->is_active,
                'tx_count' => (int) ($t?->tx_count ?? 0),
                'total_amount' => round((float) ($t?->total_amount ?? 0), 2),
            ];
        })->values();

        return $this->success($items, 'Métodos de pago obtenidos');
    }

    public function storePaymentMethod(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:30', 'unique:payment_methods,code'],
            'name' => ['required', 'string', 'max:100'],
            'method_type' => ['required', Rule::in(['cash', 'card', 'qr_transfer', 'store_credit', 'gift_card', 'other'])],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $pm = PaymentMethod::create([
            'code' => strtoupper(trim($validated['code'])),
            'name' => trim($validated['name']),
            'method_type' => $validated['method_type'],
            'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : true,
        ]);

        return $this->success($pm, 'Método de pago creado', 201);
    }

    public function updatePaymentMethod(Request $request, string $id): JsonResponse
    {
        $pm = PaymentMethod::findOrFail($id);

        $validated = $request->validate([
            'code' => ['sometimes', 'required', 'string', 'max:30', Rule::unique('payment_methods', 'code')->ignore($pm->id)],
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'method_type' => ['sometimes', 'required', Rule::in(['cash', 'card', 'qr_transfer', 'store_credit', 'gift_card', 'other'])],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $pm->fill([
            'code' => isset($validated['code']) ? strtoupper(trim($validated['code'])) : $pm->code,
            'name' => isset($validated['name']) ? trim($validated['name']) : $pm->name,
            'method_type' => $validated['method_type'] ?? $pm->method_type,
            'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : $pm->is_active,
        ]);
        $pm->save();

        return $this->success($pm, 'Método de pago actualizado');
    }

    // =========================================================================
    // HELPER PRIVADO
    // =========================================================================

    private function createInvoiceRecord(
        Sale $sale,
        string $documentType,
        string $legalName,
        ?string $taxId,
        ?string $series,
        ?string $externalCuf,
        ?int $userId,
        ?string $ipAddress,
        ?string $userAgent
    ): Invoice {
        $prefix = $documentType === 'invoice' ? 'FAC-' : 'REC-';
        $number = CodeGenerator::next('invoices', $prefix, 5, 'invoice_number');

        $invoice = Invoice::create([
            'sale_id' => $sale->id,
            'branch_id' => $sale->branch_id,
            'document_type' => $documentType,
            'invoice_series' => $series,
            'invoice_number' => $number,
            'customer_tax_id' => $taxId,
            'customer_legal_name' => mb_substr($legalName, 0, 200),
            'subtotal' => (float) $sale->subtotal - (float) $sale->discount_total,
            'tax_amount' => (float) $sale->tax_total,
            'total_amount' => (float) $sale->total_amount,
            'status' => 'issued',
            'issued_at' => now(),
            'external_cuf' => $externalCuf,
        ]);

        AuditLog::create([
            'user_id' => $userId,
            'branch_id' => $sale->branch_id,
            'entity_table' => 'invoices',
            'entity_id' => $invoice->id,
            'action' => 'INSERT',
            'old_values' => null,
            'new_values' => [
                'invoice_number' => $invoice->invoice_number,
                'document_type' => $invoice->document_type,
                'sale_id' => $sale->id,
                'total_amount' => $invoice->total_amount,
            ],
            'ip_address' => $ipAddress,
            'user_agent' => $userAgent ? substr($userAgent, 0, 300) : null,
        ]);

        return $invoice;
    }
}
