/**
 * Scheduler module — manages scheduled Ralph Loop executions.
 *
 * Stores schedules in ~/.clay/schedules/{encodedCwd}.json
 * Uses simple 5-field cron expressions internally.
 * Checks every 30 seconds for due schedules and triggers them.
 */

var fs = require("fs");
var path = require("path");
var crypto = require("crypto");
var { CONFIG_DIR } = require("./config");
var { encodeCwd } = require("./utils");

// --- Cron parser (5-field: minute hour day-of-month month day-of-week) ---

function parseCronField(field, min, max) {
  var values = [];
  var parts = field.split(",");
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i].trim();

    // wildcard with step: */N
    if (part.indexOf("/") !== -1) {
      var slashParts = part.split("/");
      var step = parseInt(slashParts[1], 10);
      var rangeStr = slashParts[0];
      var rangeMin = min;
      var rangeMax = max;
      if (rangeStr !== "*") {
        var rp = rangeStr.split("-");
        rangeMin = parseInt(rp[0], 10);
        rangeMax = rp.length > 1 ? parseInt(rp[1], 10) : rangeMin;
      }
      for (var v = rangeMin; v <= rangeMax; v += step) {
        values.push(v);
      }
      continue;
    }

    // wildcard
    if (part === "*") {
      for (var v = min; v <= max; v++) {
        values.push(v);
      }
      continue;
    }

    // range: N-M
    if (part.indexOf("-") !== -1) {
      var rangeParts = part.split("-");
      var from = parseInt(rangeParts[0], 10);
      var to = parseInt(rangeParts[1], 10);
      for (var v = from; v <= to; v++) {
        values.push(v);
      }
      continue;
    }

    // single value
    values.push(parseInt(part, 10));
  }
  return values;
}

function parseCron(expr) {
  var fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  return {
    minutes: parseCronField(fields[0], 0, 59),
    hours: parseCronField(fields[1], 0, 23),
    daysOfMonth: parseCronField(fields[2], 1, 31),
    months: parseCronField(fields[3], 1, 12),
    daysOfWeek: parseCronField(fields[4], 0, 6),
  };
}

function cronMatches(parsed, date) {
  var minute = date.getMinutes();
  var hour = date.getHours();
  var dayOfMonth = date.getDate();
  var month = date.getMonth() + 1;
  var dayOfWeek = date.getDay();

  return (
    parsed.minutes.indexOf(minute) !== -1 &&
    parsed.hours.indexOf(hour) !== -1 &&
    parsed.daysOfMonth.indexOf(dayOfMonth) !== -1 &&
    parsed.months.indexOf(month) !== -1 &&
    parsed.daysOfWeek.indexOf(dayOfWeek) !== -1
  );
}

/**
 * Calculate next run time from a cron expression after a given date.
 * Brute-force: check each minute for up to 366 days.
 */
function nextRunTime(cronExpr, after) {
  var parsed = parseCron(cronExpr);
  if (!parsed) return null;

  var d = new Date(after || Date.now());
  // Start from next full minute
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);

  var limit = 366 * 24 * 60; // max minutes to scan
  for (var i = 0; i < limit; i++) {
    if (cronMatches(parsed, d)) {
      return d.getTime();
    }
    d.setMinutes(d.getMinutes() + 1);
  }
  return null;
}

// --- Schedule ID generator ---

function generateScheduleId() {
  return "sched_" + Date.now() + "_" + crypto.randomBytes(3).toString("hex");
}

// --- Scheduler factory ---

