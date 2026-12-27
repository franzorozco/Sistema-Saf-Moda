<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Invoice;
use App\Models\Sale;
use App\Services\Admin\SystemSettingsService;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class InvoiceController extends Controller
{
    use ApiResponse;

    public function __construct(
        private readonly SystemSettingsService $settingsService
    ) {
    }

    public function index(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $docType = $request->query('document_type');
        $status = $request->query('status');
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        $query = Invoice::query()
            ->with([
                'sale:id,sale_number,status,customer_name_snapshot',
                'branch:id,code,name',
            ]);

        if ($branchId !== null && $branchId !== '') {
            $query->where('branch_id', (int) $branchId);
        }

        if ($docType !== null && $docType !== '') {
            $query->where('document_type', $docType);
        }

        if ($status !== null && $status !== '') {
            $query->where('status', $status);
        }

        if ($dateFrom) {
            $query->whereDate('issued_at', '>=', $dateFrom);
        }

        if ($dateTo) {
            $query->whereDate('issued_at', '<=', $dateTo);
        }

        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('invoice_number', 'ilike', $like)
                    ->orWhere('invoice_series', 'ilike', $like)
                    ->orWhere('customer_legal_name', 'ilike', $like)
                    ->orWhere('customer_tax_id', 'ilike', $like)
                    ->orWhere('external_cuf', 'ilike', $like)
                    ->orWhereHas('sale', fn ($sq) => $sq->where('sale_number', 'ilike', $like));
            });
        }

        $invoices = $query->orderByDesc('issued_at')->orderByDesc('id')->limit(200)->get();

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
            'external_cuf' => $inv->external_cuf,
            'issued_at' => $inv->issued_at?->toIso8601String(),
            'voided_at' => $inv->voided_at?->toIso8601String(),
        ])->values();

        return $this->success([
            'items' => $items,
            'summary' => [
                'total_count' => $invoices->count(),
                'issued_count' => $invoices->where('status', 'issued')->count(),
                'voided_count' => $invoices->where('status', 'voided')->count(),
                'total_invoiced_amount' => round((float) $invoices->where('status', 'issued')->sum('total_amount'), 2),
            ],
        ], 'Comprobantes obtenidos');
    }

    public function issueForSale(Request $request, string $saleId): JsonResponse
    {
        $validated = $request->validate([
            'document_type' => ['required', Rule::in(['receipt', 'invoice', 'credit_note'])],
            'invoice_series' => ['nullable', 'string', 'max:20'],
            'customer_legal_name' => ['required', 'string', 'max:200'],
            'customer_tax_id' => ['nullable', 'string', 'max:50'],
            'external_cuf' => ['nullable', 'string', 'max:150'],
        ]);

        $invoice = DB::transaction(function () use ($request, $saleId, $validated) {
            $sale = Sale::lockForUpdate()->findOrFail($saleId);

            if ($sale->status === 'cancelled') {
                return response()->json([
                    'success' => false,
                    'message' => 'No se puede emitir comprobante para una venta anulada.',
                ], 422);
            }

            if (Invoice::where('sale_id', $sale->id)->exists()) {
                return response()->json([
                    'success' => false,
                    'message' => 'Esta venta ya tiene un comprobante emitido.',
                ], 422);
            }

            $docType = $validated['document_type'];
            $defaultSeries = match ($docType) {
                'invoice' => (string) $this->settingsService->get('default_invoice_series', $sale->branch_id, 'FAC'),
                'credit_note' => 'NC',
                default => (string) $this->settingsService->get('default_receipt_series', $sale->branch_id, 'REC'),
            };

            $series = !empty($validated['invoice_series'])
                ? strtoupper(trim((string) $validated['invoice_series']))
                : $defaultSeries;

            $number = CodeGenerator::next(
                'invoices',
                $series . '-',
                6,
                'invoice_number',
                ['branch_id' => $sale->branch_id, 'document_type' => $docType]
            );

            $inv = Invoice::create([
                'sale_id' => $sale->id,
                'branch_id' => $sale->branch_id,
                'document_type' => $docType,
                'invoice_series' => $series,
                'invoice_number' => $number,
                'customer_tax_id' => !empty($validated['customer_tax_id']) ? trim((string) $validated['customer_tax_id']) : null,
                'customer_legal_name' => trim((string) $validated['customer_legal_name']),
                'subtotal' => (float) ($sale->subtotal ?? 0),
                'tax_amount' => (float) ($sale->tax_total ?? 0),
                'total_amount' => (float) ($sale->total_amount ?? 0),
                'status' => 'issued',
                'issued_at' => now(),
                'external_cuf' => !empty($validated['external_cuf']) ? trim((string) $validated['external_cuf']) : null,
            ]);

            AuditLog::create([
                'user_id' => $request->user()?->id,
                'branch_id' => $sale->branch_id,
                'entity_table' => 'invoices',
                'entity_id' => $inv->id,
                'action' => 'INSERT',
                'old_values' => null,
                'new_values' => $inv->toArray(),
                'ip_address' => $request->ip(),
                'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
            ]);

            return $inv;
        });

        if ($invoice instanceof JsonResponse) {
            return $invoice;
        }

        return $this->success([
            'id' => $invoice->id,
            'sale_id' => $invoice->sale_id,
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
            'voided_at' => null,
        ], "Comprobante {$invoice->invoice_number} emitido correctamente", 201);
    }

    public function void(Request $request, string $id): JsonResponse
    {
        $invoice = Invoice::findOrFail($id);
        if ($invoice->status === 'voided') {
            return $this->error('Este comprobante ya está anulado.', 422);
        }

        $old = ['status' => $invoice->status];
        $invoice->status = 'voided';
        $invoice->voided_at = now();
        $invoice->save();

        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $invoice->branch_id,
            'entity_table' => 'invoices',
            'entity_id' => $invoice->id,
            'action' => 'UPDATE',
            'old_values' => $old,
            'new_values' => ['status' => 'voided', 'voided_at' => $invoice->voided_at->toIso8601String()],
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
        ]);

        return $this->success([
            'id' => $invoice->id,
            'status' => $invoice->status,
            'voided_at' => $invoice->voided_at->toIso8601String(),
        ], "Comprobante {$invoice->invoice_number} anulado");
    }
}
