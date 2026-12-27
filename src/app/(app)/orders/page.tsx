import type { Metadata } from "next";
import Link from "next/link";
import { listOrders } from "@/commerce/orders";
import { OrderTracker } from "@/components/order-tracker";
import { currentUser } from "@/lib/http";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage() {
  const user = await currentUser();
  if (!user) return null;
  const orders = await listOrders(user, 20);
  return (
    <div className="page">
      <h1>Your orders</h1>
      {orders.length === 0 && <p>You have not ordered yet. <Link href="/">Ask Genie</Link> or <Link href="/restaurants">browse restaurants</Link>.</p>}
      {orders.map((order) => <OrderTracker key={order.order_id} orderId={order.order_id} initial={order} />)}
    </div>
  );
}
