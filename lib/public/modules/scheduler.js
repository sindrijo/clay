/**
 * Scheduler module — Google Calendar-style UI for managing scheduled Ralph Loops.
 *
 * Renders month/week calendar views with schedule events.
 * Provides create/edit/delete modals for schedule management.
 * Communicates with server via WebSocket messages.
 */

var ctx = null;
var schedules = [];
var availableLoops = [];

// Calendar state
var currentView = "month"; // "month" | "week"
var viewDate = new Date();

// DOM refs
var modal = null;
var bodyEl = null;
var monthLabel = null;
var editModal = null;
var popoverEl = null;

// Edit state
var editingId = null; // null = new, string = editing existing

// Day names
var DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
var DAY_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
var MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

// --- Init ---

export function initScheduler(_ctx) {
  ctx = _ctx;
  modal = document.getElementById("scheduler-modal");
  bodyEl = document.getElementById("scheduler-body");
  monthLabel = document.getElementById("scheduler-month-label");
  editModal = document.getElementById("schedule-edit-modal");
  popoverEl = document.getElementById("schedule-popover");

  // Sidebar button
  var btn = document.getElementById("scheduler-btn");
  if (btn) {
    btn.addEventListener("click", function () {
      openScheduler();
    });
  }

  // Header controls
  document.getElementById("scheduler-prev").addEventListener("click", function () { navigate(-1); });
  document.getElementById("scheduler-next").addEventListener("click", function () { navigate(1); });
  document.getElementById("scheduler-today").addEventListener("click", function () {
    viewDate = new Date();
    render();
  });
  document.getElementById("scheduler-close").addEventListener("click", function () { closeScheduler(); });

  // View toggle
  var viewBtns = modal.querySelectorAll(".scheduler-view-btn");
  for (var i = 0; i < viewBtns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function () {
        currentView = btn.dataset.view;
        for (var j = 0; j < viewBtns.length; j++) {
          viewBtns[j].classList.toggle("active", viewBtns[j] === btn);
        }
        render();
      });
    })(viewBtns[i]);
  }

  // FAB
  document.getElementById("scheduler-add").addEventListener("click", function () {
    openEditModal(null);
  });

  // Backdrop close
  if (modal) {
    modal.querySelector(".confirm-backdrop").addEventListener("click", function () {
      closeScheduler();
    });
  }

  // Edit modal events
  setupEditModal();

  // Close popover on outside click
  document.addEventListener("click", function (e) {
    if (popoverEl && !popoverEl.classList.contains("hidden") && !popoverEl.contains(e.target)) {
      popoverEl.classList.add("hidden");
    }
  });
}

// --- Open/Close ---

function openScheduler() {
  if (!modal) return;
  modal.classList.remove("hidden");
  viewDate = new Date();
  // Request fresh schedule list and loops
  send({ type: "schedule_list" });
  send({ type: "schedule_loops" });
  render();
  try { lucide.createIcons({ node: modal }); } catch (e) {}
}

function closeScheduler() {
  if (modal) modal.classList.add("hidden");
  if (popoverEl) popoverEl.classList.add("hidden");
}

function send(msg) {
  if (ctx && ctx.ws && ctx.ws.readyState === 1) {
    ctx.ws.send(JSON.stringify(msg));
  }
}

// --- Navigation ---

function navigate(dir) {
  if (currentView === "month") {
    viewDate.setMonth(viewDate.getMonth() + dir);
  } else {
    viewDate.setDate(viewDate.getDate() + dir * 7);
  }
  render();
}

// --- Render dispatcher ---

function render() {
  if (!bodyEl) return;
  updateMonthLabel();
  if (currentView === "month") {
    renderMonthView();
  } else {
    renderWeekView();
  }
}

function updateMonthLabel() {
  if (!monthLabel) return;
  if (currentView === "month") {
    monthLabel.textContent = MONTH_NAMES[viewDate.getMonth()] + " " + viewDate.getFullYear();
  } else {
    // Show week range
    var weekStart = getWeekStart(viewDate);
    var weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    var startStr = MONTH_NAMES[weekStart.getMonth()].substring(0, 3) + " " + weekStart.getDate();
    var endStr = MONTH_NAMES[weekEnd.getMonth()].substring(0, 3) + " " + weekEnd.getDate() + ", " + weekEnd.getFullYear();
    monthLabel.textContent = startStr + " – " + endStr;
  }
}

