// throw this in a route to send { error } with a status code
class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const badRequest = (message, code = 'BAD_REQUEST') => new HttpError(400, message, code);
const unauthorized = (message = 'Please log in again.', code = 'UNAUTHORIZED') =>
  new HttpError(401, message, code);
const forbidden = (message = 'You are not allowed to do this.', code = 'FORBIDDEN') =>
  new HttpError(403, message, code);
const notFound = (message = 'Not found.', code = 'NOT_FOUND') => new HttpError(404, message, code);
const conflict = (message, code = 'CONFLICT') => new HttpError(409, message, code);

module.exports = { HttpError, badRequest, unauthorized, forbidden, notFound, conflict };
