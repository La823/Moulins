import PageShell from "@/components/admin/ui/PageShell";

// Every orders page (list, an order, new order, unfinished orders) on the
// shared redesigned shell: Inter on ivory.
export default function Layout({ children }) {
  return <PageShell>{children}</PageShell>;
}
