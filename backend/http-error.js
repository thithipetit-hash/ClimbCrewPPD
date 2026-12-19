export function httpError(status, message, fields = undefined) {
  const error = new Error(message);
  error.status = status;
  if (fields) error.fields = fields;
  return error;
}

export function sendHttpError(res, error, fallbackMessage = "Erreur interne du serveur") {
  const requestedStatus = Number(error?.status ?? error?.statusCode);
  const status = requestedStatus >= 400 && requestedStatus <= 599
    ? requestedStatus
    : 500;
  const body = {
    error: status >= 500
      ? fallbackMessage
      : (error?.message || fallbackMessage),
  };
  if (error?.fields) body.fields = error.fields;
  return res.status(status).json(body);
}
