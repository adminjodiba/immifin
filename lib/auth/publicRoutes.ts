/**
 * Routes that do not require authentication (middleware).
 * Public exploration surfaces — landing, pricing, manual calculators, and
 * public Visa Bulletin search children (`/immigration/visa-bulletin/:category/:country`).
 * The Current Visa Bulletin Dashboard (`/immigration/visa-bulletin`) and
 * `GET /api/visa-bulletin` require login. Never use visa-bulletin(.*).
 */

export const PUBLIC_ROUTE_PATTERNS = [
  "/",
  "/landing-v2",
  "/landing-v3",
  "/landing-v7",
  "/immigration-v2",
  "/immigration-v3",
  "/immigration-v4",
  "/immigration-v4/green-card-wait-time",
  "/immigration-v4/citizenship-eligibility",
  "/immigration-v4/h1b-wage-level-estimator",
  "/immigration-v4/h1b-lottery-odds-calculator",
  "/immigration-v4/visa-stamping-wait-map",
  "/articles(.*)",
  "/pricing",
  "/life",
  "/about(.*)",
  "/contact(.*)",
  "/api/contact(.*)",
  "/privacy(.*)",
  "/terms(.*)",
  "/calculators(.*)",
  "/immigration/h1b-wage-level-estimator(.*)",
  "/immigration/h1b-lottery-odds-calculator(.*)",
  "/immigration/visa-stamping-wait-map(.*)",
  // Two-segment public search pages only: /immigration/visa-bulletin/{category}/{country}.
  // Do NOT use (.*) or a trailing-slash prefix — extra segments must stay denied.
  // The exact parent `/immigration/visa-bulletin` is a private product dashboard.
  "/immigration/visa-bulletin/:category/:country",
  "/api/visa-stamping-wait-times(.*)",
  "/api/check-priority-date(.*)",
  // Official H-1B worksite geography lookup. Same Free/public entitlement as
  // the existing H-1B calculator pages. Auth is not invented here.
  "/api/h1b/worksite-geography(.*)",
  // Official H-1B OFLC wage lookup. Same Free/public entitlement as
  // the existing H-1B calculator pages. Auth is not invented here.
  "/api/h1b/official-wage(.*)",
  // Official H-1B OFLC occupation search. Same Free/public entitlement as
  // the existing H-1B calculator pages. Auth is not invented here.
  "/api/h1b/official-occupations(.*)",
  // Official H-1B IMMIFIN estimate. Same Free/public entitlement as
  // the existing H-1B calculator pages. Auth is not invented here.
  "/api/h1b/official-estimate(.*)",
  "/login(.*)",
  "/signup(.*)",
  "/api/webhooks(.*)",
  // Intelligence Ask enforces auth inside the route so clients receive JSON 401
  // (not an HTML login redirect from middleware auth.protect).
  "/api/intelligence/ask(.*)",
  // Feedback submit enforces auth inside the route so clients receive JSON 401
  // (not an HTML login redirect from middleware auth.protect).
  "/api/feedback(.*)",
  // Calculator #1 saved-scenario and comparison APIs enforce Clerk auth plus
  // the Pro scenario-planning capability inside their route handlers. Keep
  // them outside middleware auth.protect so programmatic callers receive the
  // handlers' JSON 401/403 responses rather than Clerk's HTML route response.
  "/api/finance/take-home-pay-savings(.*)",
  // Calculator #2 State & Local Tax APIs enforce Public vs. Free/Pro/Power
  // tier rules inside their route handlers so callers receive clean JSON
  // 401/403 responses while Public SEO lookups remain anonymously usable.
  "/api/finance/state-local-tax(.*)",
  // Calculator #3 Salary & Location Comparison APIs enforce Public vs. Free/Pro/Power
  // tier rules and saved-scenario capabilities inside their route handlers so callers
  // receive clean JSON 401/403 responses while Public SEO comparisons remain usable.
  "/api/finance/salary-location-comparison(.*)",
  // Finance legal disclaimer API enforces Clerk auth inside the route handler
  // (`requireUser()`) so unauthenticated callers receive a JSON 401 rather than
  // a middleware redirect or HTML response.
  "/api/finance/legal/disclaimer(.*)",
  // Universal session disclaimer API enforces Clerk auth inside the route handler
  // (`requireAuthenticatedSession()`) so unauthenticated callers receive JSON 401
  // and signed-in users can acknowledge without a circular gate.
  "/api/legal/disclaimer(.*)",
  // Cron self-call; route authenticates with DAILY_SHEET_SYNC_SECRET.
  "/api/internal/daily-sheet-sync(.*)",
  "/sitemap.xml",
  "/robots.txt",
] as const;

function normalizePathname(path: string): string {
  return path.split("?")[0]?.split("#")[0] ?? path;
}

/** Exact Current Visa Bulletin Dashboard path (private product). Not a public-access flag. */
export function isPublicCurrentVisaBulletinPath(path: string): boolean {
  return normalizePathname(path) === "/immigration/visa-bulletin";
}

const PUBLIC_VISA_BULLETIN_SEARCH_PATH =
  /^\/immigration\/visa-bulletin\/[^/]+\/[^/]+\/?$/;

/**
 * Public Visa Bulletin search children — exactly two path segments.
 * `/immigration/visa-bulletin/eb2/india` is public; History/Movement are not.
 * Invalid slugs still match so Next.js `notFound()` can run.
 */
export function isPublicVisaBulletinSearchPath(path: string): boolean {
  return PUBLIC_VISA_BULLETIN_SEARCH_PATH.test(normalizePathname(path));
}

/** Manual immigration calculators and the calculators index (Free tier — BUSINESS_MODEL §13). */
export function isPublicCalculatorPath(path: string): boolean {
  const pathname = normalizePathname(path);
  return (
    pathname === "/calculators" ||
    pathname.startsWith("/calculators/") ||
    pathname === "/immigration/h1b-wage-level-estimator" ||
    pathname === "/immigration/h1b-lottery-odds-calculator" ||
    pathname === "/immigration/visa-stamping-wait-map"
  );
}

/**
 * Paths safe to navigate without sign-in from site chrome (header/footer).
 * Protected menus/submenus (everything except Home / About family) prompt login.
 * Middleware may still allow broader public exploration via PUBLIC_ROUTE_PATTERNS.
 */
export function isPublicLandingPath(path: string): boolean {
  const pathname = normalizePathname(path);
  return (
    pathname === "/" ||
    pathname === "" ||
    pathname === "/landing-v2" ||
    pathname === "/landing-v3" ||
    pathname === "/landing-v7" ||
    pathname === "/articles" ||
    pathname.startsWith("/articles/") ||
    pathname === "/life" ||
    pathname === "/about" ||
    pathname.startsWith("/about/") ||
    pathname === "/contact" ||
    pathname === "/privacy" ||
    pathname === "/terms" ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup")
  );
}

/** Whether a href should prompt login when the visitor is signed out. */
export function requiresAuthForNavigation(href: string): boolean {
  if (!href || href.startsWith("http") || href.startsWith("mailto:")) {
    return false;
  }

  return !isPublicLandingPath(href);
}
