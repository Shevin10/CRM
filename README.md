# Shevin CRM

A full-stack business operations platform for managing sales, procurement, inventory, GST invoicing, payments, and analytics. Built with **Next.js**, **TypeScript**, and **Firebase**.

### 🔗 Links

[🚀 **Live Demo**](https://shevincrm.vercel.app/) ·
[📊 **Google Sheets**](https://docs.google.com/spreadsheets/d/1UPEN2htQvE_QX49SZbwPoVAjlLQzimO3ELI12EiDaM0/edit?usp=sharing)

> **Demo Login:**  
> Email: `admin@gmail.com`  
> Password: `Admin123`

The app is a client-side Next.js application backed by **Firebase Authentication** and **Cloud Firestore**. Business logic lives in shared TypeScript modules under `src/lib`, and most modules use real-time Firestore listeners for live dashboards and data tables.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4 |
| Backend / Database | Firebase Auth, Cloud Firestore (client SDK) |
| Charts | Recharts |
| PDF export | jsPDF, jspdf-autotable |
| Icons | lucide-react |

There is **no custom REST API** in this repo. All reads and writes go through the Firebase client SDK from the browser.

---

## Features

### Core modules

| Module | Route | Description |
|---|---|---|
| Dashboard | `/` | Operations overview with live KPIs and recent activity |
| Inventory | `/inventory` | Product catalog, stock levels, low-stock alerts |
| Sales Orders | `/sales` | Customer/retailer sales with inventory deduction |
| Sales Invoices | `/sales/invoices` | GST tax invoices, receivables KPIs, payments |
| Purchase Orders | `/purchases` | Supplier purchases with stock receiving |
| Purchase Invoices | `/purchases/invoices` | Purchase invoices, payables KPIs |
| Customers | `/customers` | Customer master data |
| Retailers | `/retail` | Retailer/store relationships |
| Suppliers | `/suppliers` | Supplier/vendor master data |
| Expenses | `/expenses` | Operating expense tracking |
| Sampling | `/sampling` | Product sample shipments with stock impact |
| Marketing | `/marketing` | Marketing activity tracking |
| Influencers | `/influencers` | Influencer pipeline |
| Events | `/events` | Events and activations |
| Analytics | `/analytics` | Sales, purchase, expense, and inventory analytics |
| Payments Received | `/payments/received` | Payment history against invoices |

### Key capabilities

- **Real-time data** — Firestore `onSnapshot` listeners across operational modules
- **Inventory management** — Transactional stock updates with an `inventoryMovements` audit trail; prevents negative stock
- **GST invoicing** — CGST/SGST (intra-state) and IGST (inter-state), line-item discounts, freight/handling charges, payment terms, due dates
- **Payment tracking** — Partial payment recording with invoice balance reconciliation
- **PDF generation** — Client-side tax invoice and sales record PDFs
- **CSV export** — Receivables/payables and payment history exports
- **Google Sheets sync** — Bulk export/import across 12 modules via an external webhook
- **Role-based access** — Firebase Auth with `admin` / `staff` custom claims and Firestore security rules

---

## Getting Started

### Prerequisites

- Node.js 18+
- npm (or yarn/pnpm)
- A Firebase project with Authentication (Email/Password) and Firestore enabled
- (Optional) A deployed Google Sheets webhook URL for import/export

### Installation

```bash
git clone <repository-url>
cd sirik-crm
npm install
```

### Environment variables

Create a `.env.local` file in the project root:

```env
# Firebase (required)
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=

# Google Sheets webhook (optional — required for Import/Export buttons)
NEXT_PUBLIC_GOOGLE_SHEETS_URL=
```

### Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Unauthenticated users are redirected to `/login`.

### Build for production

```bash
npm run build
npm start
```

### Lint

```bash
npm run lint
```

---

## Firebase Setup

1. Create a Firebase project and enable **Email/Password** authentication.
2. Create a Firestore database.
3. Deploy the security rules from `firestore.rules`:

   ```bash
   firebase deploy --only firestore:rules
   ```

4. Create user accounts in Firebase Auth.
5. Assign roles by setting custom claims (`admin` or `staff`) or by creating documents in the `users` collection (see `firestore.rules`).

The app reads roles via Firebase custom claims in `src/hooks/useUserRole.ts`. Sales order create/edit/delete actions are gated by role on the sales page.

---

## Google Sheets Integration

Import and export are handled by `src/lib/googleSheets.ts` and an **external webhook** (typically a Google Apps Script web app — not included in this repo).

| Action | Flow |
|---|---|
| **Export** | Firestore data → `POST { sheetName, rows }` → webhook |
| **Import** | `GET ?sheetName=...` → webhook returns rows → `updateDoc` per existing document |

**Supported modules:** Inventory, Sales, Customers, Retailers, Suppliers, Purchases, Expenses, Events, Marketing, Influencers, Sampling.

Import is **update-only** — rows must include a Firestore document `id`. New records are not created through import.

Invoices and payments are **not** integrated with Google Sheets.

---

## Project Structure

```
src/
├── app/                    # Next.js App Router pages
│   ├── page.tsx            # Dashboard
│   ├── login/              # Authentication
│   ├── sales/              # Sales orders + invoices
│   ├── purchases/          # Purchase orders + invoices
│   ├── inventory/
│   ├── customers/
│   ├── retail/             # Retailers
│   ├── suppliers/
│   ├── expenses/
│   ├── sampling/
│   ├── marketing/
│   ├── influencers/
│   ├── events/
│   ├── analytics/
│   └── payments/
├── components/             # Shared UI (AuthGuard, Sidebar, InvoicesPageContent, etc.)
├── hooks/                  # useUserRole
└── lib/                    # Business logic
    ├── firebase.ts
    ├── invoices.ts         # GST calculations, invoice types
    ├── invoiceOrderSync.ts # Invoice + stock + linked orders
    ├── inventoryMovements.ts
    ├── payments.ts
    ├── googleSheets.ts
    ├── invoicePdf.ts
    ├── analytics.ts
    └── ...
```

---

## Firestore Collections

| Collection | Purpose |
|---|---|
| `inventory` | Products and stock levels |
| `inventoryMovements` | Stock change audit log |
| `sales` | Sales orders |
| `purchases` | Purchase orders |
| `invoices` | Sales and purchase invoices |
| `payments` | Payment records linked to invoices |
| `customers` | Customer master |
| `retailers` | Retailer master |
| `suppliers` | Supplier master |
| `sampling` | Sample shipments |
| `expenses` | Expenses |
| `events` | Events |
| `marketing` | Marketing activities |
| `influencers` | Influencers |
| `analyticsStockMovement` | Stock movement baselines for analytics |
| `settings/invoiceCounters` | Atomic invoice numbering |

---

## Inventory Logic

Stock changes are applied inside Firestore transactions and only for specific business statuses:

| Source | Stock changes when | Effect |
|---|---|---|
| Sales order | Status = `Completed` | Decrease stock, increment `unitsSold` |
| Purchase order | Status = `Received` | Increase stock |
| Sampling | Status in sent/delivered/follow-up/completed set | Decrease stock, increment `unitsSampled` |
| Direct invoice | On save (new invoice) | Adjust stock via linked sales/purchase records |

Every adjustment writes a document to `inventoryMovements` with before/after stock values.

---

## Authentication

- Login: `/login` (email/password)
- **Remember me** checkbox toggles Firebase persistence (`browserLocalPersistence` vs `browserSessionPersistence`)
- Route protection: `AuthGuard` redirects unauthenticated users to login
- Logout: available in the sidebar

---

## Known Limitations

- **Payments Made** (`/payments/made`) is a placeholder — supplier payment tracking is not implemented
- **Google Sheets handler** is external to this repository
- **Email/WhatsApp sharing** opens Gmail or WhatsApp with a pre-filled message; PDFs are downloaded separately
- **No Excel (.xlsx)** import/export
- Role-based UI gating is currently enforced on the **Sales Orders** page only (Firestore rules apply globally)

---

## License

Private project — not licensed for public distribution unless otherwise specified.
