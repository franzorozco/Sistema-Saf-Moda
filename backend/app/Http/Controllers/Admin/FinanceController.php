<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\CashRegisterSession;
use App\Models\Customer;
use App\Models\EmployeeCommission;
use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\GiftCard;
use App\Models\GiftCardTransaction;
use App\Models\Layaway;
use App\Models\LayawayPayment;
use App\Models\PaymentMethod;
use App\Models\PurchaseOrder;
use App\Models\Sale;
use App\Models\SaleDiscount;
use App\Models\SalePayment;
use App\Models\SaleReturn;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class FinanceController extends Controller
{
    use ApiResponse;

    public function meta(): JsonResponse
    {
        $branches = Branch::where('is_active', true)
            ->orderByDesc('is_main')
            ->orderBy('id')
            ->get(['id', 'code', 'name', 'city', 'is_main']);

        $paymentMethods = PaymentMethod::where('is_active', true)
            ->orderBy('id')
            ->get(['id', 'code', 'name', 'method_type']);

        $expenseCategories = ExpenseCategory::orderBy('id')->get();

        return $this->success([
            'branches' => $branches,
            'payment_methods' => $paymentMethods,
            'expense_categories' => $expenseCategories,
        ], 'Metadatos financieros obtenidos');
    }

    public function overview(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id');
        $dateFrom = trim((string) $request->query('date_from', ''));
        $dateTo = trim((string) $request->query('date_to', ''));

        $fromCarbon = $dateFrom !== '' ? Carbon::parse($dateFrom)->startOfDay() : null;
        $toCarbon = $dateTo !== '' ? Carbon::parse($dateTo)->endOfDay() : null;
        $branchFilter = ($branchId !== null && $branchId !== '' && $branchId !== 'all') ? (int) $branchId : null;

        // 1. VENTAS DE MERCADERÍA (No incluye ventas/emisión de Gift Cards)
        $salesQuery = Sale::with([
            'branch:id,code,name',
            'sale_items',
            'sale_payments.payment_method:id,code,name,method_type',
            'sale_payments.gift_card:id,code',
        ])->where('status', '!=', 'cancelled');

        if ($branchFilter) {
            $salesQuery->where('branch_id', $branchFilter);
        }
        if ($fromCarbon) {
            $salesQuery->where('sold_at', '>=', $fromCarbon);
        }
        if ($toCarbon) {
            $salesQuery->where('sold_at', '<=', $toCarbon);
        }

        $sales = $salesQuery->get();
        $saleIds = $sales->pluck('id')->all();

        $grossMerchandiseSales = round((float) $sales->sum('subtotal'), 2);
        $discountsTotal = round((float) $sales->sum('discount_total'), 2);

        $cogsGross = 0.0;
        foreach ($sales as $s) {
            foreach ($s->sale_items as $si) {
                $cogsGross += ((int) $si->quantity) * ((float) $si->unit_cost_snapshot);
            }
        }
        $cogsGross = round($cogsGross, 2);

        // Desglose de pagos de ventas: Líquidos vs Gift Card vs Crédito en Tienda
        $salesPaidLiquid = 0.0;
        $salesPaidGiftCard = 0.0;
        $salesPaidStoreCredit = 0.0;
        $liquidByMethod = [];
        $redeemedSalesList = [];

        foreach ($sales as $s) {
            $gcForThisSale = 0.0;
            $gcCodes = [];
            foreach ($s->sale_payments as $p) {
                $mType = $p->payment_method?->method_type ?? 'other';
                $mName = $p->payment_method?->name ?? 'Otro';
                $amt = (float) $p->amount;

                if ($mType === 'gift_card') {
                    $salesPaidGiftCard = round($salesPaidGiftCard + $amt, 2);
                    $gcForThisSale = round($gcForThisSale + $amt, 2);
                    if ($p->gift_card?->code) {
                        $gcCodes[] = $p->gift_card->code;
                    } elseif ($p->reference_number) {
                        $gcCodes[] = $p->reference_number;
                    }
                } elseif ($mType === 'store_credit') {
                    $salesPaidStoreCredit = round($salesPaidStoreCredit + $amt, 2);
                } else {
                    $salesPaidLiquid = round($salesPaidLiquid + $amt, 2);
                    if (!isset($liquidByMethod[$mName])) {
                        $liquidByMethod[$mName] = ['name' => $mName, 'method_type' => $mType, 'amount' => 0.0, 'count' => 0];
                    }
                    $liquidByMethod[$mName]['amount'] = round($liquidByMethod[$mName]['amount'] + $amt, 2);
                    $liquidByMethod[$mName]['count']++;
                }
            }

            if ($gcForThisSale > 0) {
                $redeemedSalesList[] = [
                    'sale_id' => $s->id,
                    'sale_number' => $s->sale_number,
                    'customer_name' => $s->customer_name_snapshot,
                    'branch_name' => $s->branch?->name,
                    'gift_card_codes' => implode(', ', array_unique($gcCodes)) ?: 'GC',
                    'gift_card_amount' => $gcForThisSale,
                    'sale_total' => (float) $s->total_amount,
                    'sold_at' => $s->sold_at?->toIso8601String(),
                ];
            }
        }

        // 2. DEVOLUCIONES
        $returnsQuery = SaleReturn::with(['sale:id,sale_number,customer_name_snapshot', 'branch:id,code,name', 'sale_return_items.sale_item']);
        if ($branchFilter) {
            $returnsQuery->where('branch_id', $branchFilter);
        }
        if ($fromCarbon) {
            $returnsQuery->where('returned_at', '>=', $fromCarbon);
        }
        if ($toCarbon) {
            $returnsQuery->where('returned_at', '<=', $toCarbon);
        }
        $returns = $returnsQuery->get();

        $returnsTotal = round((float) $returns->sum('total_refund_amount'), 2);
        $cashRefunds = round((float) $returns->whereIn('refund_method', ['cash', 'card', 'qr_transfer'])->sum('total_refund_amount'), 2);

        $cogsReturned = 0.0;
        foreach ($returns as $r) {
            foreach ($r->sale_return_items as $ri) {
                if ($ri->restocked && $ri->sale_item) {
                    $cogsReturned += ((int) $ri->quantity) * ((float) $ri->sale_item->unit_cost_snapshot);
                }
            }
        }
        $netCogs = max(0.0, round($cogsGross - $cogsReturned, 2));

        // 3. GIFT CARDS VENDIDAS / EMITIDAS (SEPARADO de ventas de mercadería)
        $gcIssuedTxQuery = GiftCardTransaction::with(['gift_card.branch:id,code,name', 'gift_card.customer.person:id,first_name,last_name'])
            ->where('transaction_type', 'issue');

        if ($branchFilter) {
            $gcIssuedTxQuery->whereHas('gift_card', fn ($gq) => $gq->where('issued_branch_id', $branchFilter));
        }
        if ($fromCarbon) {
            $gcIssuedTxQuery->where('created_at', '>=', $fromCarbon);
        }
        if ($toCarbon) {
            $gcIssuedTxQuery->where('created_at', '<=', $toCarbon);
        }
        $gcIssuedTxs = $gcIssuedTxQuery->orderByDesc('id')->get();

        // También recargas manuales positivas ('adjustment' con amount_delta > 0) entran a caja como venta/recarga GC
        $gcTopupQuery = GiftCardTransaction::with('gift_card.branch:id,code,name')
            ->where('transaction_type', 'adjustment')
            ->where('amount_delta', '>', 0);
        if ($branchFilter) {
            $gcTopupQuery->whereHas('gift_card', fn ($gq) => $gq->where('issued_branch_id', $branchFilter));
        }
        if ($fromCarbon) {
            $gcTopupQuery->where('created_at', '>=', $fromCarbon);
        }
        if ($toCarbon) {
            $gcTopupQuery->where('created_at', '<=', $toCarbon);
        }
        $gcTopups = $gcTopupQuery->get();

        $giftCardsSoldAmount = round((float) $gcIssuedTxs->sum('amount_delta') + (float) $gcTopups->sum('amount_delta'), 2);
        $soldList = $gcIssuedTxs->map(function (GiftCardTransaction $tx) {
            $gc = $tx->gift_card;
            $custName = $gc?->customer
                ? trim(($gc->customer->person?->first_name ?? '') . ' ' . ($gc->customer->person?->last_name ?? ''))
                : null;
            return [
                'id' => $gc?->id,
                'code' => $gc?->code,
                'branch_name' => $gc?->branch?->name ?? 'General',
                'customer_name' => $custName ?: 'Al Portador',
                'amount_sold' => round((float) $tx->amount_delta, 2),
                'current_balance' => round((float) ($gc?->current_balance ?? 0), 2),
                'status' => $gc?->status,
                'issued_at' => $tx->created_at ? Carbon::parse($tx->created_at)->toIso8601String() : null,
            ];
        })->values();

        // 4. DESCUENTOS DETALLADOS (Campañas/Cupones vs Manuales)
        $saleDiscountsQuery = SaleDiscount::query();
        if (!empty($saleIds)) {
            $saleDiscountsQuery->whereIn('sale_id', $saleIds);
        } else {
            $saleDiscountsQuery->whereRaw('1 = 0');
        }
        $saleDiscounts = $saleDiscountsQuery->get();
        $campaignDiscountsAmount = round((float) $saleDiscounts->sum('applied_amount'), 2);
        $manualDiscountsAmount = max(0.0, round($discountsTotal - $campaignDiscountsAmount, 2));

        $byCampaign = $saleDiscounts->groupBy('discount_name_snapshot')->map(function ($group, $name) {
            return [
                'name' => $name,
                'uses' => $group->count(),
                'saved_amount' => round((float) $group->sum('applied_amount'), 2),
            ];
        })->sortByDesc('saved_amount')->values();

        // 5. ADELANTOS DE APARTADOS ACTIVOS (solo activos, pues los completed ya están en sale_payments)
        $layawayPayQuery = LayawayPayment::with(['layaway.branch:id,code,name', 'layaway.customer.person:id,first_name,last_name', 'payment_method:id,name,method_type'])
            ->whereHas('layaway', function ($lq) use ($branchFilter) {
                $lq->where('status', 'active');
                if ($branchFilter) {
                    $lq->where('branch_id', $branchFilter);
                }
            });
        if ($fromCarbon) {
            $layawayPayQuery->where('paid_at', '>=', $fromCarbon);
        }
        if ($toCarbon) {
            $layawayPayQuery->where('paid_at', '<=', $toCarbon);
        }
        $activeLayawayPayments = $layawayPayQuery->get();
        $activeLayawayDeposits = round((float) $activeLayawayPayments
            ->filter(fn (LayawayPayment $lp) => !in_array($lp->payment_method?->method_type, ['store_credit', 'gift_card'], true))
            ->sum('amount'), 2);

        // 6. GASTOS OPERATIVOS
        $expensesQuery = Expense::with(['branch:id,code,name', 'expense_category:id,code,name', 'payment_method:id,code,name,method_type']);
        if ($branchFilter) {
            $expensesQuery->where('branch_id', $branchFilter);
        }
        if ($fromCarbon) {
            $expensesQuery->where('expense_date', '>=', $fromCarbon->toDateString());
        }
        if ($toCarbon) {
            $expensesQuery->where('expense_date', '<=', $toCarbon->toDateString());
        }
        $expenses = $expensesQuery->get();
        $operatingExpenses = round((float) $expenses->sum('amount'), 2);

        $expensesByCategory = $expenses->groupBy('expense_category_id')->map(function ($group) use ($operatingExpenses) {
            $first = $group->first();
            $amt = round((float) $group->sum('amount'), 2);
            return [
                'category_id' => $first->expense_category_id,
                'category_name' => $first->expense_category?->name ?? 'Sin categoría',
                'count' => $group->count(),
                'amount' => $amt,
                'pct' => $operatingExpenses > 0 ? round(($amt / $operatingExpenses) * 100, 1) : 0.0,
            ];
        })->sortByDesc('amount')->values();

        // 7. COMPRAS A PROVEEDORES PAGADAS (Flujo de Caja)
        $poQuery = PurchaseOrder::with('warehouse.branch:id,code,name')
            ->where('status', '!=', 'cancelled')
            ->where('amount_paid', '>', 0);
        if ($branchFilter) {
            $poQuery->whereHas('warehouse', fn ($wq) => $wq->where('branch_id', $branchFilter));
        }
        if ($fromCarbon) {
            $poQuery->where('order_date', '>=', $fromCarbon->toDateString());
        }
        if ($toCarbon) {
            $poQuery->where('order_date', '<=', $toCarbon->toDateString());
        }
        $purchaseOrdersPaid = $poQuery->get();
        $supplierPurchasesPaid = round((float) $purchaseOrdersPaid->sum('amount_paid'), 2);

        // 8. COMISIONES
        $commQuery = EmployeeCommission::where('status', '!=', 'cancelled');
        if ($branchFilter) {
            $commQuery->whereHas('sale', fn ($sq) => $sq->where('branch_id', $branchFilter));
        }
        if ($fromCarbon) {
            $commQuery->where('created_at', '>=', $fromCarbon);
        }
        if ($toCarbon) {
            $commQuery->where('created_at', '<=', $toCarbon);
        }
        $commissions = $commQuery->get();
        $commissionsTotal = round((float) $commissions->sum('commission_amount'), 2);
        $commissionsPaid = round((float) $commissions->where('status', 'paid')->sum('commission_amount'), 2);

        // Cálculos P&L y Flujo de Caja Real
        $netMerchandiseSales = max(0.0, round($grossMerchandiseSales - $discountsTotal - $returnsTotal, 2));
        $grossProfit = round($netMerchandiseSales - $netCogs, 2);
        $grossMarginPct = $netMerchandiseSales > 0 ? round(($grossProfit / $netMerchandiseSales) * 100, 1) : 0.0;

        $netOperatingProfit = round($grossProfit - $operatingExpenses - $commissionsTotal, 2);
        $netMarginPct = $netMerchandiseSales > 0 ? round(($netOperatingProfit / $netMerchandiseSales) * 100, 1) : 0.0;

        $totalCashInflows = round($salesPaidLiquid + $giftCardsSoldAmount + $activeLayawayDeposits, 2);
        $totalCashOutflows = round($operatingExpenses + $supplierPurchasesPaid + $cashRefunds + $commissionsPaid, 2);
        $netCashflow = round($totalCashInflows - $totalCashOutflows, 2);

        // 9. PASIVOS CON CLIENTES (saldo actual global o por sucursal)
        $activeGcLiabilityQuery = GiftCard::where('status', 'active')->where('current_balance', '>', 0);
        if ($branchFilter) {
            $activeGcLiabilityQuery->where('issued_branch_id', $branchFilter);
        }
        $activeGcCount = (clone $activeGcLiabilityQuery)->count();
        $activeGcBalance = round((float) $activeGcLiabilityQuery->sum('current_balance'), 2);

        $customerStoreCreditLiability = round((float) Customer::sum('store_credit'), 2);
        $activeLayawaysGlobalQuery = Layaway::where('status', 'active');
        if ($branchFilter) {
            $activeLayawaysGlobalQuery->where('branch_id', $branchFilter);
        }
        $activeLayawaysLiability = round((float) $activeLayawaysGlobalQuery->sum('paid_amount'), 2);

        // 10. RENDIMIENTO POR SUCURSAL
        $branchesList = Branch::where('is_active', true)
            ->when($branchFilter, fn ($q) => $q->where('id', $branchFilter))
            ->orderByDesc('is_main')
            ->orderBy('id')
            ->get(['id', 'code', 'name']);

        $byBranch = $branchesList->map(function (Branch $b) use ($sales, $returns, $gcIssuedTxs, $expenses, $purchaseOrdersPaid) {
            $bSales = $sales->where('branch_id', $b->id);
            $bReturns = $returns->where('branch_id', $b->id);
            $bNetSales = max(0.0, round((float) $bSales->sum('total_amount') - (float) $bReturns->sum('total_refund_amount'), 2));
            $bLiquidSales = 0.0;
            foreach ($bSales as $bs) {
                foreach ($bs->sale_payments as $bp) {
                    if (!in_array($bp->payment_method?->method_type, ['gift_card', 'store_credit'], true)) {
                        $bLiquidSales += (float) $bp->amount;
                    }
                }
            }
            $bGcSold = round((float) $gcIssuedTxs->filter(fn ($tx) => $tx->gift_card?->issued_branch_id === $b->id)->sum('amount_delta'), 2);
            $bExpenses = round((float) $expenses->where('branch_id', $b->id)->sum('amount'), 2);
            $bPurchases = round((float) $purchaseOrdersPaid->filter(fn ($po) => $po->warehouse?->branch_id === $b->id)->sum('amount_paid'), 2);

            return [
                'branch_id' => $b->id,
                'branch_code' => $b->code,
                'branch_name' => $b->name,
                'sales_count' => $bSales->count(),
                'net_sales' => $bNetSales,
                'gift_cards_sold' => $bGcSold,
                'expenses' => $bExpenses,
                'net_cashflow' => round($bLiquidSales + $bGcSold - $bExpenses - $bPurchases, 2),
            ];
        })->values();

        // 11. LIBRO DE TESORERÍA UNIFICADO (Ledger)
        $ledger = collect();

        foreach ($sales as $s) {
            $liquidAmt = 0.0;
            $nonCashAmt = 0.0;
            $methodNames = [];
            foreach ($s->sale_payments as $p) {
                $mType = $p->payment_method?->method_type ?? 'other';
                $methodNames[] = $p->payment_method?->name ?? 'Pago';
                if (in_array($mType, ['gift_card', 'store_credit'], true)) {
                    $nonCashAmt += (float) $p->amount;
                } else {
                    $liquidAmt += (float) $p->amount;
                }
            }

            if ($liquidAmt > 0) {
                $ledger->push([
                    'id' => "sale-liq-{$s->id}",
                    'date' => $s->sold_at?->toIso8601String(),
                    'type' => 'sale_liquid',
                    'category_label' => 'Venta Mercadería',
                    'reference' => $s->sale_number,
                    'branch_name' => $s->branch?->name ?? '—',
                    'description' => "Cliente: {$s->customer_name_snapshot}",
                    'payment_method' => implode(' + ', array_unique($methodNames)),
                    'direction' => 'in',
                    'affects_cash' => true,
                    'amount' => round($liquidAmt, 2),
                ]);
            }
            if ($nonCashAmt > 0) {
                $ledger->push([
                    'id' => "sale-noncash-{$s->id}",
                    'date' => $s->sold_at?->toIso8601String(),
                    'type' => 'sale_giftcard_redeem',
                    'category_label' => 'Canje Gift Card / Crédito',
                    'reference' => $s->sale_number,
                    'branch_name' => $s->branch?->name ?? '—',
                    'description' => "Venta pagada con saldo previo ({$s->customer_name_snapshot})",
                    'payment_method' => 'Gift Card / Crédito Tienda',
                    'direction' => 'info',
                    'affects_cash' => false,
                    'amount' => round($nonCashAmt, 2),
                ]);
            }
        }

        foreach ($gcIssuedTxs as $tx) {
            $ledger->push([
                'id' => "gc-issue-{$tx->id}",
                'date' => $tx->created_at ? Carbon::parse($tx->created_at)->toIso8601String() : null,
                'type' => 'gift_card_sold',
                'category_label' => 'Venta de Gift Card',
                'reference' => $tx->gift_card?->code ?? "GC-#{$tx->gift_card_id}",
                'branch_name' => $tx->gift_card?->branch?->name ?? 'General',
                'description' => 'Emisión / venta de tarjeta de regalo (ingreso separado)',
                'payment_method' => 'Caja / Emisión GC',
                'direction' => 'in',
                'affects_cash' => true,
                'amount' => round((float) $tx->amount_delta, 2),
            ]);
        }

        foreach ($activeLayawayPayments as $lp) {
            $isNonCash = in_array($lp->payment_method?->method_type, ['store_credit', 'gift_card'], true);
            $ledger->push([
                'id' => "lay-pay-{$lp->id}",
                'date' => $lp->paid_at?->toIso8601String(),
                'type' => 'layaway_deposit',
                'category_label' => 'Adelanto Apartado',
                'reference' => $lp->layaway?->layaway_number ?? "RES-#{$lp->layaway_id}",
                'branch_name' => $lp->layaway?->branch?->name ?? '—',
                'description' => 'Abono de reserva activa',
                'payment_method' => $lp->payment_method?->name ?? 'Pago',
                'direction' => $isNonCash ? 'info' : 'in',
                'affects_cash' => !$isNonCash,
                'amount' => round((float) $lp->amount, 2),
            ]);
        }

        foreach ($expenses as $exp) {
            $ledger->push([
                'id' => "exp-{$exp->id}",
                'date' => $exp->expense_date?->endOfDay()->toIso8601String() ?? $exp->created_at?->toIso8601String(),
                'type' => 'expense',
                'category_label' => 'Gasto: ' . ($exp->expense_category?->name ?? 'Operativo'),
                'reference' => $exp->expense_number,
                'branch_name' => $exp->branch?->name ?? '—',
                'description' => $exp->description,
                'payment_method' => $exp->payment_method?->name ?? 'Pago',
                'direction' => 'out',
                'affects_cash' => true,
                'amount' => round((float) $exp->amount, 2),
            ]);
        }

        foreach ($purchaseOrdersPaid as $po) {
            $ledger->push([
                'id' => "po-{$po->id}",
                'date' => $po->order_date?->endOfDay()->toIso8601String() ?? $po->created_at?->toIso8601String(),
                'type' => 'supplier_purchase',
                'category_label' => 'Pago a Proveedor',
                'reference' => $po->po_number,
                'branch_name' => $po->warehouse?->branch?->name ?? '—',
                'description' => 'Compra de mercadería pagada',
                'payment_method' => $po->payment_method ?: 'Compra',
                'direction' => 'out',
                'affects_cash' => true,
                'amount' => round((float) $po->amount_paid, 2),
            ]);
        }

        foreach ($returns as $ret) {
            $isStoreCredit = $ret->refund_method === 'store_credit';
            $ledger->push([
                'id' => "ret-{$ret->id}",
                'date' => $ret->returned_at?->toIso8601String(),
                'type' => 'sale_refund',
                'category_label' => 'Devolución Venta',
                'reference' => $ret->return_number,
                'branch_name' => $ret->branch?->name ?? '—',
                'description' => $ret->reason ?: "Devolución {$ret->sale?->sale_number}",
                'payment_method' => $ret->refund_method,
                'direction' => $isStoreCredit ? 'info' : 'out',
                'affects_cash' => !$isStoreCredit,
                'amount' => round((float) $ret->total_refund_amount, 2),
            ]);
        }

        $sortedLedger = $ledger->sortByDesc('date')->take(200)->values();

        return $this->success([
            'pnl' => [
                'gross_merchandise_sales' => $grossMerchandiseSales,
                'discounts_total' => $discountsTotal,
                'returns_total' => $returnsTotal,
                'net_merchandise_sales' => $netMerchandiseSales,
                'sales_paid_liquid' => $salesPaidLiquid,
                'sales_paid_gift_card' => $salesPaidGiftCard,
                'sales_paid_store_credit' => $salesPaidStoreCredit,
                'cogs' => $netCogs,
                'gross_profit' => $grossProfit,
                'gross_margin_pct' => $grossMarginPct,
                'operating_expenses' => $operatingExpenses,
                'commissions_total' => $commissionsTotal,
                'net_operating_profit' => $netOperatingProfit,
                'net_margin_pct' => $netMarginPct,
            ],
            'cashflow' => [
                'inflows' => [
                    'liquid_sales' => $salesPaidLiquid,
                    'gift_cards_sold' => $giftCardsSoldAmount,
                    'active_layaway_deposits' => $activeLayawayDeposits,
                    'total_inflows' => $totalCashInflows,
                ],
                'outflows' => [
                    'operating_expenses' => $operatingExpenses,
                    'supplier_purchases_paid' => $supplierPurchasesPaid,
                    'cash_refunds' => $cashRefunds,
                    'commissions_paid' => $commissionsPaid,
                    'total_outflows' => $totalCashOutflows,
                ],
                'net_cashflow' => $netCashflow,
                'by_payment_method' => array_values($liquidByMethod),
            ],
            'gift_cards_reconciliation' => [
                'sold_count' => $gcIssuedTxs->count(),
                'sold_amount' => $giftCardsSoldAmount,
                'redeemed_sales_count' => count($redeemedSalesList),
                'redeemed_amount' => $salesPaidGiftCard,
                'active_liability_count' => $activeGcCount,
                'active_liability_balance' => $activeGcBalance,
                'sold_list' => $soldList,
                'redeemed_sales_list' => $redeemedSalesList,
            ],
            'discounts_summary' => [
                'total_discounts' => $discountsTotal,
                'discount_rate_pct' => $grossMerchandiseSales > 0
                    ? round(($discountsTotal / $grossMerchandiseSales) * 100, 1)
                    : 0.0,
                'manual_discounts' => $manualDiscountsAmount,
                'campaign_discounts' => $campaignDiscountsAmount,
                'by_campaign' => $byCampaign,
            ],
            'liabilities' => [
                'gift_cards_balance' => $activeGcBalance,
                'customer_store_credit' => $customerStoreCreditLiability,
                'active_layaways_deposits' => $activeLayawaysLiability,
                'total_customer_liabilities' => round($activeGcBalance + $customerStoreCreditLiability + $activeLayawaysLiability, 2),
            ],
            'by_branch' => $byBranch,
            'expenses_by_category' => $expensesByCategory,
            'ledger' => $sortedLedger,
        ], 'Resumen financiero obtenido');
    }

    // =========================================================================
    // GASTOS OPERATIVOS (CRUD)
    // =========================================================================

    public function indexExpenses(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $categoryId = $request->query('expense_category_id');
        $paymentMethodId = $request->query('payment_method_id');
        $dateFrom = trim((string) $request->query('date_from', ''));
        $dateTo = trim((string) $request->query('date_to', ''));

        $query = Expense::with([
            'branch:id,code,name',
            'expense_category:id,code,name',
            'payment_method:id,code,name,method_type',
            'user:id,username',
        ])->orderByDesc('expense_date')->orderByDesc('id');

        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(function ($q) use ($needle) {
                $q->whereRaw('LOWER(expense_number) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(description) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(vendor_name, \'\')) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(receipt_number, \'\')) LIKE ?', [$needle]);
            });
        }

        if ($branchId !== null && $branchId !== '' && $branchId !== 'all') {
            $query->where('branch_id', (int) $branchId);
        }
        if ($categoryId !== null && $categoryId !== '') {
            $query->where('expense_category_id', (int) $categoryId);
        }
        if ($paymentMethodId !== null && $paymentMethodId !== '') {
            $query->where('payment_method_id', (int) $paymentMethodId);
        }
        if ($dateFrom !== '') {
            $query->where('expense_date', '>=', Carbon::parse($dateFrom)->toDateString());
        }
        if ($dateTo !== '') {
            $query->where('expense_date', '<=', Carbon::parse($dateTo)->toDateString());
        }

        $expenses = $query->limit(250)->get();

        $items = $expenses->map(fn (Expense $e) => [
            'id' => $e->id,
            'expense_number' => $e->expense_number,
            'branch_id' => $e->branch_id,
            'branch_name' => $e->branch?->name,
            'expense_category_id' => $e->expense_category_id,
            'category_name' => $e->expense_category?->name,
            'payment_method_id' => $e->payment_method_id,
            'payment_method_name' => $e->payment_method?->name,
            'amount' => (float) $e->amount,
            'expense_date' => $e->expense_date?->format('Y-m-d'),
            'vendor_name' => $e->vendor_name,
            'receipt_number' => $e->receipt_number,
            'description' => $e->description,
            'recorded_by' => $e->user?->username ?? 'Admin',
        ])->values();

        return $this->success([
            'items' => $items,
            'stats' => [
                'count' => $expenses->count(),
                'total_amount' => round((float) $expenses->sum('amount'), 2),
            ],
        ], 'Gastos obtenidos');
    }

    public function storeExpense(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['required', 'integer', 'exists:branches,id'],
            'expense_category_id' => ['required', 'integer', 'exists:expense_categories,id'],
            'payment_method_id' => ['required', 'integer', 'exists:payment_methods,id'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'expense_date' => ['required', 'date'],
            'vendor_name' => ['nullable', 'string', 'max:150'],
            'receipt_number' => ['nullable', 'string', 'max:80'],
            'description' => ['required', 'string', 'min:3', 'max:1000'],
        ]);

        $branchId = (int) $validated['branch_id'];
        $openSession = CashRegisterSession::where('status', 'open')
            ->whereHas('cash_register', fn ($q) => $q->where('branch_id', $branchId))
            ->orderByDesc('id')
            ->first();

        $expense = DB::transaction(function () use ($validated, $branchId, $openSession, $request) {
            $number = CodeGenerator::next('expenses', 'GAS-', 5, 'expense_number');
            $exp = Expense::create([
                'expense_number' => $number,
                'branch_id' => $branchId,
                'expense_category_id' => (int) $validated['expense_category_id'],
                'cash_register_session_id' => $openSession?->id,
                'payment_method_id' => (int) $validated['payment_method_id'],
                'amount' => round((float) $validated['amount'], 2),
                'expense_date' => Carbon::parse($validated['expense_date'])->toDateString(),
                'vendor_name' => !empty($validated['vendor_name']) ? trim($validated['vendor_name']) : null,
                'receipt_number' => !empty($validated['receipt_number']) ? trim($validated['receipt_number']) : null,
                'description' => trim($validated['description']),
                'recorded_by_user_id' => $request->user()?->id,
            ]);

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $branchId,
                'entity_table' => 'expenses',
                'entity_id' => $exp->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => ['expense_number' => $exp->expense_number, 'amount' => $exp->amount],
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
            ]);

            return $exp;
        });

        return $this->success($expense, 'Gasto operativo registrado', 201);
    }

    public function updateExpense(Request $request, string $id): JsonResponse
    {
        $exp = Expense::findOrFail($id);

        $validated = $request->validate([
            'branch_id' => ['sometimes', 'required', 'integer', 'exists:branches,id'],
            'expense_category_id' => ['sometimes', 'required', 'integer', 'exists:expense_categories,id'],
            'payment_method_id' => ['sometimes', 'required', 'integer', 'exists:payment_methods,id'],
            'amount' => ['sometimes', 'required', 'numeric', 'gt:0'],
            'expense_date' => ['sometimes', 'required', 'date'],
            'vendor_name' => ['nullable', 'string', 'max:150'],
            'receipt_number' => ['nullable', 'string', 'max:80'],
            'description' => ['sometimes', 'required', 'string', 'min:3', 'max:1000'],
        ]);

        $old = ['amount' => $exp->amount, 'description' => $exp->description];

        $exp->fill([
            'branch_id' => isset($validated['branch_id']) ? (int) $validated['branch_id'] : $exp->branch_id,
            'expense_category_id' => isset($validated['expense_category_id']) ? (int) $validated['expense_category_id'] : $exp->expense_category_id,
            'payment_method_id' => isset($validated['payment_method_id']) ? (int) $validated['payment_method_id'] : $exp->payment_method_id,
            'amount' => isset($validated['amount']) ? round((float) $validated['amount'], 2) : $exp->amount,
            'expense_date' => isset($validated['expense_date']) ? Carbon::parse($validated['expense_date'])->toDateString() : $exp->expense_date,
            'vendor_name' => array_key_exists('vendor_name', $validated) ? ($validated['vendor_name'] ? trim($validated['vendor_name']) : null) : $exp->vendor_name,
            'receipt_number' => array_key_exists('receipt_number', $validated) ? ($validated['receipt_number'] ? trim($validated['receipt_number']) : null) : $exp->receipt_number,
            'description' => isset($validated['description']) ? trim($validated['description']) : $exp->description,
        ]);
        $exp->save();

        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $exp->branch_id,
            'entity_table' => 'expenses',
            'entity_id' => $exp->id,
            'action' => 'UPDATE',
            'old_values' => $old,
            'new_values' => ['amount' => $exp->amount, 'description' => $exp->description],
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
        ]);

        return $this->success($exp, 'Gasto actualizado');
    }

    public function destroyExpense(Request $request, string $id): JsonResponse
    {
        $exp = Expense::findOrFail($id);
        $exp->delete();

        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $exp->branch_id,
            'entity_table' => 'expenses',
            'entity_id' => $exp->id,
            'action' => 'DELETE',
            'old_values' => ['expense_number' => $exp->expense_number, 'amount' => $exp->amount],
            'new_values' => null,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr($request->userAgent(), 0, 300) : null,
        ]);

        return $this->success(null, 'Gasto eliminado');
    }

    // =========================================================================
    // CATEGORÍAS DE GASTO
    // =========================================================================

    public function storeExpenseCategory(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:30', 'unique:expense_categories,code'],
            'name' => ['required', 'string', 'max:100'],
            'description' => ['nullable', 'string', 'max:400'],
        ]);

        $cat = ExpenseCategory::create([
            'code' => strtoupper(trim($validated['code'])),
            'name' => trim($validated['name']),
            'description' => !empty($validated['description']) ? trim($validated['description']) : null,
            'is_active' => true,
        ]);

        return $this->success($cat, 'Categoría de gasto creada', 201);
    }

    public function updateExpenseCategory(Request $request, string $id): JsonResponse
    {
        $cat = ExpenseCategory::findOrFail($id);
        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:100'],
            'description' => ['nullable', 'string', 'max:400'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $cat->fill([
            'name' => isset($validated['name']) ? trim($validated['name']) : $cat->name,
            'description' => array_key_exists('description', $validated) ? ($validated['description'] ? trim($validated['description']) : null) : $cat->description,
            'is_active' => array_key_exists('is_active', $validated) ? (bool) $validated['is_active'] : $cat->is_active,
        ]);
        $cat->save();

        return $this->success($cat, 'Categoría actualizada');
    }

    // =========================================================================
    // ARQUEOS Y TURNOS DE CAJA
    // =========================================================================

    public function indexCashSessions(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id');
        $status = trim((string) $request->query('status', ''));
        $dateFrom = trim((string) $request->query('date_from', ''));
        $dateTo = trim((string) $request->query('date_to', ''));

        $query = CashRegisterSession::with([
            'cash_register.branch:id,code,name',
            'employee.person:id,first_name,last_name',
        ])
            ->withCount(['sales', 'expenses', 'layaway_payments'])
            ->orderByDesc('opened_at')
            ->orderByDesc('id');

        if ($branchId !== null && $branchId !== '' && $branchId !== 'all') {
            $query->whereHas('cash_register', fn ($cq) => $cq->where('branch_id', (int) $branchId));
        }
        if ($status !== '') {
            $query->where('status', $status);
        }
        if ($dateFrom !== '') {
            $query->where('opened_at', '>=', Carbon::parse($dateFrom)->startOfDay());
        }
        if ($dateTo !== '') {
            $query->where('opened_at', '<=', Carbon::parse($dateTo)->endOfDay());
        }

        $sessions = $query->limit(150)->get();

        $items = $sessions->map(function (CashRegisterSession $s) {
            $empName = $s->employee
                ? trim(($s->employee->person?->first_name ?? '') . ' ' . ($s->employee->person?->last_name ?? ''))
                : 'Cajero';
            return [
                'id' => $s->id,
                'cash_register_name' => $s->cash_register?->name,
                'cash_register_code' => $s->cash_register?->code,
                'branch_name' => $s->cash_register?->branch?->name,
                'employee_name' => $empName,
                'opened_at' => $s->opened_at?->toIso8601String(),
                'closed_at' => $s->closed_at?->toIso8601String(),
                'opening_amount' => (float) $s->opening_amount,
                'expected_amount' => $s->expected_amount !== null ? (float) $s->expected_amount : null,
                'counted_amount' => $s->counted_amount !== null ? (float) $s->counted_amount : null,
                'difference_amount' => $s->difference_amount !== null ? (float) $s->difference_amount : null,
                'status' => $s->status,
                'closing_notes' => $s->closing_notes,
                'sales_count' => (int) ($s->sales_count ?? 0),
                'expenses_count' => (int) ($s->expenses_count ?? 0),
                'layaway_payments_count' => (int) ($s->layaway_payments_count ?? 0),
            ];
        })->values();

        return $this->success([
            'items' => $items,
            'stats' => [
                'total' => $sessions->count(),
                'open_count' => $sessions->where('status', 'open')->count(),
                'closed_count' => $sessions->where('status', 'closed')->count(),
                'total_difference' => round((float) $sessions->sum('difference_amount'), 2),
            ],
        ], 'Arqueos de caja obtenidos');
    }
}
