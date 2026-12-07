<?php

namespace App\Services\Documents;

/**
 * The data fields each document template type can ask for.
 * Descriptions and synonyms only – never real values.
 *
 * One source of truth: template analysis (upload), the "Fields" editor
 * and the download fill all read this list.
 */
class DocumentFieldCatalogue
{
    public const NONE = 'none';

    /**
     * @return array<string, array{description: string, synonyms: list<string>}>|null null = this type cannot be filled yet
     */
    public static function forTemplateType(string $templateType): ?array
    {
        return match ($templateType) {
            // Finance "Download Agreement" uses these (own type first, then shared loan_agreement).
            'finance_agreement', 'speed_draft_agreement', 'loan_agreement' => self::financeAgreementFields(),
            default => null,
        };
    }

    public static function isFillable(string $templateType): bool
    {
        return self::forTemplateType($templateType) !== null;
    }

    /**
     * Fields for the Finance (vehicle leasing / speed draft) loan agreement.
     * Values come from FinanceController::agreementFieldValues().
     *
     * @return array<string, array{description: string, synonyms: list<string>}>
     */
    private static function financeAgreementFields(): array
    {
        return [
            'customer_name' => ['description' => "Customer's full name", 'synonyms' => ['name', 'customer name', 'full name']],
            'customer_address' => ['description' => "Customer's address", 'synonyms' => ['address', 'customer address']],
            'customer_phone' => ['description' => "Customer's phone number", 'synonyms' => ['phone', 'phone no', 'mobile', 'telephone', 'tel']],
            'customer_nic' => ['description' => "Customer's NIC (national ID) or passport number", 'synonyms' => ['nic', 'nic no', 'id no', 'nic number']],
            'customer_code' => ['description' => 'Customer reference / customer number in the system', 'synonyms' => ['customer no', 'customer code', 'reference no']],
            'finance_ref' => ['description' => 'Loan / lease account number (e.g. FIN-000075)', 'synonyms' => ['loan acc no', 'loan account no', 'account no', 'acc no', 'agreement no', 'facility no']],
            'loan_date' => ['description' => 'Loan start date (date the loan is given)', 'synonyms' => ['loan date', 'start date', 'grant date']],
            'complete_date' => ['description' => 'Date the loan will be fully paid (end / maturity date)', 'synonyms' => ['complete date', 'end date', 'maturity date', 'completion date']],
            'loan_amount' => ['description' => 'Loan amount given (financed amount)', 'synonyms' => ['loan amount', 'amount', 'facility amount', 'principal']],
            'interest_rate' => ['description' => 'Interest rate per year', 'synonyms' => ['interest rate', 'rate', 'interest']],
            'loan_period' => ['description' => 'Loan period in months', 'synonyms' => ['loan period', 'period', 'tenure', 'duration']],
            'installment_amount' => ['description' => 'Amount of each installment', 'synonyms' => ['instalment', 'installment', 'rental', 'monthly installment']],
            'installment_count' => ['description' => 'Number of installments', 'synonyms' => ['no of installments', 'no of instalments', 'number of installments']],
            'installment_frequency' => ['description' => 'How often an installment is paid (monthly, weekly...)', 'synonyms' => ['frequency', 'payment frequency']],
            'first_due_date' => ['description' => 'Date of the first installment', 'synonyms' => ['first due date', 'first installment date', 'first payment date']],
            'maturity_amount' => ['description' => 'Total amount the customer must pay (loan + interest)', 'synonyms' => ['maturity amt', 'maturity amount', 'total payable', 'refundable']],
            'down_payment' => ['description' => 'Down payment', 'synonyms' => ['down payment', 'advance']],
            'product_name' => ['description' => 'Finance product name', 'synonyms' => ['product', 'product name', 'loan product']],
            'vehicle_reg_no' => ['description' => 'Vehicle registration number (number plate)', 'synonyms' => ['reg no', 'registration no', 'vehicle no']],
            'vehicle_engine_no' => ['description' => 'Vehicle engine number', 'synonyms' => ['engine no', 'engine number']],
            'vehicle_chassis_no' => ['description' => 'Vehicle chassis number', 'synonyms' => ['chassis no', 'chassiss no', 'chassis number']],
            'vehicle_make_model' => ['description' => 'Vehicle make and model (the item / description of the vehicle)', 'synonyms' => ['make model', 'model', 'make', 'item']],
            'vehicle_year' => ['description' => 'Vehicle year of manufacture', 'synonyms' => ['year', 'yom', 'year of manufacture']],
            'agreement_date' => ['description' => "Today's date (date the agreement is printed / signed)", 'synonyms' => ['date', 'agreement date']],
            'company_name' => ['description' => 'Lender company / branch name', 'synonyms' => ['company', 'company name', 'branch']],
            'company_address' => ['description' => 'Lender company address', 'synonyms' => ['company address']],
            'company_phone' => ['description' => 'Lender company phone number', 'synonyms' => ['company phone']],
        ];
    }
}
