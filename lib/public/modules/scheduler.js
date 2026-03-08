/**
 * Scheduler module — Calendar + Tasks for unified Ralph Loop registry.
 *
 * Calendar tab: shows scheduled loops (cron != null) on a month/week grid.
 * Tasks tab: lists ALL loop records (one-off + scheduled) for reuse.
 * Edit modal: change cron/name/enabled for existing records.
 */

var ctx = null;
var records = []; // all loop registry records

// Calendar state
var currentView = "month";
var viewDate = new Date();
var currentTab = "calendar"; // "calendar" | "library"

// DOM refs — panel (chat-area override, like sticky notes archive)
var panel = null;    // #scheduler-panel (dynamically created in #app)
var bodyEl = null;
var libraryEl = null;
var monthLabel = null;
var calHeader = null;
var editModal = null;
var popoverEl = null;
var panelOpen = false;

// Edit state
var editingId = null;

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
  editModal = document.getElementById("schedule-edit-modal");
  popoverEl = document.getElementById("schedule-popover");

  // Sidebar button
  var btn = document.getElementById("scheduler-btn");
  if (btn) {
    btn.addEventListener("click", function () {
      if (panelOpen) {
        closeScheduler();
      } else {
        openScheduler();
      }
    });
  }

  // Edit modal
  setupEditModal();

  // Close popover on outside click
  document.addEventListener("click", function (e) {
    if (popoverEl && !popoverEl.classList.contains("hidden") && !popoverEl.contains(e.target)) {
      popoverEl.classList.add("hidden");
    }
  });
}

function ensurePanel() {
  if (panel) return;

  var appEl = document.getElementById("app");
  if (!appEl) return;

  panel = document.createElement("div");
  panel.id = "scheduler-panel";
  panel.className = "hidden";

  // Header
  var header = document.createElement("div");
  header.className = "scheduler-panel-header";

  var titleWrap = document.createElement("div");
  titleWrap.className = "scheduler-panel-title-wrap";
  titleWrap.innerHTML = '<i data-lucide="calendar-clock"></i><h2>Scheduled Tasks</h2>';
  header.appendChild(titleWrap);

  // Tabs
  var tabs = document.createElement("div");
  tabs.className = "scheduler-panel-tabs";
  tabs.innerHTML =
    '<button class="scheduler-tab active" data-tab="calendar">Calendar</button>' +
    '<button class="scheduler-tab" data-tab="library">Tasks</button>';
  header.appendChild(tabs);

  var closeBtn = document.createElement("button");
  closeBtn.className = "scheduler-panel-close";
  closeBtn.title = "Back to chat";
  closeBtn.innerHTML = '<i data-lucide="x"></i>';
  closeBtn.addEventListener("click", function () { closeScheduler(); });
  header.appendChild(closeBtn);

  panel.appendChild(header);

  // Calendar header (nav, month label, view toggle)
  var calHdr = document.createElement("div");
  calHdr.className = "scheduler-header";
  calHdr.id = "scheduler-cal-header";
  calHdr.innerHTML =
    '<div class="scheduler-nav">' +
      '<button class="scheduler-nav-btn" id="scheduler-prev"><i data-lucide="chevron-left"></i></button>' +
      '<button class="scheduler-nav-btn" id="scheduler-next"><i data-lucide="chevron-right"></i></button>' +
    '</div>' +
    '<span class="scheduler-month-label" id="scheduler-month-label"></span>' +
    '<button class="scheduler-today-btn" id="scheduler-today">Today</button>' +
    '<div class="scheduler-view-toggle">' +
      '<button class="scheduler-view-btn active" data-view="month">Month</button>' +
      '<button class="scheduler-view-btn" data-view="week">Week</button>' +
    '</div>';
  panel.appendChild(calHdr);
  calHeader = calHdr;
  monthLabel = calHdr.querySelector("#scheduler-month-label");

  // Calendar body
  var body = document.createElement("div");
  body.className = "scheduler-body";
  body.id = "scheduler-body";
  panel.appendChild(body);
  bodyEl = body;

  // Library body
  var lib = document.createElement("div");
  lib.className = "scheduler-library hidden";
  lib.id = "scheduler-library";
  panel.appendChild(lib);
  libraryEl = lib;

  // FAB
  var fab = document.createElement("button");
  fab.className = "scheduler-fab";
  fab.id = "scheduler-add";
  fab.title = "New scheduled task";
  fab.textContent = "+";
  fab.addEventListener("click", function () {
    closeScheduler();
    if (ctx && ctx.openRalphWizard) ctx.openRalphWizard();
  });
  panel.appendChild(fab);

  appEl.appendChild(panel);

  // Bind tab switching
  var tabBtns = tabs.querySelectorAll(".scheduler-tab");
  for (var i = 0; i < tabBtns.length; i++) {
    (function (tab) {
      tab.addEventListener("click", function () {
        currentTab = tab.dataset.tab;
        for (var j = 0; j < tabBtns.length; j++) {
          tabBtns[j].classList.toggle("active", tabBtns[j] === tab);
        }
        switchTab();
      });
    })(tabBtns[i]);
  }

  // Calendar controls
  calHdr.querySelector("#scheduler-prev").addEventListener("click", function () { navigate(-1); });
  calHdr.querySelector("#scheduler-next").addEventListener("click", function () { navigate(1); });
  calHdr.querySelector("#scheduler-today").addEventListener("click", function () { viewDate = new Date(); render(); });

  // View toggle
  var viewBtns = calHdr.querySelectorAll(".scheduler-view-btn");
  for (var i = 0; i < viewBtns.length; i++) {
    (function (vbtn) {
      vbtn.addEventListener("click", function () {
        currentView = vbtn.dataset.view;
        for (var j = 0; j < viewBtns.length; j++) {
          viewBtns[j].classList.toggle("active", viewBtns[j] === vbtn);
        }
        render();
      });
    })(viewBtns[i]);
  }

  try { lucide.createIcons({ node: panel }); } catch (e) {}
}

