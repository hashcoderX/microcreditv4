# MicroCredit System – All Tables and Columns

Made on 2026-12-29 from the local database built by the migrations. Diagrams are in [ER_DIAGRAM.md](ER_DIAGRAM.md).

## Core, Users & Security

### `activity_logs`

Model: `ActivityLog` · 34 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| uuid | char(36) | no | UK |  |
| occurred_at | timestamp | no |  |  |
| business_date | date | no | index |  |
| actor_user_id | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| actor_name | varchar(150) | yes |  |  |
| actor_email | varchar(190) | yes |  |  |
| actor_role | varchar(190) | yes |  |  |
| actor_branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| module | varchar(40) | no | index |  |
| action | varchar(80) | no |  |  |
| category | varchar(20) | no |  |  |
| severity | varchar(20) | no |  |  |
| subject_type | varchar(80) | yes | index |  |
| subject_id | varchar(64) | yes |  | depends on `subject_type` |
| subject_label | varchar(190) | yes |  |  |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| description | text | no |  |  |
| reason | text | yes |  |  |
| before | longtext | yes |  |  |
| related | longtext | yes |  |  |
| amount_impact | decimal(15,2) | yes |  |  |
| restorable | tinyint(1) | no |  |  |
| restore_note | varchar(255) | yes |  |  |
| restore_path | varchar(255) | yes |  |  |
| restores_log_id | bigint(20) unsigned | yes | FK | `activity_logs.id` (not enforced) |
| http_method | varchar(10) | yes |  |  |
| route | varchar(190) | yes |  |  |
| url | varchar(500) | yes |  |  |
| status_code | smallint(5) unsigned | yes |  |  |
| ip_address | varchar(45) | yes |  |  |
| user_agent | varchar(500) | yes |  |  |
| request_id | char(36) | yes |  |  |
| created_at | timestamp | yes |  |  |

### `companies`

Model: `Company` · 19 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| name | varchar(255) | no |  |  |
| email | varchar(255) | no | UK |  |
| address | text | yes |  |  |
| phone | varchar(255) | yes |  |  |
| secondary_phone | varchar(30) | yes |  |  |
| whatsapp_no | varchar(30) | yes |  |  |
| website | varchar(255) | yes |  |  |
| country | varchar(255) | no |  |  |
| currency | varchar(10) | no |  |  |
| logo_path | varchar(255) | yes |  |  |
| manager_user_id | bigint(20) unsigned | yes | FK | `users.id` |
| is_main_branch | tinyint(1) | no |  |  |
| business_owner_user_id | bigint(20) unsigned | yes | FK | `users.id` |
| ceo_user_id | bigint(20) unsigned | yes | FK | `users.id` |
| regional_manager_user_id | bigint(20) unsigned | yes | FK | `users.id` |
| opening_asset | decimal(18,2) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `permissions`

Model: `Permission` · 7 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| name | varchar(255) | no | UK |  |
| module | varchar(255) | no |  |  |
| description | text | yes |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `role_permissions`

Model: `RolePermission` · 5 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| role_id | bigint(20) unsigned | no | FK | `roles.id` |
| permission_id | bigint(20) unsigned | no | FK | `permissions.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `roles`

Model: `Role` · 6 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| name | varchar(255) | no | UK |  |
| description | text | yes |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `sms_message_logs`

Model: none · 15 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| user_id | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| module | varchar(80) | no | index |  |
| reference | varchar(120) | yes | index |  |
| customer_name | varchar(160) | yes | index |  |
| phone | varchar(30) | yes | index |  |
| message | text | no |  |  |
| status | varchar(20) | no | index |  |
| error_message | varchar(500) | yes |  |  |
| provider_status_code | int(11) | yes | index |  |
| provider_response | text | yes |  |  |
| sent_at | timestamp | yes | index |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `system_settings`

Model: none · 5 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| key | varchar(255) | no | UK |  |
| value | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `user_dashboard_widgets`

Model: `UserDashboardWidget` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| user_id | bigint(20) unsigned | no | FK | `users.id` |
| widget_key | varchar(120) | no |  |  |
| is_visible | tinyint(1) | no |  |  |
| hidden_route_path | varchar(255) | yes | index |  |
| hidden_at | timestamp | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `user_notifications`

Model: `UserNotification` · 12 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| user_id | bigint(20) unsigned | no | FK | `users.id` |
| title | varchar(180) | no |  |  |
| message | text | no |  |  |
| type | varchar(40) | no |  |  |
| is_read | tinyint(1) | no |  |  |
| is_important | tinyint(1) | no |  |  |
| read_at | timestamp | yes |  |  |
| action_url | varchar(255) | yes |  |  |
| meta | longtext | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `user_roles`

Model: `UserRole` · 7 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| user_id | bigint(20) unsigned | no | FK | `users.id` |
| role_id | bigint(20) unsigned | no | FK | `roles.id` |
| assigned_at | timestamp | no |  |  |
| assigned_by | bigint(20) unsigned | no | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `users`

Model: `User` · 11 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| name | varchar(255) | no |  |  |
| email | varchar(255) | no | UK |  |
| email_verified_at | timestamp | yes |  |  |
| password | varchar(255) | no |  |  |
| employee_id | bigint(20) unsigned | yes | FK | `employees.id` |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` |
| designation_id | bigint(20) unsigned | yes | FK | `designations.id` |
| remember_token | varchar(100) | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## Customers & Document Templates

### `company_document_templates`

Model: `CompanyDocumentTemplate` · 14 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| company_id | bigint(20) unsigned | no | FK | `companies.id` |
| template_type | varchar(60) | no |  |  |
| file_path | varchar(255) | no |  |  |
| original_name | varchar(255) | no |  |  |
| file_hash | char(64) | yes |  |  |
| uploaded_by | bigint(20) unsigned | yes | FK | `users.id` |
| is_active | tinyint(1) | no |  |  |
| analysis_status | varchar(20) | no |  |  |
| analysis_source | varchar(20) | yes |  |  |
| analysis_message | varchar(500) | yes |  |  |
| analyzed_at | timestamp | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `customer_documents`

Model: `CustomerDocument` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| customer_id | bigint(20) unsigned | no | FK | `customers.id` |
| document_type | varchar(255) | no |  |  |
| file_path | varchar(255) | no |  |  |
| original_name | varchar(255) | yes |  |  |
| uploaded_by | bigint(20) unsigned | no | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `customers`

