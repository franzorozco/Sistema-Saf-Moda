<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\CashRegister;
use App\Models\CashRegisterSession;
use App\Models\Employee;
use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\LayawayPayment;
use App\Models\PaymentMethod;
use App\Models\Sale;
use App\Models\SalePayment;
use App\Models\SaleReturn;
use App\Support\CodeGenerator;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class FinanceController extends Controller
{
    use ApiResponse;

    public function meta(): JsonResponse
    {
        $branches = Branch::where('is_active', true)
            ->orderByDesc('is_main')
            ->orderBy('name')
            ->get(['id', 'code', 'name', 'is_main']);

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

        $expenseCategories = ExpenseCategory::orderBy('name')
            ->get(['id', 'code', 'name', 'description', 'is_active']);

        $registers = CashRegister::with([
            'branch:id,code,name',
            'cash_register_sessions' => fn ($q) => $q->where('status', 'open')->with('employee.person:id,first_name,last_name')->orderByDesc('id'),
        ])
            ->orderBy('branch_id')
            ->orderBy('code')
            ->get()
            ->map(fn (CashRegister $r) => $this->formatCashRegister($r))
            ->values();

        $openSessions = CashRegisterSession::where('status', 'open')
            ->with([
                'cash_register:id,branch_id,code,name',
                'cash_register.branch:id,code,name',
                'employee.person:id,first_name,last_name',
            ])
            ->orderByDesc('opened_at')
            ->get()
            ->map(fn (CashRegisterSession $s) => [
                'id' => $s->id,
                'cash_register_id' => $s->cash_register_id,
                'register_name' => $s->cash_register?->name,
                'register_code' => $s->cash_register?->code,
                'branch_id' => $s->cash_register?->branch_id,
                'branch_name' => $s->cash_register?->branch?->name,
                'employee_name' => $s->employee
                    ? trim(($s->employee->person?->first_name ?? '') . ' ' . ($s->employee->person?->last_name ?? ''))
                    : null,
                'opened_at' => $s->opened_at?->toIso8601String(),
            ])->values();

        return $this->success([
            'branches' => $branches,
            'employees' => $employees,
            'payment_methods' => $paymentMethods,
            'expense_categories' => $expenseCategories,
            'cash_registers' => $registers,
            'open_sessions' => $openSessions,
        ], 'Metadatos financieros obtenidos');
    }

    public function overview(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id') ? (int) $request->query('branch_id') : null;
        $dateFrom = $request->query('date_from') ?: now()->startOfMonth()->toDateString();
        $dateTo = $request->query('date_to') ?: now()->toDateString();

        $salesQuery = Sale::whereIn('status', ['completed', 'partial_refund'])
            ->whereDate('sold_at', '>=', $dateFrom)
            ->whereDate('sold_at', '<=', $dateTo);
        if ($branchId) {
            $salesQuery->where('branch_id', $branchId);
        }
        $salesRevenue = round((float) $salesQuery->sum('total_amount'), 2);
        $salesCount = $salesQuery->count();

        $layawayQuery = LayawayPayment::whereDate('paid_at', '>=', $dateFrom)
            ->whereDate('paid_at', '<=', $dateTo)
            ->whereHas('layaway', function ($lq) use ($branchId) {
                $lq->where('status', 'active');
                if ($branchId) {
                    $lq->where('branch_id', $branchId);
                }
            });
        $layawayPaymentsRevenue = round((float) $layawayQuery->sum('amount'), 2);

        $expensesQuery = Expense::whereDate('expense_date', '>=', $dateFrom)
            ->whereDate('expense_date', '<=', $dateTo);
        if ($branchId) {
            $expensesQuery->where('branch_id', $branchId);
        }
        $expensesTotal = round((float) $expensesQuery->sum('amount'), 2);
        $expensesCount = $expensesQuery->count();

        $refundsQuery = SaleReturn::where('refund_method', '!=', 'store_credit')
            ->whereDate('returned_at', '>=', $dateFrom)
            ->whereDate('returned_at', '<=', $dateTo);
        if ($branchId) {
            $refundsQuery->where('branch_id', $branchId);
        }
        $refundsTotal = round((float) $refundsQuery->sum('total_refund_amount'), 2);

        $openSessionsQuery = CashRegisterSession::where('status', 'open');
        if ($branchId) {
            $openSessionsQuery->whereHas('cash_register', fn ($q) => $q->where('branch_id', $branchId));
        }
        $openSessionsCount = $openSessionsQuery->count();

        $totalInflows = round($salesRevenue + $layawayPaymentsRevenue, 2);
        $netCashFlow = round($totalInflows - $expensesTotal - $refundsTotal, 2);

        // Desglose de ingresos por método de pago
        $inflowsByMethod = DB::table('sale_payments')
            ->join('sales', 'sales.id', '=', 'sale_payments.sale_id')
            ->join('payment_methods', 'payment_methods.id', '=', 'sale_payments.payment_method_id')
            ->whereIn('sales.status', ['completed', 'partial_refund'])
            ->whereDate('sales.sold_at', '>=', $dateFrom)
            ->whereDate('sales.sold_at', '<=', $dateTo)
            ->when($branchId, fn ($q) => $q->where('sales.branch_id', $branchId))
            ->groupBy('payment_methods.id', 'payment_methods.name', 'payment_methods.method_type')
            ->selectRaw('payment_methods.id, payment_methods.name, payment_methods.method_type, SUM(sale_payments.amount) as total, COUNT(sale_payments.id) as count')
            ->orderByDesc('total')
            ->get()
            ->map(fn ($row) => [
                'id' => (int) $row->id,
                'name' => $row->name,
                'method_type' => $row->method_type,
                'total' => round((float) $row->total, 2),
                'count' => (int) $row->count,
            ])->values();

        // Desglose de gastos por categoría
        $expensesByCategory = DB::table('expenses')
            ->join('expense_categories', 'expense_categories.id', '=', 'expenses.expense_category_id')
            ->whereDate('expenses.expense_date', '>=', $dateFrom)
            ->whereDate('expenses.expense_date', '<=', $dateTo)
            ->when($branchId, fn ($q) => $q->where('expenses.branch_id', $branchId))
            ->groupBy('expense_categories.id', 'expense_categories.name')
            ->selectRaw('expense_categories.id, expense_categories.name, SUM(expenses.amount) as total, COUNT(expenses.id) as count')
            ->orderByDesc('total')
            ->get()
            ->map(fn ($row) => [
                'id' => (int) $row->id,
                'name' => $row->name,
                'total' => round((float) $row->total, 2),
                'count' => (int) $row->count,
            ])->values();

        return $this->success([
            'date_from' => $dateFrom,
            'date_to' => $dateTo,
            'sales_revenue' => $salesRevenue,
            'sales_count' => $salesCount,
            'layaway_payments_revenue' => $layawayPaymentsRevenue,
            'total_inflows' => $totalInflows,
            'expenses_total' => $expensesTotal,
            'expenses_count' => $expensesCount,
            'refunds_total' => $refundsTotal,
            'net_cash_flow' => $netCashFlow,
            'open_sessions_count' => $openSessionsCount,
            'inflows_by_method' => $inflowsByMethod,
            'expenses_by_category' => $expensesByCategory,
        ], 'Resumen financiero obtenido');
    }

    // ---------------- CAJAS REGISTRADORAS ----------------

    public function listCashRegisters(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id');

        $query = CashRegister::with([
            'branch:id,code,name',
            'cash_register_sessions' => fn ($q) => $q->where('status', 'open')->with('employee.person:id,first_name,last_name')->orderByDesc('id'),
        ])->orderBy('branch_id')->orderBy('code');

        if ($branchId !== null && $branchId !== '') {
            $query->where('branch_id', (int) $branchId);
        }

        $items = $query->get()->map(fn (CashRegister $r) => $this->formatCashRegister($r))->values();

        return $this->success($items, 'Cajas registradoras obtenidas');
    }

    public function storeCashRegister(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['required', 'integer', 'exists:branches,id'],
            'code' => [
                'required',
                'string',
                'max:30',
                Rule::unique('cash_registers', 'code')->where(fn ($q) => $q->where('branch_id', $request->input('branch_id'))),
            ],
            'name' => ['required', 'string', 'max:100'],
        ]);

        $register = CashRegister::create([
            'branch_id' => (int) $validated['branch_id'],
            'code' => strtoupper(trim($validated['code'])),
            'name' => trim($validated['name']),
            'is_active' => true,
        ]);

        $register->load(['branch:id,code,name', 'cash_register_sessions' => fn ($q) => $q->where('status', 'open')]);

        return $this->success($this->formatCashRegister($register), 'Caja registradora creada', 201);
    }

    public function toggleCashRegister(string $id): JsonResponse
    {
        $register = CashRegister::findOrFail($id);

        if ($register->is_active) {
            $hasOpen = CashRegisterSession::where('cash_register_id', $register->id)->where('status', 'open')->exists();
            if ($hasOpen) {
                return $this->error('No puedes desactivar esta caja mientras tenga una sesión abierta.', 422);
            }
        }

        $register->is_active = !$register->is_active;
        $register->save();
        $register->load(['branch:id,code,name', 'cash_register_sessions' => fn ($q) => $q->where('status', 'open')]);

        return $this->success($this->formatCashRegister($register), $register->is_active ? 'Caja activada' : 'Caja desactivada');
    }

    // ---------------- SESIONES Y ARQUEOS ----------------

    public function listSessions(Request $request): JsonResponse
    {
        $branchId = $request->query('branch_id');
        $registerId = $request->query('cash_register_id');
        $status = $request->query('status');
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        $query = CashRegisterSession::with([
            'cash_register:id,branch_id,code,name',
            'cash_register.branch:id,code,name',
            'employee.person:id,first_name,last_name',
        ])->orderByDesc('opened_at')->orderByDesc('id');

        if ($branchId !== null && $branchId !== '') {
            $bId = (int) $branchId;
            $query->whereHas('cash_register', fn ($q) => $q->where('branch_id', $bId));
        }

        if ($registerId !== null && $registerId !== '') {
            $query->where('cash_register_id', (int) $registerId);
        }

        if ($status !== null && $status !== '') {
            $query->where('status', $status);
        }

        if ($dateFrom) {
            $query->whereDate('opened_at', '>=', $dateFrom);
        }

        if ($dateTo) {
            $query->whereDate('opened_at', '<=', $dateTo);
        }

        $items = $query->limit(150)->get()->map(function (CashRegisterSession $s) {
            $calc = $this->calculateSessionTotals($s);
            return [
                'id' => $s->id,
                'cash_register_id' => $s->cash_register_id,
                'register_code' => $s->cash_register?->code,
                'register_name' => $s->cash_register?->name,
                'branch_id' => $s->cash_register?->branch_id,
                'branch_name' => $s->cash_register?->branch?->name,
                'employee_id' => $s->employee_id,
                'employee_name' => $s->employee
                    ? trim(($s->employee->person?->first_name ?? '') . ' ' . ($s->employee->person?->last_name ?? ''))
                    : 'Empleado',
                'opened_at' => $s->opened_at?->toIso8601String(),
                'closed_at' => $s->closed_at?->toIso8601String(),
                'opening_amount' => (float) $s->opening_amount,
                'expected_amount' => $s->status === 'closed' ? (float) $s->expected_amount : $calc['expected_cash'],
                'counted_amount' => $s->counted_amount !== null ? (float) $s->counted_amount : null,
                'difference_amount' => $s->difference_amount !== null ? (float) $s->difference_amount : null,
                'status' => $s->status,
                'closing_notes' => $s->closing_notes,
                'total_sales_amount' => $calc['total_sales'],
                'total_expenses_amount' => $calc['total_expenses'],
                'cash_sales' => $calc['cash_sales'],
                'cash_expenses' => $calc['cash_expenses'],
            ];
        })->values();

        return $this->success($items, 'Sesiones de caja obtenidas');
    }

    public function showSession(string $id): JsonResponse
    {
        $session = CashRegisterSession::with([
            'cash_register:id,branch_id,code,name',
            'cash_register.branch:id,code,name',
            'employee.person:id,first_name,last_name',
            'expenses.expense_category:id,name',
            'expenses.payment_method:id,name,method_type',
            'sales' => fn ($q) => $q->with('sale_payments.payment_method:id,name,method_type')->orderByDesc('sold_at'),
            'layaway_payments' => fn ($q) => $q->with(['payment_method:id,name,method_type', 'layaway:id,layaway_number'])->orderByDesc('paid_at'),
        ])->findOrFail($id);

        $calc = $this->calculateSessionTotals($session);

        return $this->success([
            'id' => $session->id,
            'cash_register_id' => $session->cash_register_id,
            'register_code' => $session->cash_register?->code,
            'register_name' => $session->cash_register?->name,
            'branch_name' => $session->cash_register?->branch?->name,
            'employee_name' => $session->employee
                ? trim(($session->employee->person?->first_name ?? '') . ' ' . ($session->employee->person?->last_name ?? ''))
                : 'Empleado',
            'opened_at' => $session->opened_at?->toIso8601String(),
            'closed_at' => $session->closed_at?->toIso8601String(),
            'opening_amount' => (float) $session->opening_amount,
            'expected_amount' => $session->status === 'closed' ? (float) $session->expected_amount : $calc['expected_cash'],
            'counted_amount' => $session->counted_amount !== null ? (float) $session->counted_amount : null,
            'difference_amount' => $session->difference_amount !== null ? (float) $session->difference_amount : null,
            'status' => $session->status,
            'closing_notes' => $session->closing_notes,
            'breakdown' => $calc,
            'expenses' => $session->expenses->map(fn (Expense $e) => [
                'id' => $e->id,
                'expense_number' => $e->expense_number,
                'category_name' => $e->expense_category?->name,
                'payment_method_name' => $e->payment_method?->name,
                'method_type' => $e->payment_method?->method_type,
                'amount' => (float) $e->amount,
                'description' => $e->description,
                'expense_date' => $e->expense_date?->toDateString(),
            ])->values(),
            'sales_count' => $session->sales->where('status', '!=', 'cancelled')->count(),
            'layaway_payments_count' => $session->layaway_payments->count(),
        ], 'Detalle de sesión obtenido');
    }

    public function openSession(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'cash_register_id' => ['required', 'integer', 'exists:cash_registers,id'],
            'employee_id' => ['required', 'integer', 'exists:employees,id'],
            'opening_amount' => ['required', 'numeric', 'min:0'],
        ]);

        $register = CashRegister::findOrFail((int) $validated['cash_register_id']);
        if (!$register->is_active) {
            return $this->error('Esta caja registradora está desactivada.', 422);
        }

        $alreadyOpen = CashRegisterSession::where('cash_register_id', $register->id)
            ->where('status', 'open')
            ->exists();

        if ($alreadyOpen) {
            return $this->error('Esta caja ya tiene una sesión abierta. Ciérrala antes de abrir una nueva.', 422);
        }

        $session = CashRegisterSession::create([
            'cash_register_id' => $register->id,
            'employee_id' => (int) $validated['employee_id'],
            'opened_at' => now(),
            'opening_amount' => round((float) $validated['opening_amount'], 2),
            'status' => 'open',
        ]);

        $this->logAudit($request, 'cash_register_sessions', $session->id, $register->branch_id, 'INSERT', null, $session->toArray());

        return $this->success($session->load(['cash_register.branch:id,name', 'employee.person:id,first_name,last_name']), 'Sesión de caja abierta correctamente', 201);
    }

    public function closeSession(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'counted_amount' => ['required', 'numeric', 'min:0'],
            'closing_notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $session = DB::transaction(function () use ($id, $validated, $request) {
            $session = CashRegisterSession::with('cash_register')->lockForUpdate()->findOrFail($id);
            if ($session->status !== 'open') {
                throw ValidationException::withMessages(['status' => ['Esta sesión ya fue cerrada.']]);
            }

            $calc = $this->calculateSessionTotals($session);
            $expected = $calc['expected_cash'];
            $counted = round((float) $validated['counted_amount'], 2);
            $diff = round($counted - $expected, 2);

            $session->expected_amount = $expected;
            $session->counted_amount = $counted;
            $session->difference_amount = $diff;
            $session->status = 'closed';
            $session->closed_at = now();
            $session->closing_notes = !empty($validated['closing_notes']) ? trim((string) $validated['closing_notes']) : null;
            $session->save();

            $this->logAudit($request, 'cash_register_sessions', $session->id, $session->cash_register?->branch_id, 'UPDATE', ['status' => 'open'], [
                'status' => 'closed',
                'expected_amount' => $expected,
                'counted_amount' => $counted,
                'difference_amount' => $diff,
            ]);

            return $session;
        });

        return $this->success($session, 'Caja cerrada y arqueo registrado correctamente');
    }

    // ---------------- GASTOS OPERATIVOS ----------------

    public function listExpenses(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $branchId = $request->query('branch_id');
        $categoryId = $request->query('expense_category_id');
        $pmId = $request->query('payment_method_id');
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        $query = Expense::with([
            'branch:id,code,name',
            'expense_category:id,code,name',
            'payment_method:id,code,name,method_type',
            'cash_register_session:id,status,cash_register_id',
            'cash_register_session.cash_register:id,name',
            'user.person:id,first_name,last_name',
        ]);

        if ($branchId !== null && $branchId !== '') {
            $query->where('branch_id', (int) $branchId);
        }
        if ($categoryId !== null && $categoryId !== '') {
            $query->where('expense_category_id', (int) $categoryId);
        }
        if ($pmId !== null && $pmId !== '') {
            $query->where('payment_method_id', (int) $pmId);
        }
        if ($dateFrom) {
            $query->whereDate('expense_date', '>=', $dateFrom);
        }
        if ($dateTo) {
            $query->whereDate('expense_date', '<=', $dateTo);
        }
        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like) {
                $q->where('expense_number', 'ilike', $like)
                    ->orWhere('description', 'ilike', $like)
                    ->orWhere('vendor_name', 'ilike', $like)
                    ->orWhere('receipt_number', 'ilike', $like);
            });
        }

        $rows = $query->orderByDesc('expense_date')->orderByDesc('id')->limit(200)->get();

        $items = $rows->map(fn (Expense $e) => [
            'id' => $e->id,
            'expense_number' => $e->expense_number,
            'branch_id' => $e->branch_id,
            'branch_name' => $e->branch?->name,
            'expense_category_id' => $e->expense_category_id,
            'category_name' => $e->expense_category?->name,
            'payment_method_id' => $e->payment_method_id,
            'payment_method_name' => $e->payment_method?->name,
            'method_type' => $e->payment_method?->method_type,
            'cash_register_session_id' => $e->cash_register_session_id,
            'session_status' => $e->cash_register_session?->status,
            'register_name' => $e->cash_register_session?->cash_register?->name,
            'amount' => (float) $e->amount,
            'expense_date' => $e->expense_date?->toDateString(),
            'vendor_name' => $e->vendor_name,
            'receipt_number' => $e->receipt_number,
            'description' => $e->description,
            'recorded_by' => $e->user
                ? trim(($e->user->person?->first_name ?? '') . ' ' . ($e->user->person?->last_name ?? ''))
                : null,
            'created_at' => $e->created_at?->toIso8601String(),
        ])->values();

        return $this->success([
            'items' => $items,
            'summary' => [
                'count' => $rows->count(),
                'total_amount' => round((float) $rows->sum('amount'), 2),
            ],
        ], 'Gastos obtenidos');
    }

    public function storeExpense(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['required', 'integer', 'exists:branches,id'],
            'expense_category_id' => ['required', 'integer', 'exists:expense_categories,id'],
            'payment_method_id' => ['required', 'integer', 'exists:payment_methods,id'],
            'cash_register_session_id' => ['nullable', 'integer', 'exists:cash_register_sessions,id'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'expense_date' => ['required', 'date'],
            'vendor_name' => ['nullable', 'string', 'max:150'],
            'receipt_number' => ['nullable', 'string', 'max:80'],
            'description' => ['required', 'string', 'max:1000'],
        ]);

        if (!empty($validated['cash_register_session_id'])) {
            $sess = CashRegisterSession::find($validated['cash_register_session_id']);
            if (!$sess || $sess->status !== 'open') {
                return $this->error('Solo puedes descontar un gasto de una sesión de caja abierta.', 422);
            }
        }

        $expenseNumber = CodeGenerator::next('expenses', 'GAS-', 5, 'expense_number');

        $expense = Expense::create([
            'expense_number' => $expenseNumber,
            'branch_id' => (int) $validated['branch_id'],
            'expense_category_id' => (int) $validated['expense_category_id'],
            'payment_method_id' => (int) $validated['payment_method_id'],
            'cash_register_session_id' => !empty($validated['cash_register_session_id']) ? (int) $validated['cash_register_session_id'] : null,
            'amount' => round((float) $validated['amount'], 2),
            'expense_date' => $validated['expense_date'],
            'vendor_name' => !empty($validated['vendor_name']) ? trim($validated['vendor_name']) : null,
            'receipt_number' => !empty($validated['receipt_number']) ? trim($validated['receipt_number']) : null,
            'description' => trim($validated['description']),
            'recorded_by_user_id' => $request->user()?->id,
        ]);

        $this->logAudit($request, 'expenses', $expense->id, $expense->branch_id, 'INSERT', null, $expense->toArray());

        return $this->success($expense, "Gasto {$expense->expense_number} registrado", 201);
    }

    public function updateExpense(Request $request, string $id): JsonResponse
    {
        $expense = Expense::with('cash_register_session')->findOrFail($id);
        if ($expense->cash_register_session && $expense->cash_register_session->status === 'closed') {
            return $this->error('No se puede editar un gasto de una sesión de caja ya cerrada.', 422);
        }

        $validated = $request->validate([
            'branch_id' => ['required', 'integer', 'exists:branches,id'],
            'expense_category_id' => ['required', 'integer', 'exists:expense_categories,id'],
            'payment_method_id' => ['required', 'integer', 'exists:payment_methods,id'],
            'cash_register_session_id' => ['nullable', 'integer', 'exists:cash_register_sessions,id'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'expense_date' => ['required', 'date'],
            'vendor_name' => ['nullable', 'string', 'max:150'],
            'receipt_number' => ['nullable', 'string', 'max:80'],
            'description' => ['required', 'string', 'max:1000'],
        ]);

        $old = $expense->toArray();
        $expense->update([
            'branch_id' => (int) $validated['branch_id'],
            'expense_category_id' => (int) $validated['expense_category_id'],
            'payment_method_id' => (int) $validated['payment_method_id'],
            'cash_register_session_id' => !empty($validated['cash_register_session_id']) ? (int) $validated['cash_register_session_id'] : null,
            'amount' => round((float) $validated['amount'], 2),
            'expense_date' => $validated['expense_date'],
            'vendor_name' => !empty($validated['vendor_name']) ? trim($validated['vendor_name']) : null,
            'receipt_number' => !empty($validated['receipt_number']) ? trim($validated['receipt_number']) : null,
            'description' => trim($validated['description']),
        ]);

        $this->logAudit($request, 'expenses', $expense->id, $expense->branch_id, 'UPDATE', $old, $expense->fresh()->toArray());

        return $this->success($expense->fresh(), 'Gasto actualizado correctamente');
    }

    public function destroyExpense(Request $request, string $id): JsonResponse
    {
        $expense = Expense::with('cash_register_session')->findOrFail($id);
        if ($expense->cash_register_session && $expense->cash_register_session->status === 'closed') {
            return $this->error('No se puede eliminar un gasto vinculado a una sesión de caja ya cerrada para preservar el arqueo.', 422);
        }

        $old = $expense->toArray();
        $expense->delete();
        $this->logAudit($request, 'expenses', (int) $id, $old['branch_id'] ?? null, 'DELETE', $old, null);

        return $this->success(null, 'Gasto eliminado correctamente');
    }

    // ---------------- CATEGORÍAS DE GASTOS ----------------

    public function storeExpenseCategory(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'code' => ['required', 'string', 'max:30', Rule::unique('expense_categories', 'code')],
            'name' => ['required', 'string', 'max:100'],
            'description' => ['nullable', 'string', 'max:500'],
        ]);

        $cat = ExpenseCategory::create([
            'code' => strtoupper(trim($validated['code'])),
            'name' => trim($validated['name']),
            'description' => !empty($validated['description']) ? trim($validated['description']) : null,
            'is_active' => true,
        ]);

        return $this->success($cat, 'Categoría de gasto creada', 201);
    }

    public function toggleExpenseCategory(string $id): JsonResponse
    {
        $cat = ExpenseCategory::findOrFail($id);
        $cat->is_active = !$cat->is_active;
        $cat->save();

        return $this->success($cat, $cat->is_active ? 'Categoría activada' : 'Categoría desactivada');
    }

    // ---------------- HELPERS ----------------

    private function formatCashRegister(CashRegister $r): array
    {
        $openSession = $r->cash_register_sessions->first();
        return [
            'id' => $r->id,
            'branch_id' => $r->branch_id,
            'branch_name' => $r->branch?->name,
            'branch_code' => $r->branch?->code,
            'code' => $r->code,
            'name' => $r->name,
            'is_active' => (bool) $r->is_active,
            'is_open' => $openSession !== null,
            'open_session' => $openSession ? [
                'id' => $openSession->id,
                'employee_name' => $openSession->employee
                    ? trim(($openSession->employee->person?->first_name ?? '') . ' ' . ($openSession->employee->person?->last_name ?? ''))
                    : null,
                'opened_at' => $openSession->opened_at?->toIso8601String(),
                'opening_amount' => (float) $openSession->opening_amount,
            ] : null,
        ];
    }

    private function calculateSessionTotals(CashRegisterSession $session): array
    {
        $opening = round((float) $session->opening_amount, 2);

        $salesByMethod = DB::table('sale_payments')
            ->join('sales', 'sales.id', '=', 'sale_payments.sale_id')
            ->join('payment_methods', 'payment_methods.id', '=', 'sale_payments.payment_method_id')
            ->where('sales.cash_register_session_id', $session->id)
            ->where('sales.status', '!=', 'cancelled')
            ->groupBy('payment_methods.id', 'payment_methods.name', 'payment_methods.method_type')
            ->selectRaw('payment_methods.id, payment_methods.name, payment_methods.method_type, SUM(sale_payments.amount) as total')
            ->get()
            ->map(fn ($r) => [
                'id' => (int) $r->id,
                'name' => $r->name,
                'method_type' => $r->method_type,
                'total' => round((float) $r->total, 2),
            ])->values();

        $cashSales = round((float) $salesByMethod->where('method_type', 'cash')->sum('total'), 2);
        $totalSales = round((float) $salesByMethod->sum('total'), 2);

        $cashLayaways = round((float) DB::table('layaway_payments')
            ->join('payment_methods', 'payment_methods.id', '=', 'layaway_payments.payment_method_id')
            ->where('layaway_payments.cash_register_session_id', $session->id)
            ->where('payment_methods.method_type', 'cash')
            ->sum('layaway_payments.amount'), 2);

        $totalLayaways = round((float) DB::table('layaway_payments')
            ->where('cash_register_session_id', $session->id)
            ->sum('amount'), 2);

        $cashExpenses = round((float) DB::table('expenses')
            ->join('payment_methods', 'payment_methods.id', '=', 'expenses.payment_method_id')
            ->where('expenses.cash_register_session_id', $session->id)
            ->where('payment_methods.method_type', 'cash')
            ->sum('expenses.amount'), 2);

        $totalExpenses = round((float) DB::table('expenses')
            ->where('cash_register_session_id', $session->id)
            ->sum('amount'), 2);

        $expectedCash = round($opening + $cashSales + $cashLayaways - $cashExpenses, 2);

        return [
            'opening_amount' => $opening,
            'cash_sales' => $cashSales,
            'total_sales' => $totalSales,
            'cash_layaways' => $cashLayaways,
            'total_layaways' => $totalLayaways,
            'cash_expenses' => $cashExpenses,
            'total_expenses' => $totalExpenses,
            'expected_cash' => $expectedCash,
            'sales_by_method' => $salesByMethod,
        ];
    }

    private function logAudit(
        Request $request,
        string $table,
        int $entityId,
        ?int $branchId,
        string $action,
        ?array $old,
        ?array $new
    ): void {
        AuditLog::create([
            'user_id' => $request->user()?->id,
            'branch_id' => $branchId,
            'entity_table' => $table,
            'entity_id' => $entityId,
            'action' => $action,
            'old_values' => $old,
            'new_values' => $new,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent() ? substr((string) $request->userAgent(), 0, 300) : null,
        ]);
    }
}