// --- Open/Close ---

function openScheduler() {
  if (panelOpen) return;
  panelOpen = true;

  ensurePanel();
  if (!panel) return;

  var messagesEl = document.getElementById("messages");
  var inputArea = document.getElementById("input-area");
  var titleBar = document.querySelector("#main-column > .title-bar-content");
  var notesContainer = document.getElementById("sticky-notes-container");
  var notesArchive = document.getElementById("notes-archive");

  if (messagesEl) messagesEl.classList.add("hidden");
  if (inputArea) inputArea.classList.add("hidden");
  if (titleBar) titleBar.classList.add("hidden");
  if (notesContainer) notesContainer.classList.add("hidden");
  if (notesArchive) notesArchive.classList.add("hidden");

  panel.classList.remove("hidden");
  viewDate = new Date();
  send({ type: "loop_registry_list" });
  switchTab();
  try { lucide.createIcons({ node: panel }); } catch (e) {}

  // Mark sidebar button active
  var sidebarBtn = document.getElementById("scheduler-btn");
  if (sidebarBtn) sidebarBtn.classList.add("active");
}

export function closeScheduler() {
  if (!panelOpen) return;
  panelOpen = false;

  if (panel) panel.classList.add("hidden");
  if (popoverEl) popoverEl.classList.add("hidden");

  var messagesEl = document.getElementById("messages");
  var inputArea = document.getElementById("input-area");
  var titleBar = document.querySelector("#main-column > .title-bar-content");

  if (messagesEl) messagesEl.classList.remove("hidden");
  if (inputArea) inputArea.classList.remove("hidden");
  if (titleBar) titleBar.classList.remove("hidden");

  // Un-mark sidebar button
  var sidebarBtn = document.getElementById("scheduler-btn");
  if (sidebarBtn) sidebarBtn.classList.remove("active");
}

function send(msg) {
  if (ctx && ctx.ws && ctx.ws.readyState === 1) {
    ctx.ws.send(JSON.stringify(msg));
  }
}

