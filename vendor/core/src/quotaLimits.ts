/**
 * The per-tier quota defaults, shared by the backend, the CDK stack and the pricing pages.
 *
 * Overrides happen in the backend: Lambdas read env vars such as `FREE_PARSES_PER_MONTH`,
 * which the CDK stack fills from `cdk.json` context. The pricing copy uses these defaults
 * directly.
 */

export type Tier = "free" | "pro" | "team" | "enterprise";

/**
 * Limits server synths to paid plans when true. Lifted 2026-11-07. The sandbox
 * router's gate and the pricing copy read it; static docs cannot, so turning it
 * back on means repeating #2817's copy changes (file list in conventions.md).
 */
export const SERVER_SYNTHS_PAID_ONLY: boolean = false;

export interface TierLimits {
  parsesPerMonth: number;
  parsesPerHour: number;
  storedDiagrams: number;
  /**
   * CDK/Pulumi projects ArcSync synthesizes server-side. Metered apart from
   * `parsesPerMonth` because a sandbox synth costs about 100x a plain parse. Read by the
   * sandbox router, the only place that knows the project type.
   */
  serverSynthsPerMonth: number;
  costCapTenths: number; // tenths of a US cent; $5.00 = 5000
}

const PRO: TierLimits = {
  parsesPerMonth: 1000,
  parsesPerHour: 30,
  storedDiagrams: 100,
  serverSynthsPerMonth: 300,
  costCapTenths: 25_000, // $25/mo
};

export const DEFAULT_TIER_LIMITS: Record<Tier, TierLimits> = {
  free: {
    parsesPerMonth: 100,
    parsesPerHour: 10,
    storedDiagrams: 20,
    serverSynthsPerMonth: 10,
    costCapTenths: 1_000, // $1/mo
  },
  pro: PRO,
  // Per seat, not per org; `scaleForSeats` multiplies up from here. costCapTenths must
  // stay under a seat's $49 of revenue. It is pooled, so one member can freeze the whole org.
  team: {
    parsesPerMonth: 1000,
    parsesPerHour: 30,
    storedDiagrams: 100,
    serverSynthsPerMonth: 300,
    costCapTenths: 25_000, // $25/mo per seat
  },
  enterprise: PRO,
};

/**
 * Hourly burst is a rate limit, not a monthly budget, so it is capped rather than scaled
 * with seats: 20 seats at 30 an hour would let a runaway CI loop make 600.
 */
export const TEAM_BURST_CEILING = 200;

/**
 * The pooled limits for an org of `seats` seats, from a per-seat allowance.
 *
 * A seat count that is not a positive integer floors to 1, so a garbage value never makes a
 * quota infinite or zero.
 *
 * The `TEAM_BURST_CEILING` clamp applies even at one seat, so a `TEAM_PARSES_PER_HOUR`
 * override above the ceiling is silently clamped back down.
 */
export function scaleForSeats(perSeat: TierLimits, seats: number): TierLimits {
  const n = Number.isInteger(seats) && seats > 0 ? seats : 1;
  return {
    parsesPerMonth: perSeat.parsesPerMonth * n,
    parsesPerHour: Math.min(perSeat.parsesPerHour * n, TEAM_BURST_CEILING),
    storedDiagrams: perSeat.storedDiagrams * n,
    serverSynthsPerMonth: perSeat.serverSynthsPerMonth * n,
    costCapTenths: perSeat.costCapTenths * n,
  };
}
