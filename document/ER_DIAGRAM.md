# MicroCredit System – Database ER Diagram

Made on 2026-12-29 from the Laravel **models** (`backend/app/Models`), the **migrations** (`backend/database/migrations`) and the local database `microfinanceprov4` that the migrations built.

| Item | Count |
|---|---|
| Tables | 83 (73 business, 10 Laravel system) |
| Models | 69 |
| Migration files | 220 |
| Relationships | 169 (128 enforced by a database foreign key) |

Full column lists for every table are in [ER_TABLES.md](ER_TABLES.md). To see the diagrams as pictures on this computer, open [ER_DIAGRAM.html](ER_DIAGRAM.html) in a browser. GitHub also shows them as pictures.

## How to read the diagrams

| Sign | Meaning |
|---|---|
| `\|\|--o{` | one to many (one parent row, zero or more child rows) |
| `\|\|--o\|` | one to one |
| `\|o--o{` | the link is optional (the child column can be empty) |
| solid line `--` | enforced by a database foreign key |
| dotted line `..` | **not** enforced in the database (only in the model, a migration, or the column name) |
| `PK` / `FK` / `UK` | primary key / foreign key / unique |

Notes:
- **Branches are rows in the `companies` table.** Every `branch_id` and `tenant_id` points to `companies.id`.
- Each module diagram shows the key columns. Tables from other modules are shown with only the key used.
- A label like `"created_by, approved_by"` means several columns link the same two tables.

## 1. Overview – how the modules connect

An arrow means "tables in this module point to tables in that module". The number is how many links.

```mermaid
flowchart LR
    core["Core, Users & Security<br/>11 tables"]
    customers["Customers & Document Templates<br/>4 tables"]
    microfinance["Microfinance Loans<br/>13 tables"]
    loans["General Loan Requests (older module)<br/>5 tables"]
    finance["Finance (Vehicle Leasing / Speed Draft)<br/>5 tables"]
    mortgage["Mortgages<br/>7 tables"]
    savings["Savings<br/>2 tables"]
    accounting["Accounting & Wallets<br/>7 tables"]
    hr["HR & Payroll<br/>12 tables"]
    recruitment["Recruitment (Candidates)<br/>7 tables"]
    accounting -->|17| core
    accounting -->|4| hr
    accounting -->|1| microfinance
    core -->|2| hr
    customers -->|7| core
    finance -->|9| core
    finance -->|1| customers
    finance -->|1| hr
    hr -->|18| core
    loans -->|11| core
    loans -->|1| customers
    loans -->|1| finance
    microfinance -->|7| core
    microfinance -->|1| hr
    mortgage -->|10| core
    mortgage -->|1| customers
    recruitment -->|2| core
    recruitment -->|2| hr
    savings -->|4| core
    savings -->|1| customers
```

## 2. Main business tables

The most important tables and how they link. Only key columns are shown.

```mermaid
erDiagram
    companies {
        bigint id PK
        bigint manager_user_id FK
        bigint business_owner_user_id FK
        bigint ceo_user_id FK
        bigint regional_manager_user_id FK
    }
    users {
        bigint id PK
        bigint employee_id FK
        bigint branch_id FK
    }
    employees {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint resigned_by FK
    }
    customers {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint created_by FK
        bigint user_id FK
    }
    mf_routes {
        bigint id PK
    }
    mf_centers {
        bigint id PK
        bigint mf_route_id FK
    }
    mf_groups {
        bigint id PK
        bigint mf_route_id FK
        bigint mf_center_id FK
    }
    mf_loan_products {
        bigint id PK
    }
    mf_loan_requests {
        bigint id PK
        bigint branch_id FK
        bigint mf_loan_product_id FK
        bigint mf_route_id FK
        bigint mf_center_id FK
        bigint mf_group_id FK
        bigint approval_employee_id FK
        bigint created_by FK
    }
    mf_loan_collections {
        bigint id PK
        bigint mf_loan_request_id FK
        bigint created_by FK
        bigint deleted_by FK
    }
    finances {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint customer_id FK
        bigint branch_manager_user_id FK
        bigint responsible_officer_employee_id FK
        bigint created_by FK
    }
    finance_collections {
        bigint id PK
        bigint finance_id FK
        bigint branch_id FK
        bigint collector_id FK
        bigint created_by FK
    }
    mortgages {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint customer_id FK
        bigint approved_by FK
        bigint responsible_manager_user_id FK
        bigint created_by FK
    }
    mortgage_payments {
        bigint id PK
        bigint mortgage_id FK
        bigint branch_id FK
        bigint user_id FK
        bigint collected_by FK
    }
    savings_accounts {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint customer_id FK
        bigint created_by FK
    }
    savings_account_transactions {
        bigint id PK
        bigint savings_account_id FK
        bigint created_by FK
    }
    users |o--o{ companies : "business_owner_user_id, ceo_user_id, manager_user_id, regional_manager_user_id"
    companies ||--o{ customers : "branch_id, tenant_id"
    users ||--o{ customers : "created_by"
    users |o--o{ customers : "user_id"
    companies ||--o{ employees : "branch_id, tenant_id"
    users |o--o{ employees : "resigned_by"
    companies |o..o{ finance_collections : "branch_id"
    users |o..o{ finance_collections : "collector_id, created_by"
    finances ||--o{ finance_collections : "finance_id"
    companies |o..o{ finances : "branch_id"
    users |o..o{ finances : "branch_manager_user_id, created_by"
    customers ||--o{ finances : "customer_id"
    employees |o..o{ finances : "responsible_officer_employee_id"
    companies ||..o{ finances : "tenant_id"
    mf_routes ||--o{ mf_centers : "mf_route_id"
    mf_centers |o--o{ mf_groups : "mf_center_id"
    mf_routes ||--o{ mf_groups : "mf_route_id"
    users |o--o{ mf_loan_collections : "created_by, deleted_by"
    mf_loan_requests ||--o{ mf_loan_collections : "mf_loan_request_id"
    employees |o--o{ mf_loan_requests : "approval_employee_id"
    companies |o--o{ mf_loan_requests : "branch_id"
    users |o--o{ mf_loan_requests : "created_by"
    mf_centers |o--o{ mf_loan_requests : "mf_center_id"
    mf_groups |o--o{ mf_loan_requests : "mf_group_id"
    mf_loan_products |o..o{ mf_loan_requests : "mf_loan_product_id"
    mf_routes |o--o{ mf_loan_requests : "mf_route_id"
    companies |o..o{ mortgage_payments : "branch_id"
    users ||--o{ mortgage_payments : "collected_by"
    mortgages ||--o{ mortgage_payments : "mortgage_id"
    users |o..o{ mortgage_payments : "user_id"
    users |o--o{ mortgages : "approved_by, responsible_manager_user_id"
    companies ||--o{ mortgages : "branch_id, tenant_id"
    users ||--o{ mortgages : "created_by"
    customers ||..o{ mortgages : "customer_id"
    users |o..o{ savings_account_transactions : "created_by"
    savings_accounts ||--o{ savings_account_transactions : "savings_account_id"
    companies |o..o{ savings_accounts : "branch_id"
    users |o..o{ savings_accounts : "created_by"
    customers ||--o{ savings_accounts : "customer_id"
    companies ||..o{ savings_accounts : "tenant_id"
    companies |o--o{ users : "branch_id"
    employees |o--o| users : "employee_id"
```

## 3. Core, Users & Security

Tables: `activity_logs`, `companies`, `permissions`, `role_permissions`, `roles`, `sms_message_logs`, `system_settings`, `user_dashboard_widgets`, `user_notifications`, `user_roles`, `users`