function switchTab() {
  if (currentTab === "calendar") {
    if (bodyEl) bodyEl.classList.remove("hidden");
    if (libraryEl) libraryEl.classList.add("hidden");
    if (calHeader) calHeader.style.display = "";
    render();
  } else {
    if (bodyEl) bodyEl.classList.add("hidden");
    if (libraryEl) libraryEl.classList.remove("hidden");
    if (calHeader) calHeader.style.display = "none";
    renderLibrary();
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

// --- Render ---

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
    var weekStart = getWeekStart(viewDate);
    var weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    monthLabel.textContent = MONTH_NAMES[weekStart.getMonth()].substring(0, 3) + " " + weekStart.getDate() + " – " + MONTH_NAMES[weekEnd.getMonth()].substring(0, 3) + " " + weekEnd.getDate() + ", " + weekEnd.getFullYear();
  }
}

// --- Month View ---

function renderMonthView() {
  var year = viewDate.getFullYear();
  var month = viewDate.getMonth();
  var today = new Date();
  var todayStr = today.getFullYear() + "-" + pad(today.getMonth() + 1) + "-" + pad(today.getDate());

  var firstDay = new Date(year, month, 1);
  var startDay = new Date(firstDay);
  startDay.setDate(startDay.getDate() - firstDay.getDay());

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
      var cls = "scheduler-cell" + (isOther ? " other-month" : "") + (isToday ? " today" : "");
      html += '<div class="' + cls + '">';
      html += '<div class="scheduler-day-num">' + cursor.getDate() + '</div>';
      var events = getEventsForDate(cursor);
      for (var e = 0; e < events.length && e < 3; e++) {
        var ev = events[e];
        html += '<div class="scheduler-event ' + (ev.enabled ? "enabled" : "disabled") + '" data-rec-id="' + ev.id + '">';
        html += '<span class="scheduler-event-time">' + ev.timeStr + '</span> ' + esc(ev.name);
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
  attachEventClicks(bodyEl, ".scheduler-event[data-rec-id]");
}

// --- Week View ---

function renderWeekView() {
  var weekStart = getWeekStart(viewDate);
  var today = new Date();
  var todayStr = today.getFullYear() + "-" + pad(today.getMonth() + 1) + "-" + pad(today.getDate());

  var html = '<div class="scheduler-week-header"><div></div>';
  for (var d = 0; d < 7; d++) {
    var day = new Date(weekStart);
    day.setDate(day.getDate() + d);
    var dateStr = day.getFullYear() + "-" + pad(day.getMonth() + 1) + "-" + pad(day.getDate());
    html += '<div class="scheduler-week-header-cell' + (dateStr === todayStr ? ' today' : '') + '">';
    html += '<div class="wday">' + DAY_NAMES[d].toUpperCase() + '</div>';
    html += '<div class="wdate">' + day.getDate() + '</div></div>';
  }
  html += '</div><div class="scheduler-week-view">';
  html += '<div class="scheduler-week-time-col">';
  for (var h = 0; h < 24; h++) {
    html += '<div class="scheduler-week-time-label">' + (h === 0 ? "" : pad(h) + ":00") + '</div>';
  }
  html += '</div>';
  for (var d = 0; d < 7; d++) {
    var day = new Date(weekStart);
    day.setDate(day.getDate() + d);
    html += '<div class="scheduler-week-day-col">';
    for (var h = 0; h < 24; h++) {
      html += '<div class="scheduler-week-slot"></div>';
    }
    var events = getEventsForDate(day);
    for (var e = 0; e < events.length; e++) {
      var ev = events[e];
      var topPx = ev.hour * 48 + (ev.minute / 60) * 48;
      html += '<div class="scheduler-week-event ' + (ev.enabled ? "enabled" : "disabled") + '" data-rec-id="' + ev.id + '" style="top:' + topPx + 'px;height:24px">';
      html += ev.timeStr + " " + esc(ev.name) + '</div>';
    }
    html += '</div>';
  }
  html += '</div>';
  bodyEl.innerHTML = html;

  var weekView = bodyEl.querySelector(".scheduler-week-view");
  if (weekView) weekView.scrollTop = Math.max(0, today.getHours() - 2) * 48;
  attachEventClicks(bodyEl, ".scheduler-week-event[data-rec-id]");
}

// --- Tasks ---

function renderLibrary() {
  if (!libraryEl) return;
  if (records.length === 0) {
    libraryEl.innerHTML = '<div class="scheduler-empty"><div class="scheduler-empty-icon">📋</div><div class="scheduler-empty-text">No tasks yet</div><div class="scheduler-empty-hint">Create a new Ralph Loop to get started</div></div>';
    return;
  }

  var sorted = records.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  var html = '<div class="job-library-list">';
  for (var i = 0; i < sorted.length; i++) {
    var rec = sorted[i];
    var isScheduled = !!rec.cron;
    var lastRun = rec.runs && rec.runs.length > 0 ? rec.runs[rec.runs.length - 1] : null;
    var statusCls = rec.lastRunResult === "pass" ? "pass" : (rec.lastRunResult ? "fail" : "");

    html += '<div class="job-library-item" data-rec-id="' + rec.id + '">';
    html += '<div class="job-library-header">';
    html += '<span class="job-library-name">' + esc(rec.name || rec.id) + '</span>';
    if (isScheduled) {
      html += '<span class="job-library-badge scheduled">' + (rec.enabled ? 'Scheduled' : 'Paused') + '</span>';
    } else {
      html += '<span class="job-library-badge oneoff">One-off</span>';
    }
    html += '</div>';

    html += '<div class="job-library-meta">';
    if (rec.task) {
      html += '<div class="job-library-task">' + esc(rec.task.substring(0, 120)) + (rec.task.length > 120 ? '...' : '') + '</div>';
    }
    if (isScheduled) {
      html += '<div class="job-library-cron">' + cronToHuman(rec.cron) + '</div>';
    }
    if (lastRun) {
      html += '<div class="job-library-last-run">Last: ' + formatDateTime(new Date(lastRun.finishedAt || lastRun.startedAt)) + ' — <span class="' + statusCls + '">' + (lastRun.result || "?") + '</span> (' + lastRun.iterations + ' iter)</div>';
    }
    html += '</div>';

    html += '<div class="job-library-actions">';
    html += '<button class="job-lib-btn" data-action="rerun" data-id="' + rec.id + '">Re-run</button>';
    if (isScheduled) {
      html += '<button class="job-lib-btn" data-action="toggle" data-id="' + rec.id + '">' + (rec.enabled ? 'Pause' : 'Enable') + '</button>';
    } else {
      html += '<button class="job-lib-btn" data-action="schedule" data-id="' + rec.id + '">Schedule</button>';
    }
    html += '<button class="job-lib-btn" data-action="edit" data-id="' + rec.id + '">Edit</button>';
    html += '<button class="job-lib-btn danger" data-action="delete" data-id="' + rec.id + '">Delete</button>';
    html += '</div>';
    html += '</div>';
  }
  html += '</div>';
  libraryEl.innerHTML = html;

  // Attach action handlers
  var btns = libraryEl.querySelectorAll(".job-lib-btn");
  for (var i = 0; i < btns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        var action = btn.dataset.action;
        var id = btn.dataset.id;
        if (action === "rerun") {
          send({ type: "loop_registry_rerun", id: id });
        } else if (action === "toggle") {
          send({ type: "loop_registry_toggle", id: id });
        } else if (action === "schedule") {
          openEditModal(id);
        } else if (action === "edit") {
          openEditModal(id);
        } else if (action === "delete") {
          if (confirm("Delete this job and its schedule?")) {
            send({ type: "loop_registry_remove", id: id });
          }
        }
      });
    })(btns[i]);
  }
}

