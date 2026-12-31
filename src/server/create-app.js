///////////////////////////////////////////////////////////////////////////
// Express application: middleware, static content, routes and error handling.
// Kept separate from app.js (which connects to MongoDB/ MQTT and listens) so
// the HTTP layer can be exercised in tests.
///////////////////////////////////////////////////////////////////////////
const path = require('path');
const http = require('http');
const express = require('express');
const session = require('express-session');
const favicon = require('serve-favicon');
const flash = require('connect-flash');
const morgan = require('morgan');
const { combinedRedacted } = require('../services/access-log');
const helmet = require('helmet');
const bodyParser = require('body-parser');
const { SitemapStream, streamToPromise } = require('sitemap');
const { createGzip } = require('zlib');
const passport = require('../loaders/passport');
const logger = require('../loaders/logger');
const { safeJson, sameOriginRequests } = require('../services/web-utils');
const deviceRulesBrowser = require('../services/device-rules-browser');
const help = require('../services/help');
const { icon } = require('../services/icons');
const { sameAddressCheck } = require('../services/proxy-check');
// PREVIEW_MODE=1 (services/preview.js)
const preview = require('../services/preview');
const {
  requestLanguage,
  languageAddress,
  applyLanguage,
  englishOnly,
} = require('../services/request-language');
const siteAddress = require('../services/site-address');
const i18n = require('../services/i18n');
const privacyNotice = require('../services/privacy-notice');

const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const INTERFACES_DIR = path.join(__dirname, '../interfaces');

// The pages load scripts, styles, fonts and images from this site only
// (Bootstrap is served by the app, and the help has no third-party script)

// Paths called by servers (Alexa Lambda, Google, Node-RED) rather than browsers
const API_PATHS = ['/api', '/auth/exchange'];

// Proxies trusted by default in production: one, the reverse proxy on the
// same host (nginx in the documented set-up)
const DEFAULT_TRUSTED_HOPS = 1;
// More proxy hops than any real set-up has; a larger count trusts nearly
// every address in X-Forwarded-For
const MAX_TRUSTED_HOPS = 10;

/**
 * Express's "trust proxy" setting from TRUST_PROXY: which proxies may set
 * X-Forwarded-For (and X-Forwarded-Proto), and so req.ip, which the rate
 * limiters count by, and req.secure, which secure cookies need. TRUST_PROXY
 * is a number of proxy hops in front of the app, or a comma-separated list
 * of proxy addresses and subnets (CIDR) or Express's names loopback,
 * linklocal and uniquelocal. Unset: one hop in production, none otherwise.
 * "true" (trust every proxy) is refused: any client could then choose the
 * address the rate limiters count by; so are more than MAX_TRUSTED_HOPS
 * hops and an empty list. Returns { value, problem }, where problem says
 * why TRUST_PROXY was not used, if it was not.
 */
function trustProxySetting(text, production) {
  const fallback = production ? DEFAULT_TRUSTED_HOPS : false;
  const value = typeof text === 'string' ? text.trim() : '';
  if (value === '') return { value: fallback };
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops <= MAX_TRUSTED_HOPS) return { value: hops };
    return {
      value: fallback,
      problem:
        'TRUST_PROXY is more than ' +
        MAX_TRUSTED_HOPS +
        ' proxies in front of the app',
    };
  }
  if (value.toLowerCase() === 'false') return { value: false };
  if (value.toLowerCase() === 'true') {
    return {
      value: fallback,
      problem:
        'TRUST_PROXY=true would let any client set its own address; use a number of proxies or their addresses',
    };
  }
  const list = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length === 0) {
    return { value: fallback, problem: 'TRUST_PROXY lists no proxies' };
  }
  try {
    // Express checks each address and subnet when the setting is made
    express().set('trust proxy', list);
  } catch (e) {
    return {
      value: fallback,
      problem: 'TRUST_PROXY is not a number or a list of addresses',
    };
  }
  return { value: list };
}

