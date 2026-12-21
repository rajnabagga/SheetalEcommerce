import { loadRuntimeConfig } from "../../config/env.js";
import { HttpError } from "../../lib/http-error.js";

const SHIPROCKET_API = "https://apiv2.shiprocket.in/v1/external";
const requestTimeoutMs = 15_000;

export type ShiprocketConfig = {
  email: string;
  password: string;
  pickupLocation: string;
  webhookToken?: string;
  returnWarehouse?: {
    id: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    address2?: string;
    city: string;
    state: string;
    pincode: string;
    country: string;
  };
};

type JsonRecord = Record<string, unknown>;

const objectValue = (value: unknown): JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};

const nonEmptyString = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

export class ShiprocketProvider {
  private token: string | null = null;
  private tokenExpiresAt = 0;

  constructor(
    private readonly config: ShiprocketConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async checkServiceability(input: {
    pickupPostcode: string;
    deliveryPostcode: string;
    weight: number;
    cod: boolean;
  }) {
    const query = new URLSearchParams({
      pickup_postcode: input.pickupPostcode,
      delivery_postcode: input.deliveryPostcode,
      weight: String(input.weight),
      cod: input.cod ? "1" : "0",
    });
    const payload = await this.request(`/courier/serviceability/?${query}`);
    const data = objectValue(payload.data);
    const companies = Array.isArray(data.available_courier_companies)
      ? data.available_courier_companies
      : [];
    return companies
      .map((entry) => {
        const company = objectValue(entry);
        return {
          courierCompanyId: Number(company.courier_company_id ?? company.id),
          name: nonEmptyString(company.courier_name) ?? "Unknown courier",
          rate: Number(company.rate ?? company.freight_charge ?? 0),
          estimatedDeliveryDays:
            nonEmptyString(company.estimated_delivery_days) ??
            nonEmptyString(company.etd) ??
            null,
          pickupAvailable: company.pickup_availability ?? null,
        };
      })
      .filter((company) => Number.isInteger(company.courierCompanyId));
  }

  async createForwardOrder(order: JsonRecord) {
    const payload = await this.request("/orders/create/adhoc", {
      method: "POST",
      body: JSON.stringify(order),
    });
    return this.parseShipmentIds(payload);
  }

  async createReturnOrder(order: JsonRecord) {
    const payload = await this.request("/orders/create/return", {
      method: "POST",
      body: JSON.stringify(order),
    });
    return this.parseShipmentIds(payload);
  }

  async findOrderByChannelOrderId(channelOrderId: string) {
    const query = new URLSearchParams({ search: channelOrderId });
    const payload = await this.request(`/orders?${query}`);
    const data = objectValue(payload).data;
    if (!Array.isArray(data)) return null;
    const order = data
      .map(objectValue)
      .find((entry) => entry.channel_order_id === channelOrderId);
    if (!order) return null;
    const shipments = Array.isArray(order.shipments) ? order.shipments : [];
    const shipmentId = objectValue(shipments[0]).id;
    if (order.id === undefined || shipmentId === undefined) return null;
    const result = { orderId: String(order.id), shipmentId: String(shipmentId) };
    if (!/^\d+$/.test(result.orderId) || !/^\d+$/.test(result.shipmentId)) return null;
    return result;
  }

  async assignAwb(shipmentId: string, courierCompanyId?: number) {
    const payload = await this.request("/courier/assign/awb", {
      method: "POST",
      body: JSON.stringify({
        shipment_id: Number(shipmentId),
        ...(courierCompanyId ? { courier_id: courierCompanyId } : {}),
      }),
    });
    const root = objectValue(payload);
    const response = objectValue(root.response);
    const data = objectValue(response.data);
    const awbCode = nonEmptyString(data.awb_code) ?? nonEmptyString(response.awb_code);
    if (!awbCode) {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_INVALID_RESPONSE",
        "Shiprocket did not return an AWB for the shipment.",
      );
    }
    return {
      awbCode,
      courierName:
        nonEmptyString(data.courier_name) ?? nonEmptyString(response.courier_name),
      courierCompanyId:
        Number(data.courier_company_id ?? response.courier_company_id) || null,
      etd: nonEmptyString(data.etd) ?? nonEmptyString(response.etd),
    };
  }

  async schedulePickup(shipmentId: string, pickupDate?: string) {
    const payload = await this.request("/courier/generate/pickup", {
      method: "POST",
      body: JSON.stringify({
        shipment_id: [Number(shipmentId)],
        ...(pickupDate ? { pickup_date: [pickupDate] } : {}),
      }),
    });
    const response = objectValue(objectValue(payload).response);
    return {
      scheduledAt: nonEmptyString(response.pickup_scheduled_date),
      pickupToken: nonEmptyString(response.pickup_token_number),
      status: Number(objectValue(payload).pickup_status),
    };
  }

  async trackByAwb(awb: string) {
    const payload = await this.request(`/courier/track/awb/${encodeURIComponent(awb)}`);
    const root = objectValue(payload);
    const data = objectValue(root.tracking_data ?? root.data);
    const shipmentTrack = Array.isArray(data.shipment_track)
      ? objectValue(data.shipment_track[0])
      : {};
    const activities = Array.isArray(data.shipment_track_activities)
      ? data.shipment_track_activities
      : Array.isArray(data.track_activities)
        ? data.track_activities
        : [];
    return {
      currentStatus:
        nonEmptyString(shipmentTrack.current_status) ??
        nonEmptyString(data.current_status) ??
        nonEmptyString(data.shipment_status),
      scans: activities.map((entry) => {
        const scan = objectValue(entry);
        return {
          status: nonEmptyString(scan.activity) ?? nonEmptyString(scan.status),
          description:
            nonEmptyString(scan.location) ?? nonEmptyString(scan.description),
          occurredAt: nonEmptyString(scan.date) ?? nonEmptyString(scan.timestamp),
        };
      }),
    };
  }