Model: `Customer` · 40 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| customer_code | varchar(255) | no | UK |  |
| first_name | varchar(255) | no |  |  |
| last_name | varchar(255) | no |  |  |
| email | varchar(255) | yes | UK |  |
| phone | varchar(255) | no |  |  |
| nic_passport | varchar(255) | no | UK |  |
| old_nic | varchar(60) | yes | UK |  |
| passport_no | varchar(255) | yes | UK |  |
| driving_license_no | varchar(255) | yes | UK |  |
| tax_identification_no | varchar(255) | yes | UK |  |
| biometric_reference | varchar(255) | yes |  |  |
| permanent_address | text | no |  |  |
| current_address | text | yes |  |  |
| photo_path | varchar(255) | yes |  |  |
| employment_type | varchar(120) | yes |  |  |
| employer_name | varchar(255) | yes |  |  |
| job_title | varchar(255) | yes |  |  |
| date_of_birth | date | no |  |  |
| gender | enum('male','female','other') | no |  |  |
| marital_status | enum('single','married','divorced','widowed') | yes |  |  |
| nationality | varchar(255) | yes |  |  |
| occupation | varchar(255) | yes |  |  |
| monthly_income | decimal(12,2) | yes |  |  |
| other_income_sources | varchar(255) | yes |  |  |
| existing_loans | tinyint(1) | no |  |  |
| monthly_loan_obligations | decimal(12,2) | yes |  |  |
| credit_score | int(11) | yes |  |  |
| risk_total_score | int(11) | yes |  |  |
| risk_grade | varchar(40) | yes |  |  |
| additional_details | longtext | yes |  |  |
| onboarding_payload | longtext | yes |  |  |
| customer_type | enum('individual','business') | no |  |  |
| status | enum('active','inactive','blacklisted') | no | index |  |
| created_by | bigint(20) unsigned | no | FK | `users.id` |
| user_id | bigint(20) unsigned | yes | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `document_template_fields`

Model: `DocumentTemplateField` · 13 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| company_document_template_id | bigint(20) unsigned | no | FK | `company_document_templates.id` |
| slot_no | int(10) unsigned | no |  |  |
| kind | varchar(20) | no |  |  |
| label | varchar(255) | no |  |  |
| table_no | int(10) unsigned | yes |  |  |
| row_no | int(10) unsigned | yes |  |  |
| column_no | int(10) unsigned | yes |  |  |
| paragraph_no | int(10) unsigned | yes |  |  |
| field_key | varchar(60) | no |  |  |
| mapped_by | varchar(20) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## Microfinance Loans

### `loan_penalty_rules`

Model: `LoanPenaltyRule` · 11 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| identification | varchar(120) | no |  |  |
| applicable_for | varchar(30) | no | index |  |
| penalty_type | varchar(40) | no |  |  |
| value_mode | varchar(20) | no |  |  |
| amount_or_rate | decimal(14,4) | no |  |  |
| penalty_base | varchar(40) | no |  |  |
| is_active | tinyint(1) | no |  |  |
| display_order | int(10) unsigned | no | index |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_action_center_step_roles`

Model: `MicrofinanceActionCenterStepRole` · 7 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| workflow_step | tinyint(3) unsigned | no | UK |  |
| allow_all_roles | tinyint(1) | no |  |  |
| role_ids | longtext | yes |  |  |
| updated_by_user_id | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_centers`

Model: `MicrofinanceCenter` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mf_route_id | bigint(20) unsigned | no | FK | `mf_routes.id` |
| name | varchar(255) | no |  |  |
| code | varchar(255) | no | UK |  |
| meeting_day | varchar(255) | yes |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_groups`

Model: `MicrofinanceGroup` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mf_route_id | bigint(20) unsigned | no | FK | `mf_routes.id` |
| mf_center_id | bigint(20) unsigned | yes | FK | `mf_centers.id` |
| name | varchar(255) | no |  |  |
| code | varchar(255) | no | UK |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_holiday_loan_date_shifts`

Model: `MicrofinanceHolidayLoanDateShift` · 9 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mf_holiday_id | bigint(20) unsigned | no | FK | `mf_holidays.id` |
| loan_type | varchar(20) | no | index |  |
| loan_id | bigint(20) unsigned | no |  | depends on `loan_type` |
| field_name | varchar(40) | no |  |  |
| original_date | date | no |  |  |
| shifted_date | date | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_holidays`

Model: `MicrofinanceHoliday` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| holiday_date | date | no | UK |  |
| name | varchar(120) | no |  |  |
| note | varchar(500) | yes |  |  |
| is_active | tinyint(1) | no |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_loan_collections`

Model: `MicrofinanceLoanCollection` · soft delete (`deleted_at`) · 19 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mf_loan_request_id | bigint(20) unsigned | no | FK | `mf_loan_requests.id` |
| collection_date | date | no |  |  |
| collected_amount | decimal(14,2) | no |  |  |
| correction_amount | decimal(14,2) | no |  |  |
| capital_amount | decimal(14,2) | no |  |  |
| interest_amount | decimal(14,2) | no |  |  |
| penalty_amount | decimal(14,2) | no |  |  |
| settlement_discount_amount | decimal(14,2) | no |  |  |
| payment_type | varchar(30) | no | index |  |
| payment_reference | varchar(255) | yes |  |  |
| note | varchar(1000) | yes |  |  |
| client_reference | varchar(64) | yes | UK |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` |
| deleted_by | bigint(20) unsigned | yes | FK | `users.id` |
| deletion_reason | varchar(500) | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
| deleted_at | timestamp | yes |  |  |

### `mf_loan_guarantors`

Model: `MicrofinanceLoanGuarantor` · 13 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mf_loan_request_id | bigint(20) unsigned | no | FK | `mf_loan_requests.id` |
| name | varchar(255) | no |  |  |
| nic | varchar(255) | yes |  |  |
| address | text | yes |  |  |
| contact_no | varchar(255) | yes |  |  |
| relationship | varchar(255) | yes |  |  |
| image_path | varchar(255) | yes |  |  |
| image_original_name | varchar(255) | yes |  |  |
| signature_path | varchar(255) | yes |  |  |
| signature_original_name | varchar(255) | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_loan_products`