// --- Month View ---

function renderMonthView() {
  var year = viewDate.getFullYear();
  var month = viewDate.getMonth();
  var today = new Date();
  var todayStr = today.getFullYear() + "-" + pad(today.getMonth() + 1) + "-" + pad(today.getDate());

  // First day of month and grid start
  var firstDay = new Date(year, month, 1);
  var startDay = new Date(firstDay);
  startDay.setDate(startDay.getDate() - firstDay.getDay()); // back to Sunday

  // Build 6 weeks
  var html = '<div class="scheduler-weekdays">';
  for (var d = 0; d < 7; d++) {
    html += '<div class="scheduler-weekday">' + DAY_SHORT[d] + '</div>';
  }
  html += '</div><div class="scheduler-grid">';

  var cursor = new Date(startDay);
  for (var w = 0; w < 6; w++) {
    for (var d = 0; d < 7; d++) {
      var dateStr = cursor.getFullYear() + "-" + pad(cursor.getMonth() + 1) + "-" + pad(cursor.getDate());
      var isOther = cursor.getMonth() !== month;
      var isToday = dateStr === todayStr;
      var cls = "scheduler-cell";
      if (isOther) cls += " other-month";
      if (isToday) cls += " today";

      html += '<div class="' + cls + '" data-date="' + dateStr + '">';
      html += '<div class="scheduler-day-num">' + cursor.getDate() + '</div>';

      // Find events for this day
      var events = getEventsForDate(cursor);
      for (var e = 0; e < events.length && e < 3; e++) {
        var ev = events[e];
        var evCls = "scheduler-event " + (ev.enabled ? "enabled" : "disabled");
        html += '<div class="' + evCls + '" data-sched-id="' + ev.id + '">';
        html += '<span class="scheduler-event-time">' + ev.timeStr + '</span> ';
        html += escapeHtml(ev.name);
        html += '</div>';
      }
      if (events.length > 3) {
        html += '<div class="scheduler-event" style="opacity:0.6;font-size:10px">+' + (events.length - 3) + ' more</div>';
      }

      html += '</div>';
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  html += '</div>';
  bodyEl.innerHTML = html;

  // Attach event click handlers
  var eventEls = bodyEl.querySelectorAll(".scheduler-event[data-sched-id]");
  for (var i = 0; i < eventEls.length; i++) {
    (function (el) {
      el.addEventListener("click", function (e) {
        e.stopPropagation();
        showPopover(el.dataset.schedId, el);
      });
    })(eventEls[i]);
  }
}

// --- Week View ---

function renderWeekView() {
  var weekStart = getWeekStart(viewDate);
  var today = new Date();
  var todayStr = today.getFullYear() + "-" + pad(today.getMonth() + 1) + "-" + pad(today.getDate());

  // Header
  var html = '<div class="scheduler-week-header">';
  html += '<div></div>'; // time col spacer
  for (var d = 0; d < 7; d++) {
    var day = new Date(weekStart);
    day.setDate(day.getDate() + d);
    var dateStr = day.getFullYear() + "-" + pad(day.getMonth() + 1) + "-" + pad(day.getDate());
    var isTodayCell = dateStr === todayStr;
    html += '<div class="scheduler-week-header-cell' + (isTodayCell ? ' today' : '') + '">';
    html += '<div class="wday">' + DAY_NAMES[d].toUpperCase() + '</div>';
    html += '<div class="wdate">' + day.getDate() + '</div>';
    html += '</div>';
  }
  html += '</div>';

  // Time grid
  html += '<div class="scheduler-week-view">';

  // Time column
  html += '<div class="scheduler-week-time-col">';
  for (var h = 0; h < 24; h++) {
    var label = h === 0 ? "" : (h < 10 ? "0" + h : h) + ":00";
    html += '<div class="scheduler-week-time-label">' + label + '</div>';
  }
  html += '</div>';

  // Day columns
  for (var d = 0; d < 7; d++) {
    var day = new Date(weekStart);
    day.setDate(day.getDate() + d);

    html += '<div class="scheduler-week-day-col">';
    // Background slots
    for (var h = 0; h < 24; h++) {
      html += '<div class="scheduler-week-slot"></div>';
    }
    // Events
    var events = getEventsForDate(day);
    for (var e = 0; e < events.length; e++) {
      var ev = events[e];
      var topPx = ev.hour * 48 + (ev.minute / 60) * 48;
      var evCls = "scheduler-week-event " + (ev.enabled ? "enabled" : "disabled");
      html += '<div class="' + evCls + '" data-sched-id="' + ev.id + '" style="top:' + topPx + 'px;height:24px">';
      html += ev.timeStr + " " + escapeHtml(ev.name);
      html += '</div>';
    }
    html += '</div>';
  }

  html += '</div>';
  bodyEl.innerHTML = html;

  // Scroll to current hour
  var weekView = bodyEl.querySelector(".scheduler-week-view");
  if (weekView) {
    var scrollTo = Math.max(0, today.getHours() - 2) * 48;
    weekView.scrollTop = scrollTo;
  }

  // Attach event click handlers
  var eventEls = bodyEl.querySelectorAll(".scheduler-week-event[data-sched-id]");
  for (var i = 0; i < eventEls.length; i++) {
    (function (el) {
      el.addEventListener("click", function (e) {
        e.stopPropagation();
        showPopover(el.dataset.schedId, el);
      });
    })(eventEls[i]);
  }
}

// --- Events for a date ---

function getEventsForDate(date) {
  var results = [];
  var dow = date.getDay();
  var dom = date.getDate();
  var month = date.getMonth() + 1;

  for (var i = 0; i < schedules.length; i++) {
    var s = schedules[i];
    var parsed = parseCronSimple(s.cron);
    if (!parsed) continue;

    // Check if this schedule runs on this date
    if (parsed.months.indexOf(month) === -1) continue;
    if (parsed.daysOfMonth.indexOf(dom) === -1) continue;
    if (parsed.daysOfWeek.indexOf(dow) === -1) continue;

    // For each hour/minute combination
    for (var h = 0; h < parsed.hours.length; h++) {
      for (var m = 0; m < parsed.minutes.length; m++) {
        results.push({
          id: s.id,
          name: s.name,
          enabled: s.enabled,
          hour: parsed.hours[h],
          minute: parsed.minutes[m],
          timeStr: pad(parsed.hours[h]) + ":" + pad(parsed.minutes[m]),
          lastRunResult: s.lastRunResult,
        });
      }
    }
  }

  // Sort by time
  results.sort(function (a, b) {
    return a.hour * 60 + a.minute - (b.hour * 60 + b.minute);
  });

  return results;
}

// --- Simple cron parser (client-side) ---

function parseCronSimple(expr) {
  if (!expr) return null;
  var fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  return {
    minutes: parseField(fields[0], 0, 59),
    hours: parseField(fields[1], 0, 23),
    daysOfMonth: parseField(fields[2], 1, 31),
    months: parseField(fields[3], 1, 12),
    daysOfWeek: parseField(fields[4], 0, 6),
  };
}

function parseField(field, min, max) {
  var values = [];
  var parts = field.split(",");
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i].trim();
    if (part.indexOf("/") !== -1) {
      var sp = part.split("/");
      var step = parseInt(sp[1], 10);
      var rMin = min, rMax = max;
      if (sp[0] !== "*") {
        var rp = sp[0].split("-");
        rMin = parseInt(rp[0], 10);
        rMax = rp.length > 1 ? parseInt(rp[1], 10) : rMin;
      }
      for (var v = rMin; v <= rMax; v += step) values.push(v);
    } else if (part === "*") {
      for (var v = min; v <= max; v++) values.push(v);
    } else if (part.indexOf("-") !== -1) {
      var rp = part.split("-");
      for (var v = parseInt(rp[0], 10); v <= parseInt(rp[1], 10); v++) values.push(v);
    } else {
      values.push(parseInt(part, 10));
    }
  }
  return values;
}

