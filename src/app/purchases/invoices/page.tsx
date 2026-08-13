import { InvoicesPageInner } from "@/components/InvoicesPageContent";

export default function PurchaseInvoicesPage() {
  return (
    <InvoicesPageInner
      lockedType="purchase"
      pageTitle="Purchase Invoices"
      pageDescription="Create and manage purchase invoices and receive stock into inventory."
    />
  );
}
