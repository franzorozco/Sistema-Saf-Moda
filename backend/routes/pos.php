<?php

use App\Http\Controllers\Admin\DiscountController;
use App\Http\Controllers\Admin\GiftCardController;
use App\Http\Controllers\Pos\CashRegisterController;
use App\Http\Controllers\Pos\LayawayController;
use App\Http\Controllers\Pos\PosController;
use App\Http\Controllers\Pos\SaleController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| POS API V1 Routes (/api/v1/pos/*)
|--------------------------------------------------------------------------
*/

Route::get('/health', fn () => response()->json(['status' => 'ok', 'module' => 'pos', 'version' => 'v1']));

Route::get('/init', [PosController::class, 'init'])->name('init');
Route::get('/inventory', [PosController::class, 'inventory'])->name('inventory');
Route::post('/quick-customer', [PosController::class, 'storeQuickCustomer'])->name('quick-customer');

Route::prefix('cash-register')->name('cash-register.')->group(function () {
    Route::get('/current', [CashRegisterController::class, 'current'])->name('current');
    Route::post('/open', [CashRegisterController::class, 'open'])->name('open');
    Route::post('/close', [CashRegisterController::class, 'close'])->name('close');
});

Route::apiResource('sales', SaleController::class)->only(['index', 'store', 'show']);
Route::post('/discounts/evaluate', [DiscountController::class, 'simulate'])->name('discounts.evaluate');

Route::get('/layaways', [LayawayController::class, 'index'])->name('layaways.index');
Route::post('/layaways', [LayawayController::class, 'store'])->name('layaways.store');
Route::post('/layaways/{id}/payments', [LayawayController::class, 'addPayment'])->name('layaways.payments');
Route::post('/layaways/{id}/cancel', [LayawayController::class, 'cancel'])->name('layaways.cancel');
Route::get('/gift-cards/lookup/{code}', [GiftCardController::class, 'lookup'])->name('gift-cards.lookup');