```mermaid
erDiagram
    activity_logs {
        bigint id PK
        char uuid UK
        date business_date
        bigint actor_user_id FK
        varchar actor_name
        bigint actor_branch_id FK
        varchar subject_type
        bigint branch_id FK
        bigint restores_log_id FK
        smallint status_code
        etc more_columns "24 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        varchar name
        varchar email UK
        varchar whatsapp_no
        bigint manager_user_id FK
        bigint business_owner_user_id FK
        bigint ceo_user_id FK
        bigint regional_manager_user_id FK
        etc more_columns "11 more in ER_TABLES.md"
    }
    permissions {
        bigint id PK
        varchar name UK
        bool is_active
        etc more_columns "4 more in ER_TABLES.md"
    }
    role_permissions {
        bigint id PK
        bigint role_id FK
        bigint permission_id FK
        etc more_columns "2 more in ER_TABLES.md"
    }
    roles {
        bigint id PK
        varchar name UK
        bool is_active
        etc more_columns "3 more in ER_TABLES.md"
    }
    sms_message_logs {
        bigint id PK
        bigint branch_id FK
        bigint user_id FK
        varchar customer_name
        varchar status
        int provider_status_code
        etc more_columns "9 more in ER_TABLES.md"
    }
    system_settings {
        bigint id PK
        varchar key UK
        etc more_columns "3 more in ER_TABLES.md"
    }
    user_dashboard_widgets {
        bigint id PK
        bigint user_id FK
        etc more_columns "6 more in ER_TABLES.md"
    }
    user_notifications {
        bigint id PK
        bigint user_id FK
        varchar title
        varchar type
        etc more_columns "8 more in ER_TABLES.md"
    }
    user_roles {
        bigint id PK
        bigint user_id FK
        bigint role_id FK
        bigint assigned_by FK
        etc more_columns "3 more in ER_TABLES.md"
    }
    users {
        bigint id PK
        varchar name
        varchar email UK
        bigint employee_id FK
        bigint branch_id FK
        bigint designation_id FK
        etc more_columns "5 more in ER_TABLES.md"
    }
    designations {
        bigint id PK
        etc other_module "HR & Payroll"
    }
    employees {
        bigint id PK
        etc other_module "HR & Payroll"
    }
    companies |o..o{ activity_logs : "actor_branch_id, branch_id"
    users |o..o{ activity_logs : "actor_user_id"
    activity_logs |o..o{ activity_logs : "restores_log_id"
    users |o--o{ companies : "business_owner_user_id, ceo_user_id, manager_user_id, regional_manager_user_id"
    permissions ||--o{ role_permissions : "permission_id"
    roles ||--o{ role_permissions : "role_id"
    companies |o..o{ sms_message_logs : "branch_id"
    users |o..o{ sms_message_logs : "user_id"
    users ||--o{ user_dashboard_widgets : "user_id"
    users ||--o{ user_notifications : "user_id"
    users ||--o{ user_roles : "assigned_by, user_id"
    roles ||--o{ user_roles : "role_id"
    companies |o--o{ users : "branch_id"
    designations |o--o{ users : "designation_id"
    employees |o--o| users : "employee_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `activity_logs.actor_branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `activity_logs.actor_user_id` | `users.id` | one to many (optional) | No – by column name only | – |
| `activity_logs.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `activity_logs.restores_log_id` | `activity_logs.id` | one to many (optional) | No – by column name only | – |
| `companies.business_owner_user_id` | `users.id` | one to many (optional) | Yes (foreign key) | `Company::businessOwner()` |
| `companies.ceo_user_id` | `users.id` | one to many (optional) | Yes (foreign key) | `Company::ceo()` |
| `companies.manager_user_id` | `users.id` | one to many (optional) | Yes (foreign key) | `Company::manager()` |
| `companies.regional_manager_user_id` | `users.id` | one to many (optional) | Yes (foreign key) | `Company::regionalManager()` |
| `role_permissions.permission_id` | `permissions.id` | one to many | Yes (foreign key) | `RolePermission::permission()`<br>`Permission::roles() (many-to-many)`<br>`Role::permissions() (many-to-many)` |
| `role_permissions.role_id` | `roles.id` | one to many | Yes (foreign key) | `RolePermission::role()`<br>`Permission::roles() (many-to-many)`<br>`Role::permissions() (many-to-many)`<br>`Role::rolePermissions()` |
| `sms_message_logs.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `sms_message_logs.user_id` | `users.id` | one to many (optional) | No – by column name only | – |
| `user_dashboard_widgets.user_id` | `users.id` | one to many | Yes (foreign key) | `UserDashboardWidget::user()`<br>`User::dashboardWidgets()` |
| `user_notifications.user_id` | `users.id` | one to many | Yes (foreign key) | `UserNotification::user()`<br>`User::notifications()` |
| `user_roles.assigned_by` | `users.id` | one to many | Yes (foreign key) | `UserRole::assignedBy()` |
| `user_roles.role_id` | `roles.id` | one to many | Yes (foreign key) | `UserRole::role()`<br>`Role::users() (many-to-many)`<br>`Role::userRoles()`<br>`User::roles() (many-to-many)` |
| `user_roles.user_id` | `users.id` | one to many | Yes (foreign key) | `UserRole::user()`<br>`Role::users() (many-to-many)`<br>`User::roles() (many-to-many)` |
| `users.branch_id` | `companies.id` | one to many (optional) | Yes (foreign key) | `User::branch()` |
| `users.designation_id` | `designations.id` | one to many (optional) | Yes (foreign key) | `User::designation()` |
| `users.employee_id` | `employees.id` | one to one (optional) | Yes (foreign key) | `User::employee()`<br>`Employee::user()` |

## 4. Customers & Document Templates

Tables: `company_document_templates`, `customer_documents`, `customers`, `document_template_fields`

```mermaid
erDiagram
    company_document_templates {
        bigint id PK
        bigint company_id FK
        varchar template_type
        varchar original_name
        bigint uploaded_by FK
        bool is_active
        varchar analysis_status
        etc more_columns "7 more in ER_TABLES.md"
    }
    customer_documents {
        bigint id PK
        bigint customer_id FK
        varchar document_type
        varchar original_name
        bigint uploaded_by FK
        etc more_columns "3 more in ER_TABLES.md"
    }
    customers {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        varchar customer_code UK
        varchar email UK
        varchar nic_passport UK
        varchar old_nic UK
        varchar passport_no UK
        varchar driving_license_no UK
        varchar tax_identification_no UK
        varchar employment_type
        enum marital_status
        enum customer_type
        enum status
        bigint created_by FK
        bigint user_id FK
        etc more_columns "24 more in ER_TABLES.md"
    }
    document_template_fields {
        bigint id PK
        bigint company_document_template_id FK
        int slot_no
        int table_no
        int row_no
        int column_no
        int paragraph_no
        etc more_columns "6 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    users {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    companies ||--o{ company_document_templates : "company_id"
    users |o--o{ company_document_templates : "uploaded_by"
    customers ||--o{ customer_documents : "customer_id"
    users ||--o{ customer_documents : "uploaded_by"
    companies ||--o{ customers : "branch_id, tenant_id"
    users ||--o{ customers : "created_by"
    users |o--o{ customers : "user_id"
    company_document_templates ||--o{ document_template_fields : "company_document_template_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `company_document_templates.company_id` | `companies.id` | one to many | Yes (foreign key) | `CompanyDocumentTemplate::company()`<br>`Company::documentTemplates()` |
| `company_document_templates.uploaded_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `customer_documents.customer_id` | `customers.id` | one to many | Yes (foreign key) | `CustomerDocument::customer()`<br>`Customer::documents()` |
| `customer_documents.uploaded_by` | `users.id` | one to many | Yes (foreign key) | – |
| `customers.branch_id` | `companies.id` | one to many | Yes (foreign key) | – |
| `customers.created_by` | `users.id` | one to many | Yes (foreign key) | – |
| `customers.tenant_id` | `companies.id` | one to many | Yes (foreign key) | – |
| `customers.user_id` | `users.id` | one to many (optional) | Yes (foreign key) | `Customer::user()` |
| `document_template_fields.company_document_template_id` | `company_document_templates.id` | one to many | Yes (foreign key) | `DocumentTemplateField::template()`<br>`CompanyDocumentTemplate::fields()` |