// --- Popover ---

function showPopover(schedId, anchorEl) {
  var sched = null;
  for (var i = 0; i < schedules.length; i++) {
    if (schedules[i].id === schedId) { sched = schedules[i]; break; }
  }
  if (!sched || !popoverEl) return;

  var nextStr = sched.nextRunAt ? formatDateTime(new Date(sched.nextRunAt)) : "—";
  var lastStr = sched.lastRunAt ? formatDateTime(new Date(sched.lastRunAt)) : "Never";

  var html = '<div class="schedule-popover-name">' + escapeHtml(sched.name) + '</div>';
  html += '<div class="schedule-popover-meta">Next: <strong>' + nextStr + '</strong></div>';
  html += '<div class="schedule-popover-meta">Last: <strong>' + lastStr + '</strong></div>';
  if (sched.lastRunResult) {
    var rCls = sched.lastRunResult === "pass" ? "pass" : "fail";
    html += '<div class="schedule-popover-result ' + rCls + '">' + sched.lastRunResult + '</div>';
  }
  html += '<div class="schedule-popover-meta">' + cronToHuman(sched.cron) + '</div>';
  html += '<div class="schedule-popover-actions">';
  html += '<button class="schedule-popover-btn" data-action="edit" data-id="' + sched.id + '">Edit</button>';
  html += '<button class="schedule-popover-btn" data-action="toggle" data-id="' + sched.id + '">' + (sched.enabled ? "Disable" : "Enable") + '</button>';
  html += '<button class="schedule-popover-btn danger" data-action="delete" data-id="' + sched.id + '">Delete</button>';
  html += '</div>';

  popoverEl.innerHTML = html;
  popoverEl.classList.remove("hidden");

  // Position near anchor
  var rect = anchorEl.getBoundingClientRect();
  var popW = 260;
  var left = rect.left + rect.width / 2 - popW / 2;
  if (left < 8) left = 8;
  if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8;
  var top = rect.bottom + 6;
  if (top + 200 > window.innerHeight) top = rect.top - 200;

  popoverEl.style.left = left + "px";
  popoverEl.style.top = top + "px";

  // Action handlers
  var btns = popoverEl.querySelectorAll(".schedule-popover-btn");
  for (var i = 0; i < btns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        var action = btn.dataset.action;
        var id = btn.dataset.id;
        if (action === "edit") {
          popoverEl.classList.add("hidden");
          openEditModal(id);
        } else if (action === "toggle") {
          send({ type: "schedule_toggle", id: id });
          popoverEl.classList.add("hidden");
        } else if (action === "delete") {
          if (confirm("Delete this schedule?")) {
            send({ type: "schedule_remove", id: id });
            popoverEl.classList.add("hidden");
          }
        }
      });
    })(btns[i]);
  }
}