function headers() {
  return helmet({
    // Report-only first: the pages still use inline scripts and handlers
    contentSecurityPolicy: {
      useDefaults: false,
      reportOnly: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: false,
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // HSTS is set by the reverse proxy
    strictTransportSecurity: false,
  });
}

// The sitemap, gzipped: built once, by the first request; requests that
// arrive while it is being built wait for the same build
function buildSitemap() {
  const smStream = new SitemapStream({
    hostname: 'https://' + process.env.WEB_HOSTNAME + '/',
  });
  const pipeline = smStream.pipe(createGzip());
  const built = streamToPromise(pipeline);
  try {
    // Every language's address of a page, each listing all of them
    // (site-address.js): the same hreflang values as the pages' own links
    const all = i18n.LANGUAGES.map((l) => l.code);
    const page = (path, options, codes = all) => {
      const links = siteAddress
        .alternates(path, codes)
        .map((a) => ({ lang: a.hreflang, hreflang: a.hreflang, url: a.href }));
      for (const code of codes) {
        smStream.write(Object.assign({ url: siteAddress.absolute(code, path), links }, options));
      }
    };
    page('/', { changefreq: 'weekly', priority: 0.5 });
    page('/about', { changefreq: 'weekly', priority: 0.5 });
    // The help: its home, sections and articles (an article only in the
    // languages it is written in; elsewhere its English text points to
    // the English address)
    page('/help', { changefreq: 'weekly', priority: 0.6 });
    for (const section of help.sections('en')) {
      page('/help/' + section.id, { changefreq: 'weekly', priority: 0.5 });
      for (const article of section.articles) {
        const written = all.filter((code) => {
          const found = help.article(code, article.section, article.slug);
          return found && !found.fallback;
        });
        page(article.url, { changefreq: 'monthly', priority: 0.5 }, written);
      }
    }
    page('/login', { changefreq: 'monthly', priority: 0.3 });
    page('/new-user', { changefreq: 'monthly', priority: 0.3 });
    page('/privacy', { changefreq: 'monthly', priority: 0.3 });
    page('/tos', { changefreq: 'monthly', priority: 0.3 });
    smStream.end();
  } catch (e) {
    smStream.destroy();
    pipeline.destroy();
    built.catch(() => {});
    return Promise.reject(e);
  }
  return built;
}

function sitemapHandler() {
  let sitemap;
  return function (req, res) {
    // A failed build is tried again by the next request
    if (!sitemap) {
      sitemap = buildSitemap();
      sitemap.catch(() => (sitemap = undefined));
    }
    sitemap.then(
      (body) => {
        res.header('Content-Type', 'application/xml');
        res.header('Content-Encoding', 'gzip');
        res.send(body);
      },
      (e) => {
        logger.log('error', '[Sitemap] Building the sitemap failed: ' + e.message);
        res.status(500).end();
      }
    );
  };
}

/** Stamps req.receivedAt and req.receivedWall; counts the request when it ends. */
function requestTiming() {
  const metrics = require('../services/metrics');
  const { performance } = require('perf_hooks');
  return function (req, res, next) {
    req.receivedAt = performance.now();
    req.receivedWall = Date.now();
    res.once('finish', () => {
      metrics.httpRequest({
        method: req.method,
        route: metrics.routeOf(req),
        status: res.statusCode,
        seconds: (performance.now() - req.receivedAt) / 1000,
      });
    });
    next();
  };
}

/**
 * Build the Express app.
 * @param {object} options
 * @param {session.Store} options.sessionStore session store (Redis in production)
 * @param {string} options.cookieSecret session cookie secret
 */
function createApp({ sessionStore, cookieSecret }) {
  // Account deletion removes the account's sessions (services/sessions.js)
  require('../services/sessions').use(sessionStore);
  const app = express();
  const production = app.get('env') === 'production';
  app.disable('x-powered-by');
  // First of all: when the request reached the app (a monotonic clock, for
  // command times, and the wall clock, for the skill relay's header), and
  // one count and time per request for the internal metrics endpoint
  // (services/metrics.js: method, route template, status class only)
  app.use(requestTiming());
  // Preview mode: before everything else, so every answer (static files,
  // errors) is neither kept nor indexed, and server API paths get a 503
  if (preview.enabled()) app.use(preview.middleware());
  app.set('view engine', 'ejs');
  // Set EJS views template path
  app.set('views', path.join(INTERFACES_DIR, 'views/'));
  // Available to all views
  app.locals.safeJson = safeJson;
  // An icon from the site's sprite (services/icons.js), hidden from screen
  // readers: the text next to it names it
  app.locals.icon = icon;
  // Who sees the Admin menu and who has no My Devices (services/
  // admin-role.js)
  app.locals.isAdmin = require('../services/admin-role').isAdmin;
  app.locals.isOperator = require('../services/admin-role').isOperator;
  // A photo from static/images/photos (services/photos.js)
  app.locals.photo = require('../services/photos').photo;
  app.locals.photoPreload = require('../services/photos').preload;
  app.locals.HERO_SIZES = require('../services/photos').HERO_SIZES;
  // The site icon. Image files get a new name whenever they change (the CDN
  // keeps images for a long time whatever the headers say); /favicon.ico is
  // for browsers that ask for it without reading the page
  app.use(favicon(path.join(INTERFACES_DIR, 'static', 'favicon-v2.ico')));
  app.get('/manifest-v2.webmanifest', (req, res) => {
    res.type('application/manifest+json').send(
      JSON.stringify({
        name: process.env.BRAND,
        icons: [
          { src: '/static/icon-v2-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/static/icon-v2-512.png', sizes: '512x512', type: 'image/png' },
        ],
        theme_color: '#18191B',
        background_color: '#F3F2EF',
        display: 'browser',
      })
    );
  });
  // Configure logging
  // Combined format, without one-time codes (services/access-log.js)
  app.use(morgan(combinedRedacted(morgan), { stream: logger.stream }));
  app.use(headers());
  // Enable req.flash support
  app.use(flash());
  const trustProxy = trustProxySetting(process.env.TRUST_PROXY, production);
  if (trustProxy.problem) {
    logger.log(
      'error',
      '[App] ' + trustProxy.problem + ', using the default instead'
    );
  }
  if (production) {
    logger.log(
      'info',
      '[App] Production environment detected enabling secure cookies'
    );
  }
  if (trustProxy.value !== false) {
    logger.log(
      'info',
      '[App] Trusting proxies: ' + JSON.stringify(trustProxy.value)
    );
    app.set('trust proxy', trustProxy.value);
  }
  // A warning if every client address is the same private one (a proxy the
  // app does not trust, or Docker's userland proxy): counts only
  if (production) {
    app.use(
      sameAddressCheck({
        warn: (text) => logger.log('warn', '[App] ' + text),
      })
    );
  }
  app.use(
    session({
      store: sessionStore,
      saveUninitialized: false,
      secret: cookieSecret,
      resave: false,
      cookie: {
        secure: production,
        httpOnly: true,
        sameSite: 'lax',
        maxAge: SESSION_MAX_AGE_MS,
      },
    })
  );
  app.use(function (req, res, next) {
    if (!req.session) {
      return next(new Error('Internal Error'));
    }
    next(); // otherwise continue
  });
  // Browser requests that change state must come from this site
  app.use(
    sameOriginRequests({
      allowedHosts: process.env.WEB_HOSTNAME ? [process.env.WEB_HOSTNAME] : [],
      exemptPaths: API_PATHS,
    })
  );
  app.use(bodyParser.json());
  app.use(bodyParser.urlencoded({ extended: false }));
  // body-parser 2 leaves req.body undefined when no parser read the request
  // (no body, or another content type); the routes expect an object, as
  // body-parser 1 always set
  app.use(function (req, res, next) {
    if (req.body === undefined) req.body = {};
    next();
  });
  app.use(passport.initialize());
  app.use(passport.session());
  // The CSRF token: derived from the session ID with the session secret,
  // and shown on signed-in pages (services/csrf.js)
  const csrf = require('../services/csrf');
  app.use(csrf.keyedBy(cookieSecret));
  app.use(csrf.exposeToken);
  // Configure static content
  // The device rules the server applies, for the portal's device form
  app.get(deviceRulesBrowser.PATH, (req, res) => {
    res.type('application/javascript').send(deviceRulesBrowser.browserSource());
  });
  // Fonts and photos almost never change, so browsers and Cloudflare may keep
  // them: fonts for 30 days, photos for 7. A replaced font or photo needs a new
  // file name. Everything else is checked on each visit (max-age=0).
  app.use(
    '/static/fonts',
    express.static(path.join(INTERFACES_DIR, 'static', 'fonts'), { maxAge: '30d' })
  );
  app.use(
    '/static/images/photos',
    express.static(path.join(INTERFACES_DIR, 'static', 'images', 'photos'), { maxAge: '7d' })
  );
  app.use('/static', express.static(path.join(INTERFACES_DIR, 'static')));
  // Octicons, found from the package (not the working directory): the
  // pages no longer use them, but old e-mails and cached pages may
  const octicons = path.join(
    path.dirname(require.resolve('@primer/octicons')),
    'build'
  );
  app.use(
    '/static/octicons',
    express.static(octicons),
    express.static(path.join(octicons, 'svg'))
  );
  app.use(
    '/static/vendor/bootstrap',
    express.static(
      path.join(path.dirname(require.resolve('bootstrap/package.json')), 'dist')
    )
  );
  app.use(
    '/static/vendor/jquery',
    // jQuery 4 exports only its entry points; they are in the same dist folder
    express.static(path.dirname(require.resolve('jquery')))
  );
  // robots.txt: the same text the express-robots-txt package served
  // (preview mode: no crawling at all)
  const robotsTxt = (
    preview.enabled()
      ? ['User-agent: *', 'Disallow: /']
      : [
          'User-agent: *',
          'Crawl-delay: 5',
          'Sitemap: https://' + process.env.WEB_HOSTNAME + '/sitemap.xml',
        ]
  ).join('\n');
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').send(robotsTxt);
  });
  // Setup site map, based on example here: https://www.npmjs.com/package/sitemap#example-of-using-sitemapjs-with-express
  app.get('/sitemap.xml', sitemapHandler());
  // A page address with a language prefix ("/de/help") is routed as the
  // page without it, in that language (services/request-language.js)
  app.use(languageAddress());
  // The page's path, for the header to mark the current page
  app.use(function (req, res, next) {
    res.locals.navPath = req.path;
    next();
  });
  // The page's language (services/request-language.js); server-to-server
  // calls stay in English
  app.use(requestLanguage({ serverPaths: API_PATHS }));
  // The Privacy Policy's effective date, and whether this signed-in user has
  // still to see the notice about its change (services/privacy-notice.js)
  app.use(function (req, res, next) {
    res.locals.privacyEffective = privacyNotice.effectiveDate();
    res.locals.privacyNotice = privacyNotice.pending(req);
    next();
  });
  ///////////////////////////////////////////////////////////////////////////
  // Load Routes
  ///////////////////////////////////////////////////////////////////////////
  // Admin Interface (English): scheduled tasks and reports, then the rest
  // Every change from a signed-in session needs its CSRF token, on top of
  // the Origin/Referer check and the SameSite cookie, except the routes
  // that cannot carry it (csrf.EXEMPT)
  app.use(csrf.requireForChanges);
  app.use(
    '/admin',
    englishOnly(),
    require('../routes/admin-tasks'),
    require('../routes/admin-data-requests'),
    require('../routes/admin')
  );
  app.use('/auth', require('../routes/auth')); // OAuth endpoints
  app.use('/language', require('../routes/language')); // Language menus
  app.use('/help', require('../routes/help')); // Help articles
  app.use('/api/ghome', require('../routes/ghome')); // Google Home API
  app.use('/api/v1', require('../routes/alexa')); // Alexa API
  app.use('/', require('../routes/default'));
  ///////////////////////////////////////////////////////////////////////////
  // Error Handler
  ///////////////////////////////////////////////////////////////////////////
  // 404 Handler
  app.use(function (req, res, next) {
    const err = new Error('Not Found');
    err.status = 404;
    next(err);
  });
  // Error Handler: a page in the site's layout for browsers, a short text
  // for API callers; never the error's details or stack
  app.use(function (err, req, res, next) {
    // Already answered: Express ends the connection
    if (res.headersSent) return next(err);
    const status = errorStatus(err);
    if (status == 404) {
      logger.log(
        'warn',
        '[App] Not found: ' + err.status + ', path: ' + req.path
      );
    } else {
      logger.log(
        'error',
        '[App] Fall-back error handler, status code: ' +
          err.status +
          ', message: ' +
          err.message
      );
      logger.log('error', '[App] Fall-back error handler: ' + err);
    }
    // The status's standard text only: an error's own message can carry
    // details or parts of the request
    const text = http.STATUS_CODES[status] || 'Error';
    const plain = () => res.status(status).type('text/plain').send(text);
    const api = API_PATHS.some(
      (p) => req.path === p || req.path.startsWith(p + '/')
    );
    if (api || req.accepts(['html', 'json', 'text']) !== 'html') return plain();
    // Errors before the language middleware (a session store failure, say)
    applyLanguage(req, res);
    res.status(status);
    res.render(
      'pages/error',
      Object.assign(
        {
          user: req.user,
          brand: process.env.BRAND,
          status,
        },
        errorPage(status, req.t)
      ),
      (renderError, html) => {
        if (!renderError) return res.send(html);
        logger.log('error', '[App] Error page failed to render', {
          error: renderError.name,
        });
        plain();
      }
    );
  });
  return app;
}

// The status to answer with: the error's own 4xx or 5xx, otherwise 500
function errorStatus(err) {
  const status = Number(err && (err.status || err.statusCode));
  return Number.isInteger(status) && status >= 400 && status <= 599
    ? status
    : 500;
}

// What the error page says, in plain words, in the page's language
function errorPage(status, t) {
  const brand = process.env.BRAND;
  if (status === 429) {
    return {
      title: t('errors.tooMany.heading') + ' | ' + brand,
      heading: t('errors.tooMany.heading'),
      text: t('errors.tooMany.text'),
    };
  }
  if (status === 404) {
    return {
      title: t('errors.notFound.heading') + ' | ' + brand,
      heading: t('errors.notFound.heading'),
      text: t('errors.notFound.text'),
    };
  }
  if (status >= 500) {
    return {
      title: t('errors.server.heading') + ' | ' + brand,
      heading: t('errors.server.heading'),
      text: t('errors.server.text'),
    };
  }
  return {
    title: t('errors.other.title', { status }) + ' | ' + brand,
    heading: t('errors.other.heading'),
    text: t('errors.other.text', { status }),
  };
}

module.exports = createApp;
