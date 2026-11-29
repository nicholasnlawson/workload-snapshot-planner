// Every run uses this zone and frozen clock, so goldens do not depend on the machine.
export const TZ = "Europe/London";
export const FROZEN_ISO = "2026-11-02T09:00:00.000Z";
export const FROZEN_MS = Date.parse(FROZEN_ISO);
export const HOST_USER = "Test User";

process.env.TZ = TZ;
