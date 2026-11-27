<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mf_loan_requests', function (Blueprint $table) {
            if (!Schema::hasColumn('mf_loan_requests', 'mf_loan_product_id')) {
                $table->unsignedBigInteger('mf_loan_product_id')->nullable()->after('loan_scope');
                $table->index('mf_loan_product_id');
            }
        });

        // Backfill existing loans: link a product only when exactly one product
        // matches the loan's refund option, interest type and interest rate.
        // Ambiguous loans stay NULL so nothing is linked to the wrong product.
        $products = DB::table('mf_loan_products')
            ->select('id', 'refund_option', 'interest_type', 'interest_rate')
            ->get();

        $groups = [];
        foreach ($products as $product) {
            $key = $this->matchKey($product->refund_option, $product->interest_type, $product->interest_rate);
            $groups[$key][] = (int) $product->id;
        }

        foreach ($groups as $key => $ids) {
            if (count($ids) !== 1) {
                continue;
            }

            [$refundOption, $interestType, $rate] = explode('|', $key);
            DB::table('mf_loan_requests')
                ->whereNull('mf_loan_product_id')
                ->whereRaw('LOWER(refund_option) = ?', [$refundOption])
                ->whereRaw('LOWER(interest_type) = ?', [$interestType])
                ->whereRaw('ROUND(interest_rate, 4) = ?', [$rate])
                ->update(['mf_loan_product_id' => $ids[0]]);
        }
    }

    public function down(): void
    {
        Schema::table('mf_loan_requests', function (Blueprint $table) {
            if (Schema::hasColumn('mf_loan_requests', 'mf_loan_product_id')) {
                $table->dropIndex(['mf_loan_product_id']);
                $table->dropColumn('mf_loan_product_id');
            }
        });
    }

    private function matchKey(?string $refundOption, ?string $interestType, mixed $rate): string
    {
        return strtolower(trim((string) $refundOption))
            . '|' . strtolower(trim((string) $interestType))
            . '|' . number_format((float) $rate, 4, '.', '');
    }
};