## 5. Microfinance Loans

Tables: `loan_penalty_rules`, `mf_action_center_step_roles`, `mf_centers`, `mf_groups`, `mf_holiday_loan_date_shifts`, `mf_holidays`, `mf_loan_collections`, `mf_loan_guarantors`, `mf_loan_products`, `mf_loan_request_documents`, `mf_loan_requests`, `mf_penalty_settings`, `mf_routes`

```mermaid
erDiagram
    loan_penalty_rules {
        bigint id PK
        varchar penalty_type
        decimal amount_or_rate
        bool is_active
        etc more_columns "7 more in ER_TABLES.md"
    }
    mf_action_center_step_roles {
        bigint id PK
        tinyint workflow_step UK
        bigint updated_by_user_id FK
        etc more_columns "4 more in ER_TABLES.md"
    }
    mf_centers {
        bigint id PK
        bigint mf_route_id FK
        varchar name
        varchar code UK
        bool is_active
        etc more_columns "3 more in ER_TABLES.md"
    }
    mf_groups {
        bigint id PK
        bigint mf_route_id FK
        bigint mf_center_id FK
        varchar name
        varchar code UK
        bool is_active
        etc more_columns "2 more in ER_TABLES.md"
    }
    mf_holiday_loan_date_shifts {
        bigint id PK
        bigint mf_holiday_id FK
        varchar loan_type
        varchar field_name
        date original_date
        date shifted_date
        etc more_columns "3 more in ER_TABLES.md"
    }
    mf_holidays {
        bigint id PK
        date holiday_date UK
        varchar name
        bool is_active
        bigint created_by FK
        etc more_columns "3 more in ER_TABLES.md"
    }
    mf_loan_collections {
        bigint id PK
        bigint mf_loan_request_id FK
        date collection_date
        decimal collected_amount
        decimal correction_amount
        decimal capital_amount
        decimal interest_amount
        decimal penalty_amount
        decimal settlement_discount_amount
        varchar payment_type
        varchar client_reference UK
        bigint created_by FK
        bigint deleted_by FK
        etc more_columns "6 more in ER_TABLES.md"
    }
    mf_loan_guarantors {
        bigint id PK
        bigint mf_loan_request_id FK
        varchar name
        varchar contact_no
        varchar image_original_name
        varchar signature_original_name
        etc more_columns "7 more in ER_TABLES.md"
    }
    mf_loan_products {
        bigint id PK
        varchar name UK
        decimal min_loan_amount
        decimal max_loan_amount
        decimal interest_rate
        enum interest_type
        int terms_count
        enum refund_option
        bool is_active
        etc more_columns "10 more in ER_TABLES.md"
    }
    mf_loan_request_documents {
        bigint id PK
        bigint mf_loan_request_id FK
        varchar document_type
        varchar original_name
        bigint uploaded_by FK
        etc more_columns "3 more in ER_TABLES.md"
    }
    mf_loan_requests {
        bigint id PK
        bigint branch_id FK
        bigint mf_loan_product_id FK
        bigint mf_route_id FK
        bigint mf_center_id FK
        bigint mf_group_id FK
        bigint approval_employee_id FK
        varchar loan_code
        decimal loan_amount
        decimal refundable_amount
        decimal original_refundable_amount
        decimal settlement_discount_amount
        decimal installment_amount
        varchar charges_collection_status
        enum status
        bigint created_by FK
        etc more_columns "63 more in ER_TABLES.md"
    }
    mf_penalty_settings {
        bigint id PK
        decimal penalty_rate
        bool is_active
        etc more_columns "2 more in ER_TABLES.md"
    }
    mf_routes {
        bigint id PK
        varchar name
        varchar code UK
        bool is_active
        etc more_columns "2 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    employees {
        bigint id PK
        etc other_module "HR & Payroll"
    }
    users {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    users |o..o{ mf_action_center_step_roles : "updated_by_user_id"
    mf_routes ||--o{ mf_centers : "mf_route_id"
    mf_centers |o--o{ mf_groups : "mf_center_id"
    mf_routes ||--o{ mf_groups : "mf_route_id"
    mf_holidays ||--o{ mf_holiday_loan_date_shifts : "mf_holiday_id"
    users |o..o{ mf_holidays : "created_by"
    users |o--o{ mf_loan_collections : "created_by, deleted_by"
    mf_loan_requests ||--o{ mf_loan_collections : "mf_loan_request_id"
    mf_loan_requests ||--o{ mf_loan_guarantors : "mf_loan_request_id"
    mf_loan_requests ||--o{ mf_loan_request_documents : "mf_loan_request_id"
    users |o--o{ mf_loan_request_documents : "uploaded_by"
    employees |o--o{ mf_loan_requests : "approval_employee_id"
    companies |o--o{ mf_loan_requests : "branch_id"
    users |o--o{ mf_loan_requests : "created_by"
    mf_centers |o--o{ mf_loan_requests : "mf_center_id"
    mf_groups |o--o{ mf_loan_requests : "mf_group_id"
    mf_loan_products |o..o{ mf_loan_requests : "mf_loan_product_id"
    mf_routes |o--o{ mf_loan_requests : "mf_route_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `mf_action_center_step_roles.updated_by_user_id` | `users.id` | one to many (optional) | No – by column name only | – |
| `mf_centers.mf_route_id` | `mf_routes.id` | one to many | Yes (foreign key) | `MicrofinanceCenter::route()` |
| `mf_groups.mf_center_id` | `mf_centers.id` | one to many (optional) | Yes (foreign key) | `MicrofinanceGroup::center()` |
| `mf_groups.mf_route_id` | `mf_routes.id` | one to many | Yes (foreign key) | `MicrofinanceGroup::route()`<br>`MicrofinanceRoute::groups()` |
| `mf_holiday_loan_date_shifts.mf_holiday_id` | `mf_holidays.id` | one to many | Yes (foreign key) | `MicrofinanceHolidayLoanDateShift::holiday()` |
| `mf_holidays.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `mf_loan_collections.created_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `mf_loan_collections.deleted_by` | `users.id` | one to many (optional) | Yes (foreign key) | `MicrofinanceLoanCollection::deletedByUser()` |
| `mf_loan_collections.mf_loan_request_id` | `mf_loan_requests.id` | one to many | Yes (foreign key) | `MicrofinanceLoanCollection::loanRequest()`<br>`MicrofinanceLoanRequest::collections()` |
| `mf_loan_guarantors.mf_loan_request_id` | `mf_loan_requests.id` | one to many | Yes (foreign key) | `MicrofinanceLoanGuarantor::loanRequest()`<br>`MicrofinanceLoanRequest::guarantors()` |
| `mf_loan_request_documents.mf_loan_request_id` | `mf_loan_requests.id` | one to many | Yes (foreign key) | `MicrofinanceLoanRequestDocument::loanRequest()`<br>`MicrofinanceLoanRequest::documents()` |
| `mf_loan_request_documents.uploaded_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `mf_loan_requests.approval_employee_id` | `employees.id` | one to many (optional) | Yes (foreign key) | `MicrofinanceLoanRequest::approvalEmployee()` |
| `mf_loan_requests.branch_id` | `companies.id` | one to many (optional) | Yes (foreign key) | `MicrofinanceLoanRequest::branch()` |
| `mf_loan_requests.created_by` | `users.id` | one to many (optional) | Yes (foreign key) | `MicrofinanceLoanRequest::createdBy()` |
| `mf_loan_requests.mf_center_id` | `mf_centers.id` | one to many (optional) | Yes (foreign key) | `MicrofinanceLoanRequest::center()` |
| `mf_loan_requests.mf_group_id` | `mf_groups.id` | one to many (optional) | Yes (foreign key) | `MicrofinanceLoanRequest::group()`<br>`MicrofinanceGroup::loans()` |
| `mf_loan_requests.mf_loan_product_id` | `mf_loan_products.id` | one to many (optional) | No – model relation only | `MicrofinanceLoanRequest::loanProduct()` |
| `mf_loan_requests.mf_route_id` | `mf_routes.id` | one to many (optional) | Yes (foreign key) | `MicrofinanceLoanRequest::route()` |

