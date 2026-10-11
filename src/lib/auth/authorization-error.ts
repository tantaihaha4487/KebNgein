export class AuthorizationError extends Error {
  constructor(message: string, public status: 401 | 403 = 401) {
    super(message);
    this.name = "AuthorizationError";
  }
}
