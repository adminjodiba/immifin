import {
  UNIVERSAL_DISCLAIMER_PATH,
  UNIVERSAL_DISCLAIMER_VERSION,
} from "@/lib/legal/universalDisclaimer";

export class AuthError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

export class LegalDisclaimerRequiredError extends AuthError {
  readonly code = "LEGAL_DISCLAIMER_REQUIRED" as const;
  readonly disclaimerVersion: string;
  readonly redirectTo: string;

  constructor(
    message = "Universal platform disclaimer acknowledgement is required for this session.",
    disclaimerVersion: string = UNIVERSAL_DISCLAIMER_VERSION,
    redirectTo: string = UNIVERSAL_DISCLAIMER_PATH,
  ) {
    super(message, 403);
    this.name = "LegalDisclaimerRequiredError";
    this.disclaimerVersion = disclaimerVersion;
    this.redirectTo = redirectTo;
  }
}

export function isAuthError(error: unknown): error is AuthError {
  return error instanceof AuthError;
}

export function isLegalDisclaimerRequiredError(
  error: unknown,
): error is LegalDisclaimerRequiredError {
  return error instanceof LegalDisclaimerRequiredError;
}
