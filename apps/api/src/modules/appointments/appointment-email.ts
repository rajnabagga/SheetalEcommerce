import type { Appointment } from "@prisma/client";
import { z } from "zod";
import { sendTransactionalEmail } from "../../lib/email.js";
import { brandedEmail, emailTextHtml } from "../../lib/email-template.js";
import { HttpError } from "../../lib/http-error.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";

export type AppointmentEmailKind = "admin" | "customer";

function message(appointment: Appointment, kind: AppointmentEmailKind) {
  if (kind === "admin") {
    return {
      subject: "New customization appointment request",
      text: [
        "A customization appointment request was submitted. View it in Admin > Appointments.",
        `Reference: ${appointment.id}`,
        `Name: ${appointment.name}`,
        `Email: ${appointment.email}`,
        `Contact: ${appointment.contact}`,
        `Address: ${appointment.address}`,
        `City: ${appointment.city}`,
        `Pincode: ${appointment.pincode}`,
        `Requirement: ${appointment.requirement || "Not provided"}`,
      ].join("\n\n"),
    };
  }
  const accepted = appointment.status === "ACCEPTED";
  return {
    subject: `Your appointment request has been ${accepted ? "accepted" : "rejected"}`,
    text: [
      `Hello ${appointment.name},`,
      accepted
        ? "Your customization appointment request has been accepted. Our team will contact you to arrange the appointment details."
        : "Unfortunately, we are unable to accept your customization appointment request at this time. Please contact us if you would like to discuss another request.",
      `Reference: ${appointment.id}`,
      "Studio By Sheetal",
    ].join("\n\n"),
  };
}

export async function deliverAppointmentEmail(
  id: string,
  kind: AppointmentEmailKind,
  retry = false,
) {
  let appointment = await prisma.appointment.findUniqueOrThrow({ where: { id } });
  const statusField = kind === "admin" ? "adminEmailStatus" : "customerEmailStatus";
  const errorField = kind === "admin" ? "adminEmailError" : "customerEmailError";
  if (appointment[statusField] === "SENT") return appointment;
  if (kind === "customer" && appointment.status === "PENDING") {
    throw new HttpError(
      409,
      "APPOINTMENT_NOT_DECIDED",
      "Review the appointment before emailing the customer.",
    );
  }
  const inProgress = appointment[errorField] === "EMAIL_DELIVERY_IN_PROGRESS";
  if (!retry && appointment[errorField] === "EMAIL_DELIVERY_UNKNOWN")
    return appointment;
  if (
    inProgress &&
    (!retry || appointment.updatedAt.getTime() > Date.now() - 120_000)
  ) {
    return appointment;
  }
  if (process.env.EMAIL_PROVIDER === "gmail" || inProgress) {
    // SMTP has no provider idempotency key. Claim once across API processes and
    // require an explicit retry for failures or an interrupted delivery.
    if (!retry && appointment[statusField] === "FAILED") return appointment;
    const claimed = await prisma.appointment.updateMany({
      where: {
        id,
        [statusField]: appointment[statusField],
        [errorField]: appointment[errorField],
        updatedAt: appointment.updatedAt,
      },
      data: { [statusField]: "QUEUED", [errorField]: "EMAIL_DELIVERY_IN_PROGRESS" },
    });
    if (!claimed.count) return prisma.appointment.findUniqueOrThrow({ where: { id } });
    appointment = await prisma.appointment.findUniqueOrThrow({ where: { id } });
  }
  try {
    if (kind === "admin" && !appointment.adminEmailRecipient) {
      const recipient = z.email().safeParse(process.env.APPOINTMENTS_ADMIN_EMAIL);
      if (!recipient.success) {
        throw new HttpError(
          503,
          "APPOINTMENTS_EMAIL_NOT_CONFIGURED",
          "Configure APPOINTMENTS_ADMIN_EMAIL to send admin appointment emails.",
        );
      }
      // Keep retries addressed to the same inbox, including concurrent attempts.
      await prisma.appointment.updateMany({
        where: { id, adminEmailRecipient: null },
        data: { adminEmailRecipient: recipient.data },
      });
      appointment = await prisma.appointment.findUniqueOrThrow({ where: { id } });
    }
    const recipient =
      kind === "admin" ? appointment.adminEmailRecipient : appointment.email;
    if (!recipient) {
      throw new HttpError(
        503,
        "APPOINTMENTS_EMAIL_NOT_CONFIGURED",
        "The appointment email recipient is not configured.",
      );
    }
    const content = message(appointment, kind);
    const template = await brandedEmail({
      title: content.subject,
      bodyHtml: emailTextHtml(content.text),
    });
    await sendTransactionalEmail({
      to: recipient,
      ...content,
      ...template,
      idempotencyKey: `appointment/${id}/${kind === "admin" ? "request" : appointment.status}`,
    });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    logger.error(
      { err: error, appointmentId: id, kind },
      "Appointment saved but email delivery failed.",
    );
    await prisma.appointment.updateMany({
      where: { id, [statusField]: { not: "SENT" } },
      data: {
        [statusField]: "FAILED",
        [errorField]: error.code,
      },
    });
    return prisma.appointment.findUniqueOrThrow({ where: { id } });
  }
  return prisma.appointment.update({
    where: { id },
    data: { [statusField]: "SENT", [errorField]: null },
  });
}
