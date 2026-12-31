<?php

namespace App\Services\Documents;

/**
 * All document template types, grouped by module.
 *
 * One source of truth: upload validation, the Company Settings dropdown
 * (GET /api/document-template-types) and the download buttons all read this list.
 * To add a type, add it here – no database change is needed
 * (company_document_templates.template_type is a plain string).
 *
 * The three "shared" types are the old ones. They stay valid: a module uses
 * its own template first and falls back to the shared one (see fallbacks()).
 */
class DocumentTemplateTypes
{
    /**
     * @return array<string, array{label: string, types: array<string, array{label: string, description: string}>}>
     */
    public static function groups(): array
    {
        return [
            'microfinance' => [
                'label' => 'Microfinance',
                'types' => [
                    'mf_loan_application' => ['label' => 'Loan Application Form', 'description' => 'Customer fills and signs when asking for a loan.'],
                    'mf_loan_agreement' => ['label' => 'Loan Agreement', 'description' => 'Loan contract signed by the customer before release.'],
                    'mf_guarantor_agreement' => ['label' => 'Guarantor Agreement', 'description' => 'Signed by each guarantor of the loan.'],
                    'mf_group_agreement' => ['label' => 'Group / Center Agreement', 'description' => 'Joint promise of the group or center members.'],
                    'mf_release_voucher' => ['label' => 'Loan Release Voucher', 'description' => 'Proof that the loan money was given to the customer.'],
                    'mf_reminder_letter' => ['label' => 'Payment Reminder Letter', 'description' => 'Sent when an installment is late.'],
                    'mf_arrears_letter' => ['label' => 'Arrears / Legal Letter', 'description' => 'Final demand before legal action.'],
                    'mf_settlement_letter' => ['label' => 'Loan Settlement Letter', 'description' => 'Confirms the loan is fully paid.'],
                ],
            ],
            'instant_loan' => [
                'label' => 'Instant Loan',
                'types' => [
                    'instant_loan_application' => ['label' => 'Instant Loan Application Form', 'description' => 'Customer fills and signs when asking for an instant loan.'],
                    'instant_loan_agreement' => ['label' => 'Instant Loan Agreement', 'description' => 'Instant loan contract.'],
                    'instant_loan_reminder_letter' => ['label' => 'Instant Loan Reminder Letter', 'description' => 'Sent when a payment is late.'],
                    'instant_loan_arrears_letter' => ['label' => 'Instant Loan Arrears / Legal Letter', 'description' => 'Final demand before legal action.'],
                    'instant_loan_settlement_letter' => ['label' => 'Instant Loan Settlement Letter', 'description' => 'Confirms the loan is fully paid.'],
                ],
            ],
            'finance' => [
                'label' => 'Finance (Vehicle Leasing / Hire Purchase)',
                'types' => [
                    'finance_application' => ['label' => 'Leasing Application Form', 'description' => 'Customer fills and signs when asking for a lease.'],
                    'finance_agreement' => ['label' => 'Leasing / Hire Purchase Agreement', 'description' => 'Lease contract. Used by the Download Agreement button in Finance approvals.'],
                    'finance_guarantor_agreement' => ['label' => 'Guarantor Agreement', 'description' => 'Signed by each guarantor of the lease.'],
                    'finance_valuation_report' => ['label' => 'Vehicle Inspection / Valuation Report', 'description' => 'Vehicle condition and value before the lease.'],
                    'finance_rmv_letter' => ['label' => 'RMV Letter (Absolute Owner)', 'description' => 'Letter to the Motor Traffic Department to register the company as absolute owner.'],
                    'finance_reminder_letter' => ['label' => 'Rental Reminder Letter', 'description' => 'Sent when a rental is late.'],
                    'finance_termination_notice' => ['label' => 'Default / Termination Notice', 'description' => 'Notice before ending the lease or taking back the vehicle.'],
                    'finance_settlement_letter' => ['label' => 'Settlement & Ownership Transfer Letter', 'description' => 'Confirms full payment and releases the vehicle ownership.'],
                ],
            ],
            'speed_draft' => [
                'label' => 'Speed Draft',
                'types' => [
                    'speed_draft_agreement' => ['label' => 'Speed Draft Agreement', 'description' => 'Speed Draft contract. Used by Download Agreement for Speed Draft products.'],
                    'speed_draft_reminder_letter' => ['label' => 'Speed Draft Reminder Letter', 'description' => 'Sent when interest is late.'],
                    'speed_draft_settlement_letter' => ['label' => 'Speed Draft Settlement Letter', 'description' => 'Confirms the draft is fully paid.'],
                ],
            ],
            'mortgage' => [
                'label' => 'Mortgage',
                'types' => [
                    'mortgage_application' => ['label' => 'Mortgage Application Form', 'description' => 'Customer fills and signs when asking for a mortgage loan.'],
                    'mortgage_agreement' => ['label' => 'Mortgage Agreement', 'description' => 'Mortgage loan contract.'],
                    'mortgage_bond' => ['label' => 'Mortgage Bond (Deed)', 'description' => 'Bond over the property given as security.'],
                    'mortgage_guarantor_agreement' => ['label' => 'Guarantor Agreement', 'description' => 'Signed by each guarantor of the mortgage.'],
                    'mortgage_valuation_report' => ['label' => 'Property Valuation Report', 'description' => 'Value of the property given as security.'],
                    'mortgage_reminder' => ['label' => 'Mortgage Reminder', 'description' => 'Sent when an installment is late.'],
                    'mortgage_legal_letter' => ['label' => 'Mortgage Legal Letter', 'description' => 'Final demand before legal action.'],
                    'mortgage_release_letter' => ['label' => 'Mortgage Release Letter', 'description' => 'Confirms full payment and releases the property.'],
                ],
            ],
            'shared' => [
                'label' => 'Shared (old types – used when a module has no own template)',
                'types' => [
                    'loan_agreement' => ['label' => 'Loan Agreement (shared)', 'description' => 'Used by Microfinance and Finance when they have no own agreement template.'],
                    'reminder_letter' => ['label' => 'Reminder Letter (shared)', 'description' => 'Used by Microfinance when it has no own reminder template.'],
                    'arrears_letter' => ['label' => 'Arrears Letter (shared)', 'description' => 'Used by Microfinance when it has no own arrears template.'],
                ],
            ],
        ];
    }

    /** @return list<string> */
    public static function keys(): array
    {
        $keys = [];
        foreach (self::groups() as $group) {
            array_push($keys, ...array_keys($group['types']));
        }

        return $keys;
    }

    public static function label(string $type): string
    {
        foreach (self::groups() as $group) {
            if (isset($group['types'][$type])) {
                return $group['types'][$type]['label'];
            }
        }

        return $type;
    }

    /**
     * Template types to try, in order: the module's own type first, then the shared old type.
     *
     * @return list<string>
     */
    public static function fallbacks(string $type): array
    {
        return match ($type) {
            'mf_loan_agreement' => ['mf_loan_agreement', 'loan_agreement'],
            'mf_reminder_letter' => ['mf_reminder_letter', 'reminder_letter'],
            'mf_arrears_letter' => ['mf_arrears_letter', 'arrears_letter'],
            'finance_agreement' => ['finance_agreement', 'loan_agreement'],
            'speed_draft_agreement' => ['speed_draft_agreement', 'finance_agreement', 'loan_agreement'],
            'speed_draft_reminder_letter' => ['speed_draft_reminder_letter', 'finance_reminder_letter'],
            default => [$type],
        };
    }
}
