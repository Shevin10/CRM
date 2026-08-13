import { InvoicesPageInner } from "@/components/InvoicesPageContent";

export default function SalesInvoicesPage() {
  return (
    <InvoicesPageInner
      lockedType="sales"
      pageTitle="Sales Invoices"
      pageDescription="Create and manage sales invoices linked to inventory."
    />
  );
}