// --- Edit Modal ---

function setupEditModal() {
  if (!editModal) return;

  // Close
  document.getElementById("schedule-edit-close").addEventListener("click", function () { closeEditModal(); });
  document.getElementById("sched-cancel").addEventListener("click", function () { closeEditModal(); });
  editModal.querySelector(".confirm-backdrop").addEventListener("click", function () { closeEditModal(); });

  // Presets
  var presetBtns = document.querySelectorAll("#sched-presets .sched-preset-btn");
  for (var i = 0; i < presetBtns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function () {
        selectPreset(btn.dataset.preset);
      });
    })(presetBtns[i]);
  }

  // Day-of-week buttons
  var dowBtns = document.querySelectorAll("#sched-dow-row .sched-dow-btn");
  for (var i = 0; i < dowBtns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function () {
        btn.classList.toggle("active");
        updateCronPreview();
      });
    })(dowBtns[i]);
  }

  // Time change
  document.getElementById("sched-time").addEventListener("change", function () {
    updateCronPreview();
  });

  // Save
  document.getElementById("sched-save").addEventListener("click", function () {
    saveSchedule();
  });

  // Delete
  document.getElementById("sched-delete").addEventListener("click", function () {
    if (editingId && confirm("Delete this schedule?")) {
      send({ type: "schedule_remove", id: editingId });
      closeEditModal();
    }
  });
}

var currentPreset = "daily";

function selectPreset(preset) {
  currentPreset = preset;
  var presetBtns = document.querySelectorAll("#sched-presets .sched-preset-btn");
  for (var i = 0; i < presetBtns.length; i++) {
    presetBtns[i].classList.toggle("active", presetBtns[i].dataset.preset === preset);
  }

  var dowField = document.getElementById("sched-dow-field");
  if (preset === "custom" || preset === "weekly") {
    dowField.style.display = "";
  } else {
    dowField.style.display = "none";
  }

  // Set default DOW for weekly = current day
  if (preset === "weekly") {
    var today = new Date().getDay();
    var dowBtns = document.querySelectorAll("#sched-dow-row .sched-dow-btn");
    for (var i = 0; i < dowBtns.length; i++) {
      dowBtns[i].classList.toggle("active", parseInt(dowBtns[i].dataset.dow) === today);
    }
  }

  updateCronPreview();
}

