'use strict';
///////////////////////////////////////////////////////////////////////////
// Progress files of the maintenance scripts (resend-device-lists.js,
// repair-devices.js), so an interrupted run can be continued.
//
// - A file names its script (kind), its format (version) and its run
//   (runId, random). A file without the expected kind and version, or that
//   is not valid JSON, is refused and left as it is.
// - A new run creates a new file, exclusively (it never takes over an
//   existing file, whatever it holds).
// - Checkpoints are written to a temporary file in the same directory,
//   flushed to disk and renamed over the progress file, so the file is the
//   previous or the next checkpoint, never a partial one. Before each
//   checkpoint and before removal the file is read back and must still be
//   this run's (same kind and runId); otherwise it is left alone.
// - Only the file of this run (created or resumed and checked) is removed,
//   and only when the script asks for it.
// Messages never include the file's contents.
///////////////////////////////////////////////////////////////////////////
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

class ProgressFileError extends Error {
  constructor(message) {
    super(message);
    // Safe to print: says what is wrong, never with ids or values
    this.operatorMessage = true;
  }
}

function fsyncDirectory(dir) {
  // Makes the rename durable; not every platform allows it
  let fd;
  try {
    fd = fs.openSync(dir, 'r');
    fs.fsyncSync(fd);
  } catch (e) {
    // best effort
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function writeNew(file, text) {
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Read and check a progress file. check(state) may throw a
 * ProgressFileError for content this script cannot use. Returns the state.
 */
function readProgress(file, { kind, version, check }) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new ProgressFileError(
      'cannot read the progress file (' + (e.code || 'error') + ')'
    );
  }
  let state;
  try {
    state = JSON.parse(text);
  } catch (e) {
    throw new ProgressFileError(
      'the progress file is not valid JSON (cut short or not a progress file); it was left as it is'
    );
  }
  if (!state || typeof state !== 'object' || state.kind !== kind) {
    throw new ProgressFileError(
      'the file is not a progress file of this script; it was left as it is'
    );
  }
  if (state.version !== version) {
    throw new ProgressFileError(
      'the progress file is from another version of this script; it was left as it is'
    );
  }
  if (typeof state.runId !== 'string' || !/^[0-9a-f]{16}$/.test(state.runId)) {
    throw new ProgressFileError(
      'the progress file is damaged (no run id); it was left as it is'
    );
  }
  if (check) check(state);
  return state;
}

/**
 * A progress file owned by this run. Use create() for a new run, or
 * resume() for the file of an interrupted one.
 */
class ProgressFile {
  constructor(file, kind, version, runId) {
    this.file = path.resolve(file);
    this.kind = kind;
    this.version = version;
    this.runId = runId;
  }

  /** Create file (it must not exist) holding state; returns the owner. */
  static create(file, { kind, version }, state) {
    const owner = new ProgressFile(
      file,
      kind,
      version,
      crypto.randomBytes(8).toString('hex')
    );
    try {
      writeNew(owner.file, JSON.stringify(owner.stamp(state)));
    } catch (e) {
      if (e.code === 'EEXIST') {
        throw new ProgressFileError(
          'the progress file already exists; it was left as it is (to continue that run, use --resume)'
        );
      }
      throw e;
    }
    fsyncDirectory(path.dirname(owner.file));
    return owner;
  }

  /** Take over an interrupted run's file; returns [owner, state]. */
  static resume(file, { kind, version, check }) {
    const state = readProgress(file, { kind, version, check });
    return [new ProgressFile(file, kind, version, state.runId), state];
  }

  stamp(state) {
    return Object.assign({}, state, {
      kind: this.kind,
      version: this.version,
      runId: this.runId,
    });
  }

  // Whether the file is still this run's
  owned() {
    try {
      const state = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return (
        state &&
        state.kind === this.kind &&
        state.version === this.version &&
        state.runId === this.runId
      );
    } catch (e) {
      return false;
    }
  }

  /** Replace the file with state, atomically. */
  save(state) {
    if (!this.owned()) {
      throw new ProgressFileError(
        'the progress file was changed or removed by something else; stopping without writing it'
      );
    }
    const dir = path.dirname(this.file);
    const temp = path.join(
      dir,
      '.' +
        path.basename(this.file) +
        '.' +
        process.pid +
        '.' +
        crypto.randomBytes(4).toString('hex') +
        '.tmp'
    );
    try {
      writeNew(temp, JSON.stringify(this.stamp(state)));
      fs.renameSync(temp, this.file);
    } catch (e) {
      fs.rmSync(temp, { force: true });
      throw e;
    }
    fsyncDirectory(dir);
  }

  /** Remove the file if it is still this run's; returns whether removed. */
  remove() {
    if (!this.owned()) return false;
    fs.unlinkSync(this.file);
    fsyncDirectory(path.dirname(this.file));
    return true;
  }
}

module.exports = { ProgressFile, ProgressFileError, readProgress };
