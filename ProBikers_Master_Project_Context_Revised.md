# PROBIKERS --- MASTER PROJECT CONTEXT DOCUMENT

**Document type:** Business, Product and Technical Project Reference\
**Project:** ProBikers E-commerce and Workshop Management Platform\
**Purpose:** Describe the business, application, technology, workflows,
scope, known gaps and delivery requirements.\
**Current project stage:** Architecture and System Audit

> **Accuracy note:** This document records the latest project
> information shared by the project owner. It does not prove that every
> feature is currently implemented or working. The current repository,
> database, configuration, tests and actual execution paths must be
> inspected before implementation decisions are made.

------------------------------------------------------------------------

# 1. Project Overview

ProBikers is a bicycle retail and cycling services business. Its
business activities include:

-   Bicycles and cycling products.
-   Bicycle components and accessories.
-   Cycling apparel.
-   Cycling tools.
-   Workshop and bicycle servicing.
-   Service bookings and customer enquiries.
-   Cycling community activities and rides.

The objective is to build a unified digital platform through which
customers can discover products, place orders, book services and
interact with the business.

The platform must also provide an administrative interface through which
the business team can manage orders, inventory, service requests,
enquiries, reviews and operational activities.

The goal is to transform the existing application from a
feature-complete prototype into a reliable, secure and operationally
ready platform. Working screens alone do not prove that the underlying
business workflows are correct.

# 2. Project Scope

## 2.1 Included in the current development scope

-   Customer registration, authentication and session management.
-   Secure admin authorization and role-based access.
-   Existing storefront, product browsing, search, filters and product
    details.
-   Persistent cart and correct cart calculations.
-   Server-side checkout validation and reliable order creation.
-   Order lifecycle and administration.
-   Inventory integrity, stock movements, adjustments and reservations.
-   Email and WhatsApp notifications where approved.
-   Service booking, estimates, customer approval and tracking.
-   Dispatch, shipment and delivery lifecycle.
-   Database integrity, Row Level Security (RLS) and security.
-   External integrations required for agreed operations.
-   Functional, integration, security and regression testing.
-   Staging, monitoring, deployment and recovery readiness.

## 2.2 Explicitly excluded from current implementation

### Product catalogue population

-   Bulk product creation.
-   Bulk product uploads.
-   Final product catalogue reconciliation and publishing.
-   Mass product image and price population.

Existing product browsing and detail functionality must still be audited
and maintained. Product catalogue population itself is excluded.

### Payment gateway integration

-   Razorpay, Cashfree or other gateway integration.
-   Payment gateway credentials and configuration.
-   Live online payment processing.
-   Gateway webhook implementation.

The architecture should be prepared for future payment integration.
Order status and payment status must remain separate. Do not create a
fake payment-success workflow.

# 3. Technology Stack

The latest owner-provided project status describes:

  Layer              Technology
  ------------------ -----------------------------
  Frontend           React 18
  Build tool         Vite
  Language           TypeScript
  Styling            Tailwind CSS
  UI components      shadcn/ui
  Backend services   Supabase
  Database           PostgreSQL through Supabase
  Authentication     Supabase Auth
  Storage            Supabase Storage
  Testing            Existing project test setup
  Version control    Git

## 3.1 Architecture verification requirement

The project has previously explored different backend approaches,
including Node.js and FastAPI. Do not assume these are part of the
current runtime architecture.

Inspect the actual repository, package dependencies, API routes,
server-side functions, Supabase Edge Functions, migrations and RPC
functions. The active repository execution paths are the source of
truth.

Do not introduce another backend framework unless the audit demonstrates
a genuine requirement and the project owner approves it.

# 4. Reported Application Features --- Must Be Verified

The following reflects the latest status shared by the owner, not an
independently verified audit.

## 4.1 Storefront and catalogue

Reported functionality:

-   Product browsing through Supabase `db_products`.
-   Categories including bicycles, components, apparel and accessories.
-   Fuzzy search in `search.ts`.
-   Brand filters, category selectors and price sorting.
-   Dynamic product detail pages using `DBProductPage`.
-   Specifications matrix and size/variant selector.
-   Stock badge and missing-image fallback.
-   Brand pages at `/brand/:slug`.
-   Sale listing at `/sales`.

Audit requirements:

-   Verify the actual data source.
-   Verify public access policies.
-   Verify search and filtering correctness.
-   Verify product variants and SKU relationships.
-   Verify stock accuracy against the actual inventory source.
-   Verify unavailable or inactive products cannot be ordered.
-   Verify product data is not exposed through unrestricted queries.

