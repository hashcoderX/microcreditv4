<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('mortgage_assets', 'manufacture_year')) {
            Schema::table('mortgage_assets', function (Blueprint $table) {
                $table->string('manufacture_year', 10)->nullable()->after('chassis_no');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('mortgage_assets', 'manufacture_year')) {
            Schema::table('mortgage_assets', function (Blueprint $table) {
                $table->dropColumn('manufacture_year');
            });
        }
    }
};