// --- Events for calendar ---

function getEventsForDate(date) {
  var results = [];
  var dow = date.getDay();
  var dom = date.getDate();
  var month = date.getMonth() + 1;

  for (var i = 0; i < records.length; i++) {
    var r = records[i];
    if (!r.cron) continue; // only scheduled
    var parsed = parseCronSimple(r.cron);
    if (!parsed) continue;
    if (parsed.months.indexOf(month) === -1) continue;
    if (parsed.daysOfMonth.indexOf(dom) === -1) continue;
    if (parsed.daysOfWeek.indexOf(dow) === -1) continue;
    for (var h = 0; h < parsed.hours.length; h++) {
      for (var m = 0; m < parsed.minutes.length; m++) {
        results.push({
          id: r.id, name: r.name, enabled: r.enabled,
          hour: parsed.hours[h], minute: parsed.minutes[m],
          timeStr: pad(parsed.hours[h]) + ":" + pad(parsed.minutes[m]),
        });
      }
    }
  }
  results.sort(function (a, b) { return a.hour * 60 + a.minute - (b.hour * 60 + b.minute); });
  return results;
}

// --- Popover ---

function showPopover(recId, anchorEl) {
  var rec = null;
  for (var i = 0; i < records.length; i++) {
    if (records[i].id === recId) { rec = records[i]; break; }
  }
  if (!rec || !popoverEl) return;

  var nextStr = rec.nextRunAt ? formatDateTime(new Date(rec.nextRunAt)) : "—";
  var lastStr = rec.lastRunAt ? formatDateTime(new Date(rec.lastRunAt)) : "Never";

  var html = '<div class="schedule-popover-name">' + esc(rec.name) + '</div>';
  html += '<div class="schedule-popover-meta">Next: <strong>' + nextStr + '</strong></div>';
  html += '<div class="schedule-popover-meta">Last: <strong>' + lastStr + '</strong></div>';
  if (rec.lastRunResult) {
    html += '<div class="schedule-popover-result ' + (rec.lastRunResult === "pass" ? "pass" : "fail") + '">' + rec.lastRunResult + '</div>';
  }
  html += '<div class="schedule-popover-meta">' + cronToHuman(rec.cron) + '</div>';
  html += '<div class="schedule-popover-actions">';
  html += '<button class="schedule-popover-btn" data-action="edit" data-id="' + rec.id + '">Edit</button>';
  html += '<button class="schedule-popover-btn" data-action="toggle" data-id="' + rec.id + '">' + (rec.enabled ? "Pause" : "Enable") + '</button>';
  html += '<button class="schedule-popover-btn" data-action="rerun" data-id="' + rec.id + '">Re-run</button>';
  html += '<button class="schedule-popover-btn danger" data-action="delete" data-id="' + rec.id + '">Delete</button>';
  html += '</div>';

  popoverEl.innerHTML = html;
  popoverEl.classList.remove("hidden");

  var rect = anchorEl.getBoundingClientRect();
  var left = Math.max(8, Math.min(rect.left, window.innerWidth - 268));
  var top = rect.bottom + 6;
  if (top + 200 > window.innerHeight) top = rect.top - 200;
  popoverEl.style.left = left + "px";
  popoverEl.style.top = top + "px";

  var btns = popoverEl.querySelectorAll(".schedule-popover-btn");
  for (var i = 0; i < btns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        var action = btn.dataset.action;
        var id = btn.dataset.id;
        popoverEl.classList.add("hidden");
        if (action === "edit") openEditModal(id);
        else if (action === "toggle") send({ type: "loop_registry_toggle", id: id });
        else if (action === "rerun") send({ type: "loop_registry_rerun", id: id });
        else if (action === "delete" && confirm("Delete this schedule?")) send({ type: "loop_registry_remove", id: id });
      });
    })(btns[i]);
  }
}

