'use strict';
const config = require('../config/settings');
///////////////////////////////////////////////////////////////////////////
// Service analytics: the page of a count
// (services/count-results.js). On the live site it shows the stored
// result of the count's scheduled task (services/tasks/counts.js) at once,
// and Count again asks for a run of that task (admin-count.js). Before
// the first result is stored it offers Count now instead, and counts
// nothing during the request.
//
// Preview mode writes nothing and runs no tasks: the page counts when it
// is opened, keeps the result for 10 minutes, and ?refresh=1 counts again.
// Once the app is stopping, a page with no result says so (503).
///////////////////////////////////////////////////////////////////////////
const logger = require('../loaders/logger');
const preview = require('../services/preview');
const tasks = require('../services/scheduled-tasks');
const { dayText, timeText } = require('../services/notifications');

const when = (d) => (d ? dayText(d) + ', ' + timeText(d) : '');

/**
 * The handler. service: admin-stats.js or unused-accounts-report.js; task:
 * the count's task name; page: its address; heading; template: the page
 * to render; key: the name the template reads the figures by; atOf: the
 * figures' count time; locals(req, figures): other values for the template
 * (may return a promise).
 */
function countPage({
  service,
  task,
  page,
  heading,
  template,
  key,
  atOf,
  locals,
}) {
  const base = (req) => ({
    user: req.user,
    brand: config.get().BRAND,
    title: heading + ' | ' + config.get().BRAND,
  });
  const extra = async (req, figures) =>
    locals ? await locals(req, figures) : {};
  return async (req, res) => {
    try {
      if (preview.enabled()) {
        const counted = await service.getAsync({
          refresh: req.query.refresh === '1',
        });
        if (counted.unavailable)
          return res
            .status(503)
            .render(
              'pages/admin-count-unavailable',
              Object.assign(base(req), { heading, reload: page })
            );
        return res.render(
          template,
          Object.assign(base(req), await extra(req, counted), {
            [key]: counted,
            count: { preview: true, page },
          })
        );
      }
      const [stored, state] = await Promise.all([
        service.storedAsync(),
        tasks.runStateAsync(task),
      ]);
      const count = {
        task,
        page,
        title: state.title,
        enabled: state.enabled,
        hourUtc: state.hourUtc,
        busy: state.running || state.waiting,
        when,
      };
      if (!stored)
        return res.render(
          'pages/admin-count-none',
          Object.assign(base(req), { heading, count })
        );
      count.at = atOf(stored);
      res.render(
        template,
        Object.assign(base(req), await extra(req, stored), { [key]: stored, count })
      );
    } catch (e) {
      logger.log('error', '[Admin ' + heading + '] Error rendering page', {
        error: e && e.name,
      });
      res.status(500).send('Error rendering page!');
    }
  };
}

module.exports = { countPage };
