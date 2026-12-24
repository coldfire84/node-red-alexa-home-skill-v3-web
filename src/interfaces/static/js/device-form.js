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
   * one.
   */
  function check(device, previous) {
    var errors = rules.newProblems(device, previous);
    var notices = previous
      ? rules
          .problems(device)
          .filter(function (p) {
            return !errors.some(function (e) {
              return e.code === p.code;
            });
          })
          .map(function (p) {
            return {
              field: p.field,
              code: p.code,
              message: p.message,
              hint: rules.hint(p.code),
            };
          })
      : [];
    return { errors: errors, notices: notices };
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

    function render(result) {
      var visible = result.errors.filter(shown);
      // Fields: messages, aria-invalid, and aria-describedby kept pointing
      // at the field's messages
      FEEDBACK_IDS.forEach(function (id) {
        $('#' + id)
          .attr('hidden', true)
          .empty();
      });
      form.find('.is-invalid').removeClass('is-invalid');
      form.find('[aria-invalid]').removeAttr('aria-invalid');
      FIELDS.forEach(function (f) {
        if (!f.inputs) return;
        var mine = visible.filter(function (p) {
          return p.field === f.field;
        });
        if (mine.length === 0) return;
        form.find(f.inputs).addClass('is-invalid').attr('aria-invalid', 'true');
        if (f.feedback) {
          var box = $('#' + f.feedback).removeAttr('hidden');
          mine.forEach(function (p) {
            $('<div>').text(p.message).appendTo(box);
          });
        }
      });
      // Problems the stored device already has
      var notices = $('#deviceFormNotices').empty();
      if (result.notices.length > 0) {
        $('<p class="mb-1">')
          .text(
            'This device was saved before some checks were added. You can save other changes and fix these when you are ready:'
          )
          .appendTo(notices);
        var list = $('<ul class="mb-0">').appendTo(notices);
        result.notices.forEach(function (n) {
          $('<li>')
            .text(n.message + (n.hint ? ' ' + n.hint : ''))
            .appendTo(list);
        });
        notices.removeAttr('hidden');
      } else {
        notices.attr('hidden', true);
      }
      // Next to Save: what stops the save, once the person has tried or
      // changed the fields concerned
      var summary = $('#deviceFormSummary').empty();
      if (visible.length > 0) {
        $('<span>').text('To save, fix: ').appendTo(summary);
        $('<span>')
          .text(
            visible
              .map(function (p) {
                return p.message;
              })
              .join(' ')
          )
          .appendTo(summary);
        summary.removeAttr('hidden');
      } else {
        summary.attr('hidden', true);
      }
      return result;
    }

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
          .text(message || 'The device could not be saved. Try again.')
          .removeAttr('hidden');
      },
    };
  }

  return { FIELDS: FIELDS, check: check, attach: attach };
});