function attachEventClicks(container, selector) {
  var els = container.querySelectorAll(selector);
  for (var i = 0; i < els.length; i++) {
    (function (el) {
      el.addEventListener("click", function (e) {
        e.stopPropagation();
        showPopover(el.dataset.recId, el);
      });
    })(els[i]);
  }
}

// --- Edit Modal (for changing cron/name on existing records) ---

function setupEditModal() {
  if (!editModal) return;
  document.getElementById("schedule-edit-close").addEventListener("click", function () { closeEditModal(); });
  document.getElementById("sched-cancel").addEventListener("click", function () { closeEditModal(); });
  editModal.querySelector(".confirm-backdrop").addEventListener("click", function () { closeEditModal(); });

  // Presets
  var presetBtns = document.querySelectorAll("#sched-presets .sched-preset-btn");
  for (var i = 0; i < presetBtns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function () { selectPreset(btn.dataset.preset); });
    })(presetBtns[i]);
  }

  // DOW
  var dowBtns = document.querySelectorAll("#sched-dow-row .sched-dow-btn");
  for (var i = 0; i < dowBtns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function () { btn.classList.toggle("active"); updateEditCronPreview(); });
    })(dowBtns[i]);
  }

  document.getElementById("sched-time").addEventListener("change", function () { updateEditCronPreview(); });
  document.getElementById("sched-save").addEventListener("click", function () { saveEdit(); });
  document.getElementById("sched-delete").addEventListener("click", function () {
    if (editingId && confirm("Delete this job?")) {
      send({ type: "loop_registry_remove", id: editingId });
      closeEditModal();
    }
  });
}

