<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\GiftCard;
use App\Models\GiftCardTransaction;
use App\Traits\ApiResponse;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class GiftCardController extends Controller
{
    use ApiResponse;

    public function index(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $statusFilter = $request->query('status');

        $query = GiftCard::query()
            ->with([
                'customer.person:id,first_name,last_name,phone',
                'branch:id,code,name',
                'user.person:id,first_name,last_name',
            ])
            ->withCount('gift_card_transactions');

        if ($branchId !== null && $branchId !== '') {
            $query->where('issued_branch_id', (int) $branchId);
        }

        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('code', 'ilike', $like)
                    ->orWhereHas('customer.person', fn ($pq) => $pq->where('first_name', 'ilike', $like)->orWhere('last_name', 'ilike', $like)->orWhere('phone', 'ilike', $like));
            });
        }

        $cards = $query->orderByDesc('id')->limit(200)->get();
        $items = $cards->map(fn (GiftCard $gc) => $this->formatGiftCard($gc));

        if ($statusFilter !== null && $statusFilter !== '') {
            $items = $items->filter(fn (array $it) => $it['effective_status'] === $statusFilter);
        }

        return $this->success([
            'items' => $items->values(),
            'summary' => $this->buildSummary(),
        ], 'Gift Cards obtenidas');
    }

    public function show(string $id): JsonResponse
    {
        $gc = GiftCard::with([
            'customer.person:id,first_name,last_name,phone,document_number',
            'branch:id,code,name',
            'user.person:id,first_name,last_name',
            'gift_card_transactions' => fn ($q) => $q->with('sale:id,sale_number')->orderByDesc('created_at')->orderByDesc('id'),
        ])->withCount('gift_card_transactions')->findOrFail($id);

        return $this->success([
            'gift_card' => $this->formatGiftCard($gc),
            'transactions' => $gc->gift_card_transactions->map(fn (GiftCardTransaction $t) => [
                'id' => $t->id,
                'transaction_type' => $t->transaction_type,
                'amount_delta' => (float) $t->amount_delta,
                'balance_after' => (float) $t->balance_after,
                'sale_id' => $t->sale_id,
                'sale_number' => $t->sale?->sale_number,
                'created_at' => $t->created_at?->toIso8601String(),
            ])->values(),
        ], 'Detalle de Gift Card obtenido');
    }

    public function lookup(string $code): JsonResponse
    {
        $clean = strtoupper(trim($code));
        $gc = GiftCard::with(['customer.person:id,first_name,last_name', 'branch:id,name'])
            ->withCount('gift_card_transactions')
            ->whereRaw('UPPER(code) = ?', [$clean])
            ->first();

        if (!$gc) {
            return $this->error("No se encontró ninguna Gift Card con el código {$clean}.", 404);
        }

        return $this->success($this->formatGiftCard($gc), 'Gift Card encontrada');
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:40', Rule::unique('gift_cards', 'code')],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'issued_branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'initial_balance' => ['required', 'numeric', 'gt:0'],
            'expires_at' => ['nullable', 'date'],
        ]);

        $gc = DB::transaction(function () use ($request, $validated) {
            $code = !empty($validated['code'])
                ? strtoupper(trim((string) $validated['code']))
                : $this->generateUniqueCode('GC-');

            $balance = round((float) $validated['initial_balance'], 2);

            $gc = GiftCard::create([
                'code' => $code,
                'customer_id' => $validated['customer_id'] ?? null,
                'issued_branch_id' => $validated['issued_branch_id'] ?? null,
                'initial_balance' => $balance,
                'current_balance' => $balance,
                'status' => 'active',
                'expires_at' => !empty($validated['expires_at']) ? Carbon::parse($validated['expires_at'])->endOfDay() : null,
                'issued_by_user_id' => $request->user()?->id,
            ]);

            GiftCardTransaction::create([
                'gift_card_id' => $gc->id,
                'sale_id' => null,
                'transaction_type' => 'issue',
                'amount_delta' => $balance,
                'balance_after' => $balance,
            ]);

            $this->logAudit($request, $gc->id, $gc->issued_branch_id, 'INSERT', null, $gc->toArray());

            return $gc->load(['customer.person', 'branch', 'user.person'])->loadCount('gift_card_transactions');
        });

        return $this->success([
            'gift_card' => $this->formatGiftCard($gc),
            'summary' => $this->buildSummary(),
        ], 'Gift Card emitida correctamente', 201);
    }

    public function storeBatch(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'prefix' => ['nullable', 'string', 'max:15'],
            'quantity' => ['required', 'integer', 'min:1', 'max:50'],
            'initial_balance' => ['required', 'numeric', 'gt:0'],
            'issued_branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'expires_at' => ['nullable', 'date'],
        ]);

        $prefix = strtoupper(preg_replace('/[^A-Za-z0-9\-]/', '', (string) ($validated['prefix'] ?? 'GC-')));
        if ($prefix !== '' && !str_ends_with($prefix, '-')) {
            $prefix .= '-';
        }
        $qty = (int) $validated['quantity'];
        $balance = round((float) $validated['initial_balance'], 2);
        $expiresAt = !empty($validated['expires_at']) ? Carbon::parse($validated['expires_at'])->endOfDay() : null;

        $items = DB::transaction(function () use ($request, $validated, $prefix, $qty, $balance, $expiresAt) {
            $list = [];
            for ($i = 0; $i < $qty; $i++) {
                $code = $this->generateUniqueCode($prefix);
                $gc = GiftCard::create([
                    'code' => $code,
                    'customer_id' => null,
                    'issued_branch_id' => $validated['issued_branch_id'] ?? null,
                    'initial_balance' => $balance,
                    'current_balance' => $balance,
                    'status' => 'active',
                    'expires_at' => $expiresAt,
                    'issued_by_user_id' => $request->user()?->id,
                ]);

                GiftCardTransaction::create([
                    'gift_card_id' => $gc->id,
                    'sale_id' => null,
                    'transaction_type' => 'issue',
                    'amount_delta' => $balance,
                    'balance_after' => $balance,
                ]);

                $list[] = $this->formatGiftCard($gc->load(['customer.person', 'branch', 'user.person'])->loadCount('gift_card_transactions'));
            }
            return $list;
        });

        return $this->success([
            'items' => $items,
            'count' => count($items),
            'summary' => $this->buildSummary(),
        ], "{$qty} Gift Cards emitidas correctamente", 201);
    }

    public function adjustBalance(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'transaction_type' => ['required', Rule::in(['redeem', 'refund', 'adjustment'])],
            'amount' => ['required', 'numeric', 'gt:0'],
            'direction' => ['nullable', Rule::in(['add', 'subtract'])],
        ]);

        $gc = DB::transaction(function () use ($id, $validated, $request) {
            $gc = GiftCard::lockForUpdate()->findOrFail($id);

            if ($gc->status === 'cancelled') {
                throw ValidationException::withMessages(['status' => ['No se puede ajustar una Gift Card anulada.']]);
            }

            $amt = round((float) $validated['amount'], 2);
            $type = $validated['transaction_type'];
            $isSubtract = $type === 'redeem' || ($type === 'adjustment' && ($validated['direction'] ?? 'subtract') === 'subtract');

            $delta = $isSubtract ? -$amt : $amt;
            $newBalance = round((float) $gc->current_balance + $delta, 2);

            if ($newBalance < 0) {
                throw ValidationException::withMessages([
                    'amount' => ["Saldo insuficiente. Disponible actual: Bs. {$gc->current_balance}."],
                ]);
            }

            // Mantener constraint CHECK (current_balance <= initial_balance) si se recarga por encima del monto inicial
            if ($newBalance > (float) $gc->initial_balance) {
                $gc->initial_balance = $newBalance;
            }

            $old = ['current_balance' => (float) $gc->current_balance, 'status' => $gc->status];
            $gc->current_balance = $newBalance;
            $gc->status = $newBalance <= 0 ? 'depleted' : 'active';
            $gc->save();

            GiftCardTransaction::create([
                'gift_card_id' => $gc->id,
                'sale_id' => null,
                'transaction_type' => $type,
                'amount_delta' => $delta,
                'balance_after' => $newBalance,
            ]);

            $this->logAudit($request, $gc->id, $gc->issued_branch_id, 'UPDATE', $old, [
                'current_balance' => $newBalance,
                'transaction_type' => $type,
                'amount_delta' => $delta,
            ]);

            return $gc->fresh(['customer.person', 'branch', 'user.person'])->loadCount('gift_card_transactions');
        });

        return $this->success([
            'gift_card' => $this->formatGiftCard($gc),
            'summary' => $this->buildSummary(),
        ], 'Movimiento registrado en Gift Card');
    }

    public function updateStatus(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', Rule::in(['active', 'cancelled'])],
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'expires_at' => ['nullable', 'date'],
        ]);

        $gc = GiftCard::findOrFail($id);
        $old = ['status' => $gc->status, 'expires_at' => $gc->expires_at?->toIso8601String()];

        $nextStatus = $validated['status'];
        if ($nextStatus === 'active' && (float) $gc->current_balance <= 0) {
            $nextStatus = 'depleted';
        }

        $gc->status = $nextStatus;
        if (array_key_exists('customer_id', $validated)) {
            $gc->customer_id = $validated['customer_id'];
        }
        if (array_key_exists('expires_at', $validated)) {
            $gc->expires_at = $validated['expires_at'] ? Carbon::parse($validated['expires_at'])->endOfDay() : null;
        }
        $gc->save();

        $this->logAudit($request, $gc->id, $gc->issued_branch_id, 'UPDATE', $old, ['status' => $gc->status]);

        return $this->success([
            'gift_card' => $this->formatGiftCard($gc->fresh(['customer.person', 'branch', 'user.person'])->loadCount('gift_card_transactions')),
            'summary' => $this->buildSummary(),
        ], 'Gift Card actualizada');
    }

    private function generateUniqueCode(string $prefix = 'GC-'): string
    {
        do {
            $candidate = $prefix . strtoupper(Str::random(4)) . '-' . strtoupper(Str::random(4));
        } while (GiftCard::where('code', $candidate)->exists());

        return $candidate;
    }

    private function formatGiftCard(GiftCard $gc): array
    {
        $now = now();
        $effectiveStatus = $gc->status;
        if ($gc->status === 'active' && $gc->expires_at && $now->gt($gc->expires_at)) {
            $effectiveStatus = 'expired';
        }

        $initial = (float) $gc->initial_balance;
        $current = (float) $gc->current_balance;
        $used = max(0.0, round($initial - $current, 2));

        return [
            'id' => $gc->id,
            'code' => $gc->code,
            'customer_id' => $gc->customer_id,
            'customer_name' => $gc->customer
                ? trim(($gc->customer->person?->first_name ?? '') . ' ' . ($gc->customer->person?->last_name ?? ''))
                : null,
            'issued_branch_id' => $gc->issued_branch_id,
            'branch_name' => $gc->branch?->name,
            'issued_by_name' => $gc->user
                ? trim(($gc->user->person?->first_name ?? '') . ' ' . ($gc->user->person?->last_name ?? ''))
                : null,
            'initial_balance' => $initial,
            'current_balance' => $current,
            'used_amount' => $used,
            'remaining_percent' => $initial > 0 ? round(($current / $initial) * 100, 1) : 0,
            'status' => $gc->status,
            'effective_status' => $effectiveStatus,
            'expires_at' => $gc->expires_at?->toIso8601String(),
            'transactions_count' => (int) ($gc->gift_card_transactions_count ?? 0),
            'created_at' => $gc->created_at?->toIso8601String(),
        ];
    }

    private function buildSummary(): array
    {
        $totalCount = GiftCard::count();
        $activeQuery = GiftCard::where('status', 'active')
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>=', now()));

        $totalIssued = round((float) GiftCard::sum('initial_balance'), 2);
        $totalAvailable = round((float) (clone $activeQuery)->sum('current_balance'), 2);
        $totalRedeemed = round((float) GiftCardTransaction::where('transaction_type', 'redeem')->sum(DB::raw('ABS(amount_delta)')), 2);

        return [
            'total_count' => $totalCount,
            'active_count' => (clone $activeQuery)->count(),
            'total_issued_amount' => $totalIssued,
            'total_available_balance' => $totalAvailable,
            'total_redeemed_amount' => $totalRedeemed,
        ];
    }

    private function logAudit(Request $request, int $entityId, ?int $branchId, string $action, ?array $old, ?array $new): void
    {
        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $branchId,
            'entity_table' => 'gift_cards',
            'entity_id' => $entityId,
            'action' => $action,
            'old_values' => $old,
            'new_values' => $new,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
        ]);
    }
}