Product catalogue population remains excluded.

## 4.2 Workshop and service booking

Reported functionality:

-   Service catalogue at `/servicing`.
-   Booking at `/servicing/schedule`.
-   Weekday calendar and time-slot picker.
-   Pickup/delivery add-on reported at ₹299.
-   Priority booking reported at ₹199.
-   Up to five diagnostic image uploads.
-   Invoice upload to Supabase Storage.
-   WhatsApp booking prefill and confirmation popup.

Audit requirements:

-   Verify persistence.
-   Verify slot availability and prevent conflicts.
-   Verify duplicate booking prevention.
-   Verify customer ownership.
-   Verify file permissions.
-   Verify pricing and add-on persistence.
-   Verify cancellation/rescheduling.
-   Verify admin workflow.

A confirmation popup alone does not prove that a booking was persisted.

## 4.3 Customer portal and community

Reported functionality:

-   Supabase Auth registration/login and session persistence.
-   Dashboard at `/dashboard`.
-   Order history, service status tracker and profile overview.
-   Community at `/community`, upcoming rides and participant signup.

Audit requirements:

-   Verify session lifecycle.
-   Verify customer data isolation.
-   Verify order ownership.
-   Verify profile update authorization.
-   Verify service request access.
-   Verify ride signup persistence.
-   Verify duplicate participant prevention.

## 4.4 Admin interface

Reported route: `/admin/dashboard`.

Reported tabs: Products, Orders, Service Requests, Inquiries, Reviews
and Activity Logs.

**Critical reported concern:** Previous project status identified
client-side credential comparison using `VITE_ADMIN_*` and
`sessionStorage`. Verify whether this remains. It is not acceptable
production authorization.

The intended architecture must use server-enforced authentication and
authorization, with role-based access control and appropriate RLS.
Hiding routes in React is not security.

# 5. Known Gaps and Risks

These are reported issues from the latest project status and must be
independently verified.

## 5.1 Admin authentication and database security --- P0

Reported: - Admin credentials compared in client-side code. - Admin
state stored in `sessionStorage`. - Secure role-based access and strict
RLS not established.

Required: - Secure admin authentication and role-based authorization. -
Server-side enforcement and database policies. - No service-role key in
browser bundles. - Protection against privilege escalation and
unintended public access.

Acceptance criteria: - Unauthenticated users cannot access protected
admin data. - Customers cannot perform admin operations. - Admin
authorization is verified server-side. - RLS independently enforces
access. - Sensitive data is not publicly exposed.

## 5.2 Server-side order and stock integrity --- P0

Reported: - Order calculations run in the client. - Stock deductions run
in the client.

Move critical operations to secure server-side logic, such as PostgreSQL
transactions/RPC or another verified backend path.

The server must: 1. Validate product IDs. 2. Validate product
availability. 3. Validate quantities. 4. Retrieve authoritative prices.
5. Calculate item subtotals. 6. Calculate discounts and applicable
charges. 7. Calculate the final order total. 8. Verify stock
availability. 9. Create the order. 10. Create order-item snapshots. 11.
Reserve or decrement inventory atomically according to the approved
model.

Acceptance criteria: - Concurrent orders cannot oversell. -
Client-modified prices and invalid quantities are rejected. - Order
creation is transactionally consistent. - Duplicate submissions are
handled safely. - Failures do not leave partial orders or inconsistent
stock.

## 5.3 Cart persistence --- P1

Reported: `CartContext` is in-memory and refresh resets the cart.

Required: - Persist and hydrate cart. - Handle stale/unavailable
products. - Revalidate price and stock at checkout. - Never treat
browser cart values as authoritative order values.

Choose local storage or a server-backed cart based on the actual
architecture and security requirements.

## 5.4 Notifications --- P1

Reported: no automated order confirmation email/SMS; EmailJS is used for
contact enquiries.

Required notifications may include: - Order received, confirmed,
processing, shipped, out for delivery, delivered and cancelled. -
Service booking confirmed. - Estimate available, approved or rejected. -
Service status changes and completion.

Safeguards: - Idempotency and duplicate prevention. - Notification logs
and retry handling. - Provider failure must not roll back a valid
order. - Protect customer contact information. - Respect applicable
communication consent.

## 5.5 Inventory system of record --- P1

