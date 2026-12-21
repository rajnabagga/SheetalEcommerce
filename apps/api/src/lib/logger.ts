import { pino } from "pino";

const levels = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
type LogLevel = (typeof levels)[number];
const configuredLevel = process.env.LOG_LEVEL;
const level: LogLevel =
  configuredLevel && levels.includes(configuredLevel as LogLevel)
    ? (configuredLevel as LogLevel)
    : "info";

export const logger = pino({
  level,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers['x-api-key']",
      "req.headers['x-csrf-token']",
      "res.headers['set-cookie']",
    ],
    censor: "[REDACTED]",
  },
});
