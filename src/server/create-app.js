///////////////////////////////////////////////////////////////////////////
// Express application: middleware, static content, routes and error handling.
// Kept separate from app.js (which connects to MongoDB/ MQTT and listens) so
// the HTTP layer can be exercised in tests.
///////////////////////////////////////////////////////////////////////////
const path = require('path');
const express = require('express');
const session = require('express-session');
const favicon = require('serve-favicon');
const flash = require('connect-flash');
const morgan = require('morgan');
const helmet = require('helmet');
const bodyParser = require('body-parser');
const { SitemapStream, streamToPromise } = require('sitemap');
const { createGzip } = require('zlib');
const passport = require('../loaders/passport');
const logger = require('../loaders/logger');
const { safeJson, sameOriginRequests } = require('../services/web-utils');
const deviceRulesBrowser = require('../services/device-rules-browser');

const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const INTERFACES_DIR = path.join(__dirname, '../interfaces');

// Third-party origins the pages load scripts, styles, fonts and images from
const CDN_ORIGINS = ['https://cdn.jsdelivr.net', 'https://cdn.rawgit.com'];
const GOOGLE_TRANSLATE_ORIGINS = [
  'https://translate.google.com',
  'https://translate.googleapis.com',
  'https://translate-pa.googleapis.com',
  'https://www.gstatic.com',
  'https://www.google.com',
];

// Paths called by servers (Alexa Lambda, Google, Node-RED) rather than browsers
const API_PATHS = ['/api', '/auth/exchange'];

function headers() {
  return helmet({
    // Report-only first: the pages still use inline scripts and handlers
    contentSecurityPolicy: {
      useDefaults: false,
      reportOnly: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"].concat(
          CDN_ORIGINS,
          GOOGLE_TRANSLATE_ORIGINS
        ),
        styleSrc: ["'self'", "'unsafe-inline'"].concat(
          CDN_ORIGINS,
          GOOGLE_TRANSLATE_ORIGINS
        ),
        imgSrc: ["'self'", 'data:'].concat(GOOGLE_TRANSLATE_ORIGINS),
        fontSrc: ["'self'", 'data:'].concat(CDN_ORIGINS),
        connectSrc: ["'self'"].concat(GOOGLE_TRANSLATE_ORIGINS),
        frameSrc: ["'self'"].concat(GOOGLE_TRANSLATE_ORIGINS),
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

function sitemapHandler() {
  let sitemap;
  return function (req, res) {
    res.header('Content-Type', 'application/xml');
    res.header('Content-Encoding', 'gzip');
    // if we have a cached entry send it
    if (sitemap) {
      res.send(sitemap);
      return;
    }
    try {
      const smStream = new SitemapStream({
        hostname: 'https://' + process.env.WEB_HOSTNAME + '/',
      });
      const pipeline = smStream.pipe(createGzip());
      smStream.write({ url: '/', changefreq: 'weekly', priority: 0.5 });
      smStream.write({ url: '/about/', changefreq: 'weekly', priority: 0.5 });
      smStream.write({ url: '/docs', changefreq: 'weekly', priority: 0.5 });
      smStream.write({ url: '/login/', changefreq: 'monthly', priority: 0.3 });
      smStream.write({
        url: '/new-user/',
        changefreq: 'monthly',
        priority: 0.3,
      });
      smStream.write({
        url: '/privacy/',
        changefreq: 'monthly',
        priority: 0.3,
      });
      smStream.write({ url: '/tos/', changefreq: 'monthly', priority: 0.3 });
      smStream.end();
      // cache the response
      streamToPromise(pipeline).then((sm) => (sitemap = sm));
      // stream the response
      pipeline.pipe(res).on('error', (e) => {
        throw e;
      });
    } catch (e) {
      console.error(e);
      res.status(500).end();
    }
  };
}

/**
 * Build the Express app.
 * @param {object} options
 * @param {session.Store} options.sessionStore session store (Redis in production)
 * @param {string} options.cookieSecret session cookie secret
 */
function createApp({ sessionStore, cookieSecret }) {
  const app = express();
  const production = app.get('env') === 'production';
  app.disable('x-powered-by');
  app.set('view engine', 'ejs');
  // Set EJS views template path
  app.set('views', path.join(INTERFACES_DIR, 'views/'));
  // Available to all views
  app.locals.safeJson = safeJson;
  // Configure favicon
  app.use(favicon(path.join(INTERFACES_DIR, 'static', 'favicon.ico')));
  // Configure logging
  app.use(morgan('combined', { stream: logger.stream }));
  app.use(headers());
  // Enable req.flash support
  app.use(flash());
  if (production) {
    logger.log(
      'info',
      '[App] Production environment detected enabling trust proxy/ secure cookies'
    );
    app.enable('trust proxy');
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
  // Configure static content
  // The device rules the server applies, for the portal's device form
  app.get(deviceRulesBrowser.PATH, (req, res) => {
    res.type('application/javascript').send(deviceRulesBrowser.browserSource());
  });
  app.use('/static', express.static(path.join(INTERFACES_DIR, 'static')));
  app.use(
    '/static/octicons',
    express.static('node_modules/@primer/octicons/build'),
    express.static('node_modules/@primer/octicons/build/svg')
  ); // Octicons router
  app.use(
    '/static/vendor/jquery',
    // jQuery 4 exports only its entry points; they are in the same dist folder
    express.static(path.dirname(require.resolve('jquery')))
  );
  app.use(
    '/static/vendor/darkmode-js',
    express.static(
      path.dirname(require.resolve('darkmode-js/lib/darkmode-js.min.js'))
    )
  );
  // robots.txt: the same text the express-robots-txt package served
  const robotsTxt = [
    'User-agent: *',
    'Crawl-delay: 5',
    'Sitemap: https://' + process.env.WEB_HOSTNAME + '/sitemap.xml',
  ].join('\n');
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').send(robotsTxt);
  });
  // Setup site map, based on example here: https://www.npmjs.com/package/sitemap#example-of-using-sitemapjs-with-express
  app.get('/sitemap.xml', sitemapHandler());
  ///////////////////////////////////////////////////////////////////////////
  // Load Routes
  ///////////////////////////////////////////////////////////////////////////
  app.use('/admin', require('../routes/admin')); // Admin Interface
  app.use('/auth', require('../routes/auth')); // OAuth endpoints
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
  // Error Handler
  app.use(function (err, req, res, next) {
    // Already answered: Express ends the connection
    if (res.headersSent) return next(err);
    if (err.status == 404) {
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
    res.status(err.status || 500).send(err.message);
  });
  return app;
}

module.exports = createApp;
