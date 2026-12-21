import assert from "node:assert/strict";
import { test } from "node:test";
import type { Appointment } from "@prisma/client";
import nodemailer from "nodemailer";
import { prisma } from "../../lib/prisma.js";
import { deliverAppointmentEmail } from "./appointment-email.js";

test("Gmail appointment sends are claimed atomically and uncertain deliveries need an explicit retry", async () => {
  const keys = ["EMAIL_PROVIDER", "GMAIL_USER", "GMAIL_APP_PASSWORD"] as const;
  const env = new Map(keys.map((key) => [key, process.env[key]]));
  const original = {
    find: prisma.appointment.findUniqueOrThrow,
    update: prisma.appointment.update,
    updateMany: prisma.appointment.updateMany,
    transport: nodemailer.createTransport,
  };
  let appointment: Appointment = {
    id: "11111111-1111-4111-8111-111111111111",
    submissionKey: "22222222-2222-4222-8222-222222222222",
    name: "<Test>",
    email: "customer@example.invalid",
    contact: "9876543210",
    address: "123 Example Street",
    city: "Test City",
    pincode: "121003",
    requirement: "",
    status: "ACCEPTED",
    decidedAt: new Date(),
    adminEmailRecipient: "admin@example.invalid",
    adminEmailStatus: "SENT",
    adminEmailError: null,
    customerEmailStatus: "QUEUED",
    customerEmailError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  let sends = 0;
  let html = "";
  let fail = true;
  let release!: () => void;
  let started!: () => void;
  const began = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pause = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    Object.assign(process.env, {
      EMAIL_PROVIDER: "gmail",
      GMAIL_USER: "store@example.invalid",
      GMAIL_APP_PASSWORD: "fakepassword",
    });
    Reflect.set(prisma.appointment, "findUniqueOrThrow", async () => ({
      ...appointment,
    }));
    Reflect.set(
      prisma.appointment,
      "updateMany",
      async ({
        where,
        data,
      }: {
        where: Omit<Partial<Appointment>, "customerEmailStatus"> & {
          customerEmailStatus?: Appointment["customerEmailStatus"] | { not: string };
        };
        data: Partial<Appointment>;
      }) => {
        if (
          where.updatedAt &&
          where.updatedAt.getTime() !== appointment.updatedAt.getTime()
        )
          return { count: 0 };
        if (
          "customerEmailError" in where &&
          where.customerEmailError !== appointment.customerEmailError
        )
          return { count: 0 };
        if (
          typeof where.customerEmailStatus === "string" &&
          where.customerEmailStatus !== appointment.customerEmailStatus
        )
          return { count: 0 };
        if (
          where.customerEmailStatus &&
          typeof where.customerEmailStatus === "object" &&
          where.customerEmailStatus.not === appointment.customerEmailStatus
        )
          return { count: 0 };
        appointment = {
          ...appointment,
          ...data,
          updatedAt: new Date(appointment.updatedAt.getTime() + 1),
        };
        return { count: 1 };
      },
    );
    Reflect.set(
      prisma.appointment,
      "update",
      async ({ data }: { data: Partial<Appointment> }) => {
        appointment = {
          ...appointment,
          ...data,
          updatedAt: new Date(appointment.updatedAt.getTime() + 1),
        };
        return { ...appointment };
      },
    );
    Reflect.set(nodemailer, "createTransport", () => ({
      async sendMail(message: { html: string }) {
        html = message.html;
        sends++;
        if (sends === 1) {
          started();
          await pause;
        }
        if (fail) throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
        return { accepted: ["customer@example.invalid"], rejected: [] };
      },
      close() {},
    }));

    const first = deliverAppointmentEmail(appointment.id, "customer");
    await began;
    const concurrent = await deliverAppointmentEmail(appointment.id, "customer", true);
    assert.equal(concurrent.customerEmailError, "EMAIL_DELIVERY_IN_PROGRESS");
    assert.equal(sends, 1);
    release();
    assert.equal((await first).customerEmailError, "EMAIL_DELIVERY_UNKNOWN");
    assert.equal(
      (await deliverAppointmentEmail(appointment.id, "customer")).customerEmailStatus,
      "FAILED",
    );
    assert.equal(sends, 1, "An automatic retry must not duplicate uncertain email.");
    fail = false;
    const retried = await deliverAppointmentEmail(appointment.id, "customer", true);
    assert.equal(retried.customerEmailStatus, "SENT");
    assert.equal(retried.customerEmailError, null);
    assert.equal(sends, 2);
    assert.match(html, /src="cid:sheetal-newsletter-logo"/);
    assert.match(html, /Hello &lt;Test&gt;/);
    assert.match(html, /Your customization appointment request has been accepted/);
    await deliverAppointmentEmail(appointment.id, "customer", true);
    assert.equal(sends, 2);

    appointment = {
      ...appointment,
      customerEmailStatus: "QUEUED",
      customerEmailError: "EMAIL_DELIVERY_IN_PROGRESS",
      updatedAt: new Date(),
    };
    await deliverAppointmentEmail(appointment.id, "customer", true);
    assert.equal(sends, 2, "An active claim cannot be retried.");
    appointment = { ...appointment, updatedAt: new Date(Date.now() - 121_000) };
    assert.equal(
      (await deliverAppointmentEmail(appointment.id, "customer", true))
        .customerEmailStatus,
      "SENT",
    );
    assert.equal(sends, 3);
  } finally {
    Reflect.set(prisma.appointment, "findUniqueOrThrow", original.find);
    Reflect.set(prisma.appointment, "update", original.update);
    Reflect.set(prisma.appointment, "updateMany", original.updateMany);
    Reflect.set(nodemailer, "createTransport", original.transport);
    for (const [key, value] of env) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