function createScheduler(opts) {
  var cwd = opts.cwd;
  var onTrigger = opts.onTrigger;
  var onChange = opts.onChange;

  var encoded = encodeCwd(cwd);
  var schedDir = path.join(CONFIG_DIR, "schedules");
  var schedPath = path.join(schedDir, encoded + ".json");

  var schedules = [];
  var timerId = null;
  var CHECK_INTERVAL = 30 * 1000; // 30 seconds

  // Track which schedules were already triggered in the current minute
  // to avoid double-firing within the 30s check interval
  var lastTriggeredMinute = {};

  // --- Persistence ---

  function load() {
    try {
      var raw = fs.readFileSync(schedPath, "utf8");
      var data = JSON.parse(raw);
      schedules = data.schedules || [];
      // Recalculate nextRunAt for all enabled schedules
      for (var i = 0; i < schedules.length; i++) {
        if (schedules[i].enabled) {
          schedules[i].nextRunAt = nextRunTime(schedules[i].cron);
        }
      }
    } catch (e) {
      schedules = [];
    }
  }

  function save() {
    try {
      fs.mkdirSync(schedDir, { recursive: true });
      var data = { schedules: schedules };
      var tmpPath = schedPath + ".tmp";
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
      fs.renameSync(tmpPath, schedPath);
    } catch (e) {
      console.error("[scheduler] Failed to save:", e.message);
    }
  }

  // --- Timer ---

  function start() {
    if (timerId) return;
    timerId = setInterval(function () {
      tick();
    }, CHECK_INTERVAL);
    // Run first tick immediately
    tick();
  }

  function stop() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function tick() {
    var now = Date.now();
    var nowMinuteKey = Math.floor(now / 60000); // minute-level key

    for (var i = 0; i < schedules.length; i++) {
      var sched = schedules[i];
      if (!sched.enabled) continue;
      if (!sched.nextRunAt) continue;
      if (sched.nextRunAt > now) continue;

      // Avoid double-trigger within same minute
      var triggerKey = sched.id + "_" + nowMinuteKey;
      if (lastTriggeredMinute[triggerKey]) continue;
      lastTriggeredMinute[triggerKey] = true;

      // Clean up old trigger keys (keep only current minute)
      var keys = Object.keys(lastTriggeredMinute);
      for (var k = 0; k < keys.length; k++) {
        var parts = keys[k].split("_");
        var keyMinute = parseInt(parts[parts.length - 1], 10);
        if (keyMinute < nowMinuteKey - 1) {
          delete lastTriggeredMinute[keys[k]];
        }
      }

      // Update nextRunAt
      sched.lastRunAt = now;
      sched.nextRunAt = nextRunTime(sched.cron, now);
      save();

      // Trigger
      console.log("[scheduler] Triggering schedule: " + sched.name + " (id: " + sched.id + ")");
      if (onTrigger) {
        try {
          onTrigger(sched);
        } catch (e) {
          console.error("[scheduler] Trigger error:", e.message);
        }
      }
    }
  }

  // --- CRUD ---

  function add(data) {
    var sched = {
      id: generateScheduleId(),
      name: data.name || "Untitled Schedule",
      loopId: data.loopId || null,
      cron: data.cron || "0 9 * * *",
      enabled: data.enabled !== false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      lastRunAt: null,
      lastRunResult: null,
      nextRunAt: null,
      runHistory: [],
    };
    sched.nextRunAt = sched.enabled ? nextRunTime(sched.cron) : null;
    schedules.push(sched);
    save();
    if (onChange) onChange(schedules);
    return sched;
  }

  function update(id, data) {
    var sched = getById(id);
    if (!sched) return null;

    if (data.name !== undefined) sched.name = data.name;
    if (data.loopId !== undefined) sched.loopId = data.loopId;
    if (data.cron !== undefined) sched.cron = data.cron;
    if (data.enabled !== undefined) sched.enabled = data.enabled;
    sched.updatedAt = Date.now();
    sched.nextRunAt = sched.enabled ? nextRunTime(sched.cron) : null;

    save();
    if (onChange) onChange(schedules);
    return sched;
  }

  function remove(id) {
    var idx = -1;
    for (var i = 0; i < schedules.length; i++) {
      if (schedules[i].id === id) { idx = i; break; }
    }
    if (idx === -1) return false;
    schedules.splice(idx, 1);
    save();
    if (onChange) onChange(schedules);
    return true;
  }

  function toggle(id) {
    var sched = getById(id);
    if (!sched) return null;
    sched.enabled = !sched.enabled;
    sched.updatedAt = Date.now();
    sched.nextRunAt = sched.enabled ? nextRunTime(sched.cron) : null;
    save();
    if (onChange) onChange(schedules);
    return sched;
  }

  function getAll() {
    return schedules;
  }

  function getById(id) {
    for (var i = 0; i < schedules.length; i++) {
      if (schedules[i].id === id) return schedules[i];
    }
    return null;
  }

  function recordRun(id, result) {
    var sched = getById(id);
    if (!sched) return;
    sched.lastRunResult = result.reason || null;
    sched.runHistory.push({
      startedAt: result.startedAt || sched.lastRunAt,
      finishedAt: Date.now(),
      result: result.reason || "unknown",
      iterations: result.iterations || 0,
    });
    // Keep only last 20 entries
    if (sched.runHistory.length > 20) {
      sched.runHistory = sched.runHistory.slice(-20);
    }
    save();
    if (onChange) onChange(schedules);
  }

  // --- Available loops listing ---

  function listLoops() {
    var loopsDir = path.join(cwd, ".claude", "loops");
    var loops = [];
    try {
      var entries = fs.readdirSync(loopsDir);
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (!entry.startsWith("loop_")) continue;
        var loopPath = path.join(loopsDir, entry);
        var stat;
        try { stat = fs.statSync(loopPath); } catch (e) { continue; }
        if (!stat.isDirectory()) continue;

        var promptPath = path.join(loopPath, "PROMPT.md");
        var hasPrompt = false;
        try { fs.accessSync(promptPath); hasPrompt = true; } catch (e) {}

        var judgePath = path.join(loopPath, "JUDGE.md");
        var hasJudge = false;
        try { fs.accessSync(judgePath); hasJudge = true; } catch (e) {}

        if (!hasPrompt || !hasJudge) continue;

        // Read LOOP.json for metadata
        var loopConfig = {};
        try {
          loopConfig = JSON.parse(fs.readFileSync(path.join(loopPath, "LOOP.json"), "utf8"));
        } catch (e) {}

        // Read first line of PROMPT.md as summary
        var promptSummary = "";
        try {
          var promptContent = fs.readFileSync(promptPath, "utf8");
          var firstLine = promptContent.split("\n")[0].replace(/^#\s*/, "").trim();
          promptSummary = firstLine.substring(0, 100);
        } catch (e) {}

        loops.push({
          loopId: entry,
          summary: promptSummary,
          maxIterations: loopConfig.maxIterations || 20,
        });
      }
    } catch (e) {
      // No loops directory
    }
    return loops;
  }

  return {
    load: load,
    save: save,
    start: start,
    stop: stop,
    add: add,
    update: update,
    remove: remove,
    toggle: toggle,
    getAll: getAll,
    getById: getById,
    recordRun: recordRun,
    listLoops: listLoops,
    nextRunTime: nextRunTime,
  };
}

module.exports = { createScheduler: createScheduler };
