'use strict';
///////////////////////////////////////////////////////////////////////////
// Command-line handling shared by the maintenance scripts. Strict, so a
// mistake stops the script before it connects to MongoDB instead of
// widening what it does: unknown options, repeated options, options with a
// missing or empty value and values of the wrong form are refused. Node 16
// has no util.parseArgs, hence this module.
//
// Messages name the option, never the value given, so an id or a path
// typed by mistake is not repeated in terminal logs.
///////////////////////////////////////////////////////////////////////////

class UsageError extends Error {}

// A MongoDB ObjectId as 24 hexadecimal characters
const ACCOUNT_ID = /^[0-9a-fA-F]{24}$/;
const isAccountId = (value) =>
  typeof value === 'string' && ACCOUNT_ID.test(value);

// Value types: each checks a string and returns the parsed value, or
// throws a UsageError naming the option
const TYPES = {
  accountId(name, value) {
    if (!isAccountId(value))
      throw new UsageError(
        name + ' takes an account id (24 hexadecimal characters)'
      );
    return value.toLowerCase();
  },
  positiveInteger(name, value) {
    if (!/^[0-9]+$/.test(value) || Number(value) < 1 || Number(value) > 1e6)
      throw new UsageError(name + ' takes a whole number from 1 to 1000000');
    return Number(value);
  },
  positiveNumber(name, value) {
    const n = Number(value);
    if (!/^[0-9]*\.?[0-9]+$/.test(value) || !(n > 0) || n > 1000)
      throw new UsageError(name + ' takes a number above 0, up to 1000');
    return n;
  },
  // A username or email address: one line, at most 254 characters
  text(name, value) {
    if (value.length > 254 || /[\x00-\x1f\x7f]/.test(value))
      throw new UsageError(name + ' takes one line of up to 254 characters');
    return value;
  },
  file(name, value) {
    if (value.includes('\0')) throw new UsageError(name + ' takes a file name');
    return value;
  },
};

/**
 * Parse argv (process.argv.slice(2)) against spec:
 *   { flags: ['--apply', ...], options: { '--account': 'accountId', ... } }
 * Options take a value as the next argument or after "=". Returns an
 * object keyed by option name without the dashes ('--apply' -> apply);
 * flags absent are false, options absent are undefined. Throws UsageError.
 */
function parseArgs(argv, spec) {
  const flags = spec.flags || [];
  const options = spec.options || {};
  const out = {};
  const key = (name) => name.slice(2);
  flags.forEach((name) => {
    out[key(name)] = false;
  });
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (typeof arg !== 'string' || !arg.startsWith('--') || arg === '--') {
      throw new UsageError('unexpected argument (options start with --)');
    }
    const eq = arg.indexOf('=');
    const name = eq > -1 ? arg.slice(0, eq) : arg;
    if (!flags.includes(name) && !(name in options)) {
      throw new UsageError('unknown option');
    }
    if (seen.has(name)) throw new UsageError(name + ' is given more than once');
    seen.add(name);
    if (flags.includes(name)) {
      if (eq > -1) throw new UsageError(name + ' takes no value');
      out[key(name)] = true;
      continue;
    }
    let value;
    if (eq > -1) value = arg.slice(eq + 1);
    else {
      value = argv[i + 1];
      // A following option is not a value: "--account --apply" is a
      // missing account id, not an account id
      if (value === undefined || value.startsWith('--'))
        throw new UsageError(name + ' needs a value');
      i += 1;
    }
    if (value.trim() === '') throw new UsageError(name + ' needs a value');
    out[key(name)] = TYPES[options[name]](name, value);
  }
  return out;
}

/**
 * A line for an error that ended a script: the message of our own errors
 * (UsageError, or an error with operatorMessage set, whose messages never
 * hold ids or values), else a category only. Database and file errors can
 * carry ids, values, paths or connection details, so their text is not
 * printed.
 */
function errorLine(e) {
  if (e instanceof UsageError) return 'Usage error: ' + e.message;
  if (e && e.operatorMessage) return 'Failed: ' + e.message;
  const name = String((e && e.name) || '');
  if (/^Mongo|^Mongoose|^MongooseServerSelection/.test(name))
    return 'Failed: database error (' + name + ')';
  if (e && typeof e.code === 'string' && /^E[A-Z]+$/.test(e.code))
    return 'Failed: file or system error (' + e.code + ')';
  return 'Failed: unexpected error (' + (name || 'unknown') + ')';
}

module.exports = { UsageError, parseArgs, isAccountId, errorLine };