Model: `MicrofinanceLoanProduct` · 19 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| name | varchar(255) | no | UK |  |
| min_loan_amount | decimal(14,2) | yes |  |  |
| max_loan_amount | decimal(14,2) | yes |  |  |
| document_charge_percentage | decimal(8,4) | yes |  |  |
| base_document_charge_allowed_months | int(10) unsigned | yes |  |  |
| additional_document_charge_per_extra_month_percentage | decimal(8,4) | yes |  |  |
| stamp_charge_percentage | decimal(8,4) | yes |  |  |
| insurance_charge_percentage | decimal(8,4) | yes |  |  |
| interest_rate | decimal(12,7) | no |  |  |
| interest_type | enum('flat','reducing') | no |  |  |
| interest_calculation_scheme | enum('day','week','month','year') | no |  |  |
| terms_count | int(10) unsigned | no |  |  |
| refund_option | enum('day','week','month') | no |  |  |
| penalty_grace_days | int(10) unsigned | no |  |  |
| assumed_month_days | tinyint(3) unsigned | no |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_loan_request_documents`

Model: `MicrofinanceLoanRequestDocument` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mf_loan_request_id | bigint(20) unsigned | no | FK | `mf_loan_requests.id` |
| document_type | varchar(120) | no |  |  |
| file_path | varchar(255) | no |  |  |
| original_name | varchar(255) | no |  |  |
| uploaded_by | bigint(20) unsigned | yes | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_loan_requests`

Model: `MicrofinanceLoanRequest` · 79 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` |
| loan_scope | varchar(20) | no |  |  |
| mf_loan_product_id | bigint(20) unsigned | yes | FK | `mf_loan_products.id` (not enforced) |
| mf_route_id | bigint(20) unsigned | yes | FK | `mf_routes.id` |
| mf_center_id | bigint(20) unsigned | yes | FK | `mf_centers.id` |
| mf_group_id | bigint(20) unsigned | yes | FK | `mf_groups.id` |
| manager_name | varchar(255) | no |  |  |
| approval_employee_id | bigint(20) unsigned | yes | FK | `employees.id` |
| field_officer | varchar(255) | no |  |  |
| group_leader | varchar(255) | no |  |  |
| loan_code | varchar(255) | yes |  |  |
| reference_no | varchar(100) | yes | index |  |
| customer_no | varchar(255) | no | index |  |
| customer_name | varchar(255) | no |  |  |
| nick_name | varchar(255) | yes |  |  |
| nic | varchar(255) | no |  |  |
| address | text | no |  |  |
| contact_no | varchar(255) | no |  |  |
| bank_name | varchar(190) | yes |  |  |
| bank_branch | varchar(190) | yes |  |  |
| bank_account_no | varchar(80) | yes |  |  |
| evaluation_payload | longtext | yes |  |  |
| evaluation_payload_version | tinyint(3) unsigned | yes |  |  |
| call_confirmation_payload | longtext | yes |  |  |
| call_confirmed_at | datetime | yes |  |  |
| bm_approval_payload | longtext | yes |  |  |
| bm_approved_at | datetime | yes |  |  |
| cash_allocation_payload | longtext | yes |  |  |
| cash_allocated_at | datetime | yes |  |  |
| second_call_confirmation_payload | longtext | yes |  |  |
| second_call_confirmed_at | datetime | yes |  |  |
| document_verification_payload | longtext | yes |  |  |
| document_verified_at | datetime | yes |  |  |
| loan_amount | decimal(15,2) | no |  |  |
| reason | text | yes |  |  |
| refund_option | enum('day','week','month') | no |  |  |
| assumed_month_days | tinyint(3) unsigned | no |  |  |
| interest_type | varchar(20) | no |  |  |
| interest_calculation_scheme | varchar(10) | yes |  |  |
| interest_rate | decimal(10,7) | no |  |  |
| terms_count | int(11) | no |  |  |
| penalty_scheme | varchar(40) | no |  |  |
| refundable_amount | decimal(15,2) | no |  |  |
| original_refundable_amount | decimal(15,2) | yes |  |  |
| settlement_discount_amount | decimal(15,2) | no |  |  |
| installment_amount | decimal(15,2) | no |  |  |
| loan_balance | decimal(15,2) | yes |  |  |
| document_charges | decimal(15,2) | no |  |  |
| extra_document_charges | decimal(15,2) | no |  |  |
| stamp_charges | decimal(15,2) | no |  |  |
| insurance_charges | decimal(15,2) | no |  |  |
| charge_payment_mode | varchar(30) | no |  |  |
| charges_collection_status | varchar(20) | no |  |  |
| net_disbursed_amount | decimal(15,2) | no |  |  |
| charges_wallet_credited_at | timestamp | yes |  |  |
| loan_request_date | date | no |  |  |
| next_payment_date | date | yes |  |  |
| due_date | date | yes |  |  |
| loan_end_date | date | yes |  |  |
| arrears_balance | decimal(14,2) | no |  |  |
| penalty_rate | decimal(5,2) | no |  |  |
| penalty_grace_days | int(10) unsigned | no |  |  |
| penalty_starts_on | date | yes |  |  |
| documents_requested | tinyint(1) | no |  |  |
| document_request_note | text | yes |  |  |
| document_requested_at | timestamp | yes |  |  |
| rejection_reason | text | yes |  |  |
| rejected_at | timestamp | yes |  |  |
| hold_at | timestamp | yes |  |  |
| hold_reason | text | yes |  |  |
| closed_at | timestamp | yes |  |  |
| closed_reason | text | yes |  |  |
| status | enum('requested','approved','released','rejected','hold','closed') | no |  |  |
| workflow_step | tinyint(3) unsigned | no |  |  |
| workflow_step_updated_at | timestamp | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_penalty_settings`

Model: `MicrofinancePenaltySetting` · 5 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| penalty_rate | decimal(5,2) | no |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mf_routes`

Model: `MicrofinanceRoute` · 6 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| name | varchar(255) | no |  |  |
| code | varchar(255) | no | UK |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## General Loan Requests (older module)

### `draft_loans`

Model: `DraftLoan` · 27 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| finance_id | bigint(20) unsigned | yes | FK | `finances.id` |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` (not enforced) |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| customer_id | bigint(20) unsigned | no | FK | `customers.id` |
| customer_no | varchar(255) | yes |  |  |
| finance_type | varchar(255) | no |  |  |
| product_type | varchar(255) | no | index |  |
| asset_reference | varchar(255) | yes |  |  |
| vehicle_details | longtext | yes |  |  |
| valuation_details | longtext | yes |  |  |
| guarantor_details | longtext | yes |  |  |
| amount | decimal(15,2) | no |  |  |
| interest_rate | decimal(8,4) | no |  |  |
| tenure_months | int(11) | no |  |  |
| installment_frequency | varchar(255) | no |  |  |
| interest_amount | decimal(15,2) | no |  |  |
| start_date | date | yes |  |  |
| due_date | date | yes |  |  |
| due_amount | decimal(15,2) | no |  |  |
| total_paid_amount | decimal(15,2) | no |  |  |
| balance_amount | decimal(15,2) | no |  |  |
| next_collection_date | date | yes |  |  |
| status | varchar(255) | no |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `loan_products`

