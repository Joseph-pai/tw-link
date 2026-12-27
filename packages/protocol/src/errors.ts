export const ErrorCodes = {
  BAD_REQUEST: "BAD_REQUEST",
  UNAUTHORIZED: "UNAUTHORIZED",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  EMAIL_EXISTS: "EMAIL_EXISTS",
  PRIVATE_KEY_FORBIDDEN: "PRIVATE_KEY_FORBIDDEN",
  DEVICE_REVOKED: "DEVICE_REVOKED",
  INVALID_PLATFORM_ROLE: "INVALID_PLATFORM_ROLE",
  ROLE_LOCKED_WHILE_PAIRED: "ROLE_LOCKED_WHILE_PAIRED",
  SELF_PAIRING: "SELF_PAIRING",
  ALREADY_PAIRED_CONTROLLER: "ALREADY_PAIRED_CONTROLLER",
  HOST_BUSY: "HOST_BUSY",
  INVALID_STATE: "INVALID_STATE",
  HOST_OFFLINE: "HOST_OFFLINE",
  PAIRING_NOT_ACTIVE: "PAIRING_NOT_ACTIVE",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export class ProtocolError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, status: number, message: string) {
    super(message);
    this.name = "ProtocolError";
    this.code = code;
    this.status = status;
  }
}
