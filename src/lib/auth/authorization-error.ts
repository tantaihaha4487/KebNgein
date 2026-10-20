export class AuthorizationError extends Error {
  constructor(message: string, public status: 401 | 403 | 404 = 401) {
    super(message);
    this.name = "AuthorizationError";
  }
}
