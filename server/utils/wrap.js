/**
 * Forwards anything an async handler throws to the error middleware. Express 5 does
 * this for returned promises too; wrap() keeps it true whatever the version.
 */
export function wrap(handler) {
  return function wrapped(req, res, next) {
    try {
      return Promise.resolve(handler(req, res, next)).catch(next);
    } catch (err) {
      return next(err);
    }
  };
}