Reported: - Stock manually updated through admin UI/scripts. - No
ERP/POS synchronization currently reported. - Google Sheets used as an
inventory reference. - Zoho Books used separately.

Previously used canonical workbook:
`ProBikers_Master_Product_Inventory.xlsx`.

A historical reconciliation snapshot reported 157 product rows and 640
units across accessories, components, apparel and tools, with no
bicycles in that particular snapshot. These are historical figures, not
current stock.

Required: - Identify the true inventory system of record. - Track
receipts, sales, adjustments, reservations, cancellations, returns and
damaged stock. - Prevent negative stock unless explicitly allowed. -
Preserve audit history.

Zoho Books and Zoho Inventory are different products. Do not assume the
existing Zoho Books account provides the required inventory API. Verify
the actual business setup first.

## 5.6 Service estimate approval --- P2

Reported: approval is prototype state and customer sign-off persistence
is pending.

Required: - Admin creates estimate. - Customer reviews and
approves/rejects. - Decision, actor and timestamp persist. - Workflow
responds to the decision. - Revisions are tracked.

## 5.7 Asset optimization --- P2

Reported: some external images/videos are hotlinked.

Required: - Audit external assets. - Identify broken/unreliable
sources. - Plan suitable storage/CDN. - Optimize formats and sizes. -
Respect asset rights. - Preserve fallback behaviour.

Bulk product image population remains excluded.

# 6. Core Business Workflows

## 6.1 Order lifecycle

Expected flow:

1.  Customer browses and adds products to cart.
2.  Customer reviews cart and enters delivery/contact details.
3.  Customer submits checkout.
4.  Server validates prices and stock.
5.  Server creates order and item snapshots.
6.  Order appears in admin.
7.  Admin reviews and confirms availability.
8.  Staff processes and packs.
9.  Dispatch information is recorded.
10. Shipment is updated.
11. Customer receives updates.
12. Order is marked delivered and history updated.

The actual physical stock verification, reservation and dispatch process
must be confirmed with the business.

## 6.2 Suggested order statuses

`placed`, `confirmed`, `processing`, `packed`, `shipped`,
`out_for_delivery`, `delivered`, `cancelled`, `delivery_failed`,
`returned`.

These are proposals, not mandatory existing enum values. Inspect the
existing status model before changing it. Validate allowed transitions;
do not permit arbitrary jumps.

## 6.3 Payment statuses

Keep payment status independent of order status. Possible states:
`pending`, `paid`, `failed`, `refunded`.

COD collection may require a separate collection state or record.
Payment gateway integration is out of scope.

## 6.4 Cancellation

Cancellation must handle eligibility, permissions, order state,
reservation release, inventory movement, notifications and audit
history.

A cancellation must release stock exactly once. Repeated requests must
not cause duplicate adjustments.

## 6.5 Inventory lifecycle

Support opening stock, receipts, adjustments, reservations, sales
deductions, cancellation releases, returns, damaged stock and manual
corrections.

Every stock-changing operation must be auditable. Derive the actual
schema from the existing database and approved model.

## 6.6 Service lifecycle

Expected flow:

1.  Customer selects service and slot.
2.  Customer enters bicycle/contact details and optional diagnostics.
3.  Customer submits booking.
4.  Admin receives and reviews request.
5.  Admin creates estimate if required.
6.  Customer approves/rejects.
7.  Workshop schedules and performs service.
8.  Admin updates progress.
9.  Customer receives updates.
10. Service is completed and customer informed.

Verify actual service statuses and rules.

## 6.7 Delivery

Support dispatch preparation, delivery method, courier/AWB reference
where applicable, dispatch date, shipment status, tracking, delivery
confirmation, failed delivery and returns.

**Unresolved business decision:** delivery may use third-party courier,
ProBikers staff, customer pickup or a combination. Do not implement a
courier-specific integration without confirmation. Manual updates may be
appropriate initially if they match actual operations.

# 7. Database and Architecture Principles

-   Use appropriate foreign keys and constraints.
-   Avoid duplicated sources of truth.
-   Use transactions for critical operations.
-   Handle concurrent requests safely.
-   Maintain consistent relationships and timestamps.
-   Preserve audit history for important transitions.

Potential conceptual entities to look for (not instructions to create
duplicates):

