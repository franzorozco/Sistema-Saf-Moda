<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('branches', function (Blueprint $table) {
            if (!Schema::hasColumn('branches', 'manager_employee_id')) {
                $table->unsignedBigInteger('manager_employee_id')->nullable()->after('email');
                $table->foreign('manager_employee_id')
                    ->references('id')
                    ->on('employees')
                    ->nullOnDelete();
            }
            if (!Schema::hasColumn('branches', 'whatsapp')) {
                $table->string('whatsapp', 30)->nullable()->after('phone');
            }
            if (!Schema::hasColumn('branches', 'phones')) {
                $table->jsonb('phones')->nullable()->after('whatsapp');
            }
            if (!Schema::hasColumn('branches', 'business_hours')) {
                $table->string('business_hours', 255)->nullable()->after('address_line');
            }
            if (!Schema::hasColumn('branches', 'maps_url')) {
                $table->string('maps_url', 500)->nullable()->after('business_hours');
            }
            if (!Schema::hasColumn('branches', 'notes')) {
                $table->text('notes')->nullable()->after('maps_url');
            }
        });

        if (!Schema::hasTable('branch_images')) {
            Schema::create('branch_images', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->unsignedBigInteger('branch_id');
                $table->string('image_url', 255);
                $table->string('caption', 180)->nullable();
                $table->boolean('is_primary')->default(false);
                $table->integer('sort_order')->default(0);
                $table->timestamps();

                $table->foreign('branch_id')
                    ->references('id')
                    ->on('branches')
                    ->cascadeOnDelete();
                $table->index(['branch_id', 'sort_order']);
            });
        }

        if (!Schema::hasTable('branch_managers')) {
            Schema::create('branch_managers', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->unsignedBigInteger('branch_id');
                $table->unsignedBigInteger('employee_id')->nullable();
                $table->string('manager_name', 150)->nullable();
                $table->string('role_label', 80)->default('Encargado Principal');
                $table->string('phone', 30)->nullable();
                $table->string('email', 150)->nullable();
                $table->boolean('is_primary')->default(false);
                $table->timestamps();

                $table->foreign('branch_id')
                    ->references('id')
                    ->on('branches')
                    ->cascadeOnDelete();
                $table->foreign('employee_id')
                    ->references('id')
                    ->on('employees')
                    ->nullOnDelete();
                $table->index(['branch_id', 'is_primary']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('branch_managers');
        Schema::dropIfExists('branch_images');

        Schema::table('branches', function (Blueprint $table) {
            if (Schema::hasColumn('branches', 'manager_employee_id')) {
                $table->dropForeign(['manager_employee_id']);
                $table->dropColumn('manager_employee_id');
            }
            foreach (['whatsapp', 'phones', 'business_hours', 'maps_url', 'notes'] as $col) {
                if (Schema::hasColumn('branches', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