Model: `LoanProduct` · 12 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` (not enforced) |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| name | varchar(255) | no |  |  |
| interest_rate | decimal(8,4) | no |  |  |
| description | varchar(255) | yes |  |  |
| icon | varchar(16) | yes |  |  |
| is_active | tinyint(1) | no |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| updated_by | bigint(20) unsigned | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `loan_request_collections`

Model: `LoanRequestCollection` · 10 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| loan_request_id | bigint(20) unsigned | no | FK | `loan_requests.id` |
| collection_date | date | no |  |  |
| collected_amount | decimal(15,2) | no |  |  |
| payment_type | varchar(30) | no |  |  |
| payment_reference | varchar(255) | yes |  |  |
| note | text | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `loan_request_documents`

Model: `LoanRequestDocument` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| loan_request_id | bigint(20) unsigned | no | FK | `loan_requests.id` |
| document_type | varchar(120) | no |  |  |
| file_path | varchar(255) | no |  |  |
| original_name | varchar(255) | no |  |  |
| uploaded_by | bigint(20) unsigned | yes | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `loan_requests`

Model: `LoanRequest` · 33 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` (not enforced) |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| request_no | varchar(255) | yes | UK |  |
| loan_product | varchar(120) | no |  |  |
| customer_no | varchar(60) | no | index |  |
| customer_full_name | varchar(190) | no |  |  |
| customer_nic | varchar(80) | no |  |  |
| customer_mobile | varchar(40) | no |  |  |
| customer_address | text | no |  |  |
| principal | decimal(16,2) | no |  |  |
| annual_rate | decimal(8,4) | no |  |  |
| interest_rate_type | enum('fixed','reducing') | no |  |  |
| tenure_months | int(10) unsigned | no |  |  |
| installment_frequency | varchar(20) | no |  |  |
| penalty_scheme | varchar(64) | yes |  |  |
| installments | int(10) unsigned | no |  |  |
| installment_amount | decimal(16,2) | no |  |  |
| due_date | date | yes |  |  |
| next_due_date | date | yes |  |  |
| total_collected | decimal(15,2) | no |  |  |
| total_payable | decimal(16,2) | no |  |  |
| customer_details | longtext | no |  |  |
| guarantor_details | longtext | yes |  |  |
| status | varchar(40) | no | index |  |
| approval_level | tinyint(3) unsigned | no |  |  |
| required_approval_level | tinyint(3) unsigned | no |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| last_action_by | bigint(20) unsigned | yes |  |  |
| last_action_at | timestamp | yes |  |  |
| approval_note | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## Finance (Vehicle Leasing / Speed Draft)

### `finance_collections`

Model: `FinanceCollection` · soft delete (`deleted_at`) · 23 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| finance_id | bigint(20) unsigned | no | FK | `finances.id` |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| collector_id | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| payment_date | date | no |  |  |
| payment_amount | decimal(15,2) | no |  |  |
| refund_amount | decimal(15,2) | no |  |  |
| pay_type | varchar(30) | no |  |  |
| reference_no | varchar(100) | yes |  |  |
| cheque_no | varchar(100) | yes |  |  |
| cheque_date | date | yes |  |  |
| cheque_bank | varchar(120) | yes |  |  |
| interest_charged | decimal(15,2) | no |  |  |
| interest_paid | decimal(15,2) | no |  |  |
| interest_rebate | decimal(15,2) | no |  |  |
| principal_paid | decimal(15,2) | no |  |  |
| arrears | decimal(15,2) | no |  |  |
| remaining_capital | decimal(15,2) | no |  |  |
| meta | longtext | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
| deleted_at | timestamp | yes |  |  |

### `finance_documents`

Model: `FinanceDocument` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| finance_id | bigint(20) unsigned | no | FK | `finances.id` |
| document_type | varchar(255) | no |  |  |
| file_path | varchar(255) | no |  |  |
| original_name | varchar(255) | no |  |  |
| uploaded_by | bigint(20) unsigned | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `finance_product_types`

Model: `FinanceProductType` · 12 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| name | varchar(255) | no | UK |  |
| code | varchar(255) | no | UK |  |
| description | varchar(255) | yes |  |  |
| interest_rate | decimal(8,2) | yes |  |  |
| interest_type | varchar(20) | yes |  |  |
| tenure_months | int(10) unsigned | yes |  |  |
| installment_frequency | varchar(20) | yes |  |  |
| is_active | tinyint(1) | no |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `finance_workflow_events`

Model: `FinanceWorkflowEvent` · 13 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| finance_id | bigint(20) unsigned | no | FK | `finances.id` |
| event_type | varchar(40) | no | index |  |
| from_step | tinyint(3) unsigned | yes |  |  |
| to_step | tinyint(3) unsigned | yes |  |  |
| step_title | varchar(120) | yes |  |  |
| actor_user_id | bigint(20) unsigned | yes | FK | `users.id` |
| status | varchar(60) | yes |  |  |
| note | text | yes |  |  |
| event_payload | longtext | yes |  |  |
| workflow_snapshot | longtext | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `finances`

