import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { fetchConfirmation, placeOrderInDb, submitChangeRequestInDb } from "./orders.server";
import { changeRequestSchema, orderSchema } from "./tingkat";

// Public by design: customers order without an account. Inputs are validated here and
// again inside the database functions.

export const placeOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => orderSchema.parse(d))
  .handler(async ({ data }) => placeOrderInDb(data));

export const getOrderConfirmation = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ token: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => fetchConfirmation(data.token));

export const submitChangeRequest = createServerFn({ method: "POST" })
  .inputValidator((d) => changeRequestSchema.parse(d))
  .handler(async ({ data }) => ({ ok: await submitChangeRequestInDb(data) }));