-   `profiles`
-   `products`
-   `product_variants`
-   `categories`
-   `orders`
-   `order_items`
-   `inventory`
-   `stock_movements`
-   `inventory_reservations`
-   `order_status_history`
-   `shipments`
-   `service_requests`
-   `service_estimates`
-   `service_estimate_approvals`
-   `service_status_history`
-   `notification_logs`
-   `notification_outbox`
-   `admin_roles`
-   `audit_logs`

Order items should preserve purchase-time snapshots: product ID, product
name, SKU, variant, unit price, quantity, discount and line total as
applicable. Historical orders must not change when current catalogue
data changes.

Important business events (order created/confirmed/cancelled, stock
reserved/released, shipment dispatched, estimate created/approved,
service completed) should be reliably recorded. An outbox or equivalent
retryable mechanism may be appropriate. Notifications are not the
authoritative business transaction.

# 8. Security Requirements

1.  No secrets in frontend code.
2.  No Supabase service-role keys in browser bundles.
3.  Correct Supabase RLS policies.
4.  Secure admin authorization.
5.  Customer data isolation.
6.  Ownership validation for orders and service requests.
7.  Secure file upload and access rules.
8.  Server-side input validation for trusted operations.
9.  Protection against unauthorized state changes.
10. Protection against price and quantity manipulation.
11. Rate limiting where appropriate.
12. Secure API key and provider credential handling.
13. Audit logging for sensitive operations.
14. Safe errors without leaking secrets or internal details.

QA must test authorized and unauthorized paths. Passing frontend tests
does not prove database security.

# 9. Delivery Roadmap

The work should be completed in dependency-aware phases. Each phase
requires a plan, implementation, integration, testing and owner review
before dependent work proceeds.

## Phase 1 --- Architecture and System Audit

Objective: establish the actual state of the application.

Activities: - Read existing documentation. - Inspect repository
structure and entry points. - Inspect frontend routes/components. -
Trace actual backend execution paths. - Inspect schema, migrations, RLS,
functions and APIs. - Inspect order, inventory and service workflows. -
Inspect tests, deployment and environment configuration.

**Restriction: read-only.** No source edits, migrations, database
changes, package installation or deployment during the audit.

Deliverables: - Architecture report. - Feature verification report. -
Security/database findings. - Workflow gap analysis. - Severity-ranked
defects. - Proposed implementation sequence.

No implementation starts until the project owner approves the audit and
Phase 2 plan.

## Phase 2 --- Cart, Checkout and Authentication

Expected outcomes: - Persistent cart. - Correct cart calculations. -
Secure customer authentication. - Secure admin authorization. -
Server-side checkout validation. - Reliable order creation foundation.

## Phase 3 --- Order Management

Expected outcomes: - Complete order lifecycle. - Admin order
management. - Valid status transitions. - Order history. - Cancellation
rules. - Order status audit trail.

## Phase 4 --- Inventory Management

Expected outcomes: - Reliable stock records. - Stock movements. -
Reservation and release. - Concurrent order protection. - Stock
adjustments. - Returns and cancellation handling.

## Phase 5 --- Notifications

Expected outcomes: - Order notifications. - Service notifications. -
Approved email/WhatsApp integrations. - Notification logs. - Retry and
duplicate prevention.

## Phase 6 --- Service Management

Expected outcomes: - Persistent booking lifecycle. - Slot validation. -
Service estimates. - Customer estimate approvals. - Status history. -
Service notifications.

## Phase 7 --- Delivery Management

Expected outcomes: - Dispatch management. - Delivery method. - Tracking
details. - Shipment status. - Delivery confirmation. - Failed delivery
and return handling.

Courier automation depends on the confirmed business process.

## Phase 8 --- External Integrations and Optimization

Expected outcomes: - Approved external integrations. - Asset delivery
improvements. - Reliable synchronization where required. - Integration
monitoring. - Failure handling.

Evaluate Zoho Books and Zoho Inventory separately.

## Phase 9 --- Full Application QA and Security

Expected outcomes: - Full regression testing. - Customer and admin
journey testing. - Inventory integrity testing. - Service workflow
testing. - Access control testing. - API and database security
testing. - Performance and reliability checks.

All P0 and P1 defects must be resolved or explicitly approved as
blockers before production sign-off.

## Phase 10 --- Staging and Production Readiness

Expected outcomes: - Production build verification. - Staging
deployment. - Environment and migration validation. - Monitoring and
error logging. - Backup and recovery checks. - Rollback procedure. -
Operational documentation. - Final readiness report.

The two excluded items --- product catalogue population and payment
gateway integration --- must be completed separately before full
e-commerce launch acceptance.