  async cancelShipment(input: { providerOrderId: string; awb?: string | null }) {
    if (!input.awb && !/^\d+$/.test(input.providerOrderId)) {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_INVALID_RESPONSE",
        "Shiprocket returned an invalid order identifier for cancellation.",
      );
    }
    const payload = input.awb
      ? await this.request("/orders/cancel/shipment/awbs", {
          method: "POST",
          body: JSON.stringify({ awbs: [input.awb] }),
        })
      : await this.request("/orders/cancel", {
          method: "POST",
          body: JSON.stringify({ ids: [Number(input.providerOrderId)] }),
        });
    return payload;
  }

  private parseShipmentIds(payload: unknown) {
    const root = objectValue(payload);
    const orderId = root.order_id;
    const shipmentId = root.shipment_id;
    if (
      orderId === undefined ||
      shipmentId === undefined ||
      !/^\d+$/.test(String(orderId)) ||
      !/^\d+$/.test(String(shipmentId))
    ) {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_INVALID_RESPONSE",
        "Shiprocket did not return order and shipment identifiers.",
      );
    }
    return {
      orderId: String(orderId),
      shipmentId: String(shipmentId),
    };
  }

  private async request(
    path: string,
    init: RequestInit = {},
    retryAuthentication = true,
  ): Promise<JsonRecord> {
    const token = await this.getToken();
    let response: Response;
    try {
      response = await this.fetcher(`${SHIPROCKET_API}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...init.headers,
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_UNAVAILABLE",
        "Shiprocket could not be reached. Retry after checking shipment status.",
      );
    }
    if (response.status === 401 && retryAuthentication) {
      this.token = null;
      this.tokenExpiresAt = 0;
      return this.request(path, init, false);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_INVALID_RESPONSE",
        "Shiprocket returned an invalid response.",
      );
    }
    const record = objectValue(payload);
    const embeddedStatus = Number(record.status);
    if (!response.ok || (embeddedStatus >= 400 && embeddedStatus < 600)) {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_REQUEST_FAILED",
        "Shiprocket rejected the shipping request.",
      );
    }
    return record;
  }

  private async getToken() {
    if (this.token && Date.now() < this.tokenExpiresAt) return this.token;
    let response: Response;
    try {
      response = await this.fetcher(`${SHIPROCKET_API}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: this.config.email,
          password: this.config.password,
        }),
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_UNAVAILABLE",
        "Shiprocket authentication could not be reached.",
      );
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_INVALID_RESPONSE",
        "Shiprocket authentication returned an invalid response.",
      );
    }
    const token = nonEmptyString(objectValue(payload).token);
    if (!response.ok || !token) {
      throw new HttpError(
        502,
        "SHIPPING_PROVIDER_AUTH_FAILED",
        "Shiprocket authentication failed. Verify the configured API user.",
      );
    }
    this.token = token;
    this.tokenExpiresAt = Date.now() + 9 * 24 * 60 * 60 * 1000;
    return token;
  }
}

let provider: ShiprocketProvider | null = null;

export function getShiprocketProvider() {
  if (provider) return provider;
  provider = new ShiprocketProvider(getShiprocketConfig());
  return provider;
}

export function getShiprocketConfig(): ShiprocketConfig {
  const values = loadRuntimeConfig();
  if (
    !values.SHIPROCKET_EMAIL ||
    !values.SHIPROCKET_PASSWORD ||
    !values.SHIPROCKET_PICKUP_LOCATION
  ) {
    throw new HttpError(
      503,
      "SHIPPING_NOT_CONFIGURED",
      "Shiprocket is not configured for this environment.",
    );
  }
  const warehouseName = values.SHIPROCKET_RETURN_WAREHOUSE_NAME;
  const warehouseId = values.SHIPROCKET_RETURN_WAREHOUSE_ID;
  const warehouseEmail = values.SHIPROCKET_RETURN_WAREHOUSE_EMAIL;
  const warehousePhone = values.SHIPROCKET_RETURN_WAREHOUSE_PHONE;
  const warehouseAddress = values.SHIPROCKET_RETURN_WAREHOUSE_ADDRESS;
  const warehouseCity = values.SHIPROCKET_RETURN_WAREHOUSE_CITY;
  const warehouseState = values.SHIPROCKET_RETURN_WAREHOUSE_STATE;
  const warehousePincode = values.SHIPROCKET_RETURN_WAREHOUSE_PINCODE;
  const returnWarehouse =
    warehouseName &&
    warehouseId &&
    warehouseEmail &&
    warehousePhone &&
    warehouseAddress &&
    warehouseCity &&
    warehouseState &&
    warehousePincode
      ? {
          name: warehouseName,
          id: warehouseId,
          email: warehouseEmail,
          phone: warehousePhone,
          address: warehouseAddress,
          address2: values.SHIPROCKET_RETURN_WAREHOUSE_ADDRESS_2,
          city: warehouseCity,
          state: warehouseState,
          pincode: warehousePincode,
          country: values.SHIPROCKET_RETURN_WAREHOUSE_COUNTRY,
        }
      : undefined;
  return {
    email: values.SHIPROCKET_EMAIL,
    password: values.SHIPROCKET_PASSWORD,
    pickupLocation: values.SHIPROCKET_PICKUP_LOCATION,
    webhookToken: values.SHIPROCKET_WEBHOOK_TOKEN,
    returnWarehouse,
  };
}
