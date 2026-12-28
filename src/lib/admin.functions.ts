import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ORDER_STATUSES, PAYMENT_STATUSES } from "./tingkat";

// Every function runs as the signed-in staff member, so the database's admin-only
// rules decide what they can read or change.

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export const getAdminDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;

    const [{ data: isAdmin }, { data: profile }] = await Promise.all([
      supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
      supabase.from("profiles").select("full_name, email, avatar_url").eq("id", userId).maybeSingle(),
    ]);
    const me = {
      name: profile?.full_name ?? null,
      email: profile?.email ?? null,
      avatarUrl: profile?.avatar_url ?? null,
    };
    if (isAdmin !== true) return { isAdmin: false as const, me };

    const [ordersRes, requestsRes] = await Promise.all([
      supabase
        .from("tingkat_orders")
        .select(
          "id, order_number, pax, price_cents, delivery_address, postal_code, unit_number, delivery_instructions, status, created_at, customers(full_name, email, phone), payments(id, status)",
        )
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase
        .from("change_requests")
        .select(
          "id, message, status, created_at, tingkat_orders(order_number, customers(full_name, phone))",
        )
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    if (ordersRes.error || requestsRes.error) {
      console.error(
        "admin dashboard load failed",
        ordersRes.error?.message,
        requestsRes.error?.message,
      );
      throw new Error("Couldn't load the dashboard.");
    }

    const orders = ordersRes.data.map((o) => {
      const customer = one(o.customers);
      const payment = one(o.payments);
      return {
        id: o.id,
        orderNumber: o.order_number,
        pax: o.pax,
        priceCents: o.price_cents,
        address: o.delivery_address,
        postalCode: o.postal_code,
        unitNumber: o.unit_number,
        instructions: o.delivery_instructions,
        status: o.status,
        createdAt: o.created_at,
        customerName: customer?.full_name ?? "",
        customerEmail: customer?.email ?? "",
        customerPhone: customer?.phone ?? "",
        paymentId: payment?.id ?? null,
        paymentStatus: payment?.status ?? null,
      };
    });

    const changeRequests = requestsRes.data.map((r) => {
      const order = one(r.tingkat_orders);
      const customer = one(order?.customers);
      return {
        id: r.id,
        message: r.message,
        status: r.status,
        createdAt: r.created_at,
        orderNumber: order?.order_number ?? "",
        customerName: customer?.full_name ?? "",
        customerPhone: customer?.phone ?? "",
      };
    });

    return { isAdmin: true as const, me, orders, changeRequests };
  });

export const updateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ orderId: z.string().uuid(), status: z.enum(ORDER_STATUSES) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("tingkat_orders")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.orderId)
      .select("id");
    if (error || rows.length === 0) throw new Error("Couldn't update the order status.");
    return { ok: true };
  });

export const updatePaymentStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ paymentId: z.string().uuid(), status: z.enum(PAYMENT_STATUSES) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("payments")
      .update({
        status: data.status,
        paid_at: data.status === "PAID" ? new Date().toISOString() : null,
      })
      .eq("id", data.paymentId)
      .select("id");
    if (error || rows.length === 0) throw new Error("Couldn't update the payment status.");
    return { ok: true };
  });

export const setChangeRequestResolved = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), resolved: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("change_requests")
      .update({
        status: data.resolved ? "RESOLVED" : "OPEN",
        resolved_at: data.resolved ? new Date().toISOString() : null,
      })
      .eq("id", data.id)
      .select("id");
    if (error || rows.length === 0) throw new Error("Couldn't update the change request.");
    return { ok: true };
  });