# 10. Testing and Quality Standards

The latest owner-provided status reported: - 43 passing unit tests. -
Healthy production build. - `npm test` passing. - `npm run build`
passing.

These are historical reported results, not guaranteed current results.
The audit must execute the available test suite and record actual
output.

**Unit tests:** price calculations, cart logic, validation, status
transitions, stock calculations and service estimates.

**Integration tests:** authentication/authorization, database functions,
order creation, inventory operations, service booking, notifications and
file uploads.

**End-to-end tests:** customer browse-to-order, admin order processing,
stock reservation/release, service booking-to-completion,
shipment-to-delivery and dashboard updates.

**Security tests:** unauthorized admin access, customer isolation, RLS
enforcement, manipulated prices/quantities, unauthorized mutations, file
access and secret exposure.

Never report tests as passing unless they were actually executed and
output inspected.

# 11. Development and Change-Control Principles

1.  Inspect before modifying.
2.  Understand existing business logic before proposing changes.
3.  Do not replace working functionality unnecessarily.
4.  Do not rewrite the application without an approved reason.
5.  Avoid duplicate tables, functions and APIs.
6.  Follow existing conventions unless a change is justified.
7.  Use migrations for schema changes.
8.  Never bypass RLS to make a feature work.
9.  Never expose secrets in frontend code.
10. Validate critical operations server-side.
11. Maintain backward compatibility where possible.
12. Test affected features after meaningful changes.
13. Do not delete existing data without explicit authorization.
14. Do not expand product catalogue population scope.
15. Do not implement payment gateway integration in these phases.
16. Document significant architectural decisions.
17. Report uncertainty rather than inventing requirements.
18. Obtain approval before major dependencies or architecture changes.

# 12. Business Decisions Requiring Confirmation

Maintain a decision register and do not silently invent answers.

1.  What is the official inventory system of record?
2.  Is Zoho Books sufficient, or is Zoho Inventory required?
3.  How does ProBikers physically verify stock before confirming an
    order?
4.  Is stock reserved at order creation or order confirmation?
5.  What is the cancellation policy?
6.  What are the return and refund policies?
7.  Are deliveries handled by courier, internal staff or customer
    pickup?
8.  Which email provider should be used?
9.  Which WhatsApp provider/API is approved?
10. What service booking statuses and estimate approval rules apply?
11. Who can perform admin, inventory and service operations?
12. What order and service notification templates are required?

Ask only questions needed for the work currently being implemented.

# 13. Production Readiness Definition

Only describe the application as production-ready when verified:

-   Customer authentication is secure.
-   Admin authorization is enforced server-side.
-   Customer data is isolated.
-   Product browsing works correctly.
-   Cart persistence works.
-   Checkout creates reliable orders.
-   Prices use authoritative data.
-   Inventory cannot be oversold.
-   Orders are manageable end-to-end.
-   Cancellations and stock releases are consistent.
-   Service booking persists.
-   Estimates and approvals work.
-   Delivery updates work.
-   Notifications are reliable and logged.
-   Required integrations work.
-   Critical security issues are resolved.
-   Regression and staging acceptance tests pass.
-   Deployment and rollback procedures exist.
-   Backup and recovery procedures are documented.
-   Business operations are validated with the client.

Because catalogue population and payment gateway integration are
excluded, completion of these phases means readiness of included
functionality, not unconditional full e-commerce launch readiness.
Complete the excluded dependencies and final UAT before full launch
acceptance.

# 14. Current Project Starting Point

**Current stage:** Phase 1 --- Architecture and System Audit.\
**Implementation status:** Awaiting repository audit and owner review.

Constraints: - Product catalogue population excluded. - Payment gateway
integration excluded. - Preserve existing functionality unless changes
are approved. - Actual repository implementation takes precedence over
older project reports. - Do not begin implementation before the Phase 1
audit is reviewed and approved.

Immediate next steps: 1. Inspect the complete repository. 2. Run the
read-only architecture and system audit. 3. Consolidate findings. 4.
Identify confirmed defects and gaps. 5. Submit the audit for owner
approval. 6. Finalize the implementation plan and acceptance criteria
for Phase 2.

------------------------------------------------------------------------

**Project objective:** Deliver a secure, maintainable and reliable
ProBikers platform whose customer, admin, inventory, service and
delivery workflows operate correctly in real business conditions.

**Quality, business correctness, security and verified outcomes take
priority over speed.**