Model: `Finance` · soft delete (`deleted_at`) · 47 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` (not enforced) |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| customer_id | bigint(20) unsigned | no | FK | `customers.id` |
| finance_type | varchar(255) | no |  |  |
| product_type | varchar(255) | yes |  |  |
| asset_reference | varchar(255) | yes |  |  |
| vehicle_details | longtext | yes |  |  |
| valuation_details | longtext | yes |  |  |
| guarantor_details | longtext | yes |  |  |
| family_financial_details | longtext | yes |  |  |
| evaluation_payload | longtext | yes |  |  |
| evaluation_payload_version | tinyint(3) unsigned | yes |  |  |
| document_charges | decimal(15,2) | no |  |  |
| insurance_charges | decimal(15,2) | no |  |  |
| stamp_charges | decimal(15,2) | no |  |  |
| processing_fee | decimal(15,2) | no |  |  |
| other_charges | decimal(15,2) | no |  |  |
| repayment_plan | longtext | yes |  |  |
| amount | decimal(15,2) | no |  |  |
| down_payment | decimal(15,2) | no |  |  |
| financed_amount | decimal(15,2) | no |  |  |
| interest_rate | decimal(8,4) | no |  |  |
| interest_type | varchar(255) | no |  |  |
| tenure_months | int(11) | no |  |  |
| installment_frequency | varchar(255) | no |  |  |
| installment_amount | decimal(15,2) | no |  |  |
| refund_amount | decimal(15,2) | no |  |  |
| total_paid_amount | decimal(15,2) | no |  |  |
| balance_amount | decimal(15,2) | no |  |  |
| due_date | date | yes |  |  |
| due_amount | decimal(15,2) | no |  |  |
| due_capital_amount | decimal(15,2) | no |  |  |
| due_interest_amount | decimal(15,2) | no |  |  |
| arrears | decimal(15,2) | no |  |  |
| penalty | decimal(15,2) | no |  |  |
| penalty_scheme | varchar(64) | yes |  |  |
| next_collection_date | date | yes |  |  |
| finance_end_date | date | yes |  |  |
| status | varchar(255) | no |  |  |
| start_date | date | yes |  |  |
| branch_manager_user_id | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| responsible_officer_employee_id | bigint(20) unsigned | yes | FK | `employees.id` (not enforced) |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
| deleted_at | timestamp | yes |  |  |

## Mortgages

### `mortgage_assets`

Model: `MortgageAsset` · 18 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mortgage_id | bigint(20) unsigned | no | FK | `mortgages.id` |
| asset_type | enum('land','house','vehicle','gold','other') | no |  |  |
| description | text | no |  |  |
| ownership_type | enum('single','joint') | no |  |  |
| address | text | yes |  |  |
| deed_number | varchar(255) | yes |  |  |
| deed_date | date | yes |  |  |
| survey_plan_number | varchar(255) | yes |  |  |
| registration_office | varchar(255) | yes |  |  |
| land_size_or_area | varchar(255) | yes |  |  |
| vehicle_reg_no | varchar(255) | yes |  |  |
| engine_no | varchar(255) | yes |  |  |
| chassis_no | varchar(255) | yes |  |  |
| manufacture_year | varchar(10) | yes |  |  |
| created_by | bigint(20) unsigned | no | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mortgage_documents`

Model: `MortgageDocument` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mortgage_id | bigint(20) unsigned | no | FK | `mortgages.id` |
| document_type | enum('deed','valuation','agreement','insurance','nic','other') | no |  |  |
| file_path | varchar(255) | no |  |  |
| original_name | varchar(255) | no |  |  |
| uploaded_by | bigint(20) unsigned | no | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mortgage_guarantors`

Model: `MortgageGuarantor` · 10 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mortgage_id | bigint(20) unsigned | no | FK | `mortgages.id` |
| name | varchar(255) | no |  |  |
| nic | varchar(255) | no |  |  |
| relationship | varchar(255) | no |  |  |
| address | text | yes |  |  |
| income | decimal(12,2) | yes |  |  |
| contact_number | varchar(255) | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mortgage_payments`

Model: `MortgagePayment` · 16 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mortgage_id | bigint(20) unsigned | no | FK | `mortgages.id` |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| user_id | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| schedule_id | bigint(20) unsigned | yes | FK | `mortgage_schedules.id` |
| paid_date | date | no | index |  |
| amount | decimal(15,2) | no |  |  |
| interest_amount | decimal(15,2) | no |  |  |
| principal_amount | decimal(15,2) | no |  |  |
| profit_amount | decimal(15,2) | no |  |  |
| outstanding_principal_after | decimal(15,2) | no |  |  |
| payment_method | enum('cash','bank','transfer','cheque') | no |  |  |
| remarks | text | yes |  |  |
| collected_by | bigint(20) unsigned | no | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mortgage_schedules`

Model: `MortgageSchedule` · 11 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mortgage_id | bigint(20) unsigned | no | FK | `mortgages.id` |
| installment_no | int(11) | no |  |  |
| due_date | date | no | index |  |
| principal | decimal(15,2) | no |  |  |
| interest | decimal(15,2) | no |  |  |
| total_amount | decimal(15,2) | no |  |  |
| paid_amount | decimal(15,2) | no |  |  |
| status | enum('pending','paid','overdue','partially_paid') | no | index |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mortgage_valuations`

Model: `MortgageValuation` · 9 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| mortgage_id | bigint(20) unsigned | no | FK | `mortgages.id` |
| market_value | decimal(15,2) | yes |  |  |
| forced_sale_value | decimal(15,2) | yes |  |  |
| valuation_date | date | yes |  |  |
| valuer_name | varchar(255) | yes |  |  |
| remarks | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `mortgages`

Model: `Mortgage` · 38 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| customer_id | bigint(20) unsigned | no | FK | `customers.id` (not enforced) |
| mortgage_type | enum('land','house','vehicle','gold','other') | no |  |  |
| requested_amount | decimal(15,2) | no |  |  |
| approved_amount | decimal(15,2) | yes |  |  |
| interest_rate | decimal(5,2) | no |  |  |
| interest_type | enum('fixed','reducing') | no |  |  |
| tenure_months | int(11) | no |  |  |
| installment_frequency | enum('daily','weekly','monthly','quarterly','yearly') | no |  |  |
| interest_calculation_frequency | enum('daily','weekly','monthly','yearly') | no |  |  |
| installment_amount | decimal(15,2) | yes |  |  |
| penalty_rate | decimal(5,2) | no |  |  |
| penalty_scheme | varchar(64) | yes |  |  |
| processing_fee | decimal(10,2) | no |  |  |
| document_charges | decimal(10,2) | no |  |  |
| stamp_charges | decimal(10,2) | no |  |  |
| additional_charges | decimal(10,2) | no |  |  |
| insurance_fee | decimal(10,2) | no |  |  |
| start_date | date | yes |  |  |
| previous_mortgages | text | yes |  |  |
| status | enum('draft','submitted','approved','active','arrears','settled','released','rejected') | no | index |  |
| approved_by | bigint(20) unsigned | yes | FK | `users.id` |
| responsible_manager_user_id | bigint(20) unsigned | yes | FK | `users.id` |
| responsible_manager_name | varchar(120) | yes |  |  |
| mortgage_qr_code | varchar(64) | yes | UK |  |
| mortgage_qr_generated_at | timestamp | yes |  |  |
| approved_at | timestamp | yes |  |  |
| due_date | date | yes |  |  |
| arrears_amount | decimal(15,2) | no |  |  |
| due_amount | decimal(15,2) | no |  |  |
| due_interest_amount | decimal(15,2) | no |  |  |
| created_by | bigint(20) unsigned | no | FK | `users.id` |
| entry_officer_name | varchar(120) | yes |  |  |
| entry_officer_designation | varchar(120) | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## Savings

