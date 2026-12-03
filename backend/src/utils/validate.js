// Input checks. don't trust what the app sends:
// convert to the right type and check limits before using it in a query.
const { isValidObjectId } = require('mongoose');
const { badRequest } = require('./httpError');

function text(value, { field, required = false, min = 0, max = 500, fallback = '' } = {}) {
  if (value === undefined || value === null) {
    if (required) throw badRequest(`${field} is required.`);
    return fallback;
  }
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw badRequest(`${field} must be text.`);
  }
  const clean = String(value).trim();
  if (required && clean.length === 0) throw badRequest(`${field} cannot be empty.`);
  if (clean.length < min) throw badRequest(`${field} must be at least ${min} characters.`);
  if (clean.length > max) throw badRequest(`${field} must be at most ${max} characters.`);
  return clean;
}

function number(value, { field, required = false, min = -Infinity, max = Infinity, fallback = 0 } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest(`${field} is required.`);
    return fallback;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw badRequest(`${field} must be a number.`);
  if (n < min || n > max) throw badRequest(`${field} must be between ${min} and ${max}.`);
  return n;
}

function bool(value, { field, fallback = false } = {}) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') throw badRequest(`${field} must be true or false.`);
  return value;
}

function oneOf(value, allowed, { field, fallback } = {}) {
  if ((value === undefined || value === null) && fallback !== undefined) return fallback;
  if (!allowed.includes(value)) throw badRequest(`${field} must be one of: ${allowed.join(', ')}.`);
  return value;
}

function objectId(value, field = 'id') {
  if (!isValidObjectId(value) || typeof value !== 'string') throw badRequest(`Invalid ${field}.`);
  return value;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function email(value) {
  const clean = text(value, { field: 'Email', required: true, max: 254 }).toLowerCase();
  if (!EMAIL_PATTERN.test(clean)) {
    throw badRequest('Please enter a valid email address (for example, name@company.com).');
  }
  return clean;
}

function dateKey(value, field = 'dateKey') {
  const clean = text(value, { field, required: true, max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean) || Number.isNaN(Date.parse(clean))) {
    throw badRequest(`${field} must look like 2026-11-30.`);
  }
  return clean;
}

module.exports = { text, number, bool, oneOf, objectId, email, dateKey };
