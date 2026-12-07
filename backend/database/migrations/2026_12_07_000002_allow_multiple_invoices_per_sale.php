<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Permitir múltiples comprobantes por venta (ej. reemisión tras anulación o Nota de Crédito en devolución)
        DB::statement('ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_sale_id_unique');
        Schema::table('invoices', function (Blueprint $table) {
            $table->index('sale_id', 'idx_invoices_sale_id');
        });
    }

    public function down(): void
    {
        Schema::table('invoices', function (Blueprint $table) {
            $table->dropIndex('idx_invoices_sale_id');
        });
    }
};