### `savings_account_transactions`

Model: `SavingsAccountTransaction` · 12 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| savings_account_id | bigint(20) unsigned | no | FK | `savings_accounts.id` |
| transaction_type | enum('deposit','withdrawal','interest_credit') | no | index |  |
| amount | decimal(15,2) | no |  |  |
| balance_before | decimal(15,2) | no |  |  |
| balance_after | decimal(15,2) | no |  |  |
| transaction_date | date | yes |  |  |
| reference_no | varchar(100) | yes |  |  |
| note | varchar(255) | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `savings_accounts`

Model: `SavingsAccount` · 15 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` (not enforced) |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` (not enforced) |
| customer_id | bigint(20) unsigned | no | FK | `customers.id` |
| account_number | varchar(60) | no | UK |  |
| account_type | enum('savings','current','fixed_deposit','investment') | no | index |  |
| opening_deposit | decimal(15,2) | no |  |  |
| balance | decimal(15,2) | no |  |  |
| interest_rate | decimal(8,4) | no |  |  |
| interest_type | varchar(40) | no |  |  |
| opened_at | date | yes |  |  |
| status | enum('active','dormant','closed') | no |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## Accounting & Wallets

### `accounting_expenses`

Model: `AccountingExpense` · 12 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| company_id | bigint(20) unsigned | no | FK | `companies.id` |
| expense_date | date | no |  |  |
| category | varchar(80) | no |  |  |
| title | varchar(190) | no |  |  |
| amount | decimal(18,2) | no |  |  |
| payment_method | enum('cash','bank','main') | no |  |  |
| reference_no | varchar(80) | yes |  |  |
| notes | text | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `accounting_loan_extra_charges`

Model: `AccountingLoanExtraCharge` · 16 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| company_id | bigint(20) unsigned | no | FK | `companies.id` |
| mf_loan_request_id | bigint(20) unsigned | yes | FK | `mf_loan_requests.id` |
| product_type | varchar(30) | no | index |  |
| source_loan_id | bigint(20) unsigned | yes |  | depends on `product_type` |
| charge_date | date | no |  |  |
| charge_type | varchar(40) | no | index |  |
| title | varchar(190) | no |  |  |
| extra_charges | decimal(14,2) | yes |  |  |
| amount | decimal(14,2) | no |  |  |
| apply_to_loan_balance | tinyint(1) | no |  |  |
| reference_no | varchar(80) | yes |  |  |
| notes | text | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `accounting_refunds`

Model: `AccountingRefund` · 11 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| company_id | bigint(20) unsigned | no | FK | `companies.id` |
| refund_date | date | no |  |  |
| title | varchar(190) | no |  |  |
| amount | decimal(18,2) | no |  |  |
| payment_method | enum('cash','bank') | no |  |  |
| reference_no | varchar(80) | yes |  |  |
| notes | text | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `company_accounts`

Model: `CompanyAccount` · 15 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| company_id | bigint(20) unsigned | no | FK | `companies.id` |
| account_type | enum('main','cash','bank') | no |  |  |
| account_name | varchar(190) | no |  |  |
| account_code | varchar(30) | yes |  |  |
| bank_name | varchar(190) | yes |  |  |
| bank_branch | varchar(190) | yes |  |  |
| account_number | varchar(80) | yes |  |  |
| opening_balance | decimal(18,2) | no |  |  |
| current_balance | decimal(18,2) | no |  |  |
| is_active | tinyint(1) | no |  |  |
| notes | text | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `employee_wallet_bank_deposits`

Model: `EmployeeWalletBankDeposit` · 15 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| employee_wallet_id | bigint(20) unsigned | no | FK | `employee_wallets.id` |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| bank_account_id | bigint(20) unsigned | no | FK | `company_accounts.id` |
| amount | decimal(12,2) | no |  |  |
| deposit_date | date | no |  |  |
| note | varchar(500) | yes |  |  |
| status | varchar(20) | no | index |  |
| approved_by | bigint(20) unsigned | yes | FK | `users.id` |
| approved_at | timestamp | yes |  |  |
| approval_note | varchar(500) | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `employee_wallet_cash_handovers`

Model: `EmployeeWalletCashHandover` · 19 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| employee_wallet_id | bigint(20) unsigned | no | FK | `employee_wallets.id` |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| cash_account_id | bigint(20) unsigned | yes | FK | `company_accounts.id` |
| manager_employee_id | bigint(20) unsigned | yes | FK | `employees.id` |
| amount | decimal(12,2) | no |  |  |
| handover_date | date | no |  |  |
| received_by | varchar(255) | yes |  |  |
| status | varchar(20) | no | index |  |
| approved_by | bigint(20) unsigned | yes | FK | `users.id` |
| approved_at | timestamp | yes |  |  |
| approval_note | varchar(500) | yes |  |  |
| branch_cash_transferred_at | timestamp | yes |  |  |
| branch_cash_transferred_by | bigint(20) unsigned | yes | FK | `users.id` |
| note | varchar(500) | yes |  |  |
| created_by | bigint(20) unsigned | yes | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `employee_wallets`

Model: `EmployeeWallet` · 10 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| employee_id | bigint(20) unsigned | no | FK, UK | `employees.id` |
| wallet_no | varchar(255) | no | UK |  |
| opening_balance | decimal(12,2) | no |  |  |
| current_balance | decimal(12,2) | no |  |  |
| status | enum('active','inactive') | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## HR & Payroll

### `attendance`

Model: `Attendance` · 12 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| date | date | no |  |  |
| in_time | time | yes |  |  |
| out_time | time | yes |  |  |
| work_hours | decimal(5,2) | yes |  |  |
| status | enum('present','absent','late','half_day') | no |  |  |
| notes | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `company_leadership_assignments`