var editPreset = "daily";

function selectPreset(preset) {
  editPreset = preset;
  var btns = document.querySelectorAll("#sched-presets .sched-preset-btn");
  for (var i = 0; i < btns.length; i++) btns[i].classList.toggle("active", btns[i].dataset.preset === preset);
  var dowField = document.getElementById("sched-dow-field");
  if (dowField) dowField.style.display = (preset === "custom" || preset === "weekly") ? "" : "none";
  updateEditCronPreview();
}

function buildEditCron() {
  var timeVal = document.getElementById("sched-time").value || "09:00";
  var parts = timeVal.split(":");
  var h = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10);
  var dow = "*";
  if (editPreset === "weekdays") dow = "1-5";
  else if (editPreset === "weekly" || editPreset === "custom") {
    var days = [];
    var btns = document.querySelectorAll("#sched-dow-row .sched-dow-btn.active");
    for (var i = 0; i < btns.length; i++) days.push(btns[i].dataset.dow);
    if (days.length > 0 && days.length < 7) dow = days.sort().join(",");
  } else if (editPreset === "monthly") {
    return m + " " + h + " " + new Date().getDate() + " * *";
  }
  return m + " " + h + " * * " + dow;
}

function updateEditCronPreview() {
  var cron = buildEditCron();
  var humanEl = document.getElementById("sched-human-text");
  var cronEl = document.getElementById("sched-cron-text");
  if (humanEl) humanEl.textContent = cronToHuman(cron);
  if (cronEl) cronEl.textContent = cron;
}

function openEditModal(recId) {
  if (!editModal) return;
  editingId = recId;
  var rec = null;
  for (var i = 0; i < records.length; i++) {
    if (records[i].id === recId) { rec = records[i]; break; }
  }
  if (!rec) return;

  document.getElementById("schedule-edit-title").textContent = "Edit Schedule";
  document.getElementById("sched-name").value = rec.name || "";
  document.getElementById("sched-enabled").checked = rec.enabled;
  document.getElementById("sched-delete").style.display = "";

  // Show job name
  var jobNameEl = document.getElementById("sched-job-name");
  if (jobNameEl) jobNameEl.textContent = rec.task ? rec.task.substring(0, 80) : rec.id;

  // History
  var historyField = document.getElementById("sched-history-field");
  if (rec.runs && rec.runs.length > 0) {
    if (historyField) historyField.style.display = "";
    renderHistory(rec.runs);
  } else {
    if (historyField) historyField.style.display = "none";
  }

  // Parse cron
  if (rec.cron) {
    var parsed = parseCronSimple(rec.cron);
    if (parsed) {
      document.getElementById("sched-time").value = pad(parsed.hours[0] || 9) + ":" + pad(parsed.minutes[0] || 0);
      var dowArr = parsed.daysOfWeek;
      if (dowArr.length === 7) selectPreset("daily");
      else if (dowArr.length === 5 && dowArr[0] === 1 && dowArr[4] === 5) selectPreset("weekdays");
      else {
        selectPreset("custom");
        var dowBtns = document.querySelectorAll("#sched-dow-row .sched-dow-btn");
        for (var j = 0; j < dowBtns.length; j++) {
          dowBtns[j].classList.toggle("active", dowArr.indexOf(parseInt(dowBtns[j].dataset.dow)) !== -1);
        }
      }
    }
  } else {
    document.getElementById("sched-time").value = "09:00";
    selectPreset("daily");
  }

  updateEditCronPreview();
  editModal.classList.remove("hidden");
}

