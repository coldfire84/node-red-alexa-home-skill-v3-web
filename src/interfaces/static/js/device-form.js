///////////////////////////////////////////////////////////////////////////
// The portal's device form checks: the rules the server applies
// (device-rules.js, loaded first as window.DeviceRules), shown next to
// each field as the person changes it, and on Save.
//
// A new device must have no problems. An edited device may keep problems
// it was saved with before the checks existed (shown as notices with a
// suggestion) but may not gain new ones, as on the server.
///////////////////////////////////////////////////////////////////////////
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    // Tests: the same rules the server uses
    module.exports = factory(require('../../../services/device-rules'));
  } else {
    root.DeviceForm = factory(root.DeviceRules);
  }
})(this, function (rules) {
  'use strict';

  // Where each field the rules name is shown in device-modal.ejs, in form
  // order. inputs: the controls marked invalid; feedback: the element id
  // its messages go in. Fields with no control (cookie) are shown in the
  // summary only.
  var FIELDS = [
    {
      field: 'friendlyName',
      inputs: '#friendlyName',
      feedback: 'friendlyName-feedback',
    },
    {
      field: 'description',
      inputs: '#description',
      feedback: 'description-feedback',
    },
    {
      field: 'displayCategories',
      inputs: 'input[name=appType]',
      feedback: 'displayCategories-feedback',
    },
    {
      field: 'capabilities',
      inputs: 'input[name=capabilities]',
      feedback: 'capabilities-feedback',
    },
    {
      field: 'thermostatModes',
      inputs: 'input[name=thermostatModes]',
      feedback: 'thermostatModes-feedback',
    },
    {
      field: 'temperatureRange',
      inputs: '#minimumValue, #maximumValue',
      feedback: 'range-feedback',
    },
    {
      field: 'colorTemperatureRange',
      inputs: '#minimumValue, #maximumValue',
      feedback: 'range-feedback',
    },
    {
      field: 'temperatureScale',
      inputs: 'input[name=radioScale]',
      feedback: 'temperatureScale-feedback',
    },
    { field: 'reportState', inputs: '#ReportState', feedback: null },
    { field: 'cookie', inputs: null, feedback: null },
  ];
  var FEEDBACK_IDS = FIELDS.map(function (f) {
    return f.feedback;
  }).filter(function (id, i, all) {
    return id && all.indexOf(id) === i;
  });

  /**
   * The problems with the device the form describes. errors: what stops
   * it being saved (all problems for a new device; for an edit, problems
   * the stored device did not have). notices: problems the stored device
   * already has, which an edit may keep, each with a hint when there is
   * one. Notices come from the stored device, as the "Needs review" chip
   * in My Devices does, while the field keeps its stored value.
   */
  function check(device, previous) {
    var errors = rules.newProblems(device, previous);
    var notices = previous
      ? rules
          .problems(previous)
          .filter(function (p) {
            return (
              rules.unchanged(p.field, device, previous) &&
              !errors.some(function (e) {
                return e.code === p.code;
              })
            );
          })
          .map(function (p) {
            return {
              field: p.field,
              code: p.code,
              message: message(p),
              hint: hintFor(p.code),
            };
          })
      : [];
    return { errors: errors, notices: notices };
  }

  var LABELS = rules.FIELD_LABELS || {};

  // The page's language (site-text.js); in tests, and without it, English
  var text =
    typeof window !== 'undefined' && window.siteText ? window.siteText : null;
  function say(key, values, english) {
    return text ? text.t(key, values, english) : english;
  }
  var message = function (p) {
    return say(
      'rules.' + p.code,
      rules.messageValues ? rules.messageValues(p.code) : {},
      p.message
    );
  };
  var label = function (field) {
    return say('fields.' + field, null, LABELS[field] || field);
  };
  var hintFor = function (code) {
    var english = rules.hint(code);
    return english === undefined ? undefined : say('rulesHint.' + code, null, english);
  };

  /**
   * What the form lists at the top: blocking, the errors to show (those
   * shown() accepts: the person has changed the field or tried to save),
   * and review, the problems the stored device already has. Each is
   * { field, label, message, hint }, in form order.
   */
  function issues(result, shown) {
    var order = FIELDS.map(function (f) {
      return f.field;
    });
    var item = function (p) {
      return {
        field: p.field,
        label: label(p.field),
        message: p.message,
        hint: p.hint || hintFor(p.code),
      };
    };
    var byField = function (a, b) {
      return order.indexOf(a.field) - order.indexOf(b.field);
    };
    return {
      blocking: result.errors
        .filter(shown || Boolean)
        .map(function (p) {
          return {
            field: p.field,
            label: label(p.field),
            message: message(p),
          };
        })
        .sort(byField),
      review: result.notices.map(item).sort(byField),
    };
  }

  /** The field the form control belongs to, or undefined. */
  function fieldsOf($, element) {
    return FIELDS.filter(function (f) {
      return f.inputs && $(element).is(f.inputs);
    }).map(function (f) {
      return f.field;
    });
  }

  /**
   * Wire the checks to the form. options.read(): the device the form
   * describes; options.previous(): the stored device being edited, or
   * undefined for a new one. Returns { reset, update, submit, failed }.
   */
  function attach($, options) {
    var form = $('#form-device');
    var touched = {};
    var submitted = false;

    function shown(problem) {
      return submitted || touched[problem.field];
    }

    // The control a field's link in the issues list moves to
    function target(field) {
      var f = FIELDS.filter(function (x) {
        return x.field === field && x.inputs;
      })[0];
      return f ? form.find(f.inputs).filter(':visible:enabled').first() : $();
    }

    function list(box, heading, lead, items, withHints, help) {
      box.empty();
      if (items.length === 0) {
        box.attr('hidden', true);
        return;
      }
      $('<h6 class="device-issues-heading">').text(heading).appendTo(box);
      if (lead) $('<p class="device-issues-lead">').text(lead).appendTo(box);
      var ul = $('<ul class="device-issues-list">').appendTo(box);
      items.forEach(function (i) {
        var li = $('<li>').appendTo(ul);
        if (target(i.field).length > 0) {
          $('<button type="button" class="btn btn-link device-issue-field">')
            .attr('data-field', i.field)
            .text(i.label)
            .appendTo(li);
        } else {
          $('<strong class="device-issue-field">').text(i.label).appendTo(li);
        }
        $('<span>')
          .text(': ' + i.message + (withHints && i.hint ? ' ' + i.hint : ''))
          .appendTo(li);
      });
      // The help article on these issues (one issue: its own section)
      if (help) {
        var fields = items.map(function (i) { return i.field; }).filter(function (f, n, all) { return all.indexOf(f) === n; });
        $('<p class="device-issues-help mb-0 mt-1">')
          .append(
            $('<a target="_blank" rel="noopener">')
              .attr('href', (window.siteText && window.siteText.path ? window.siteText.path('/help/devices/needs-review') : '/help/devices/needs-review') + (fields.length === 1 ? '#' + fields[0] : ''))
              .text(help)
          )
          .appendTo(box);
      }
      box.removeAttr('hidden');
    }

    function render(result) {
      var view = issues(result, shown);
      // Fields: messages, aria-invalid, and aria-describedby kept pointing
      // at the field's messages. Errors are marked invalid; problems the
      // stored device already has are marked for review (saving is allowed)
      FEEDBACK_IDS.forEach(function (id) {
        $('#' + id)
          .attr('hidden', true)
          .removeClass('device-review-text')
          .addClass('text-danger')
          .empty();
      });
      form.find('.is-invalid').removeClass('is-invalid');
      form.find('.needs-review').removeClass('needs-review');
      form.find('[aria-invalid]').removeAttr('aria-invalid');
      FIELDS.forEach(function (f) {
        if (!f.inputs) return;
        var errors = view.blocking.filter(function (p) {
          return p.field === f.field;
        });
        var review = view.review.filter(function (p) {
          return p.field === f.field;
        });
        if (errors.length === 0 && review.length === 0) return;
        var inputs = form.find(f.inputs);
        var box = f.feedback ? $('#' + f.feedback) : $();
        if (errors.length > 0) {
          inputs.addClass('is-invalid').attr('aria-invalid', 'true');
          box.removeAttr('hidden');
          errors.forEach(function (p) {
            $('<div>').text(p.message).appendTo(box);
          });
        } else {
          inputs.addClass('needs-review');
          box
            .removeAttr('hidden')
            .removeClass('text-danger')
            .addClass('device-review-text');
          review.forEach(function (p) {
            $('<div>')
              .text(say('client.needsReviewItem', { message: p.message }, 'Needs review: ' + p.message))
              .appendTo(box);
          });
        }
      });
      // The list at the top: what stops the save, then what to review
      list(
        $('#deviceFormErrors'),
        say('client.fixBeforeSaving', null, 'Fix before saving'),
        null,
        view.blocking,
        false
      );
      list(
        $('#deviceFormNotices'),
        say('client.needsReview', null, 'Needs review'),
        say(
          'client.reviewLead',
          null,
          'This device was saved before these checks were added. You can save other changes now and fix these when you are ready.'
        ),
        view.review,
        true,
        say('client.reviewHelp', null, 'What each issue means')
      );
      var panel = $('#deviceIssues');
      if (view.blocking.length + view.review.length > 0)
        panel.removeAttr('hidden');
      else panel.attr('hidden', true);
      // Next to Save: what stops the save, once the person has tried or
      // changed the fields concerned
      var summary = $('#deviceFormSummary').empty();
      if (view.blocking.length > 0) {
        summary
          .text(
            say(
              'client.fixToSave',
              { count: view.blocking.length },
              view.blocking.length === 1
                ? 'To save, fix the issue listed above.'
                : 'To save, fix the ' +
                    view.blocking.length +
                    ' issues listed above.'
            )
          )
          .removeAttr('hidden');
      } else {
        summary.attr('hidden', true);
      }
      return result;
    }

    // Fields are only visible once the form's dialog is shown: list the
    // issues again then, so each link has a field to move to
    form.closest('.modal').on('shown.bs.modal', update);

    form.on('click', '.device-issue-field[data-field]', function () {
      target($(this).attr('data-field')).trigger('focus');
    });

    function update() {
      return render(check(options.read(), options.previous()));
    }

    form.on('input change', function (e) {
      fieldsOf($, e.target).forEach(function (field) {
        touched[field] = true;
      });
      update();
    });

    return {
      /** Forget what was changed (a new or newly opened device). */
      reset: function () {
        touched = {};
        submitted = false;
        return update();
      },
      update: update,
      /** On Save: true when the device can be sent; else shows why. */
      submit: function () {
        submitted = true;
        var result = update();
        if (result.errors.length === 0) return true;
        var first = FIELDS.filter(function (f) {
          return (
            f.inputs &&
            result.errors.some(function (p) {
              return p.field === f.field;
            })
          );
        })
          .map(function (f) {
            return form.find(f.inputs).filter(':visible:enabled').first();
          })
          .filter(function (el) {
            return el.length > 0;
          })[0];
        if (first) first.trigger('focus');
        return false;
      },
      /** The server refused the save: show its message next to Save. */
      failed: function (message) {
        $('#deviceFormSummary')
          .empty()
          .text(
            message ||
              say('client.saveFailed', null, 'The device could not be saved. Try again.')
          )
          .removeAttr('hidden');
      },
    };
  }

  return { FIELDS: FIELDS, check: check, issues: issues, attach: attach };
});
