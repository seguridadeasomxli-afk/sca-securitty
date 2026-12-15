/** Error de autorización (sin dependencias de Auth.js, para poder usarse en servicios y pruebas). */
export class ForbiddenError extends Error {
  constructor(message = "No tienes permiso para realizar esta acción.") {
    super(message);
    this.name = "ForbiddenError";
  }
}