Model: `CompanyLeadershipAssignment` · 6 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| company_id | bigint(20) unsigned | no | FK | `companies.id` |
| role_type | varchar(60) | no |  |  |
| user_id | bigint(20) unsigned | no | FK | `users.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `departments`

Model: `Department` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| name | varchar(255) | no |  |  |
| description | text | yes |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `designations`

Model: `Designation` · 10 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| name | varchar(255) | no |  |  |
| description | text | yes |  |  |
| salary_range_min | decimal(10,2) | yes |  |  |
| salary_range_max | decimal(10,2) | yes |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `employee_allowances_deductions`

Model: `EmployeeAllowanceDeduction` · 9 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| name | varchar(255) | no |  |  |
| amount | decimal(10,2) | no |  |  |
| type | enum('allowance','deduction') | no |  |  |
| amount_type | enum('fixed','percentage') | no |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `employee_documents`

Model: `EmployeeDocument` · 9 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| type | varchar(255) | no | index |  |
| file_path | varchar(255) | no |  |  |
| original_name | varchar(255) | yes |  |  |
| notes | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` |

### `employee_educations`

Model: `EmployeeEducation` · 12 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| institution | varchar(255) | no |  |  |
| degree | varchar(255) | yes |  |  |
| field_of_study | varchar(255) | yes |  |  |
| start_date | date | yes |  |  |
| end_date | date | yes |  |  |
| grade | varchar(255) | yes |  |  |
| description | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` |

### `employee_experiences`

Model: `EmployeeExperience` · 12 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| company | varchar(255) | no |  |  |
| role | varchar(255) | no |  |  |
| start_date | date | yes |  |  |
| end_date | date | yes |  |  |
| is_current | tinyint(1) | no |  |  |
| responsibilities | text | yes |  |  |
| achievements | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
| branch_id | bigint(20) unsigned | yes | FK | `companies.id` |

### `employees`

Model: `Employee` · soft delete (`deleted_at`) · 48 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| employee_code | varchar(255) | no | UK |  |
| first_name | varchar(255) | no |  |  |
| last_name | varchar(255) | no |  |  |
| email | varchar(255) | no | UK |  |
| mobile | varchar(255) | no |  |  |
| nic_passport | varchar(255) | no | UK |  |
| address | text | no |  |  |
| photo_path | varchar(255) | yes |  |  |
| date_of_birth | date | yes |  |  |
| gender | enum('male','female','other') | no |  |  |
| department_id | bigint(20) unsigned | no | FK | `departments.id` |
| designation_id | bigint(20) unsigned | no | FK | `designations.id` |
| join_date | date | no |  |  |
| basic_salary | decimal(10,2) | no |  |  |
| commission | decimal(5,2) | yes |  |  |
| commission_base | enum('company_profit','own_business') | yes |  |  |
| monthly_target | decimal(12,2) | yes |  |  |
| overtime_payment_per_hour | decimal(8,2) | yes |  |  |
| deduction_late_hour | decimal(8,2) | yes |  |  |
| employee_type | enum('full_time','part_time','daily_wage','shift','freelance','contract') | no |  |  |
| pay_basis | varchar(20) | no |  |  |
| pay_rate | decimal(12,2) | yes |  |  |
| work_shift | varchar(20) | yes |  |  |
| hours_per_day | decimal(4,2) | yes |  |  |
| working_days_per_week | tinyint(3) unsigned | yes |  |  |
| contract_start_date | date | yes |  |  |
| contract_end_date | date | yes |  |  |
| work_notes | text | yes |  |  |
| status | enum('active','inactive','resigned') | no |  |  |
| resigned_at | date | yes |  |  |
| resigned_by | bigint(20) unsigned | yes | FK | `users.id` |
| resignation_meta | longtext | yes |  |  |
| deleted_at | timestamp | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
| reporting_person | varchar(255) | yes |  |  |
| tin | varchar(255) | yes |  |  |
| tax_applicable | tinyint(1) | no |  |  |
| tax_relief_eligible | tinyint(1) | no |  |  |
| apit_tax_amount | decimal(10,2) | yes |  |  |
| apit_tax_rate | decimal(5,2) | yes |  |  |
| epf_employee_contribution | decimal(5,2) | yes |  |  |
| epf_employer_contribution | decimal(5,2) | yes |  |  |
| etf_employee_contribution | decimal(5,2) | yes |  |  |
| etf_employer_contribution | decimal(5,2) | yes |  |  |

### `leave_types`

Model: `LeaveType` · 9 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| name | varchar(255) | no |  |  |
| code | varchar(255) | no | UK |  |
| description | text | yes |  |  |
| max_days_per_year | int(11) | no |  |  |
| requires_documentation | tinyint(1) | no |  |  |
| is_active | tinyint(1) | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `leaves`

Model: `Leave` · 23 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| leave_type | enum('annual','casual','medical','maternity','other') | no | FK | `leave_types.id` (not enforced) |
| start_date | date | no |  |  |
| end_date | date | no |  |  |
| days_requested | int(11) | no |  |  |
| reason | text | no |  |  |
| status | enum('pending','section_head_approved','approved','rejected') | no |  |  |
| approved_by | bigint(20) unsigned | yes | FK | `employees.id` |
| approver_notes | text | yes |  |  |
| approved_at | date | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
| section_head_approved | tinyint(1) | no |  |  |
| section_head_approved_by | bigint(20) unsigned | yes | FK | `employees.id` |
| section_head_approved_at | timestamp | yes |  |  |
| section_head_notes | text | yes |  |  |
| hr_approved | tinyint(1) | no |  |  |
| hr_approved_by | bigint(20) unsigned | yes | FK | `employees.id` |
| hr_approved_at | timestamp | yes |  |  |
| hr_notes | text | yes |  |  |

### `payrolls`

Model: `Payroll` · 26 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| month_year | varchar(255) | no |  |  |
| basic_salary | decimal(10,2) | no |  |  |
| pay_basis | varchar(20) | no |  |  |
| pay_rate | decimal(12,2) | yes |  |  |
| earned_salary | decimal(12,2) | no |  |  |
| commission_amount | decimal(12,2) | no |  |  |
| allowances | decimal(10,2) | no |  |  |
| deductions | decimal(10,2) | no |  |  |
| net_salary | decimal(10,2) | no |  |  |
| working_days | int(11) | no |  |  |
| present_days | int(11) | no |  |  |
| late_days | int(10) unsigned | no |  |  |
| half_days | int(10) unsigned | no |  |  |
| paid_days | decimal(6,2) | no |  |  |
| work_hours | decimal(8,2) | no |  |  |
| absent_days | int(11) | no |  |  |
| overtime_hours | decimal(5,2) | no |  |  |
| overtime_amount | decimal(10,2) | no |  |  |
| status | enum('pending','processed','paid') | no |  |  |
| processed_at | date | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## Recruitment (Candidates)

### `candidate_documents`

Model: `CandidateDocument` · 8 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| candidate_id | bigint(20) unsigned | no | FK | `candidates.id` |
| type | varchar(255) | no | index |  |
| file_path | varchar(255) | no |  |  |
| original_name | varchar(255) | yes |  |  |
| notes | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `candidate_educations`

Model: `CandidateEducation` · 11 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| candidate_id | bigint(20) unsigned | no | FK | `candidates.id` |
| institution | varchar(255) | no |  |  |
| degree | varchar(255) | yes |  |  |
| field_of_study | varchar(255) | yes |  |  |
| start_date | date | yes |  |  |
| end_date | date | yes |  |  |
| grade | varchar(255) | yes |  |  |
| description | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `candidate_experiences`

Model: `CandidateExperience` · 11 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| candidate_id | bigint(20) unsigned | no | FK | `candidates.id` |
| company | varchar(255) | no |  |  |
| role | varchar(255) | no |  |  |
| start_date | date | yes |  |  |
| end_date | date | yes |  |  |
| is_current | tinyint(1) | no |  |  |
| responsibilities | text | yes |  |  |
| achievements | text | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `candidate_interview_participants`

Model: none · 5 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| candidate_interview_id | bigint(20) unsigned | no | FK | `candidate_interviews.id` |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `candidate_interviewers`

Model: none · 5 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| candidate_id | bigint(20) unsigned | no | FK | `candidates.id` |
| employee_id | bigint(20) unsigned | no | FK | `employees.id` |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `candidate_interviews`

Model: `CandidateInterview` · 9 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| candidate_id | bigint(20) unsigned | no | FK | `candidates.id` |
| interview_date | date | no |  |  |
| interview_time | time | no |  |  |
| interview_notes | text | yes |  |  |
| score | decimal(5,2) | yes |  |  |
| result | enum('pending','pass','fail') | no |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `candidates`

Model: `Candidate` · soft delete (`deleted_at`) · 25 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tenant_id | bigint(20) unsigned | no | FK | `companies.id` |
| branch_id | bigint(20) unsigned | no | FK | `companies.id` |
| candidate_code | varchar(255) | no | UK |  |
| first_name | varchar(255) | no |  |  |
| last_name | varchar(255) | no |  |  |
| email | varchar(255) | no | UK |  |
| phone | varchar(255) | no |  |  |
| address | text | yes |  |  |
| date_of_birth | date | yes |  |  |
| position_applied | varchar(255) | no |  |  |
| cv_path | text | yes |  |  |
| photo_path | varchar(255) | yes |  |  |
| status | enum('applied','shortlisted','interviewed','selected','rejected','hired') | no |  |  |
| interview_date | date | yes |  |  |
| interview_time | time | yes |  |  |
| interview_notes | text | yes |  |  |
| appointment_letter_path | text | yes |  |  |
| joining_date | date | yes |  |  |
| expected_salary | decimal(10,2) | yes |  |  |
| offered_salary | decimal(10,2) | yes |  |  |
| notes | text | yes |  |  |
| deleted_at | timestamp | yes |  |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

## Laravel system tables

### `cache`

Model: none · 3 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| key | varchar(255) | no | PK |  |
| value | mediumtext | no |  |  |
| expiration | int(11) | no | index |  |

### `cache_locks`

Model: none · 3 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| key | varchar(255) | no | PK |  |
| owner | varchar(255) | no |  |  |
| expiration | int(11) | no |  |  |

### `failed_jobs`

Model: none · 7 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| uuid | varchar(255) | no | UK |  |
| connection | text | no |  |  |
| queue | text | no |  |  |
| payload | longtext | no |  |  |
| exception | longtext | no |  |  |
| failed_at | timestamp | no |  |  |

### `job_batches`

Model: none · 10 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | varchar(255) | no | PK |  |
| name | varchar(255) | no |  |  |
| total_jobs | int(11) | no |  |  |
| pending_jobs | int(11) | no |  |  |
| failed_jobs | int(11) | no |  |  |
| failed_job_ids | longtext | no |  |  |
| options | mediumtext | yes |  |  |
| cancelled_at | int(11) | yes |  |  |
| created_at | int(11) | no |  |  |
| finished_at | int(11) | yes |  |  |

### `jobs`

Model: none · 7 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| queue | varchar(255) | no | index |  |
| payload | longtext | no |  |  |
| attempts | tinyint(3) unsigned | no |  |  |
| reserved_at | int(10) unsigned | yes |  |  |
| available_at | int(10) unsigned | no |  |  |
| created_at | int(10) unsigned | no |  |  |

### `migrations`

Model: none · 3 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | int(10) unsigned | no | PK |  |
| migration | varchar(255) | no |  |  |
| batch | int(11) | no |  |  |

### `password_reset_tokens`

Model: none · 3 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| email | varchar(255) | no | PK |  |
| token | varchar(255) | no |  |  |
| created_at | timestamp | yes |  |  |

### `personal_access_tokens`

Model: none · 10 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| tokenable_type | varchar(255) | no | index |  |
| tokenable_id | bigint(20) unsigned | no |  | depends on `tokenable_type` |
| name | text | no |  |  |
| token | varchar(64) | no | UK |  |
| abilities | text | yes |  |  |
| last_used_at | timestamp | yes |  |  |
| expires_at | timestamp | yes | index |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |

### `sessions`

Model: none · 6 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | varchar(255) | no | PK |  |
| user_id | bigint(20) unsigned | yes | FK | `users.id` (not enforced) |
| ip_address | varchar(45) | yes |  |  |
| user_agent | text | yes |  |  |
| payload | longtext | no |  |  |
| last_activity | int(11) | no | index |  |

### `test`

Model: none · 3 columns

| Column | Type | Null | Key | Links to |
|---|---|---|---|---|
| id | bigint(20) unsigned | no | PK |  |
| created_at | timestamp | yes |  |  |
| updated_at | timestamp | yes |  |  |
