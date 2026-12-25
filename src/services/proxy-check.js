///////////////////////////////////////////////////////////////////////////
// A start-up check of the client addresses the app sees (req.ip, which the
// rate limiters count by). Behind a proxy the app does not trust, or
// Docker's userland proxy (a published port with the proxy on), every
// request appears to come from the same private address, so every visitor
// shares one rate-limit count. After the first requests, if every one came
// from the same private or loopback address, a warning says so once.
// Counts only: the address is not logged.
///////////////////////////////////////////////////////////////////////////
const net = require('net');

// How many requests to look at before deciding
const CHECK_AFTER_REQUESTS = 200;

const PRIVATE = new net.BlockList();
PRIVATE.addSubnet('10.0.0.0', 8);
PRIVATE.addSubnet('172.16.0.0', 12);
PRIVATE.addSubnet('192.168.0.0', 16);
PRIVATE.addSubnet('100.64.0.0', 10); // shared address space (carrier NAT)
PRIVATE.addSubnet('127.0.0.0', 8);
PRIVATE.addSubnet('169.254.0.0', 16);
PRIVATE.addSubnet('fc00::', 7, 'ipv6');
PRIVATE.addSubnet('fe80::', 10, 'ipv6');
PRIVATE.addAddress('::1', 'ipv6');

/** Whether address (as req.ip gives it) is private, loopback or link-local. */
function isPrivateAddress(address) {
  if (typeof address !== 'string' || address === '') return false;
  // An IPv4 client on a dual-stack socket: ::ffff:172.17.0.1
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return PRIVATE.check(mapped[1], 'ipv4');
  const family = net.isIP(address);
  if (family === 4) return PRIVATE.check(address, 'ipv4');
  if (family === 6) return PRIVATE.check(address, 'ipv6');
  return false;
}

/**
 * Middleware that looks at the first `after` requests' client addresses
 * and calls warn(text) once if they were all the same private address.
 * It does nothing more once it has decided.
 */
function sameAddressCheck({ after = CHECK_AFTER_REQUESTS, warn }) {
  let seen = 0;
  let first;
  let done = false;
  return function checkClientAddresses(req, res, next) {
    if (!done) {
      const address = req.ip;
      if (seen === 0) first = address;
      seen += 1;
      if (address !== first || !isPrivateAddress(address)) {
        done = true;
        first = undefined;
      } else if (seen >= after) {
        done = true;
        first = undefined;
        warn(
          'The first ' +
            after +
            ' requests all came from one private address, so every visitor shares one rate-limit count. ' +
            "The app is probably seeing a proxy's address rather than the visitors' (an untrusted reverse proxy, " +
            "or Docker's userland proxy on a published port): see TRUST_PROXY in .env.template"
        );
      }
    }
    next();
  };
}

module.exports = { sameAddressCheck, isPrivateAddress, CHECK_AFTER_REQUESTS };