## 6. General Loan Requests (older module)

Tables: `draft_loans`, `loan_products`, `loan_request_collections`, `loan_request_documents`, `loan_requests`

```mermaid
erDiagram
    draft_loans {
        bigint id PK
        bigint finance_id FK
        bigint tenant_id FK
        bigint branch_id FK
        bigint customer_id FK
        decimal amount
        decimal interest_rate
        decimal interest_amount
        date start_date
        decimal due_amount
        decimal total_paid_amount
        decimal balance_amount
        varchar status
        bigint created_by FK
        etc more_columns "13 more in ER_TABLES.md"
    }
    loan_products {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        varchar name
        decimal interest_rate
        bool is_active
        bigint created_by FK
        etc more_columns "5 more in ER_TABLES.md"
    }
    loan_request_collections {
        bigint id PK
        bigint loan_request_id FK
        date collection_date
        decimal collected_amount
        varchar payment_type
        bigint created_by FK
        etc more_columns "4 more in ER_TABLES.md"
    }
    loan_request_documents {
        bigint id PK
        bigint loan_request_id FK
        varchar document_type
        varchar original_name
        bigint uploaded_by FK
        etc more_columns "3 more in ER_TABLES.md"
    }
    loan_requests {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        varchar request_no UK
        varchar customer_no
        varchar customer_full_name
        enum interest_rate_type
        decimal installment_amount
        date due_date
        date next_due_date
        varchar status
        bigint created_by FK
        etc more_columns "21 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    customers {
        bigint id PK
        etc other_module "Customers & Document Templates"
    }
    finances {
        bigint id PK
        etc other_module "Finance (Vehicle Leasing / Speed Draft)"
    }
    users {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    companies |o..o{ draft_loans : "branch_id"
    users |o..o{ draft_loans : "created_by"
    customers ||--o{ draft_loans : "customer_id"
    finances |o--o| draft_loans : "finance_id"
    companies ||..o{ draft_loans : "tenant_id"
    companies |o..o{ loan_products : "branch_id"
    users |o..o{ loan_products : "created_by"
    companies ||..o{ loan_products : "tenant_id"
    users |o..o{ loan_request_collections : "created_by"
    loan_requests ||--o{ loan_request_collections : "loan_request_id"
    loan_requests ||--o{ loan_request_documents : "loan_request_id"
    users |o--o{ loan_request_documents : "uploaded_by"
    companies |o..o{ loan_requests : "branch_id"
    users |o..o{ loan_requests : "created_by"
    companies ||..o{ loan_requests : "tenant_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `draft_loans.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `draft_loans.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `draft_loans.customer_id` | `customers.id` | one to many | Yes (foreign key) | `DraftLoan::customer()` |
| `draft_loans.finance_id` | `finances.id` | one to one (optional) | Yes (foreign key) | `DraftLoan::finance()`<br>`Finance::draftLoan()` |
| `draft_loans.tenant_id` | `companies.id` | one to many | No – by column name only | – |
| `loan_products.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `loan_products.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `loan_products.tenant_id` | `companies.id` | one to many | No – by column name only | – |
| `loan_request_collections.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `loan_request_collections.loan_request_id` | `loan_requests.id` | one to many | Yes (foreign key) | `LoanRequestCollection::loanRequest()`<br>`LoanRequest::collections()` |
| `loan_request_documents.loan_request_id` | `loan_requests.id` | one to many | Yes (foreign key) | `LoanRequestDocument::loanRequest()`<br>`LoanRequest::documents()` |
| `loan_request_documents.uploaded_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `loan_requests.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `loan_requests.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `loan_requests.tenant_id` | `companies.id` | one to many | No – by column name only | – |

## 7. Finance (Vehicle Leasing / Speed Draft)

Tables: `finance_collections`, `finance_documents`, `finance_product_types`, `finance_workflow_events`, `finances`

```mermaid
erDiagram
    finance_collections {
        bigint id PK
        bigint finance_id FK
        bigint branch_id FK
        bigint collector_id FK
        date payment_date
        decimal payment_amount
        decimal refund_amount
        varchar pay_type
        varchar reference_no
        varchar cheque_no
        date cheque_date
        bigint created_by FK
        timestamp deleted_at
        etc more_columns "10 more in ER_TABLES.md"
    }
    finance_documents {
        bigint id PK
        bigint finance_id FK
        varchar document_type
        varchar original_name
        etc more_columns "4 more in ER_TABLES.md"
    }
    finance_product_types {
        bigint id PK
        varchar name UK
        varchar code UK
        decimal interest_rate
        varchar interest_type
        bool is_active
        bigint created_by FK
        etc more_columns "5 more in ER_TABLES.md"
    }
    finance_workflow_events {
        bigint id PK
        bigint finance_id FK
        varchar event_type
        varchar step_title
        bigint actor_user_id FK
        varchar status
        etc more_columns "7 more in ER_TABLES.md"
    }
    finances {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint customer_id FK
        decimal amount
        decimal financed_amount
        decimal installment_amount
        decimal refund_amount
        decimal total_paid_amount
        decimal balance_amount
        decimal due_amount
        varchar status
        bigint branch_manager_user_id FK
        bigint responsible_officer_employee_id FK
        bigint created_by FK
        etc more_columns "32 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    customers {
        bigint id PK
        etc other_module "Customers & Document Templates"
    }
    employees {
        bigint id PK
        etc other_module "HR & Payroll"
    }
    users {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    companies |o..o{ finance_collections : "branch_id"
    users |o..o{ finance_collections : "collector_id, created_by"
    finances ||--o{ finance_collections : "finance_id"
    finances ||--o{ finance_documents : "finance_id"
    users |o..o{ finance_product_types : "created_by"
    users |o--o{ finance_workflow_events : "actor_user_id"
    finances ||--o{ finance_workflow_events : "finance_id"
    companies |o..o{ finances : "branch_id"
    users |o..o{ finances : "branch_manager_user_id, created_by"
    customers ||--o{ finances : "customer_id"
    employees |o..o{ finances : "responsible_officer_employee_id"
    companies ||..o{ finances : "tenant_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `finance_collections.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `finance_collections.collector_id` | `users.id` | one to many (optional) | No – by column name only | – |
| `finance_collections.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `finance_collections.finance_id` | `finances.id` | one to many | Yes (foreign key) | `FinanceCollection::finance()`<br>`Finance::collections()` |
| `finance_documents.finance_id` | `finances.id` | one to many | Yes (foreign key) | `FinanceDocument::finance()`<br>`Finance::documents()` |
| `finance_product_types.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `finance_workflow_events.actor_user_id` | `users.id` | one to many (optional) | Yes (foreign key) | `FinanceWorkflowEvent::actor()` |
| `finance_workflow_events.finance_id` | `finances.id` | one to many | Yes (foreign key) | `FinanceWorkflowEvent::finance()`<br>`Finance::workflowEvents()` |
| `finances.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `finances.branch_manager_user_id` | `users.id` | one to many (optional) | No – by column name only | – |
| `finances.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `finances.customer_id` | `customers.id` | one to many | Yes (foreign key) | `Finance::customer()` |
| `finances.responsible_officer_employee_id` | `employees.id` | one to many (optional) | No – by column name only | – |
| `finances.tenant_id` | `companies.id` | one to many | No – by column name only | – |

## 8. Mortgages

Tables: `mortgage_assets`, `mortgage_documents`, `mortgage_guarantors`, `mortgage_payments`, `mortgage_schedules`, `mortgage_valuations`, `mortgages`

```mermaid
erDiagram
    mortgage_assets {
        bigint id PK
        bigint mortgage_id FK
        enum asset_type
        enum ownership_type
        varchar deed_number
        date deed_date
        varchar survey_plan_number
        varchar vehicle_reg_no
        varchar engine_no
        varchar chassis_no
        bigint created_by FK
        etc more_columns "7 more in ER_TABLES.md"
    }
    mortgage_documents {
        bigint id PK
        bigint mortgage_id FK
        enum document_type
        varchar original_name
        bigint uploaded_by FK
        etc more_columns "3 more in ER_TABLES.md"
    }
    mortgage_guarantors {
        bigint id PK
        bigint mortgage_id FK
        varchar name
        varchar contact_number
        etc more_columns "6 more in ER_TABLES.md"
    }
    mortgage_payments {
        bigint id PK
        bigint mortgage_id FK
        bigint branch_id FK
        bigint user_id FK
        bigint schedule_id FK
        date paid_date
        decimal amount
        decimal interest_amount
        decimal principal_amount
        decimal profit_amount
        bigint collected_by FK
        etc more_columns "5 more in ER_TABLES.md"
    }
    mortgage_schedules {
        bigint id PK
        bigint mortgage_id FK
        int installment_no
        date due_date
        decimal total_amount
        decimal paid_amount
        enum status
        etc more_columns "4 more in ER_TABLES.md"
    }
    mortgage_valuations {
        bigint id PK
        bigint mortgage_id FK
        date valuation_date
        varchar valuer_name
        etc more_columns "5 more in ER_TABLES.md"
    }
    mortgages {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint customer_id FK
        decimal requested_amount
        decimal approved_amount
        decimal installment_amount
        enum status
        bigint approved_by FK
        bigint responsible_manager_user_id FK
        varchar mortgage_qr_code UK
        decimal arrears_amount
        decimal due_amount
        decimal due_interest_amount
        bigint created_by FK
        etc more_columns "23 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    customers {
        bigint id PK
        etc other_module "Customers & Document Templates"
    }
    users {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    users ||--o{ mortgage_assets : "created_by"
    mortgages ||--o| mortgage_assets : "mortgage_id"
    mortgages ||--o{ mortgage_documents : "mortgage_id"
    users ||--o{ mortgage_documents : "uploaded_by"
    mortgages ||--o{ mortgage_guarantors : "mortgage_id"
    companies |o..o{ mortgage_payments : "branch_id"
    users ||--o{ mortgage_payments : "collected_by"
    mortgages ||--o{ mortgage_payments : "mortgage_id"
    mortgage_schedules |o--o{ mortgage_payments : "schedule_id"
    users |o..o{ mortgage_payments : "user_id"
    mortgages ||--o{ mortgage_schedules : "mortgage_id"
    mortgages ||--o| mortgage_valuations : "mortgage_id"
    users |o--o{ mortgages : "approved_by, responsible_manager_user_id"
    companies ||--o{ mortgages : "branch_id, tenant_id"
    users ||--o{ mortgages : "created_by"
    customers ||..o{ mortgages : "customer_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `mortgage_assets.created_by` | `users.id` | one to many | Yes (foreign key) | – |
| `mortgage_assets.mortgage_id` | `mortgages.id` | one to one | Yes (foreign key) | `MortgageAsset::mortgage()`<br>`Mortgage::asset()` |
| `mortgage_documents.mortgage_id` | `mortgages.id` | one to many | Yes (foreign key) | `MortgageDocument::mortgage()`<br>`Mortgage::documents()` |
| `mortgage_documents.uploaded_by` | `users.id` | one to many | Yes (foreign key) | `MortgageDocument::uploader()` |
| `mortgage_guarantors.mortgage_id` | `mortgages.id` | one to many | Yes (foreign key) | `MortgageGuarantor::mortgage()`<br>`Mortgage::guarantors()` |
| `mortgage_payments.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `mortgage_payments.collected_by` | `users.id` | one to many | Yes (foreign key) | – |
| `mortgage_payments.mortgage_id` | `mortgages.id` | one to many | Yes (foreign key) | `MortgagePayment::mortgage()`<br>`Mortgage::payments()` |
| `mortgage_payments.schedule_id` | `mortgage_schedules.id` | one to many (optional) | Yes (foreign key) | `MortgagePayment::schedule()` |
| `mortgage_payments.user_id` | `users.id` | one to many (optional) | No – by column name only | – |
| `mortgage_schedules.mortgage_id` | `mortgages.id` | one to many | Yes (foreign key) | `MortgageSchedule::mortgage()` |
| `mortgage_valuations.mortgage_id` | `mortgages.id` | one to one | Yes (foreign key) | `MortgageValuation::mortgage()`<br>`Mortgage::valuation()` |
| `mortgages.approved_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `mortgages.branch_id` | `companies.id` | one to many | Yes (foreign key) | – |
| `mortgages.created_by` | `users.id` | one to many | Yes (foreign key) | – |
| `mortgages.customer_id` | `customers.id` | one to many | No – declared in a migration but not in the database | `Mortgage::customer()` |
| `mortgages.responsible_manager_user_id` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `mortgages.tenant_id` | `companies.id` | one to many | Yes (foreign key) | – |

## 9. Savings

Tables: `savings_account_transactions`, `savings_accounts`

```mermaid
erDiagram
    savings_account_transactions {
        bigint id PK
        bigint savings_account_id FK
        enum transaction_type
        decimal amount
        date transaction_date
        varchar reference_no
        bigint created_by FK
        etc more_columns "5 more in ER_TABLES.md"
    }
    savings_accounts {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint customer_id FK
        varchar account_number UK
        enum account_type
        decimal balance
        decimal interest_rate
        varchar interest_type
        enum status
        bigint created_by FK
        etc more_columns "4 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    customers {
        bigint id PK
        etc other_module "Customers & Document Templates"
    }
    users {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    users |o..o{ savings_account_transactions : "created_by"
    savings_accounts ||--o{ savings_account_transactions : "savings_account_id"
    companies |o..o{ savings_accounts : "branch_id"
    users |o..o{ savings_accounts : "created_by"
    customers ||--o{ savings_accounts : "customer_id"
    companies ||..o{ savings_accounts : "tenant_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `savings_account_transactions.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `savings_account_transactions.savings_account_id` | `savings_accounts.id` | one to many | Yes (foreign key) | `SavingsAccountTransaction::savingsAccount()`<br>`SavingsAccount::transactions()` |
| `savings_accounts.branch_id` | `companies.id` | one to many (optional) | No – by column name only | – |
| `savings_accounts.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `savings_accounts.customer_id` | `customers.id` | one to many | Yes (foreign key) | `SavingsAccount::customer()`<br>`Customer::savingsAccounts()` |
| `savings_accounts.tenant_id` | `companies.id` | one to many | No – by column name only | – |

## 10. Accounting & Wallets

Tables: `accounting_expenses`, `accounting_loan_extra_charges`, `accounting_refunds`, `company_accounts`, `employee_wallet_bank_deposits`, `employee_wallet_cash_handovers`, `employee_wallets`

```mermaid
erDiagram
    accounting_expenses {
        bigint id PK
        bigint company_id FK
        date expense_date
        varchar title
        decimal amount
        varchar reference_no
        bigint created_by FK
        etc more_columns "5 more in ER_TABLES.md"
    }
    accounting_loan_extra_charges {
        bigint id PK
        bigint company_id FK
        bigint mf_loan_request_id FK
        varchar product_type
        date charge_date
        varchar charge_type
        varchar title
        decimal amount
        bool apply_to_loan_balance
        varchar reference_no
        bigint created_by FK
        etc more_columns "5 more in ER_TABLES.md"
    }
    accounting_refunds {
        bigint id PK
        bigint company_id FK
        date refund_date
        varchar title
        decimal amount
        varchar reference_no
        bigint created_by FK
        etc more_columns "4 more in ER_TABLES.md"
    }
    company_accounts {
        bigint id PK
        bigint company_id FK
        enum account_type
        varchar account_name
        varchar account_code
        varchar bank_name
        varchar account_number
        decimal opening_balance
        decimal current_balance
        bool is_active
        bigint created_by FK
        etc more_columns "4 more in ER_TABLES.md"
    }
    employee_wallet_bank_deposits {
        bigint id PK
        bigint employee_wallet_id FK
        bigint employee_id FK
        bigint branch_id FK
        bigint bank_account_id FK
        decimal amount
        date deposit_date
        varchar status
        bigint approved_by FK
        bigint created_by FK
        etc more_columns "5 more in ER_TABLES.md"
    }
    employee_wallet_cash_handovers {
        bigint id PK
        bigint employee_wallet_id FK
        bigint employee_id FK
        bigint branch_id FK
        bigint cash_account_id FK
        bigint manager_employee_id FK
        decimal amount
        date handover_date
        varchar status
        bigint approved_by FK
        bigint branch_cash_transferred_by FK
        bigint created_by FK
        etc more_columns "7 more in ER_TABLES.md"
    }
    employee_wallets {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint employee_id FK, UK
        varchar wallet_no UK
        decimal opening_balance
        decimal current_balance
        enum status
        etc more_columns "2 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    employees {
        bigint id PK
        etc other_module "HR & Payroll"
    }
    mf_loan_requests {
        bigint id PK
        etc other_module "Microfinance Loans"
    }
    users {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    companies ||--o{ accounting_expenses : "company_id"
    users |o..o{ accounting_expenses : "created_by"
    companies ||--o{ accounting_loan_extra_charges : "company_id"
    users |o..o{ accounting_loan_extra_charges : "created_by"
    mf_loan_requests |o--o{ accounting_loan_extra_charges : "mf_loan_request_id"
    companies ||--o{ accounting_refunds : "company_id"
    users |o..o{ accounting_refunds : "created_by"
    companies ||--o{ company_accounts : "company_id"
    users |o..o{ company_accounts : "created_by"
    users |o--o{ employee_wallet_bank_deposits : "approved_by, created_by"
    company_accounts ||--o{ employee_wallet_bank_deposits : "bank_account_id"
    companies ||--o{ employee_wallet_bank_deposits : "branch_id"
    employees ||--o{ employee_wallet_bank_deposits : "employee_id"
    employee_wallets ||--o{ employee_wallet_bank_deposits : "employee_wallet_id"
    users |o--o{ employee_wallet_cash_handovers : "approved_by, branch_cash_transferred_by, created_by"
    companies ||--o{ employee_wallet_cash_handovers : "branch_id"
    company_accounts |o--o{ employee_wallet_cash_handovers : "cash_account_id"
    employees ||--o{ employee_wallet_cash_handovers : "employee_id"
    employee_wallets ||--o{ employee_wallet_cash_handovers : "employee_wallet_id"
    employees |o--o{ employee_wallet_cash_handovers : "manager_employee_id"
    companies ||--o{ employee_wallets : "branch_id, tenant_id"
    employees ||--o| employee_wallets : "employee_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `accounting_expenses.company_id` | `companies.id` | one to many | Yes (foreign key) | `AccountingExpense::company()`<br>`Company::accountingExpenses()` |
| `accounting_expenses.created_by` | `users.id` | one to many (optional) | No – model relation only | `AccountingExpense::creator()` |
| `accounting_loan_extra_charges.company_id` | `companies.id` | one to many | Yes (foreign key) | `AccountingLoanExtraCharge::company()` |
| `accounting_loan_extra_charges.created_by` | `users.id` | one to many (optional) | No – model relation only | `AccountingLoanExtraCharge::creator()` |
| `accounting_loan_extra_charges.mf_loan_request_id` | `mf_loan_requests.id` | one to many (optional) | Yes (foreign key) | `AccountingLoanExtraCharge::loan()` |
| `accounting_refunds.company_id` | `companies.id` | one to many | Yes (foreign key) | `AccountingRefund::company()` |
| `accounting_refunds.created_by` | `users.id` | one to many (optional) | No – model relation only | `AccountingRefund::creator()` |
| `company_accounts.company_id` | `companies.id` | one to many | Yes (foreign key) | `CompanyAccount::company()`<br>`Company::accounts()` |
| `company_accounts.created_by` | `users.id` | one to many (optional) | No – by column name only | – |
| `employee_wallet_bank_deposits.approved_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `employee_wallet_bank_deposits.bank_account_id` | `company_accounts.id` | one to many | Yes (foreign key) | `EmployeeWalletBankDeposit::bankAccount()` |
| `employee_wallet_bank_deposits.branch_id` | `companies.id` | one to many | Yes (foreign key) | – |
| `employee_wallet_bank_deposits.created_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `employee_wallet_bank_deposits.employee_id` | `employees.id` | one to many | Yes (foreign key) | `EmployeeWalletBankDeposit::employee()` |
| `employee_wallet_bank_deposits.employee_wallet_id` | `employee_wallets.id` | one to many | Yes (foreign key) | `EmployeeWalletBankDeposit::wallet()`<br>`EmployeeWallet::bankDeposits()` |
| `employee_wallet_cash_handovers.approved_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `employee_wallet_cash_handovers.branch_cash_transferred_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `employee_wallet_cash_handovers.branch_id` | `companies.id` | one to many | Yes (foreign key) | – |
| `employee_wallet_cash_handovers.cash_account_id` | `company_accounts.id` | one to many (optional) | Yes (foreign key) | `EmployeeWalletCashHandover::cashAccount()` |
| `employee_wallet_cash_handovers.created_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `employee_wallet_cash_handovers.employee_id` | `employees.id` | one to many | Yes (foreign key) | `EmployeeWalletCashHandover::employee()` |
| `employee_wallet_cash_handovers.employee_wallet_id` | `employee_wallets.id` | one to many | Yes (foreign key) | `EmployeeWalletCashHandover::wallet()`<br>`EmployeeWallet::cashHandovers()` |
| `employee_wallet_cash_handovers.manager_employee_id` | `employees.id` | one to many (optional) | Yes (foreign key) | `EmployeeWalletCashHandover::managerEmployee()` |
| `employee_wallets.branch_id` | `companies.id` | one to many | Yes (foreign key) | – |
| `employee_wallets.employee_id` | `employees.id` | one to one | Yes (foreign key) | `EmployeeWallet::employee()`<br>`Employee::wallet()` |
| `employee_wallets.tenant_id` | `companies.id` | one to many | Yes (foreign key) | – |

## 11. HR & Payroll

Tables: `attendance`, `company_leadership_assignments`, `departments`, `designations`, `employee_allowances_deductions`, `employee_documents`, `employee_educations`, `employee_experiences`, `employees`, `leave_types`, `leaves`, `payrolls`

```mermaid
erDiagram
    attendance {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint employee_id FK
        date date
        enum status
        etc more_columns "6 more in ER_TABLES.md"
    }
    company_leadership_assignments {
        bigint id PK
        bigint company_id FK
        varchar role_type
        bigint user_id FK
        etc more_columns "2 more in ER_TABLES.md"
    }
    departments {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        varchar name
        bool is_active
        etc more_columns "3 more in ER_TABLES.md"
    }
    designations {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        varchar name
        bool is_active
        etc more_columns "5 more in ER_TABLES.md"
    }
    employee_allowances_deductions {
        bigint id PK
        bigint employee_id FK
        varchar name
        decimal amount
        enum type
        enum amount_type
        bool is_active
        etc more_columns "2 more in ER_TABLES.md"
    }
    employee_documents {
        bigint id PK
        bigint employee_id FK
        varchar type
        varchar original_name
        bigint branch_id FK
        etc more_columns "4 more in ER_TABLES.md"
    }
    employee_educations {
        bigint id PK
        bigint employee_id FK
        date start_date
        date end_date
        bigint branch_id FK
        etc more_columns "7 more in ER_TABLES.md"
    }
    employee_experiences {
        bigint id PK
        bigint employee_id FK
        date start_date
        date end_date
        bigint branch_id FK
        etc more_columns "7 more in ER_TABLES.md"
    }
    employees {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        varchar employee_code UK
        varchar first_name
        varchar email UK
        varchar nic_passport UK
        bigint department_id FK
        bigint designation_id FK
        date join_date
        enum employee_type
        date contract_start_date
        date contract_end_date
        enum status
        bigint resigned_by FK
        decimal apit_tax_amount
        etc more_columns "32 more in ER_TABLES.md"
    }
    leave_types {
        bigint id PK
        varchar name
        varchar code UK
        bool is_active
        etc more_columns "5 more in ER_TABLES.md"
    }
    leaves {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint employee_id FK
        enum leave_type FK
        date start_date
        date end_date
        enum status
        bigint approved_by FK
        bigint section_head_approved_by FK
        bigint hr_approved_by FK
        etc more_columns "12 more in ER_TABLES.md"
    }
    payrolls {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        bigint employee_id FK
        decimal pay_rate
        decimal commission_amount
        decimal overtime_amount
        enum status
        etc more_columns "18 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    users {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    companies ||--o{ attendance : "branch_id, tenant_id"
    employees ||--o{ attendance : "employee_id"
    companies ||--o{ company_leadership_assignments : "company_id"
    users ||--o{ company_leadership_assignments : "user_id"
    companies ||--o{ departments : "branch_id, tenant_id"
    companies ||--o{ designations : "branch_id, tenant_id"
    employees ||--o{ employee_allowances_deductions : "employee_id"
    companies |o--o{ employee_documents : "branch_id"
    employees ||--o{ employee_documents : "employee_id"
    companies |o--o{ employee_educations : "branch_id"
    employees ||--o{ employee_educations : "employee_id"
    companies |o--o{ employee_experiences : "branch_id"
    employees ||--o{ employee_experiences : "employee_id"
    companies ||--o{ employees : "branch_id, tenant_id"
    departments ||--o{ employees : "department_id"
    designations ||--o{ employees : "designation_id"
    users |o--o{ employees : "resigned_by"
    employees |o--o{ leaves : "approved_by, hr_approved_by, section_head_approved_by"
    companies ||--o{ leaves : "branch_id, tenant_id"
    employees ||--o{ leaves : "employee_id"
    leave_types ||..o{ leaves : "leave_type"
    companies ||--o{ payrolls : "branch_id, tenant_id"
    employees ||--o{ payrolls : "employee_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `attendance.branch_id` | `companies.id` | one to many | Yes (foreign key) | `Attendance::branch()` |
| `attendance.employee_id` | `employees.id` | one to many | Yes (foreign key) | `Attendance::employee()`<br>`Employee::attendance()` |
| `attendance.tenant_id` | `companies.id` | one to many | Yes (foreign key) | `Attendance::tenant()` |
| `company_leadership_assignments.company_id` | `companies.id` | one to many | Yes (foreign key) | `CompanyLeadershipAssignment::company()`<br>`Company::leadershipAssignments()` |
| `company_leadership_assignments.user_id` | `users.id` | one to many | Yes (foreign key) | `CompanyLeadershipAssignment::user()` |
| `departments.branch_id` | `companies.id` | one to many | Yes (foreign key) | `Department::branch()` |
| `departments.tenant_id` | `companies.id` | one to many | Yes (foreign key) | `Department::tenant()` |
| `designations.branch_id` | `companies.id` | one to many | Yes (foreign key) | `Designation::branch()` |
| `designations.tenant_id` | `companies.id` | one to many | Yes (foreign key) | `Designation::tenant()` |
| `employee_allowances_deductions.employee_id` | `employees.id` | one to many | Yes (foreign key) | `EmployeeAllowanceDeduction::employee()`<br>`Employee::allowancesAndDeductions()`<br>`Employee::allowances()`<br>`Employee::deductions()` |
| `employee_documents.branch_id` | `companies.id` | one to many (optional) | Yes (foreign key) | `EmployeeDocument::branch()` |
| `employee_documents.employee_id` | `employees.id` | one to many | Yes (foreign key) | `EmployeeDocument::employee()`<br>`Employee::documents()` |
| `employee_educations.branch_id` | `companies.id` | one to many (optional) | Yes (foreign key) | `EmployeeEducation::branch()` |
| `employee_educations.employee_id` | `employees.id` | one to many | Yes (foreign key) | `EmployeeEducation::employee()`<br>`Employee::educations()` |
| `employee_experiences.branch_id` | `companies.id` | one to many (optional) | Yes (foreign key) | `EmployeeExperience::branch()` |
| `employee_experiences.employee_id` | `employees.id` | one to many | Yes (foreign key) | `EmployeeExperience::employee()`<br>`Employee::experiences()` |
| `employees.branch_id` | `companies.id` | one to many | Yes (foreign key) | `Employee::branch()` |
| `employees.department_id` | `departments.id` | one to many | Yes (foreign key) | `Employee::department()`<br>`Department::employees()` |
| `employees.designation_id` | `designations.id` | one to many | Yes (foreign key) | `Employee::designation()`<br>`Designation::employees()` |
| `employees.resigned_by` | `users.id` | one to many (optional) | Yes (foreign key) | – |
| `employees.tenant_id` | `companies.id` | one to many | Yes (foreign key) | `Employee::tenant()` |
| `leaves.approved_by` | `employees.id` | one to many (optional) | Yes (foreign key) | `Leave::approver()`<br>`Employee::approvedLeaves()` |
| `leaves.branch_id` | `companies.id` | one to many | Yes (foreign key) | `Leave::branch()` |
| `leaves.employee_id` | `employees.id` | one to many | Yes (foreign key) | `Leave::employee()`<br>`Employee::leaves()` |
| `leaves.hr_approved_by` | `employees.id` | one to many (optional) | Yes (foreign key) | `Leave::hrApprover()` |
| `leaves.leave_type` | `leave_types.id` | one to many | No – model relation only | `Leave::leaveType()`<br>`LeaveType::leaves()` |
| `leaves.section_head_approved_by` | `employees.id` | one to many (optional) | Yes (foreign key) | `Leave::sectionHeadApprover()` |
| `leaves.tenant_id` | `companies.id` | one to many | Yes (foreign key) | `Leave::tenant()` |
| `payrolls.branch_id` | `companies.id` | one to many | Yes (foreign key) | `Payroll::branch()` |
| `payrolls.employee_id` | `employees.id` | one to many | Yes (foreign key) | `Payroll::employee()`<br>`Employee::payrolls()` |
| `payrolls.tenant_id` | `companies.id` | one to many | Yes (foreign key) | `Payroll::tenant()` |

## 12. Recruitment (Candidates)

Tables: `candidate_documents`, `candidate_educations`, `candidate_experiences`, `candidate_interview_participants`, `candidate_interviewers`, `candidate_interviews`, `candidates`

```mermaid
erDiagram
    candidate_documents {
        bigint id PK
        bigint candidate_id FK
        varchar type
        varchar original_name
        etc more_columns "4 more in ER_TABLES.md"
    }
    candidate_educations {
        bigint id PK
        bigint candidate_id FK
        date start_date
        date end_date
        etc more_columns "7 more in ER_TABLES.md"
    }
    candidate_experiences {
        bigint id PK
        bigint candidate_id FK
        date start_date
        date end_date
        etc more_columns "7 more in ER_TABLES.md"
    }
    candidate_interview_participants {
        bigint id PK
        bigint candidate_interview_id FK
        bigint employee_id FK
        etc more_columns "2 more in ER_TABLES.md"
    }
    candidate_interviewers {
        bigint id PK
        bigint candidate_id FK
        bigint employee_id FK
        etc more_columns "2 more in ER_TABLES.md"
    }
    candidate_interviews {
        bigint id PK
        bigint candidate_id FK
        date interview_date
        etc more_columns "6 more in ER_TABLES.md"
    }
    candidates {
        bigint id PK
        bigint tenant_id FK
        bigint branch_id FK
        varchar candidate_code UK
        varchar first_name
        varchar last_name
        varchar email UK
        enum status
        date interview_date
        date joining_date
        timestamp deleted_at
        etc more_columns "14 more in ER_TABLES.md"
    }
    companies {
        bigint id PK
        etc other_module "Core, Users & Security"
    }
    employees {
        bigint id PK
        etc other_module "HR & Payroll"
    }
    candidates ||--o{ candidate_documents : "candidate_id"
    candidates ||--o{ candidate_educations : "candidate_id"
    candidates ||--o{ candidate_experiences : "candidate_id"
    candidate_interviews ||--o{ candidate_interview_participants : "candidate_interview_id"
    employees ||--o{ candidate_interview_participants : "employee_id"
    candidates ||--o{ candidate_interviewers : "candidate_id"
    employees ||--o{ candidate_interviewers : "employee_id"
    candidates ||--o{ candidate_interviews : "candidate_id"
    companies ||--o{ candidates : "branch_id, tenant_id"
```

| From (child column) | To (parent) | Type | In database? | Model methods |
|---|---|---|---|---|
| `candidate_documents.candidate_id` | `candidates.id` | one to many | Yes (foreign key) | `CandidateDocument::candidate()`<br>`Candidate::documents()` |
| `candidate_educations.candidate_id` | `candidates.id` | one to many | Yes (foreign key) | `CandidateEducation::candidate()`<br>`Candidate::educations()` |
| `candidate_experiences.candidate_id` | `candidates.id` | one to many | Yes (foreign key) | `CandidateExperience::candidate()`<br>`Candidate::experiences()` |
| `candidate_interview_participants.candidate_interview_id` | `candidate_interviews.id` | one to many | Yes (foreign key) | `CandidateInterview::interviewers() (many-to-many)` |
| `candidate_interview_participants.employee_id` | `employees.id` | one to many | Yes (foreign key) | `CandidateInterview::interviewers() (many-to-many)` |
| `candidate_interviewers.candidate_id` | `candidates.id` | one to many | Yes (foreign key) | `Candidate::interviewers() (many-to-many)` |
| `candidate_interviewers.employee_id` | `employees.id` | one to many | Yes (foreign key) | `Candidate::interviewers() (many-to-many)` |
| `candidate_interviews.candidate_id` | `candidates.id` | one to many | Yes (foreign key) | `CandidateInterview::candidate()`<br>`Candidate::interviews()` |
| `candidates.branch_id` | `companies.id` | one to many | Yes (foreign key) | `Candidate::branch()` |
| `candidates.tenant_id` | `companies.id` | one to many | Yes (foreign key) | `Candidate::tenant()` |

## 13. Laravel system tables (no diagram)

`cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs`, `migrations`, `sessions`, `password_reset_tokens`, `personal_access_tokens`, `test`. These are used by Laravel itself (cache, queue jobs, login tokens, sessions). `test` is an old test table.

## 14. Things found while making this diagram

Nothing was changed. These are notes for later.

### 14.1 Links not protected by a database foreign key (41)

The system works with these links, but the database does not stop a wrong or deleted id.

| Column | Points to | Why we know |
|---|---|---|
| `accounting_expenses.created_by` | `users` | model relation only |
| `accounting_loan_extra_charges.created_by` | `users` | model relation only |
| `accounting_refunds.created_by` | `users` | model relation only |
| `activity_logs.actor_branch_id` | `companies` | by column name only |
| `activity_logs.actor_user_id` | `users` | by column name only |
| `activity_logs.branch_id` | `companies` | by column name only |
| `activity_logs.restores_log_id` | `activity_logs` | by column name only |
| `company_accounts.created_by` | `users` | by column name only |
| `draft_loans.branch_id` | `companies` | by column name only |
| `draft_loans.created_by` | `users` | by column name only |
| `draft_loans.tenant_id` | `companies` | by column name only |
| `finance_collections.branch_id` | `companies` | by column name only |
| `finance_collections.collector_id` | `users` | by column name only |
| `finance_collections.created_by` | `users` | by column name only |
| `finance_product_types.created_by` | `users` | by column name only |
| `finances.branch_id` | `companies` | by column name only |
| `finances.branch_manager_user_id` | `users` | by column name only |
| `finances.created_by` | `users` | by column name only |
| `finances.responsible_officer_employee_id` | `employees` | by column name only |
| `finances.tenant_id` | `companies` | by column name only |
| `leaves.leave_type` | `leave_types` | model relation only |
| `loan_products.branch_id` | `companies` | by column name only |
| `loan_products.created_by` | `users` | by column name only |
| `loan_products.tenant_id` | `companies` | by column name only |
| `loan_request_collections.created_by` | `users` | by column name only |
| `loan_requests.branch_id` | `companies` | by column name only |
| `loan_requests.created_by` | `users` | by column name only |
| `loan_requests.tenant_id` | `companies` | by column name only |
| `mf_action_center_step_roles.updated_by_user_id` | `users` | by column name only |
| `mf_holidays.created_by` | `users` | by column name only |
| `mf_loan_requests.mf_loan_product_id` | `mf_loan_products` | model relation only |
| `mortgage_payments.branch_id` | `companies` | by column name only |
| `mortgage_payments.user_id` | `users` | by column name only |
| `mortgages.customer_id` | `customers` | declared in a migration but not in the database |
| `savings_account_transactions.created_by` | `users` | by column name only |
| `savings_accounts.branch_id` | `companies` | by column name only |
| `savings_accounts.created_by` | `users` | by column name only |
| `savings_accounts.tenant_id` | `companies` | by column name only |
| `sessions.user_id` | `users` | by column name only |
| `sms_message_logs.branch_id` | `companies` | by column name only |
| `sms_message_logs.user_id` | `users` | by column name only |

### 14.2 Columns that point to different tables (polymorphic)

| Column | Table is chosen by |
|---|---|
| `activity_logs.subject_id` | `activity_logs.subject_type` |
| `accounting_loan_extra_charges.source_loan_id` | `accounting_loan_extra_charges.product_type` |
| `mf_holiday_loan_date_shifts.loan_id` | `mf_holiday_loan_date_shifts.loan_type` |
| `personal_access_tokens.tokenable_id` | `personal_access_tokens.tokenable_type` |

### 14.3 Model relations that point to a missing column

- `CandidateDocument::branch()` uses `candidate_documents.branch_id`, but this column does not exist (it was removed by a migration).
- `CandidateEducation::branch()` uses `candidate_educations.branch_id`, but this column does not exist (it was removed by a migration).
- `CandidateExperience::branch()` uses `candidate_experiences.branch_id`, but this column does not exist (it was removed by a migration).

### 14.4 Pending migration

- `2026_12_15_100000_add_loan_scope_to_mf_loan_products` adds `mf_loan_products.loan_scope` (string). It is not run on the local database yet, so this column is not in the diagrams.

### 14.5 Tables without a model

`candidate_interview_participants`, `candidate_interviewers`, `sms_message_logs`, `system_settings` (used with the query builder, not Eloquent).
