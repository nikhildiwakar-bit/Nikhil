'use strict';
// Small declarative validator. Each rule returns the cleaned value or records a field error.
const { isValidDate } = require('./time');

class HttpError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; }
}

function validate(body, spec) {
  const out = {};
  const fields = {};
  const src = body && typeof body === 'object' ? body : {};
  for (const [key, rule] of Object.entries(spec)) {
    let v = src[key];
    const label = rule.label || key;
    if (typeof v === 'string' && rule.type !== 'password') v = v.trim();
    const empty = v === undefined || v === null || v === '';
    if (empty) {
      if (rule.required) fields[key] = `${label} is required.`;
      else out[key] = rule.default !== undefined ? rule.default : null;
      continue;
    }
    switch (rule.type) {
      case 'string':
      case 'password':
        if (typeof v !== 'string') { fields[key] = `${label} must be text.`; break; }
        if (rule.min && v.length < rule.min) { fields[key] = `${label} must be at least ${rule.min} characters.`; break; }
        if (rule.max && v.length > rule.max) { fields[key] = `${label} must be at most ${rule.max} characters.`; break; }
        if (rule.pattern && !rule.pattern.test(v)) { fields[key] = rule.patternMessage || `${label} is not valid.`; break; }
        out[key] = rule.lower ? v.toLowerCase() : v;
        break;
      case 'email':
        if (typeof v !== 'string' || v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { fields[key] = `${label} must be a valid email, e.g. name@company.com.`; break; }
        out[key] = v.toLowerCase();
        break;
      case 'int': {
        const n = typeof v === 'number' ? v : Number(v);
        if (!Number.isInteger(n)) { fields[key] = `${label} must be a whole number.`; break; }
        if (rule.min !== undefined && n < rule.min) { fields[key] = `${label} must be at least ${rule.min}.`; break; }
        if (rule.max !== undefined && n > rule.max) { fields[key] = `${label} must be at most ${rule.max}.`; break; }
        out[key] = n;
        break;
      }
      case 'bool':
        out[key] = v === true || v === 'true' || v === 1 || v === '1';
        break;
      case 'date':
        if (!isValidDate(v)) { fields[key] = `${label} must be a valid date (YYYY-MM-DD).`; break; }
        out[key] = v;
        break;
      case 'time':
        if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { fields[key] = `${label} must be a time like 09:30.`; break; }
        out[key] = v;
        break;
      case 'datetime': // local 'YYYY-MM-DDTHH:MM' in org timezone
        if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(v) || !isValidDate(v.slice(0, 10))) {
          fields[key] = `${label} must be a date and time like 2026-12-17T09:30.`; break;
        }
        out[key] = v;
        break;
      case 'enum':
        if (!rule.values.includes(v)) { fields[key] = `${label} must be one of: ${rule.values.join(', ')}.`; break; }
        out[key] = v;
        break;
      default:
        throw new Error(`Unknown rule type ${rule.type}`);
    }
  }
  if (Object.keys(fields).length) throw new HttpError(400, 'Please fix the highlighted fields.', fields);
  return out;
}

const USERNAME = {
  type: 'string', min: 3, max: 32, lower: true, pattern: /^[a-z0-9._-]+$/i,
  patternMessage: 'Username may use letters, digits, dot, underscore and hyphen only.', label: 'Username',
};

module.exports = { validate, HttpError, USERNAME };