function getSelectedDays() {
  var days = [];
  var btns = document.querySelectorAll("#sched-dow-row .sched-dow-btn.active");
  for (var i = 0; i < btns.length; i++) {
    days.push(parseInt(btns[i].dataset.dow));
  }
  return days;
}

function buildCron() {
  var timeVal = document.getElementById("sched-time").value || "09:00";
  var parts = timeVal.split(":");
  var hour = parseInt(parts[0], 10);
  var minute = parseInt(parts[1], 10);

  var minuteStr = String(minute);
  var hourStr = String(hour);
  var domStr = "*";
  var monthStr = "*";
  var dowStr = "*";

  if (currentPreset === "daily") {
    // every day
  } else if (currentPreset === "weekdays") {
    dowStr = "1-5";
  } else if (currentPreset === "weekly" || currentPreset === "custom") {
    var days = getSelectedDays();
    if (days.length > 0 && days.length < 7) {
      dowStr = days.sort().join(",");
    }
  } else if (currentPreset === "monthly") {
    domStr = String(new Date().getDate());
  }

  return minuteStr + " " + hourStr + " " + domStr + " " + monthStr + " " + dowStr;
}

function updateCronPreview() {
  var cron = buildCron();
  var humanEl = document.getElementById("sched-human-text");
  var cronEl = document.getElementById("sched-cron-text");
  if (humanEl) humanEl.textContent = cronToHuman(cron);
  if (cronEl) cronEl.textContent = cron;
}

function openEditModal(schedId) {
  if (!editModal) return;
  editingId = schedId;

  var titleEl = document.getElementById("schedule-edit-title");
  var nameEl = document.getElementById("sched-name");
  var loopSelect = document.getElementById("sched-loop-select");
  var timeEl = document.getElementById("sched-time");
  var enabledEl = document.getElementById("sched-enabled");
  var deleteBtn = document.getElementById("sched-delete");
  var historyField = document.getElementById("sched-history-field");

  // Populate loop dropdown
  loopSelect.innerHTML = '<option value="">Select a loop...</option>';
  for (var i = 0; i < availableLoops.length; i++) {
    var loop = availableLoops[i];
    var opt = document.createElement("option");
    opt.value = loop.loopId;
    opt.textContent = loop.loopId + (loop.summary ? " — " + loop.summary : "");
    loopSelect.appendChild(opt);
  }

  if (schedId) {
    // Editing existing
    titleEl.textContent = "Edit Schedule";
    deleteBtn.style.display = "";

    var sched = null;
    for (var i = 0; i < schedules.length; i++) {
      if (schedules[i].id === schedId) { sched = schedules[i]; break; }
    }
    if (!sched) return;

    nameEl.value = sched.name;
    loopSelect.value = sched.loopId || "";
    enabledEl.checked = sched.enabled;

    // Parse cron to set preset + time
    var parsed = parseCronSimple(sched.cron);
    if (parsed) {
      var h = parsed.hours[0] || 9;
      var m = parsed.minutes[0] || 0;
      timeEl.value = pad(h) + ":" + pad(m);

      // Determine preset from cron
      var dowField = parsed.daysOfWeek;
      var domField = parsed.daysOfMonth;
      if (dowField.length === 7 && domField.length === 31) {
        selectPreset("daily");
      } else if (dowField.length === 5 && dowField[0] === 1 && dowField[4] === 5) {
        selectPreset("weekdays");
      } else if (domField.length < 31 && domField.length > 0) {
        selectPreset("monthly");
      } else {
        selectPreset("custom");
        var dowBtns = document.querySelectorAll("#sched-dow-row .sched-dow-btn");
        for (var j = 0; j < dowBtns.length; j++) {
          var d = parseInt(dowBtns[j].dataset.dow);
          dowBtns[j].classList.toggle("active", dowField.indexOf(d) !== -1);
        }
      }
    }

    // Show history
    if (sched.runHistory && sched.runHistory.length > 0) {
      historyField.style.display = "";
      renderHistory(sched.runHistory);
    } else {
      historyField.style.display = "none";
    }
  } else {
    // New schedule
    titleEl.textContent = "New Schedule";
    deleteBtn.style.display = "none";
    historyField.style.display = "none";
    nameEl.value = "";
    loopSelect.value = "";
    timeEl.value = "09:00";
    enabledEl.checked = true;
    selectPreset("daily");
  }

  updateCronPreview();
  editModal.classList.remove("hidden");
}