function closeEditModal() {
  if (editModal) editModal.classList.add("hidden");
  editingId = null;
}

function saveEdit() {
  var name = document.getElementById("sched-name").value.trim();
  var enabled = document.getElementById("sched-enabled").checked;
  var cron = buildEditCron();
  if (!name) { alert("Please enter a name."); return; }

  send({
    type: "loop_registry_update",
    id: editingId,
    data: { name: name, cron: cron, enabled: enabled },
  });
  closeEditModal();
}

function renderHistory(runs) {
  var el = document.getElementById("sched-history");
  if (!el || !runs || runs.length === 0) { if (el) el.innerHTML = '<div class="sched-history-empty">No runs yet</div>'; return; }
  var html = "";
  var sorted = runs.slice().reverse();
  for (var i = 0; i < sorted.length; i++) {
    var run = sorted[i];
    html += '<div class="sched-history-item"><span class="sched-history-dot ' + (run.result || "") + '"></span>';
    html += '<span class="sched-history-date">' + formatDateTime(new Date(run.startedAt)) + '</span>';
    html += '<span class="sched-history-result">' + (run.result || "?") + '</span>';
    html += '<span class="sched-history-iterations">' + (run.iterations || 0) + ' iter</span></div>';
  }
  el.innerHTML = html;
}

// --- Public API ---

export function openSchedulerToTab(tab) {
  currentTab = tab || "calendar";
  // If already open, just switch tab
  if (panelOpen) {
    ensurePanel();
    if (panel) {
      var tabs = panel.querySelectorAll(".scheduler-tab");
      for (var i = 0; i < tabs.length; i++) {
        var t = tabs[i];
        t.classList.toggle("active", t.getAttribute("data-tab") === currentTab);
      }
    }
    switchTab();
    return;
  }
  openScheduler();
  // Now switch to target tab
  ensurePanel();
  if (panel) {
    var tabs = panel.querySelectorAll(".scheduler-tab");
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      t.classList.toggle("active", t.getAttribute("data-tab") === currentTab);
    }
  }
  switchTab();
}

export function isSchedulerOpen() {
  return panelOpen;
}

// --- Message handlers ---

export function handleLoopRegistryUpdated(msg) {
  records = msg.records || [];
  if (panelOpen) {
    if (currentTab === "calendar") render();
    else renderLibrary();
  }
}

export function handleScheduleRunStarted(msg) {
  if (panelOpen) render();
}

export function handleScheduleRunFinished(msg) {
  send({ type: "loop_registry_list" });
}

export function handleLoopScheduled(msg) {
  // A loop was just registered as scheduled (from approval bar)
  send({ type: "loop_registry_list" });
}

// --- Cron parser (client-side) ---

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
      if (sp[0] !== "*") { var rp = sp[0].split("-"); rMin = parseInt(rp[0], 10); rMax = rp.length > 1 ? parseInt(rp[1], 10) : rMin; }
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

// --- Utility ---

function getWeekStart(date) {
  var d = new Date(date);
  d.setDate(d.getDate() - d.getDay());
  d.setHours(0, 0, 0, 0);
  return d;
}

function pad(n) { return n < 10 ? "0" + n : String(n); }
function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

function formatDateTime(d) {
  return MONTH_NAMES[d.getMonth()].substring(0, 3) + " " + d.getDate() + ", " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

function cronToHuman(cron) {
  if (!cron) return "";
  var parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;
  var t = pad(parseInt(parts[1], 10)) + ":" + pad(parseInt(parts[0], 10));
  var dow = parts[4], dom = parts[2];
  if (dow === "*" && dom === "*") return "Every day at " + t;
  if (dow === "1-5" && dom === "*") return "Weekdays at " + t;
  if (dom !== "*" && dow === "*") return "Monthly on day " + dom + " at " + t;
  if (dow !== "*" && dom === "*") {
    var ds = dow.split(",").map(function (d) { return DAY_NAMES[parseInt(d, 10)] || d; });
    return "Every " + ds.join(", ") + " at " + t;
  }
  return cron;
}