function closeEditModal() {
  if (editModal) editModal.classList.add("hidden");
  editingId = null;
}

function saveSchedule() {
  var name = document.getElementById("sched-name").value.trim();
  var loopId = document.getElementById("sched-loop-select").value;
  var enabled = document.getElementById("sched-enabled").checked;
  var cron = buildCron();

  if (!name) {
    alert("Please enter a schedule name.");
    return;
  }
  if (!loopId) {
    alert("Please select a loop.");
    return;
  }

  if (editingId) {
    send({
      type: "schedule_update",
      id: editingId,
      data: { name: name, loopId: loopId, cron: cron, enabled: enabled },
    });
  } else {
    send({
      type: "schedule_add",
      data: { name: name, loopId: loopId, cron: cron, enabled: enabled },
    });
  }

  closeEditModal();
}

function renderHistory(history) {
  var el = document.getElementById("sched-history");
  if (!el) return;
  if (!history || history.length === 0) {
    el.innerHTML = '<div class="sched-history-empty">No runs yet</div>';
    return;
  }

  var html = "";
  // Show most recent first
  var sorted = history.slice().reverse();
  for (var i = 0; i < sorted.length; i++) {
    var run = sorted[i];
    html += '<div class="sched-history-item">';
    html += '<span class="sched-history-dot ' + (run.result || "") + '"></span>';
    html += '<span class="sched-history-date">' + formatDateTime(new Date(run.startedAt)) + '</span>';
    html += '<span class="sched-history-result">' + (run.result || "?") + '</span>';
    html += '<span class="sched-history-iterations">' + (run.iterations || 0) + ' iter</span>';
    html += '</div>';
  }
  el.innerHTML = html;
}

// --- Message handlers ---

export function handleSchedulesUpdated(msg) {
  schedules = msg.schedules || [];
  if (modal && !modal.classList.contains("hidden")) {
    render();
  }
}

export function handleScheduleLoopsList(msg) {
  availableLoops = msg.loops || [];
}

export function handleScheduleRunStarted(msg) {
  // Could add a visual indicator on the calendar
  if (modal && !modal.classList.contains("hidden")) {
    render();
  }
}

export function handleScheduleRunFinished(msg) {
  // Refresh schedules
  send({ type: "schedule_list" });
}

// --- Utility ---

function getWeekStart(date) {
  var d = new Date(date);
  d.setDate(d.getDate() - d.getDay());
  d.setHours(0, 0, 0, 0);
  return d;
}

function pad(n) {
  return n < 10 ? "0" + n : String(n);
}

function escapeHtml(str) {
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function formatDateTime(d) {
  return MONTH_NAMES[d.getMonth()].substring(0, 3) + " " + d.getDate() + ", " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

/**
 * Convert cron expression to human-readable text.
 */
function cronToHuman(cron) {
  if (!cron) return "";
  var parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;

  var minute = parts[0];
  var hour = parts[1];
  var dom = parts[2];
  var month = parts[3];
  var dow = parts[4];

  var timeStr = pad(parseInt(hour, 10)) + ":" + pad(parseInt(minute, 10));

  if (dow === "*" && dom === "*" && month === "*") {
    return "Every day at " + timeStr;
  }

  if (dow === "1-5" && dom === "*") {
    return "Weekdays at " + timeStr;
  }

  if (dom !== "*" && dow === "*") {
    return "Monthly on day " + dom + " at " + timeStr;
  }

  if (dow !== "*" && dom === "*") {
    var dayNames = dow.split(",").map(function (d) {
      return DAY_NAMES[parseInt(d, 10)] || d;
    });
    return "Every " + dayNames.join(", ") + " at " + timeStr;
  }

  return cron;
}
