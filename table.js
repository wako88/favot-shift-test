/* ===========================
   Favot Shift Ver1.0
   table.js
=========================== */

const SHIFT_MASTER = [
    "",
    "早①",
    "早②",
    "遅",
    "夜①",
    "夜②",
    "休",
    "有"
];

const SHIFT_DISPLAY_NAMES = {
    "早①": "早",
    "夜①": "夜"
};

const EARLY1_SHIFT = SHIFT_MASTER[1];
const EARLY2_SHIFT = SHIFT_MASTER[2];
const LATE_SHIFT = SHIFT_MASTER[3];
const NIGHT1_SHIFT = SHIFT_MASTER[4];
const NIGHT2_SHIFT = SHIFT_MASTER[5];
const REST_SHIFT = SHIFT_MASTER[6];

function getShiftDisplayName(shift) {
    return SHIFT_DISPLAY_NAMES[shift] || shift || "";
}

const COUNT_COLUMNS = [
    { key: "early", label: "早", className: "earlyCount" },
    { key: "late", label: "遅", className: "lateCount" },
    { key: "night", label: "夜", className: "nightCount" },
    { key: "rest", label: "休", className: "restCount" }
];

const AUTO_SHIFT_CONFIG = {
    minRestDays: 8,
    maxRestDays: 9,
    minCategoryCount: 7,
    maxCategoryCount: 9,
    minEarlyCount: 7,
    maxEarlyCount: 9,
    minNightCount: 7,
    maxNightCount: 8,
    minLateCount: 6,
    maxLateCount: 7,
    targetLateCount: 7,
    maxConsecutiveWorkDays: 5,
    targetConsecutiveRest: 2,
    largeImbalanceThreshold: 3,
    nightBeforeWeekendLowCountWeight: 18,
    searchAttempts: 12,
    useV2CorePhase1: true
};

function buildTable() {

    const [year, month] = monthSelect.value.split("-");
    const days = new Date(year, month, 0).getDate();

    createHeader(year, month, days);
    createBody(days);
    if (typeof renderRestTargetSettings === "function") {
        renderRestTargetSettings(collectRestTargetSettings());
    }
    attachCellEvents();
    updateCount();
    clearAutoWarnings();

}

function createHeader(year, month, days) {

    let html = `
        <tr>
            <th class="staffHeaderCell stickyLeft">スタッフ</th>
    `;

    for (let day = 1; day <= days; day++) {

        const date = new Date(year, month - 1, day);
        const week = ["日", "月", "火", "水", "木", "金", "土"][date.getDay()];

        let cls = "";
        if (date.getDay() === 6) cls = "sat";
        if (date.getDay() === 0) cls = "sun";

        html += `
            <th class="dateHeaderCell ${cls}">
                ${day}
                <small>${week}</small>
            </th>
        `;

    }

    COUNT_COLUMNS.forEach(column => {

        html += `
            <th class="countHeaderCell ${column.className}">
                ${column.label}
            </th>
        `;

    });

    html += `
        </tr>
    `;

    shiftHead.innerHTML = html;

}

function createBody(days) {

    let html = "";
    const activeStaff = getShiftTableStaffOrder();

    activeStaff.forEach(staff => {

        html += `
            <tr data-id="${staff.id}">
                <th class="staffCell stickyLeft">${staff.name}</th>
        `;

        for (let day = 1; day <= days; day++) {

            html += `
                <td class="shiftCell" data-shift=""></td>
            `;

        }

        COUNT_COLUMNS.forEach(column => {

            html += `
                <td class="countCell ${column.className}">0</td>
            `;

        });

        html += `
            </tr>
        `;

    });

    shiftBody.innerHTML = html;

}

function getShiftTableStaffOrder() {

    return staffList
        .map((staff, index) => ({ staff, index }))
        .filter(item => item.staff.enabled)
        .sort((a, b) => {
            const aExecutive = isExecutiveStaff(a.staff);
            const bExecutive = isExecutiveStaff(b.staff);

            if (aExecutive !== bExecutive) return aExecutive ? -1 : 1;
            return a.index - b.index;
        })
        .map(item => item.staff);

}

function attachCellEvents() {

    const cells = document.querySelectorAll("#shiftBody td[data-shift]");

    cells.forEach(cell => {

        cell.addEventListener("click", () => {

            let current = cell.dataset.shift;
            let index = SHIFT_MASTER.indexOf(current);

            index++;
            if (index >= SHIFT_MASTER.length) index = 0;

            current = SHIFT_MASTER[index];
            cell.dataset.shift = current;
            cell.textContent = getShiftDisplayName(current);

            cell.classList.remove("autoAssignedCell", "autoWarningCell");
            delete cell.dataset.autoAssigned;

            if (current) {
                cell.dataset.source = "manual";
            } else {
                delete cell.dataset.source;
            }

            updateCount();
            clearAutoWarnings();
            saveData();

        });

    });

}

function updateCount() {

    document.querySelectorAll("#shiftBody tr").forEach(row => {

        const counts = getEmptyCounts();

        row.querySelectorAll("td[data-shift]").forEach(cell => {
            addShiftToCounts(counts, cell.dataset.shift);
        });

        row.querySelector(".earlyCount").textContent = counts.early;
        row.querySelector(".lateCount").textContent = counts.late;
        row.querySelector(".nightCount").textContent = counts.night;
        row.querySelector(".restCount").textContent = counts.rest;

    });

}

function createAutoShift() {

    const bestPlan = findBestAutoShiftPlan();
    const context = createAutoShiftContext();

    if (context.staffStates.length === 0) {
        showAutoWarnings(["自動作成対象の社員がいません。スタッフ管理で自動対象を確認してください。"]);
        return;
    }

    applyShiftPlan(context, bestPlan);
    writeAutoShiftToTable(context);
    repairRequiredShiftPairs(context);
    writeAutoShiftToTable(context);

    updateCount();

    const warnings = validateAutoShift(context);
    showAutoWarnings(warnings);
    saveData();

}

function findBestAutoShiftPlan() {

    let bestPlan = null;
    const attempts = [];

    for (let attempt = 0; attempt < AUTO_SHIFT_CONFIG.searchAttempts; attempt++) {

        clearAutoAssignedCells();
        const context = createAutoShiftContext(attempt);

        if (context.staffStates.length === 0) {
            return captureShiftPlan(context);
        }

        buildAutoShiftPlan(context);
        const plan = captureShiftPlan(context);
        attempts.push(plan);

        if (!bestPlan || comparePlanScore(plan.score, bestPlan.score) < 0) {
            bestPlan = plan;
        }

    }

    clearAutoAssignedCells();
    const summary = {
        selectedAttempt: bestPlan ? bestPlan.attempt : null,
        uniquePatterns: new Set(attempts.map(plan => plan.fingerprint)).size,
        attempts: attempts.map(plan => ({
            attempt: plan.attempt,
            fingerprint: plan.fingerprint,
            score: plan.score
        }))
    };

    window.lastAutoShiftSearchSummary = summary;
    document.body.dataset.autoSearchSummary = JSON.stringify(summary);

    return bestPlan;

}

function buildAutoShiftPlan(context) {

    if (AUTO_SHIFT_CONFIG.useV2CorePhase1 && buildAutoShiftPlanV2Core(context)) {
        return;
    }

    buildAutoShiftPlanLegacy(context);

}

function buildAutoShiftPlanLegacy(context) {

    placeNightShifts(context);
    repairRequiredShiftPairs(context);
    applyGlobalNextDayRules(context);
    repairRequiredShiftPairs(context);
    adjustRestDays(context);
    placeDailyBaseShifts(context);
    repairRequiredShiftPairs(context);
    fillRemainingWork(context);
    reduceBlankCells(context);
    rebalanceBlankCells(context);
    repairRequiredShiftPairs(context);
    repairRestDayBounds(context);
    reduceBlankCells(context);
    polishAutoShift(context);
    repairRequiredShiftPairs(context);
    repairBlankCellsWithRequiredProtection(context);
    repairRequiredShiftPairs(context);
    repairRestDayBounds(context);
    

}

function buildAutoShiftPlanV2Core(context) {

    const dayPlans = createMonthlyShiftSlots(context);
    context.v2DayPlans = dayPlans;
    reflectExistingSlotAssignments(context, dayPlans);
    placeRequiredSlots(context, dayPlans);

    const mandatoryDemand = createMonthlyDemand(context, dayPlans);
    const targetWorkTotal = getTargetWorkTotal(context);
    const optionalSlots = selectOptionalSlots(context, dayPlans, targetWorkTotal - mandatoryDemand.work);
    const demand = createMonthlyDemand(context, dayPlans);
    const targets = createMonthlyTargets(context, demand);

    context.v2MonthlyDemand = demand;
    context.v2MonthlyTargets = targets;
    context.v2DemandSummary = {
        targetWorkTotal,
        mandatoryDemand,
        optionalAvailable: getOptionalSlots(dayPlans).length,
        optionalNeeded: targetWorkTotal - mandatoryDemand.work,
        optionalSelected: optionalSlots.map(slot => slot.day + 1),
        demand
    };

    syncAssignedSlotsFromContext(context, dayPlans, targets);
    placeDailyAssignmentSets(context, dayPlans, targets);
    fillV2RestCells(context, targets);

    return true;

}

function createMonthlyShiftSlots(context) {

    return Array.from({ length: context.days }, (_, day) => {
        const date = new Date(context.year, context.month - 1, day + 1);
        const weekday = date.getDay();
        const slots = [];

        addMonthlyShiftSlot(slots, day, weekday === 4 ? EARLY2_SHIFT : EARLY1_SHIFT, weekday === 4);
        addMonthlyShiftSlot(slots, day, LATE_SHIFT, false, weekday === 4);
        addMonthlyShiftSlot(slots, day, weekday === 3 ? NIGHT2_SHIFT : NIGHT1_SHIFT, weekday === 3);

        return {
            day,
            weekday,
            slots,
            protectedRests: []
        };
    });

}

function addMonthlyShiftSlot(slots, day, shift, required, optional = false) {

    if (slots.some(slot => slot.shift === shift)) return;

    slots.push({
        id: `${day}:${shift}`,
        day,
        shift,
        category: getShiftBalanceCategory(shift),
        required,
        optional,
        active: !optional,
        assigned: false,
        assignedState: null,
        assignedStaffId: null,
        assignedAutoTarget: false,
        fulfilledByManual: false,
        fulfilledByRequired: false,
        fulfilledByNonAuto: false
    });

}

function reflectExistingSlotAssignments(context, dayPlans) {

    document.querySelectorAll("#shiftBody tr").forEach(row => {
        const staffId = Number(row.dataset.id);
        const staff = staffList.find(item => item.id === staffId);
        const autoTarget = isAutoTargetStaff(staff);
        const state = context.staffStates.find(item => item.staff.id === staffId) || null;

        row.querySelectorAll("td[data-shift]").forEach((cell, day) => {
            const shift = cell.dataset.shift || "";
            if (!isWorkShift(shift)) return;

            const slot = getSlotForShift(dayPlans, day, shift);
            if (!slot) return;

            const manual = cell.dataset.source !== "auto" && cell.dataset.autoAssigned !== "true";
            const required = cell.dataset.requiredShift === "true";

            markSlotAssigned(slot, {
                state,
                staffId,
                autoTarget,
                manual,
                required,
                nonAuto: !autoTarget
            });
        });
    });

}

function getSlotForShift(dayPlans, day, shift) {

    const dayPlan = dayPlans[day];
    if (!dayPlan) return null;
    return dayPlan.slots.find(slot => slot.shift === shift) || null;

}

function markSlotAssigned(slot, details) {

    slot.active = true;
    slot.assigned = true;
    slot.assignedState = details.state || null;
    slot.assignedStaffId = details.staffId || null;
    slot.assignedAutoTarget = !!details.autoTarget;
    slot.fulfilledByManual = slot.fulfilledByManual || !!details.manual;
    slot.fulfilledByRequired = slot.fulfilledByRequired || !!details.required;
    slot.fulfilledByNonAuto = slot.fulfilledByNonAuto || !!details.nonAuto;

}

function createMonthlyDemand(context, dayPlans) {

    return dayPlans.reduce((demand, dayPlan) => {
        dayPlan.slots.forEach(slot => {
            if (!slot.active || !slot.category) return;

            demand.totalDemand[slot.category]++;
            demand.totalDemand.work++;

            if (slot.fulfilledByManual) demand.fulfilledByManual++;
            if (slot.fulfilledByRequired) demand.fulfilledByRequired++;
            if (slot.fulfilledByNonAuto) {
                demand.fulfilledByNonAuto++;
                return;
            }

            demand[slot.category]++;
            demand.work++;

            if (!slot.assigned) {
                demand.remainingAutoDemand[slot.category]++;
                demand.remainingAutoDemand.work++;
            }
        });
        return demand;
    }, {
        early: 0,
        late: 0,
        night: 0,
        work: 0,
        totalDemand: { early: 0, late: 0, night: 0, work: 0 },
        remainingAutoDemand: { early: 0, late: 0, night: 0, work: 0 },
        fulfilledByManual: 0,
        fulfilledByRequired: 0,
        fulfilledByNonAuto: 0
    });

}

function getTargetWorkTotal(context) {

    return context.staffStates.reduce((total, state) => {
        return total + Math.max(0, context.days - state.targetRestDays);
    }, 0);

}

function getOptionalSlots(dayPlans) {

    return dayPlans.flatMap(dayPlan => dayPlan.slots.filter(slot => slot.optional));

}

function selectOptionalSlots(context, dayPlans, optionalNeeded) {

    const available = getOptionalSlots(dayPlans).filter(slot => {
        if (slot.active || slot.assigned) return false;
        // 木曜日はauto対象4名のうち必ず2名休みにするため、木曜遅のoptional枠は採用しない。
        if (isThursdayDay(context, slot.day)) return false;
        return true;
    });

    if (optionalNeeded <= 0) return [];

    const selected = selectBestOptionalSlotCombination(context, dayPlans, available, optionalNeeded);

    selected.forEach(slot => {
        slot.active = true;
    });

    return selected;

}

function selectBestOptionalSlotCombination(context, dayPlans, available, optionalNeeded) {

    const needed = Math.min(optionalNeeded, available.length);
    if (needed <= 0) return [];

    const combinations = buildOptionalSlotCombinations(available, needed);
    let best = null;

    combinations.forEach(slots => {
        const score = scoreOptionalSlotCombination(context, dayPlans, slots);
        if (!best || score < best.score) {
            best = { slots, score };
        }
    });

    return best ? best.slots : [];

}

function buildOptionalSlotCombinations(available, needed) {

    const result = [];

    function walk(start, selected) {
        if (selected.length === needed) {
            result.push(selected.slice());
            return;
        }

        for (let index = start; index < available.length; index++) {
            selected.push(available[index]);
            walk(index + 1, selected);
            selected.pop();
        }
    }

    walk(0, []);
    return result;

}

function scoreOptionalSlotCombination(context, dayPlans, slots) {

    const originalActive = slots.map(slot => slot.active);
    slots.forEach(slot => {
        slot.active = true;
    });

    let score = slots.reduce((total, slot) => total + scoreOptionalSlotDay(context, slot.day), 0);
    const demand = createMonthlyDemand(context, dayPlans);
    const targets = createMonthlyTargets(context, demand);
    score += getProjectedTargetFeasibilityPenalty(context, null, targets, 0.7);

    const days = slots.map(slot => slot.day).sort((a, b) => a - b);
    if (days.length > 1) {
        const averageGap = (days[days.length - 1] - days[0]) / (days.length - 1);
        score -= Math.min(averageGap, 14) * 2;
    }

    slots.forEach((slot, index) => {
        slot.active = originalActive[index];
    });
    return score;

}

function scoreOptionalSlotDay(context, day) {

    let score = 0;
    if (day <= 1 || day >= context.days - 2) score += 8;

    context.staffStates.forEach(state => {
        for (let offset = -1; offset <= 1; offset++) {
            const targetDay = day + offset;
            if (targetDay < 0 || targetDay >= context.days) continue;
            if (isRequiredAutoCell(state.cells[targetDay])) score += Math.abs(offset) === 0 ? 10 : 4;
        }

        const previousRest = day > 0 && isRestShift(state.shifts[day - 1]);
        const nextRest = day + 1 < context.days && isRestShift(state.shifts[day + 1]);
        if (previousRest || nextRest) score += 2;
    });

    return score;

}

function createMonthlyTargets(context, demand) {

    const targets = new Map();
    const targetValues = {
        early: distributeMonthlyTarget(context.staffStates, demand.early, state => state.counts.early),
        late: distributeMonthlyTarget(context.staffStates, demand.late, state => state.counts.late),
        night: distributeMonthlyTarget(context.staffStates, demand.night, state => state.counts.night),
        work: distributeMonthlyTarget(context.staffStates, demand.work, state => countWorkDays(state))
    };

    context.staffStates.forEach(state => {
        targets.set(state.staff.id, {
            staffId: state.staff.id,
            rest: state.targetRestDays,
            early: targetValues.early.get(state.staff.id) || 0,
            late: targetValues.late.get(state.staff.id) || 0,
            night: targetValues.night.get(state.staff.id) || 0,
            work: targetValues.work.get(state.staff.id) || 0,
            required: { early: 0, late: 0, night: 0, work: 0, rest: 0 },
            remaining: { early: 0, late: 0, night: 0, work: 0, rest: state.targetRestDays }
        });
    });

    refreshMonthlyTargetRemaining(context, targets);
    return targets;

}

function distributeMonthlyTarget(states, total, currentValue) {

    const result = new Map();
    if (states.length === 0) return result;

    const base = Math.floor(total / states.length);
    let extra = total % states.length;
    const ordered = states
        .slice()
        .sort((a, b) => {
            if (a.targetRestDays !== b.targetRestDays) return a.targetRestDays - b.targetRestDays;
            const currentDiff = currentValue(a) - currentValue(b);
            if (currentDiff !== 0) return currentDiff;
            return a.staff.id - b.staff.id;
        });

    ordered.forEach(state => {
        const value = base + (extra > 0 ? 1 : 0);
        result.set(state.staff.id, value);
        if (extra > 0) extra--;
    });

    return result;

}

function refreshMonthlyTargetRemaining(context, targets) {

    context.staffStates.forEach(state => {
        const target = targets.get(state.staff.id);
        if (!target) return;

        target.remaining.early = target.early - state.counts.early;
        target.remaining.late = target.late - state.counts.late;
        target.remaining.night = target.night - state.counts.night;
        target.remaining.work = target.work - countWorkDays(state);
        target.remaining.rest = target.rest - state.counts.rest;
    });

}

function placeRequiredSlots(context, dayPlans) {

    repairRequiredShiftPairs(context);
    syncAssignedSlotsFromContext(context, dayPlans);

}

function syncAssignedSlotsFromContext(context, dayPlans, targets = null) {

    dayPlans.forEach(dayPlan => {
        dayPlan.slots.forEach(slot => {
            const state = context.staffStates.find(candidate => candidate.shifts[slot.day] === slot.shift);
            if (!state) {
                if (!slot.fulfilledByNonAuto) {
                    slot.assigned = false;
                    slot.assignedState = null;
                    slot.assignedStaffId = null;
                    slot.assignedAutoTarget = false;
                    slot.fulfilledByRequired = false;
                }
                return;
            }

            markSlotAssigned(slot, {
                state,
                staffId: state.staff.id,
                autoTarget: true,
                manual: state.fixed[slot.day],
                required: isRequiredAutoCell(state.cells[slot.day]),
                nonAuto: false
            });

            if (state && isRequiredAutoCell(state.cells[slot.day])) {
                slot.required = true;
            }
        });

        context.staffStates.forEach(state => {
            if (state.shifts[dayPlan.day] === REST_SHIFT && isRequiredAutoCell(state.cells[dayPlan.day])) {
                if (targets) {
                    const target = targets.get(state.staff.id);
                    if (target) target.required.rest++;
                }
            }
        });
    });

    context.staffStates.forEach(state => {
        if (!targets) return;
        const target = targets.get(state.staff.id);
        if (!target) return;

        target.required.early = state.counts.early;
        target.required.late = state.counts.late;
        target.required.night = state.counts.night;
        target.required.work = countWorkDays(state);
    });

}

function placeRegularSlots(context, dayPlans, targets) {

    context.v2BacktrackStats = {
        attempts: 0,
        successes: 0,
        changes: []
    };

    let slot = selectNextRegularSlot(context, dayPlans);
    while (slot) {
        if (hasShiftOnDay(context, slot.day, slot.shift)) {
            syncAssignedSlotsFromContext(context, dayPlans, targets);
            slot = selectNextRegularSlot(context, dayPlans);
            continue;
        }

        const eligibleCount = countEligibleStaffForSlot(context, slot);
        const state = chooseStaffForSlot(context, slot, targets, dayPlans, eligibleCount);
        if (state) {
            applySlotAssignment(context, state, slot, targets);
        } else if (eligibleCount === 0 && tryResolveZeroCandidateSlot(context, slot, dayPlans, targets)) {
            syncAssignedSlotsFromContext(context, dayPlans, targets);
        } else {
            slot.unfilled = true;
        }

        slot = selectNextRegularSlot(context, dayPlans);
    }

}

function placeDailyAssignmentSets(context, dayPlans, targets) {

    context.v2DailySetStats = {
        daysWithoutCandidates: [],
        lookaheadExcluded: 0,
        targetFeasibilityPenaltyHits: 0,
        candidateCounts: [],
        assignedSlots: 0
    };
    context.v2TargetFeasibilityStats = {
        penaltyHits: 0
    };

    dayPlans.forEach(dayPlan => {
        const candidates = createDayAssignmentCandidates(context, dayPlan, targets);
        context.v2DailySetStats.candidateCounts.push({
            day: dayPlan.day + 1,
            candidates: candidates.length
        });

        if (candidates.length === 0) {
            const openSlots = getOpenActiveDaySlots(dayPlan).map(slot => slot.shift);
            if (openSlots.length > 0 || context.staffStates.some(state => state.shifts[dayPlan.day] === "")) {
                context.v2DailySetStats.daysWithoutCandidates.push({
                    day: dayPlan.day + 1,
                    slots: openSlots
                });
            }
            return;
        }

        if (applyDayAssignmentSet(context, dayPlan, candidates[0], targets)) {
            context.v2DailySetStats.assignedSlots += candidates[0].assignments.filter(item => isWorkShift(item.shift)).length;
        }
    });

    syncAssignedSlotsFromContext(context, dayPlans, targets);
    context.v2DailySetStats.targetFeasibilityPenaltyHits = context.v2TargetFeasibilityStats.penaltyHits;

}

function createDayAssignmentCandidates(context, dayPlan, targets) {

    const fixed = buildFixedDayAssignments(context, dayPlan);
    if (!fixed.valid) return [];

    return enumerateRemainingDayAssignments(context, dayPlan, fixed)
        .map(candidate => {
            const score = scoreDayAssignmentCandidate(context, dayPlan, candidate, targets);
            return { ...candidate, score };
        })
        .filter(candidate => Number.isFinite(candidate.score))
        .sort((a, b) => a.score - b.score)
        .slice(0, 24);

}

function buildFixedDayAssignments(context, dayPlan) {

    const assignments = new Map();
    const usedShifts = new Set();
    let valid = true;

    context.staffStates.forEach(state => {
        const shift = state.shifts[dayPlan.day] || "";
        if (!shift) return;

        assignments.set(state.staff.id, shift);
        if (isWorkShift(shift)) {
            if (usedShifts.has(shift)) valid = false;
            usedShifts.add(shift);
        }
    });

    dayPlan.slots.forEach(slot => {
        if (!slot.active || !slot.assigned) return;
        if (slot.shift && usedShifts.has(slot.shift) && !slot.assignedState) return;
        if (slot.assignedState && assignments.get(slot.assignedState.staff.id) !== slot.shift) {
            valid = false;
        }
    });

    return { valid, assignments, usedShifts };

}

function enumerateRemainingDayAssignments(context, dayPlan, fixed) {

    const openSlots = getOpenActiveDaySlots(dayPlan)
        .filter(slot => !fixed.usedShifts.has(slot.shift));
    const openStaff = context.staffStates.filter(state => !fixed.assignments.has(state.staff.id));
    const restNeeded = getRequiredRestCountForDay(context, dayPlan, fixed, openStaff.length, openSlots.length);

    if (restNeeded < 0) return [];
    if (openSlots.length + restNeeded > openStaff.length) return [];
    if (openStaff.length === 0) return [{ assignments: [] }];

    const roles = [
        ...openSlots.map(slot => ({ shift: slot.shift, slot })),
        ...Array.from({ length: restNeeded }, () => ({ shift: REST_SHIFT, slot: null }))
    ];
    const candidates = [];
    const seen = new Set();

    function walk(index, remainingStaff, assignments) {
        if (index >= roles.length) {
            const key = assignments
                .map(item => `${item.state.staff.id}:${item.shift}`)
                .sort()
                .join("|");
            if (!seen.has(key)) {
                seen.add(key);
                candidates.push({ day: dayPlan.day, assignments: assignments.slice() });
            }
            return;
        }

        const role = roles[index];
        remainingStaff.forEach((state, staffIndex) => {
            if (role.slot && !canAssignShift(context, state, dayPlan.day, role.shift)) return;
            if (!role.slot && !canAssignShift(context, state, dayPlan.day, REST_SHIFT)) return;

            assignments.push({ state, shift: role.shift, slot: role.slot });
            const nextStaff = remainingStaff.slice();
            nextStaff.splice(staffIndex, 1);
            walk(index + 1, nextStaff, assignments);
            assignments.pop();
        });
    }

    walk(0, openStaff, []);
    return candidates;

}

function getOpenActiveDaySlots(dayPlan) {

    return dayPlan.slots.filter(slot => slot.active && !slot.assigned);

}

function getRequiredRestCountForDay(context, dayPlan, fixed, openStaffCount, openSlotCount) {

    const defaultRestNeeded = openStaffCount - openSlotCount;
    if (!isThursdayDay(context, dayPlan.day)) return defaultRestNeeded;

    const fixedRestCount = Array.from(fixed.assignments.values())
        .filter(shift => isRestShift(shift))
        .length;

    return 2 - fixedRestCount;

}

function isThursdayDay(context, day) {

    const date = new Date(context.year, context.month - 1, day + 1);
    return date.getDay() === 4;

}

function scoreDayAssignmentCandidate(context, dayPlan, candidate, targets) {

    let score = 0;
    const recentFairnessBefore = getRecentFairnessSnapshot(context);

    applyTemporaryDayAssignment(context, candidate, () => {
        const earlyFeasibility = getNextDayEarlyFeasibility(context, dayPlan);
        if (earlyFeasibility.zero > 0) {
            score = Infinity;
            context.v2DailySetStats.lookaheadExcluded += earlyFeasibility.zero;
            return;
        }

        if (countThreeConsecutiveRestBlocks(context) > 0) {
            score = Infinity;
            return;
        }

        if (context.staffStates.some(state => {
            return state.shifts.some((shift, day) => isWorkShift(shift) && getConsecutiveWorkDays(state, day) > AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays);
        })) {
            score = Infinity;
            return;
        }

        const ranges = getV2CategoryRanges(context);
        score += Math.max(0, ranges.early - 1) * 1200;
        score += Math.max(0, ranges.late - 1) * 340;
        score += Math.max(0, ranges.night - 1) * 220;
        score += Math.max(0, ranges.work - 1) * 160;
        score += ranges.early * 40 + ranges.late * 32 + ranges.night * 18 + ranges.work * 12;
        score += countMissingDoubleRest(context) * 320;
        const targetFeasibilityPenalty = getProjectedTargetFeasibilityPenalty(context, dayPlan, targets);
        score += targetFeasibilityPenalty;
        const recentFairnessMultiplier = getRecentFairnessCandidateMultiplier(context, ranges, targetFeasibilityPenalty);

        candidate.assignments.forEach(item => {
            const target = targets.get(item.state.staff.id);
            const category = getShiftBalanceCategory(item.shift);

            if (target && category) {
                const categoryWeight = category === "late" ? 130 : 90;
                score -= Math.max(0, target.remaining[category]) * categoryWeight;
                score -= Math.max(0, target.remaining.work) * 35;
                if (target.remaining[category] <= 0) score += category === "late" ? 190 : 130;
                if (target.remaining.work <= 0) score += 70;
            }

            if (target && isRestShift(item.shift)) {
                score -= Math.max(0, target.remaining.rest) * 55;
                if (target.remaining.rest <= 0) score += 120;
                score += getDailyRestSetPenalty(context, item.state, dayPlan.day);
            }

            if (isWorkShift(item.shift)) {
                score += getConsecutiveWorkDays(item.state, dayPlan.day) * 9;
                score += getProjectedDoubleRestOpportunityPenalty(item.state, dayPlan.day, item.shift) * 18;
            } else if (!hasConsecutiveRest(item.state)) {
                const previousRest = dayPlan.day > 0 && isRestShift(item.state.shifts[dayPlan.day - 1]);
                const nextRest = dayPlan.day + 1 < context.days && isRestShift(item.state.shifts[dayPlan.day + 1]);
                if (previousRest || nextRest) score -= 22;
            }

            score += getExplorationBias(context, item.state, dayPlan.day, item.shift);
        });

        score += getRecentFairnessCandidatePenalty(context, candidate, recentFairnessBefore, recentFairnessMultiplier);
        score += earlyFeasibility.one * 80;
    });

    return score;

}

function getProjectedTargetFeasibilityPenalty(context, dayPlan, targets, weight = 1) {

    let penalty = 0;
    const categories = ["early", "late", "night", "work"];
    const fromDay = dayPlan ? dayPlan.day + 1 : 0;

    context.staffStates.forEach(state => {
        const target = targets.get(state.staff.id);
        if (!target) return;

        categories.forEach(category => {
            const remainingTarget = getTargetRemainingForCategory(state, target, category);
            if (remainingTarget <= 0) return;

            const fillableSlots = countRemainingFillableSlotsForCategory(context, state, category, fromDay);
            const shortage = remainingTarget - fillableSlots;
            if (shortage <= 0) return;

            penalty += shortage * shortage * getTargetFeasibilityPenaltyWeight(category) * weight;
            if (context.v2TargetFeasibilityStats) {
                context.v2TargetFeasibilityStats.penaltyHits++;
            }
        });
    });

    return penalty;

}

function getRecentFairnessAssignmentPenalty(context, item) {

    const key = getRecentFairnessKeyForAssignment(context, item);
    if (!key) return 0;

    const totals = context.staffStates.map(state => {
        const recent = getRecentFairnessCounts(context, state);
        return recent[key] + getCurrentFairnessCount(context, state, key);
    });
    const targetIndex = context.staffStates.indexOf(item.state);
    if (targetIndex < 0) return 0;

    const min = Math.min(...totals);
    const range = getRange(totals);
    const staffAboveMin = Math.max(0, totals[targetIndex] - min);

    return staffAboveMin * getRecentFairnessAssignmentWeight(key)
        + Math.max(0, range - 1) * getRecentFairnessAssignmentWeight(key);

}

function getRecentFairnessCandidateMultiplier(context, ranges, targetFeasibilityPenalty = 0) {

    const categoryOutOfRange = ranges.early > 1 || ranges.late > 1 || ranges.night > 1 || ranges.work > 1;
    const restOutOfRange = context.staffStates.some(state => countRestDays(state) > AUTO_SHIFT_CONFIG.maxRestDays);
    const targetFeasibilityOutOfRange = targetFeasibilityPenalty > 0;

    return categoryOutOfRange || restOutOfRange || targetFeasibilityOutOfRange ? 0 : 1;

}

function getRecentFairnessCandidatePenalty(context, candidate, beforeSnapshot, multiplier = 1) {

    const keys = getRecentFairnessKeysForCandidate(context, candidate);
    if (keys.length === 0) return 0;

    return keys.reduce((score, key) => {
        const values = getRecentFairnessValues(context, key);
        if (values.length <= 1) return score;

        const afterRange = getRange(values);
        const before = beforeSnapshot[key] || { range: 0, values: [] };
        const beforeRange = before.range || 0;
        const delta = afterRange - beforeRange;
        const weight = getRecentFairnessAssignmentWeight(key);

        if (key === "weekendWork") {
            return score + getWeekendFairnessSetPenalty(context, candidate, before, values, multiplier);
        }

        if (delta > 0) {
            score += delta * weight * 5 * multiplier;
        } else if (delta < 0) {
            score += delta * weight * 4 * multiplier;
        }

        const min = Math.min(...values);
        const affectedStates = getRecentFairnessAffectedStates(context, candidate, key);
        affectedStates.forEach(state => {
            const index = context.staffStates.indexOf(state);
            if (index < 0) return;
            score += Math.max(0, values[index] - min) * weight * multiplier;
        });

        return score;
    }, 0);

}

function getWeekendFairnessSetPenalty(context, candidate, before, afterValues, multiplier = 1) {

    const beforeValues = before.values || [];
    if (beforeValues.length <= 1 || afterValues.length <= 1) return 0;

    const beforeRange = before.range || 0;
    const afterRange = getRange(afterValues);
    const rangeDelta = afterRange - beforeRange;
    const weight = getRecentFairnessAssignmentWeight("weekendWork");
    let score = 0;

    // 土日は1日の勤務者セット全体で、累計rangeが縮む配置を優先する。
    if (rangeDelta > 0) {
        score += rangeDelta * weight * 20 * multiplier;
    } else if (rangeDelta < 0) {
        score += rangeDelta * weight * 2 * multiplier;
    }

    const minBefore = Math.min(...beforeValues);
    const workerStates = [];
    const restStates = [];

    candidate.assignments.forEach(item => {
        const day = item.slot ? item.slot.day : candidate.day;
        if (!isWeekend(context, day)) return;
        if (isWorkShift(item.shift)) {
            workerStates.push(item.state);
        } else if (isRestShift(item.shift)) {
            restStates.push(item.state);
        }
    });

    workerStates.forEach(state => {
        const index = context.staffStates.indexOf(state);
        if (index < 0) return;
        score += Math.max(0, beforeValues[index] - minBefore) * weight * 3 * multiplier;
    });

    restStates.forEach(state => {
        const index = context.staffStates.indexOf(state);
        if (index < 0) return;
        score -= Math.max(0, beforeValues[index] - minBefore) * weight * 2 * multiplier;
    });

    return score;

}

function getRecentFairnessKeysForCandidate(context, candidate) {

    const keys = new Set();
    candidate.assignments.forEach(item => {
        const key = getRecentFairnessKeyForAssignment(context, item);
        if (key) keys.add(key);
    });
    return Array.from(keys);

}

function getRecentFairnessAffectedStates(context, candidate, key) {

    const states = new Set();
    candidate.assignments.forEach(item => {
        if (getRecentFairnessKeyForAssignment(context, item) === key) {
            states.add(item.state);
        }
    });
    return Array.from(states);

}

function getRecentFairnessKeyForAssignment(context, item) {

    if (!item || !isWorkShift(item.shift)) return null;
    if (item.shift === NIGHT2_SHIFT) return "night2";
    if (item.shift === EARLY2_SHIFT) return "early2";
    if (isWeekend(context, item.slot ? item.slot.day : item.day)) return "weekendWork";
    return null;

}

function getRecentFairnessAssignmentWeight(key) {

    if (key === "night2") return 4;
    if (key === "early2") return 0;
    return 30;

}

function getRecentFairnessSnapshot(context) {

    return ["weekendWork", "night2", "early2"].reduce((snapshot, key) => {
        const values = getRecentFairnessValues(context, key);
        snapshot[key] = {
            values,
            range: getRange(values)
        };
        return snapshot;
    }, {});

}

function getRecentFairnessRange(context, key) {

    return getRange(getRecentFairnessValues(context, key));

}

function getRecentFairnessValues(context, key) {

    return context.staffStates.map(state => {
        const recent = getRecentFairnessCounts(context, state);
        return recent[key] + getCurrentFairnessCount(context, state, key);
    });

}

function getRecentFairnessCounts(context, state) {

    const empty = { weekendWork: 0, night2: 0, early2: 0 };
    if (!context.recentFairness || !context.recentFairness.byStaffId) return empty;
    return context.recentFairness.byStaffId[state.staff.id] || empty;

}

function getCurrentFairnessCount(context, state, key) {

    if (key === "weekendWork") return state.counts.weekendWork;
    if (key === "night2") return countExactShift(state, NIGHT2_SHIFT);
    if (key === "early2") return state.counts.early2;
    return 0;

}

function getTargetRemainingForCategory(state, target, category) {

    if (category === "work") {
        return target.work - countWorkDays(state);
    }

    return target[category] - state.counts[category];

}

function getTargetFeasibilityPenaltyWeight(category) {

    if (category === "late") return 950;
    if (category === "work") return 500;
    return 650;

}

function countRemainingFillableSlotsForCategory(context, state, category, fromDay) {

    if (!context.v2DayPlans) return 0;

    return context.v2DayPlans.reduce((count, dayPlan) => {
        if (dayPlan.day < fromDay) return count;
        if (state.shifts[dayPlan.day] !== "") return count;

        const slots = dayPlan.slots.filter(slot => {
            if (!slot.active || slot.assigned) return false;
            if (!slot.category) return false;
            if (category !== "work" && slot.category !== category) return false;
            if (hasShiftOnDay(context, slot.day, slot.shift)) return false;
            return canAssignShift(context, state, slot.day, slot.shift);
        });

        return count + Math.min(1, slots.length);
    }, 0);

}

function applyDayAssignmentSet(context, dayPlan, candidate, targets) {

    for (const item of candidate.assignments) {
        if (item.slot) {
            if (!applySlotAssignment(context, item.state, item.slot, targets)) return false;
        } else {
            if (!assignShift(item.state, dayPlan.day, REST_SHIFT, true)) return false;
            refreshMonthlyTargetRemaining(context, targets);
        }
    }

    return true;

}

function getDailyRestSetPenalty(context, state, day) {

    if (!isRestShift(state.shifts[day])) return 0;

    const createsPair = hasAdjacentRest(state, day);
    const hadPairBefore = hadConsecutiveRestBeforeDayRest(state, day);
    let penalty = 0;

    if (createsPair && !hadPairBefore) {
        penalty -= 520;
        if (hasAdjacentFixedRest(state, day)) penalty -= 80;
    } else if (createsPair) {
        penalty += 35;
    } else if (!hadPairBefore) {
        penalty += 45;
    }

    const target = context.v2MonthlyTargets && context.v2MonthlyTargets.get(state.staff.id);
    if (target && countRestDays(state) > target.rest + 1) {
        penalty += 90;
    }

    return penalty;

}

function hasAdjacentRest(state, day) {

    return (day > 0 && isRestShift(state.shifts[day - 1]))
        || (day + 1 < state.shifts.length && isRestShift(state.shifts[day + 1]));

}

function hasAdjacentFixedRest(state, day) {

    return isFixedRestOnDay(state, day - 1) || isFixedRestOnDay(state, day + 1);

}

function isFixedRestOnDay(state, day) {

    if (day < 0 || day >= state.shifts.length) return false;
    if (!isRestShift(state.shifts[day])) return false;
    return state.fixed[day] || isRequiredAutoCell(state.cells[day]);

}

function hadConsecutiveRestBeforeDayRest(state, day) {

    const original = state.shifts[day];
    state.shifts[day] = "";
    const hadPair = hasConsecutiveRest(state);
    state.shifts[day] = original;
    return hadPair;

}

function applyTemporaryDayAssignment(context, candidate, callback) {

    const snapshots = context.staffStates.map(state => ({
        state,
        shifts: state.shifts.slice(),
        counts: { ...state.counts }
    }));

    candidate.assignments.forEach(item => {
        const targetDay = item.slot ? item.slot.day : candidate.day;
        item.state.shifts[targetDay] = item.shift;
        addShiftToCounts(item.state.counts, item.shift);
        if (isWeekend(context, targetDay) && isWorkShift(item.shift)) {
            item.state.counts.weekendWork++;
        }
    });

    try {
        callback();
    } finally {
        snapshots.forEach(snapshot => {
            snapshot.state.shifts = snapshot.shifts;
            snapshot.state.counts = snapshot.counts;
        });
    }

}

function getNextDayEarlyFeasibility(context, dayPlan) {

    const nextDayPlan = context.v2DayPlans && context.v2DayPlans[dayPlan.day + 1];
    if (!nextDayPlan) return { zero: 0, one: 0 };

    return nextDayPlan.slots
        .filter(slot => slot.active && !slot.assigned && isEarlyShift(slot.shift))
        .reduce((result, slot) => {
            const count = context.staffStates.filter(state => {
                if (state.shifts[slot.day] !== "") return false;
                if (isRequiredAutoCell(state.cells[slot.day])) return false;
                return canAssignShift(context, state, slot.day, slot.shift);
            }).length;

            if (count === 0) result.zero++;
            if (count === 1) result.one++;
            return result;
        }, { zero: 0, one: 0 });

}

function tryResolveZeroCandidateSlot(context, targetSlot, dayPlans, targets) {

    const stats = context.v2BacktrackStats;
    if (stats) stats.attempts++;

    const candidates = collectDepthOneBacktrackCandidates(context, targetSlot, dayPlans, targets)
        .sort((a, b) => a.score - b.score)
        .slice(0, 12);

    for (const candidate of candidates) {
        if (applyDepthOneBacktrackCandidate(context, targetSlot, candidate, dayPlans, targets)) {
            if (stats) {
                stats.successes++;
                stats.changes.push({
                    targetDay: targetSlot.day + 1,
                    targetShift: targetSlot.shift,
                    movedDay: candidate.sourceSlot.day + 1,
                    movedShift: candidate.sourceSlot.shift,
                    from: candidate.fromState.staff.name,
                    to: candidate.toState.staff.name
                });
            }
            return true;
        }
    }

    return false;

}

function collectDepthOneBacktrackCandidates(context, targetSlot, dayPlans, targets) {

    const candidateDays = [targetSlot.day, targetSlot.day - 1, targetSlot.day + 1]
        .filter(day => day >= 0 && day < context.days);
    const seen = new Set();
    const candidates = [];

    candidateDays.forEach(day => {
        const dayPlan = dayPlans[day];
        if (!dayPlan) return;

        dayPlan.slots.forEach(sourceSlot => {
            if (!canUseSlotForDepthOneBacktrack(sourceSlot)) return;

            const fromState = sourceSlot.assignedState;
            if (!fromState) return;

            context.staffStates.forEach(toState => {
                if (toState === fromState) return;
                const key = `${sourceSlot.day}:${sourceSlot.shift}:${fromState.staff.id}:${toState.staff.id}`;
                if (seen.has(key)) return;
                seen.add(key);

                if (!canMoveSlotAssignment(context, sourceSlot, fromState, toState)) return;

                const score = scoreDepthOneBacktrackCandidate(context, targetSlot, sourceSlot, fromState, toState, targets);
                candidates.push({ sourceSlot, fromState, toState, score });
            });
        });
    });

    return candidates;

}

function canUseSlotForDepthOneBacktrack(slot) {

    if (!slot || !slot.active || !slot.assignedState) return false;
    if (slot.required || slot.fulfilledByRequired || slot.fulfilledByManual || slot.fulfilledByNonAuto) return false;
    if (!isWorkShift(slot.shift)) return false;
    return true;

}

function canMoveSlotAssignment(context, sourceSlot, fromState, toState) {

    if (fromState.fixed[sourceSlot.day] || toState.fixed[sourceSlot.day]) return false;
    if (isRequiredAutoCell(fromState.cells[sourceSlot.day]) || isRequiredAutoCell(toState.cells[sourceSlot.day])) return false;
    if (toState.shifts[sourceSlot.day] !== "") return false;

    const original = fromState.shifts[sourceSlot.day];
    fromState.shifts[sourceSlot.day] = "";
    removeShiftFromCounts(fromState.counts, original);
    if (context && isWeekend(context, sourceSlot.day) && isWorkShift(original)) {
        fromState.counts.weekendWork--;
    }

    const canMove = canAssignShift(context, toState, sourceSlot.day, sourceSlot.shift);

    if (context && isWeekend(context, sourceSlot.day) && isWorkShift(original)) {
        fromState.counts.weekendWork++;
    }
    addShiftToCounts(fromState.counts, original);
    fromState.shifts[sourceSlot.day] = original;

    return canMove;

}

function scoreDepthOneBacktrackCandidate(context, targetSlot, sourceSlot, fromState, toState, targets) {

    let score = 0;
    const beforeRanges = getV2CategoryRanges(context);

    temporarilyMoveSlot(context, sourceSlot, fromState, toState, () => {
        const targetEligible = countEligibleStaffForSlot(context, targetSlot);
        if (targetEligible === 0) score += 10000;

        const afterRanges = getV2CategoryRanges(context);
        score += Math.max(0, afterRanges.early - beforeRanges.early) * 50;
        score += Math.max(0, afterRanges.late - beforeRanges.late) * 50;
        score += Math.max(0, afterRanges.night - beforeRanges.night) * 50;
        score += Math.max(0, afterRanges.work - beforeRanges.work) * 45;

        if (targetSlot.shift === LATE_SHIFT) {
            const target = targets.get(toState.staff.id);
            score -= Math.max(0, target ? target.remaining.late : 0) * 12;
        }
    });

    score += Math.abs(sourceSlot.day - targetSlot.day) * 4;
    if (sourceSlot.optional) score -= 4;
    return score;

}

function applyDepthOneBacktrackCandidate(context, targetSlot, candidate, dayPlans, targets) {

    moveSlotAssignment(context, candidate.sourceSlot, candidate.fromState, candidate.toState);

    const targetState = chooseStaffForSlot(context, targetSlot, targets, dayPlans, countEligibleStaffForSlot(context, targetSlot));
    if (!targetState || !applySlotAssignment(context, targetState, targetSlot, targets)) {
        moveSlotAssignment(context, candidate.sourceSlot, candidate.toState, candidate.fromState);
        return false;
    }

    refreshMonthlyTargetRemaining(context, targets);
    if (validateDepthOneBacktrackResult(context)) {
        return true;
    }

    clearSlotAssignment(context, targetSlot, targetState);
    moveSlotAssignment(context, candidate.sourceSlot, candidate.toState, candidate.fromState);
    refreshMonthlyTargetRemaining(context, targets);
    return false;

}

function clearSlotAssignment(context, slot, state) {

    const shift = slot.shift;
    removeShiftFromCounts(state.counts, shift);
    if (context && isWeekend(context, slot.day) && isWorkShift(shift)) {
        state.counts.weekendWork--;
    }

    state.shifts[slot.day] = "";
    slot.assigned = false;
    slot.assignedState = null;
    slot.assignedStaffId = null;
    slot.assignedAutoTarget = false;

}

function temporarilyMoveSlot(context, sourceSlot, fromState, toState, callback) {

    moveSlotAssignment(context, sourceSlot, fromState, toState);
    try {
        callback();
    } finally {
        moveSlotAssignment(context, sourceSlot, toState, fromState);
    }

}

function moveSlotAssignment(context, slot, fromState, toState) {

    const shift = slot.shift;
    removeShiftFromCounts(fromState.counts, shift);
    if (context && isWeekend(context, slot.day) && isWorkShift(shift)) {
        fromState.counts.weekendWork--;
    }
    fromState.shifts[slot.day] = "";

    toState.shifts[slot.day] = shift;
    addShiftToCounts(toState.counts, shift);
    if (context && isWeekend(context, slot.day) && isWorkShift(shift)) {
        toState.counts.weekendWork++;
    }

    slot.assignedState = toState;
    slot.assignedStaffId = toState.staff.id;
    slot.assignedAutoTarget = true;
    slot.assigned = true;

}

function validateDepthOneBacktrackResult(context) {

    if (countAbsoluteViolations(context) !== 0) return false;
    if (countThreeConsecutiveRestBlocks(context) !== 0) return false;
    return !context.staffStates.some(state => {
        return state.shifts.some((shift, day) => {
            return isWorkShift(shift) && getConsecutiveWorkDays(state, day) > AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays;
        });
    });

}

function getV2CategoryRanges(context) {

    return {
        early: getRange(context.staffStates.map(state => state.counts.early)),
        late: getRange(context.staffStates.map(state => state.counts.late)),
        night: getRange(context.staffStates.map(state => state.counts.night)),
        work: getRange(context.staffStates.map(countWorkDays))
    };

}

function selectNextRegularSlot(context, dayPlans) {

    return getUnassignedActiveSlots(dayPlans)
        .sort((a, b) => compareSlotDifficulty(context, a, b))[0] || null;

}

function getUnassignedActiveSlots(dayPlans) {

    return dayPlans
        .flatMap(dayPlan => dayPlan.slots)
        .filter(slot => slot.active && !slot.assignedState && !slot.unfilled);

}

function compareSlotDifficulty(context, a, b) {

    const aEligible = countEligibleStaffForSlot(context, a);
    const bEligible = countEligibleStaffForSlot(context, b);
    if (aEligible !== bEligible) return aEligible - bEligible;

    const aWeight = getV2SlotDifficulty(context, a);
    const bWeight = getV2SlotDifficulty(context, b);
    if (aWeight !== bWeight) return bWeight - aWeight;

    const aEdge = getMonthEdgeDistance(context, a.day);
    const bEdge = getMonthEdgeDistance(context, b.day);
    if (aEdge !== bEdge) return aEdge - bEdge;

    return a.day - b.day;

}

function countEligibleStaffForSlot(context, slot) {

    if (!slot.active || slot.assignedState) return 0;
    if (hasShiftOnDay(context, slot.day, slot.shift)) return 0;

    return context.staffStates.filter(state => {
        if (isRequiredAutoCell(state.cells[slot.day])) return false;
        return canAssignShift(context, state, slot.day, slot.shift);
    }).length;

}

function getMonthEdgeDistance(context, day) {

    return Math.min(day, context.days - 1 - day);

}

function getV2SameDaySlotPriority(shift) {

    if (shift === LATE_SHIFT) return 1;
    if (isNightShift(shift)) return 2;
    if (isEarlyShift(shift)) return 3;
    return 4;

}

function getV2SlotDifficulty(context, slot) {

    let weight = 0;
    if (!slot.active) weight -= 1000;
    if (slot.required) weight += 100;
    if (slot.optional) weight -= 15;
    if (slot.shift === NIGHT2_SHIFT) weight += 60;
    if (slot.shift === EARLY2_SHIFT) weight += 50;
    if (slot.shift === NIGHT1_SHIFT) weight += 35;
    if (slot.shift === EARLY1_SHIFT) weight += 20;
    if (isWeekend(context, slot.day)) weight += 5;
    return weight;

}

function chooseStaffForSlot(context, slot, targets, dayPlans = null, eligibleCount = null) {

    const candidates = context.staffStates
        .filter(state => !isRequiredAutoCell(state.cells[slot.day]))
        .filter(state => canAssignShift(context, state, slot.day, slot.shift))
        .sort((a, b) => scoreSlotCandidate(context, a, slot, targets, dayPlans, eligibleCount) - scoreSlotCandidate(context, b, slot, targets, dayPlans, eligibleCount));

    return candidates[0] || null;

}

function scoreSlotCandidate(context, state, slot, targets, dayPlans = null, eligibleCount = null) {

    const target = targets.get(state.staff.id);
    const category = slot.category;
    let score = 0;

    if (target && category && eligibleCount !== 1) {
        score -= Math.max(0, target.remaining[category]) * 80;
        score -= Math.max(0, target.remaining.work) * 30;
        if (target.remaining[category] <= 0) score += 120;
        if (target.remaining.work <= 0) score += 60;
    }

    score += getProjectedSlotCategoryRangePenalty(context, state, slot) * 35;
    score += getProjectedSlotWorkRangePenalty(context, state, slot) * 24;
    score += getConsecutiveWorkDaysIfAssigned(state, slot.day, slot.shift) * 8;
    score += getProjectedRestTargetPenalty(state, slot.shift) * 12;
    score += getProjectedDoubleRestOpportunityPenalty(state, slot.day, slot.shift) * 20;
    score += getSlotLookaheadDeadEndPenalty(context, state, slot, dayPlans) * 200;
    score += getExplorationBias(context, state, slot.day, slot.shift);

    return score;

}

function getSlotLookaheadDeadEndPenalty(context, state, slot, dayPlans) {

    if (!dayPlans) return 0;

    const originalShift = state.shifts[slot.day];
    const originalCounts = { ...state.counts };
    state.shifts[slot.day] = slot.shift;
    addShiftToCounts(state.counts, slot.shift);

    let penalty = 0;
    getUnassignedActiveSlots(dayPlans).forEach(otherSlot => {
        if (otherSlot === slot) return;
        if (Math.abs(otherSlot.day - slot.day) > 1) return;
        if (hasShiftOnDay(context, otherSlot.day, otherSlot.shift)) return;

        const candidates = context.staffStates.filter(candidate => {
            if (candidate === state && candidate.shifts[otherSlot.day] !== "") return false;
            if (isRequiredAutoCell(candidate.cells[otherSlot.day])) return false;
            return canAssignShift(context, candidate, otherSlot.day, otherSlot.shift);
        });

        if (candidates.length === 0) penalty += 1;
    });

    state.shifts[slot.day] = originalShift;
    state.counts = originalCounts;
    return penalty;

}

function getProjectedSlotCategoryRangePenalty(context, state, slot) {

    const category = slot.category;
    if (!category) return 0;

    const values = context.staffStates.map(candidate => {
        return candidate.counts[category] + (candidate === state ? 1 : 0);
    });

    return Math.max(0, getRange(values) - 1);

}

function getProjectedSlotWorkRangePenalty(context, state, slot) {

    if (!isWorkShift(slot.shift)) return 0;

    const values = context.staffStates.map(candidate => {
        return countWorkDays(candidate) + (candidate === state ? 1 : 0);
    });

    return Math.max(0, getRange(values) - 1);

}

function getProjectedDoubleRestOpportunityPenalty(state, day, shift) {

    if (!isWorkShift(shift)) return 0;
    if (hasConsecutiveRest(state)) return 0;

    const previousIsRest = day > 0 && isRestShift(state.shifts[day - 1]);
    const nextIsRest = day + 1 < state.shifts.length && isRestShift(state.shifts[day + 1]);
    return previousIsRest || nextIsRest ? 1 : 0;

}

function applySlotAssignment(context, state, slot, targets) {

    if (!assignShift(state, slot.day, slot.shift, true)) return false;

    markSlotAssigned(slot, {
        state,
        staffId: state.staff.id,
        autoTarget: true,
        manual: false,
        required: isRequiredAutoCell(state.cells[slot.day]),
        nonAuto: false
    });
    refreshMonthlyTargetRemaining(context, targets);
    return true;

}

function fillV2RestCells(context, targets) {

    context.staffStates.forEach(state => {
        for (let day = 0; day < context.days; day++) {
            if (state.shifts[day] !== "") continue;
            if (!canAssignShift(context, state, day, REST_SHIFT)) continue;
            if (isThursdayDay(context, day) && countAutoTargetRestOnDay(context, day) >= 2) continue;

            const target = targets.get(state.staff.id);
            const maxRest = target ? Math.min(AUTO_SHIFT_CONFIG.maxRestDays, Math.max(target.rest, AUTO_SHIFT_CONFIG.minRestDays)) : AUTO_SHIFT_CONFIG.maxRestDays;
            if (countRestDays(state) >= maxRest) continue;

            assignShift(state, day, REST_SHIFT, true);
            refreshMonthlyTargetRemaining(context, targets);
        }
    });

}

function captureShiftPlan(context) {

    return {
        attempt: context.attempt,
        score: scoreAutoShiftPlan(context),
        fingerprint: createShiftPlanFingerprint(context),
        rows: context.staffStates.map(state => ({
            staffId: state.staff.id,
            shifts: [...state.shifts]
        }))
    };

}

function applyShiftPlan(context, plan) {

    if (!plan) return;

    context.staffStates.forEach(state => {
        const row = plan.rows.find(item => Number(item.staffId) === Number(state.staff.id));
        if (!row) return;

        row.shifts.forEach((shift, day) => {
            if (!state.fixed[day]) {
                state.shifts[day] = shift || "";
            }
        });

        refreshAutoCounts(state, context);
    });

}

function comparePlanScore(a, b) {

    if (a.violations !== b.violations) return a.violations - b.violations;
    if (a.blanks !== b.blanks) return a.blanks - b.blanks;
    if (a.missingDoubleRest !== b.missingDoubleRest) return a.missingDoubleRest - b.missingDoubleRest;
    const aShiftCategoryOverflow = Math.max(0, a.shiftCategoryMaxRange - 1);
    const bShiftCategoryOverflow = Math.max(0, b.shiftCategoryMaxRange - 1);
    if (aShiftCategoryOverflow !== bShiftCategoryOverflow) return aShiftCategoryOverflow - bShiftCategoryOverflow;
    if (a.shiftCategoryRangePenalty !== b.shiftCategoryRangePenalty) return a.shiftCategoryRangePenalty - b.shiftCategoryRangePenalty;
    if (a.restTargetPenalty !== b.restTargetPenalty) return a.restTargetPenalty - b.restTargetPenalty;
    const aWorkOverflow = Math.max(0, a.workRange - 1);
    const bWorkOverflow = Math.max(0, b.workRange - 1);
    if (aWorkOverflow !== bWorkOverflow) return aWorkOverflow - bWorkOverflow;
    const aWeekendOverflow = Math.max(0, a.weekendRange - 1);
    const bWeekendOverflow = Math.max(0, b.weekendRange - 1);
    if (aWeekendOverflow !== bWeekendOverflow) return aWeekendOverflow - bWeekendOverflow;
    if (a.categoryTargetPenalty !== b.categoryTargetPenalty) return a.categoryTargetPenalty - b.categoryTargetPenalty;
    if (a.categoryRangePenalty !== b.categoryRangePenalty) return a.categoryRangePenalty - b.categoryRangePenalty;
    const aEarly1Overflow = Math.max(0, a.early1Range - 1);
    const bEarly1Overflow = Math.max(0, b.early1Range - 1);
    if (aEarly1Overflow !== bEarly1Overflow) return aEarly1Overflow - bEarly1Overflow;
    const aEarly2Overflow = Math.max(0, a.early2Range - 1);
    const bEarly2Overflow = Math.max(0, b.early2Range - 1);
    if (aEarly2Overflow !== bEarly2Overflow) return aEarly2Overflow - bEarly2Overflow;
    if (a.lateStandardPenalty !== b.lateStandardPenalty) return a.lateStandardPenalty - b.lateStandardPenalty;
    if (a.restPatternPenalty !== b.restPatternPenalty) return a.restPatternPenalty - b.restPatternPenalty;
    if (a.workStreakPenalty !== b.workStreakPenalty) return a.workStreakPenalty - b.workStreakPenalty;
    if (a.night1RunPenalty !== b.night1RunPenalty) return a.night1RunPenalty - b.night1RunPenalty;
    if (a.transitionPenalty !== b.transitionPenalty) return a.transitionPenalty - b.transitionPenalty;
    if (a.workRange !== b.workRange) return a.workRange - b.workRange;
    if (a.categoryMaxRange !== b.categoryMaxRange) return a.categoryMaxRange - b.categoryMaxRange;
    if (a.early1Range !== b.early1Range) return a.early1Range - b.early1Range;
    if (a.early2Range !== b.early2Range) return a.early2Range - b.early2Range;
    if (a.weekendRange !== b.weekendRange) return a.weekendRange - b.weekendRange;
    if (a.nightRange !== b.nightRange) return a.nightRange - b.nightRange;
    return a.lateRange - b.lateRange;

}

function clearAutoAssignedCells() {

    document.querySelectorAll("#shiftBody td[data-shift]").forEach(cell => {
        if (!isAutoAssignedCell(cell)) return;

        cell.dataset.shift = "";
        cell.textContent = "";
        delete cell.dataset.source;
        delete cell.dataset.autoAssigned;
        delete cell.dataset.requiredShift;
        cell.classList.remove("autoAssignedCell", "autoWarningCell");
    });

    updateCount();
    clearAutoWarnings();

}

function clearAutoShiftResult() {

    const ok = confirm("自動作成したシフトをクリアします。\n手入力した勤務・希望休は残ります。\nよろしいですか？");
    if (!ok) return;

    clearAutoAssignedCells();
    updateCount();
    clearAutoWarnings();
    saveData();

}

function resetCurrentMonthShift() {

    const ok = confirm("この月のシフトをすべて削除します。\n手入力した勤務・希望休も削除されます。\nこの操作は元に戻せません。\nよろしいですか？");
    if (!ok) return;

    if (typeof resetInitialMonthDataIfAvailable === "function" && resetInitialMonthDataIfAvailable(monthSelect.value)) {
        clearAutoWarnings();
        return;
    }

    document.querySelectorAll("#shiftBody td[data-shift]").forEach(cell => {
        cell.dataset.shift = "";
        cell.textContent = "";
        delete cell.dataset.source;
        delete cell.dataset.autoAssigned;
        delete cell.dataset.requiredShift;
        cell.classList.remove("autoAssignedCell", "autoWarningCell");
    });

    updateCount();
    clearAutoWarnings();
    saveData();

}

function isAutoAssignedCell(cell) {

    return cell.dataset.source === "auto" || cell.dataset.autoAssigned === "true";

}

function createAutoShiftContext(attempt = 0) {

    const [year, month] = monthSelect.value.split("-").map(Number);
    const days = new Date(year, month, 0).getDate();
    const previousMonth = getPreviousMonthValue(year, month);
    const previousData = typeof loadMonthShiftData === "function"
        ? loadMonthShiftData(previousMonth)
        : null;

    const rows = [...document.querySelectorAll("#shiftBody tr")];

    const staffStates = rows
        .map(row => {
            const staffId = Number(row.dataset.id);
            const staff = staffList.find(item => item.id === staffId);
            const cells = [...row.querySelectorAll("td[data-shift]")];
            const shifts = cells.map(cell => cell.dataset.shift || "");
            const fixed = cells.map(cell => {
                return (cell.dataset.shift || "") !== "" && !isAutoAssignedCell(cell);
            });
            const previousShifts = getPreviousShifts(previousData, staffId);
            const previousRestCount = previousShifts.filter(isRestShift).length;
            const restTargetSetting = typeof getCurrentRestTargetSetting === "function"
                ? getCurrentRestTargetSetting(staffId)
                : "auto";
            const restTargetMode = restTargetSetting === 8 || restTargetSetting === 9 ? "fixed" : "auto";

            return {
                staff,
                row,
                cells,
                shifts,
                fixed,
                previousShifts,
                previousConsecutiveWork: countTrailingWorkDays(previousShifts),
                previousLastShift: previousShifts.length ? previousShifts[previousShifts.length - 1] : "",
                previousRestCount,
                restTargetMode,
                restTargetSetting,
                targetRestDays: restTargetMode === "fixed"
                    ? restTargetSetting
                    : determineTargetRestDays(previousRestCount),
                counts: getEmptyCounts()
            };
        })
        .filter(state => isAutoTargetStaff(state.staff));

    applyMonthlyRestTargetMix(staffStates, year, month, days);

    staffStates.forEach(state => {
        state.shifts.forEach(shift => addShiftToCounts(state.counts, shift));
    });

    const context = {
        year,
        month,
        days,
        staffStates,
        attempt,
        recentFairness: createRecentFairness(year, month, staffStates)
    };
    staffStates.forEach(state => {
        state.context = context;
        refreshAutoCounts(state, context);
    });

    return context;

}

function createRecentFairness(year, month, staffStates) {

    const byStaffId = {};
    staffStates.forEach(state => {
        byStaffId[state.staff.id] = {
            weekendWork: 0,
            night2: 0,
            early2: 0
        };
    });

    const months = getRecentFairnessMonths(year, month);
    let monthsLoaded = 0;

    months.forEach(monthValue => {
        const data = typeof loadMonthShiftData === "function"
            ? loadMonthShiftData(monthValue)
            : null;
        if (!data) return;

        const counted = addRecentFairnessMonth(byStaffId, data, monthValue);
        if (counted) monthsLoaded++;
    });

    return { byStaffId, monthsLoaded, months };

}

function getRecentFairnessMonths(year, month) {

    const months = [];
    for (let offset = 3; offset >= 1; offset--) {
        const date = new Date(year, month - 1 - offset, 1);
        const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
        months.push(value);
    }
    return months;

}

function addRecentFairnessMonth(byStaffId, data, monthValue) {

    const rows = getSavedShiftRowsByStaffId(data);
    const [year, month] = monthValue.split("-").map(Number);
    let counted = false;

    Object.keys(byStaffId).forEach(staffId => {
        const shifts = rows.get(Number(staffId));
        if (!Array.isArray(shifts)) return;

        shifts.forEach((shift, day) => {
            if (!shift) return;
            if (isWeekendByDate(year, month, day) && isWorkShift(shift)) {
                byStaffId[staffId].weekendWork++;
            }
            if (shift === NIGHT2_SHIFT) {
                byStaffId[staffId].night2++;
            }
            if (shift === EARLY2_SHIFT) {
                byStaffId[staffId].early2++;
            }
        });
        counted = true;
    });

    return counted;

}

function getSavedShiftRowsByStaffId(data) {

    const rows = new Map();

    if (Array.isArray(data.rows)) {
        data.rows.forEach(row => {
            if (!row || !Array.isArray(row.shifts)) return;
            rows.set(Number(row.staffId), row.shifts);
        });
        return rows;
    }

    if (Array.isArray(data.shifts) && Array.isArray(data.staff)) {
        data.staff.forEach((staff, index) => {
            const shifts = data.shifts[index];
            if (!staff || !Array.isArray(shifts)) return;
            rows.set(Number(staff.id), shifts);
        });
    }

    return rows;

}

function isWeekendByDate(year, month, day) {

    const week = new Date(year, month - 1, day + 1).getDay();
    return week === 0 || week === 6;

}

function isAutoTargetStaff(staff) {

    if (!staff || !staff.enabled) return false;
    if (staff.autoAssign === false) return false;
    if (isExecutiveStaff(staff)) return false;
    return true;

}

function isExecutiveStaff(staff) {

    return !!(staff && staff.name && staff.name.includes("副社長"));

}

function placeNightShifts(context) {

    getDayOrder(context, 1).forEach(day => {

        const date = new Date(context.year, context.month - 1, day + 1);
        if (date.getDay() === 3) {
            placeNight2Set(context, day);
            return;
        }

        placeNight1Set(context, day);

    });

}

function placeNight2Set(context, day) {

    if (hasShiftOnDay(context, day, "夜②")) return null;
    const candidates = getStateOrder(context, context.staffStates, day)
        .filter(state => canAssignShift(context, state, day, "夜②"))
        .sort((a, b) =>
            scoreSetCandidate(context, a, day, "夜②") -
            scoreSetCandidate(context, b, day, "夜②")
        );

    for (const state of candidates) {
        if (day + 1 >= context.days) {
            if (assignShift(state, day, NIGHT2_SHIFT, true)) {
                return state;
            }
            continue;
        }

        // まず水曜夜②を仮配置
        if (!assignShift(state, day, "夜②", true)) continue;

        // 夜②本人は翌日休み
        if (!canAssignShift(context, state, day + 1, "休")) {
            replaceAutoShift(state, day, "");
            continue;
        }

        if (!assignShift(state, day + 1, "休", true)) {
            replaceAutoShift(state, day, "");
            continue;
        }

        // 別社員の木曜早②を探す。既に別スタッフの早②がある場合はセット成立として扱う。
        if (hasShiftByOtherStaff(context, day + 1, "早②", state)) {
            return state;
        }

        // 別社員の木曜早②を探す
        const partner = findNextDayEarly2Partner(context, day, state);

        if (!partner) {
            replaceAutoShift(state, day + 1, "");
            replaceAutoShift(state, day, "");
            continue;
        }

        if (!assignShift(partner, day + 1, "早②", true)) {
            replaceAutoShift(state, day + 1, "");
            replaceAutoShift(state, day, "");
            continue;
        }

        return state;
    }

    return null;
}

function placeNight1Set(context, day) {

    if (hasShiftOnDay(context, day, "夜①")) return null;

    const candidates = getStateOrder(context, context.staffStates, day)
        .filter(state => canAssignShift(context, state, day, "夜①"))
        .filter(state => day + 1 >= context.days || hasShiftByOtherStaff(context, day + 1, "早①", state) || findNextDayEarly1Partner(context, day, state) !== null)
        .sort((a, b) => scoreSetCandidate(context, a, day, "夜①") - scoreSetCandidate(context, b, day, "夜①"));

    for (const state of candidates) {
        const needsEarly = day + 1 < context.days && !hasShiftByOtherStaff(context, day + 1, "早①", state);
        const partner = needsEarly ? findNextDayEarly1Partner(context, day, state) : null;

        if (needsEarly && !partner) continue;
        if (!assignShift(state, day, "夜①", true)) continue;

        if (partner && !assignShift(partner, day + 1, "早①", true)) {
            replaceAutoShift(state, day, "");
            continue;
        }

        return state;
    }

    return null;

}

function findNextDayEarly1Partner(context, day, nightState) {

    if (day + 1 >= context.days) return null;

    return getStateOrder(context, context.staffStates, day + 1)
        .filter(state => state !== nightState)
        .filter(state => canAssignShift(context, state, day + 1, "早①"))
        .sort((a, b) => scoreSetCandidate(context, a, day + 1, "早①") - scoreSetCandidate(context, b, day + 1, "早①"))[0] || null;

}

function findNextDayEarly2Partner(context, day, nightState) {

    if (day + 1 >= context.days) return null;
    if (hasShiftByOtherStaff(context, day + 1, "早②", nightState)) return null;

    return getStateOrder(context, context.staffStates, day + 1)
        .filter(state => state !== nightState)
        .filter(state => canAssignShift(context, state, day + 1, "早②"))
        .sort((a, b) => scoreSetCandidate(context, a, day + 1, "早②") - scoreSetCandidate(context, b, day + 1, "早②"))[0] || null;

}

function applyGlobalNextDayRules(context) {

    for (let day = 0; day < context.days - 1; day++) {

        const night1Staff = context.staffStates.find(state => state.shifts[day] === "夜①");
        if (night1Staff && !hasShiftOnDay(context, day + 1, "早①")) {
            placeShift(context, day + 1, "早①", night1Staff);
        }

        const date = new Date(context.year, context.month - 1, day + 1);
        const night2Staff = context.staffStates.find(state => state.shifts[day] === "夜②");
        if (date.getDay() === 3 && night2Staff && !hasShiftOnDay(context, day + 1, "早②")) {
            placeShift(context, day + 1, "早②", night2Staff);
        }

    }

}

function repairRequiredShiftPairs(context) {

    clearRequiredShiftMarkers(context);
    repairMonthBoundaryNight2Set(context);

    for (let day = 0; day < context.days; day++) {
        const date = new Date(context.year, context.month - 1, day + 1);

        if (date.getDay() === 3) {
            repairWednesdayNight2Set(context, day);
        }
    }

    for (let day = 0; day < context.days - 1; day++) {
        const night1Staff = context.staffStates.find(state => state.shifts[day] === NIGHT1_SHIFT);
        if (!night1Staff) continue;

        markRequiredShift(night1Staff, day);

        let early1Staff = context.staffStates.find(state => state !== night1Staff && state.shifts[day + 1] === EARLY1_SHIFT);
        if (!early1Staff) {
            early1Staff = placeRequiredPartnerShift(context, day + 1, EARLY1_SHIFT, night1Staff);
        }

        if (early1Staff) {
            markRequiredShift(early1Staff, day + 1);
        }
    }

}

function repairMonthBoundaryNight2Set(context) {

    const previousDate = getPreviousMonthLastDate(context);
    if (previousDate.getDay() !== 3) return;

    const previousNight2Staff = context.staffStates.find(state => state.previousLastShift === NIGHT2_SHIFT);
    if (!previousNight2Staff) return;

    // 前月末が水曜夜②の場合も、当月内の水曜夜②と同じ必須セットとして月初を保護する。
    if (previousNight2Staff.shifts[0] !== REST_SHIFT) {
        forceRequiredShift(context, previousNight2Staff, 0, REST_SHIFT);
    }

    if (previousNight2Staff.shifts[0] === REST_SHIFT) {
        markRequiredShift(previousNight2Staff, 0);
    }

    let early2Staff = context.staffStates.find(state => state !== previousNight2Staff && state.shifts[0] === EARLY2_SHIFT);
    if (!early2Staff) {
        early2Staff = placeRequiredPartnerShift(context, 0, EARLY2_SHIFT, previousNight2Staff);
    }

    if (early2Staff) {
        markRequiredShift(early2Staff, 0);
    }

}

function repairWednesdayNight2Set(context, day) {

    let night2Staff = context.staffStates.find(state => state.shifts[day] === NIGHT2_SHIFT);

    if (!night2Staff) {
        placeNight2Set(context, day);
        night2Staff = context.staffStates.find(state => state.shifts[day] === NIGHT2_SHIFT);
    }

    if (!night2Staff) {
        night2Staff = placeRequiredPartnerShift(context, day, NIGHT2_SHIFT, null);
    }

    if (!night2Staff) return;

    markRequiredShift(night2Staff, day);

    if (day + 1 >= context.days) {
        return;
    }

    // 水曜夜②は、本人の翌日休みと別スタッフの木曜早②までをセットとして保護する。
    if (night2Staff.shifts[day + 1] !== REST_SHIFT) {
        forceRequiredShift(context, night2Staff, day + 1, REST_SHIFT);
    }

    if (night2Staff.shifts[day + 1] === REST_SHIFT) {
        markRequiredShift(night2Staff, day + 1);
    }

    let early2Staff = context.staffStates.find(state => state !== night2Staff && state.shifts[day + 1] === EARLY2_SHIFT);
    if (!early2Staff) {
        early2Staff = placeRequiredPartnerShift(context, day + 1, EARLY2_SHIFT, night2Staff);
    }

    if (early2Staff) {
        markRequiredShift(early2Staff, day + 1);
    }

}

function placeRequiredPartnerShift(context, day, shift, excludedState) {

    const candidates = getStateOrder(context, context.staffStates, day)
        .filter(state => state !== excludedState)
        .filter(state => canUseCellForRequiredShift(context, state, day, shift))
        .sort((a, b) => scoreSetCandidate(context, a, day, shift) - scoreSetCandidate(context, b, day, shift));

    for (const state of candidates) {
        if (forceRequiredShift(context, state, day, shift)) {
            return state;
        }
    }

    return null;

}

function canUseCellForRequiredShift(context, state, day, shift) {

    if (day < 0 || day >= context.days) return false;
    if (state.fixed[day]) return state.shifts[day] === shift;
    if (isRequiredAutoCell(state.cells[day]) && state.shifts[day] !== shift) return false;
    if (state.shifts[day] && !isAutoAssignedCell(state.cells[day]) && state.shifts[day] !== shift) return false;

    const oldShift = state.shifts[day];
    state.shifts[day] = "";
    const canAssign = canAssignShift(context, state, day, shift);
    state.shifts[day] = oldShift;

    return canAssign || oldShift === shift;

}

function forceRequiredShift(context, state, day, shift) {

    if (!canUseCellForRequiredShift(context, state, day, shift)) return false;

    if (state.shifts[day] !== shift) {
        if (!setAutoShiftValue(state, day, shift, { allowRequired: true })) {
            return false;
        }
    }

    markRequiredShift(state, day);
    refreshAutoCounts(state, context);
    return true;

}

function clearRequiredShiftMarkers(context) {

    context.staffStates.forEach(state => {
        state.cells.forEach(cell => {
            delete cell.dataset.requiredShift;
        });
    });

}

function markRequiredShift(state, day) {

    if (day < 0 || day >= state.cells.length) return;
    if (!isAutoAssignedCell(state.cells[day])) return;
    state.cells[day].dataset.requiredShift = "true";

}

function isRequiredAutoCell(cell) {

    return isAutoAssignedCell(cell) && cell.dataset.requiredShift === "true";

}

function placeDailyBaseShifts(context) {

    getDayOrder(context, 2).forEach(day => {

        getBaseShiftOrder(context).forEach(shift => {
            if (!hasShiftOnDay(context, day, shift)) {
                placeShift(context, day, shift);
            }
        });

        

    });

}

function adjustRestDays(context) {

    context.staffStates.forEach(state => {

        let guard = 0;
        while (countRestDays(state) < state.targetRestDays && guard < context.days * 2) {
            guard++;

            const day = chooseRestDay(context, state);
            if (day === -1) break;

            assignShift(state, day, "休", true);
        }

        for (let day = 0; day < context.days; day++) {
            if (getConsecutiveWorkDays(state, day) > AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays) {
                const restDay = findBlankDayInRange(state, Math.max(0, day - 2), day);
                if (restDay !== -1) {
                    assignShift(state, restDay, "休", true);
                }
            }
        }

    });

}

function fillRemainingWork(context) {

    const preferredShifts = getFillShiftOrder(context);

    getDayOrder(context, 3).forEach(day => {

        getStateOrder(context, context.staffStates, day).forEach(state => {

            if (state.shifts[day] !== "") return;
            if (countRestDays(state) < state.targetRestDays) return;

            const shift = preferredShifts
                .slice()
                .sort((a, b) => getShiftCount(state, a) - getShiftCount(state, b))
                .find(candidate => canAssignShift(context, state, day, candidate));

            if (shift) {
                assignShift(state, day, shift, true);
            }

        });

    });

}

function reduceBlankCells(context) {

    for (let pass = 0; pass < 3; pass++) {

        let changed = false;

        const blanks = getBlankTargets(context);
        for (const blank of blanks) {
            const state = blank.state;
            const day = blank.day;

                if (state.shifts[day] !== "") continue;

                if (countRestDays(state) < AUTO_SHIFT_CONFIG.minRestDays && fillBlankWithRestIfSafe(context, state, day)) {
                    changed = true;
                    continue;
                }

                const directShift = chooseBlankFillShift(context, state, day);
                if (directShift) {
                    changed = assignShift(state, day, directShift, true) || changed;
                    continue;
                }

                // 空白を休みで埋めるより先に、既存勤務・既存休みの移動で埋められるか試す。
                // 9休にこだわって空白を休みにすると、3連休や勤務不足が増えやすいため。
                if (moveSameDayAutoWorkToBlank(context, state, day)) {
                    changed = true;
                    continue;
                }

                if (fillBlankByMovingAutoRest(context, state, day)) {
                    changed = true;
                    continue;
                }

                if (fillBlankByMovingAutoWork(context, state, day)) {
                    changed = true;
                    continue;
                }

                // 移動で埋められない空白だけ、最後の手段として休みにする。
                // 9休を目標にするのではなく、空白0を優先するための例外。
                if (fillBlankWithRestIfSafe(context, state, day)) {
                    changed = true;
                }

        }

        if (!changed) break;

    }

}

function rebalanceBlankCells(context) {

    for (let pass = 0; pass < 4; pass++) {
        let changed = false;

        const blanks = getBlankTargets(context);
        for (const blank of blanks) {
            if (fillBlankByMovingAutoRest(context, blank.state, blank.day)) {
                changed = true;
                continue;
            }

            if (fillBlankByMovingAutoWork(context, blank.state, blank.day)) {
                changed = true;
            }
        }

        if (!changed) break;
    }

}

function repairBlankCellsWithRequiredProtection(context) {

    context.blankRepairSeen = new Set([createShiftPlanFingerprint(context)]);
    context.blankRepairAttempts = 0;

    for (let pass = 0; pass < 4; pass++) {
        let changed = false;

        const blanks = getBlankTargets(context);
        for (const blank of blanks) {
            if (blank.state.shifts[blank.day] !== "") continue;

            if (fillBlankWithRestIfSafe(context, blank.state, blank.day)) {
                changed = true;
                continue;
            }

            if (moveSameDayAutoWorkToBlank(context, blank.state, blank.day)) {
                changed = true;
                continue;
            }

            if (fillBlankByMovingAutoRest(context, blank.state, blank.day)) {
                changed = true;
                continue;
            }

            if (fillBlankByMovingAutoWork(context, blank.state, blank.day)) {
                changed = true;
            }
        }

        if (!changed) break;
    }

}

function fillBlankWithRestIfSafe(context, state, day) {

    if (countRestDays(state) >= AUTO_SHIFT_CONFIG.maxRestDays) return false;
    if (wouldCreateThreeConsecutiveRest(state, day)) return false;
    if (!canAssignShift(context, state, day, REST_SHIFT)) return false;

    return applyBlankRepairIfBetter(context, () => {
        assignShift(state, day, REST_SHIFT, true);
    });

}

function applyBlankRepairIfBetter(context, action) {

    if (context.blankRepairAttempts >= 160) return false;
    context.blankRepairAttempts++;

    const before = getBlankRepairScore(context);
    const snapshot = captureContextSnapshot(context);

    action();

    const fingerprint = createShiftPlanFingerprint(context);
    if (context.blankRepairSeen && context.blankRepairSeen.has(fingerprint)) {
        restoreContextSnapshot(context, snapshot);
        return false;
    }

    if (context.blankRepairSeen) {
        context.blankRepairSeen.add(fingerprint);
    }

    const after = getBlankRepairScore(context);
    if (isBlankRepairBetter(before, after)) {
        return true;
    }

    restoreContextSnapshot(context, snapshot);
    return false;

}

function getBlankRepairScore(context) {

    return {
        violations: countAbsoluteViolations(context),
        blanks: countBlankCells(context),
        threeRestBlocks: countThreeConsecutiveRestBlocks(context),
        restOutOfRange: countRestOutOfRangeStaff(context)
    };

}

function isBlankRepairBetter(before, after) {

    if (after.violations !== 0) return false;
    if (after.violations > before.violations) return false;
    if (after.restOutOfRange > 0) return false;
    if (after.threeRestBlocks > before.threeRestBlocks) return false;
    return after.blanks < before.blanks;

}

function countRestOutOfRangeStaff(context) {

    return context.staffStates.filter(state => {
        const restDays = countRestDays(state);
        return restDays < AUTO_SHIFT_CONFIG.minRestDays || restDays > AUTO_SHIFT_CONFIG.maxRestDays;
    }).length;

}

function countThreeConsecutiveRestBlocks(context) {

    return context.staffStates.reduce((total, state) => {
        let count = 0;
        for (let day = 0; day < state.shifts.length - 2; day++) {
            if (isRestShift(state.shifts[day]) && isRestShift(state.shifts[day + 1]) && isRestShift(state.shifts[day + 2])) {
                count++;
            }
        }
        return total + count;
    }, 0);

}

function wouldCreateThreeConsecutiveRest(state, day) {

    if (isRestShift(state.shifts[day])) return false;

    const original = state.shifts[day];
    state.shifts[day] = REST_SHIFT;

    let creates = false;
    for (let index = Math.max(0, day - 2); index <= Math.min(state.shifts.length - 3, day); index++) {
        if (isRestShift(state.shifts[index]) && isRestShift(state.shifts[index + 1]) && isRestShift(state.shifts[index + 2])) {
            creates = true;
            break;
        }
    }

    state.shifts[day] = original;
    return creates;

}

function repairRestDayBounds(context) {

    context.staffStates.forEach(state => {
        let guard = 0;

        while (countRestDays(state) < AUTO_SHIFT_CONFIG.minRestDays && guard < context.days) {
            guard++;

            const blankDay = state.shifts.findIndex((shift, day) => {
                return shift === "" && canAssignShift(context, state, day, "休");
            });

            if (blankDay !== -1) {
                assignShift(state, blankDay, "休", true);
                continue;
            }

            const workDay = findAutoWorkDayForRest(context, state);
            if (workDay === -1) break;

            replaceAutoShift(state, workDay, "休");
        }

        trimRestDaysToTarget(context, state);
    });

}

function trimRestDaysToTarget(context, state) {

    let guard = 0;

    while (state.counts.rest > state.targetRestDays && state.counts.rest > AUTO_SHIFT_CONFIG.minRestDays && guard < context.days) {
        guard++;

        const restDay = getRestDaysForTargetTrim(state).find(day => {
            return getRestReplacementShifts(context, state, day).some(shift => canReplaceRestWithWork(context, state, day, shift));
        });

        if (restDay === undefined) break;

        const shift = getRestReplacementShifts(context, state, restDay)
            .find(candidate => canReplaceRestWithWork(context, state, restDay, candidate));

        if (!shift) break;

        replaceAutoShift(state, restDay, shift);
    }

}

function getRestDaysForTargetTrim(state) {

    return getRestDays(state)
        .filter(day => !state.fixed[day])
        .filter(day => isAutoAssignedCell(state.cells[day]))
        .filter(day => !isRequiredAutoCell(state.cells[day]))
        .sort((a, b) => {
            return getDoubleRestPreservationScore(state, b) - getDoubleRestPreservationScore(state, a);
        });

}

function getDoubleRestPreservationScore(state, day) {

    const before = hasConsecutiveRest(state) ? 1 : 0;
    const original = state.shifts[day];
    state.shifts[day] = "";
    const after = hasConsecutiveRest(state) ? 1 : 0;
    state.shifts[day] = original;
    return after - before;

}

function canReplaceRestWithWork(context, state, day, shift) {

    if (!isWorkShift(shift)) return false;

    const original = state.shifts[day];
    state.shifts[day] = "";
    const canAssign = canAssignShift(context, state, day, shift);
    state.shifts[day] = original;

    return canAssign;

}

function polishAutoShift(context) {

    for (let pass = 0; pass < 8; pass++) {
        let changed = false;

        if (fillBlanksByPreviousNightSwap(context)) {
            changed = true;
        }

        if (improveDoubleRestWithoutWorseningBalance(context)) {
            changed = true;
        }

        if (improveSameDayShiftBalance(context)) {
            changed = true;
        }

        if (!changed) break;
    }

    localRegenerateTroubleWindows(context);
    improveCategoryTargets(context);
    improveFinalDoubleRest(context);
    improveNight1LongRuns(context);

}

function determineTargetRestDays(previousRestCount) {

    if (previousRestCount === AUTO_SHIFT_CONFIG.minRestDays) {
        return AUTO_SHIFT_CONFIG.maxRestDays;
    }

    if (previousRestCount === AUTO_SHIFT_CONFIG.maxRestDays) {
        return AUTO_SHIFT_CONFIG.minRestDays;
    }

    return AUTO_SHIFT_CONFIG.minRestDays;

}

function applyMonthlyRestTargetMix(staffStates, year, month, days) {

    if (staffStates.length <= 1) return;
    if (!shouldMixRestTargets(days)) return;

    const autoStates = staffStates.filter(state => state.restTargetMode !== "fixed");
    if (autoStates.length === 0) return;

    const targets = staffStates.map(state => state.targetRestDays);
    const hasEight = targets.includes(AUTO_SHIFT_CONFIG.minRestDays);
    const hasNine = targets.includes(AUTO_SHIFT_CONFIG.maxRestDays);

    const desiredNineCount = Math.max(1, Math.min(staffStates.length - 1, Math.round(staffStates.length / 2)));
    const fixedNineCount = staffStates
        .filter(state => state.restTargetMode === "fixed" && state.targetRestDays === AUTO_SHIFT_CONFIG.maxRestDays)
        .length;
    const desiredAutoNineCount = Math.max(0, Math.min(autoStates.length, desiredNineCount - fixedNineCount));
    const orderedStates = getRestTargetRotationOrder(autoStates, year, month);
    const currentAutoNineCount = autoStates
        .filter(state => state.targetRestDays === AUTO_SHIFT_CONFIG.maxRestDays)
        .length;

    if (currentAutoNineCount === desiredAutoNineCount && hasEight && hasNine) return;

    if (currentAutoNineCount < desiredAutoNineCount) {
        orderedStates
            .filter(state => state.targetRestDays === AUTO_SHIFT_CONFIG.minRestDays)
            .slice(0, desiredAutoNineCount - currentAutoNineCount)
            .forEach(state => {
                state.targetRestDays = AUTO_SHIFT_CONFIG.maxRestDays;
            });
        return;
    }

    orderedStates
        .filter(state => state.targetRestDays === AUTO_SHIFT_CONFIG.maxRestDays)
        .slice(0, currentAutoNineCount - desiredAutoNineCount)
        .forEach(state => {
            state.targetRestDays = AUTO_SHIFT_CONFIG.minRestDays;
        });

}

function shouldMixRestTargets(days) {

    return days >= 30;

}

function getRestTargetRotationOrder(staffStates, year, month) {

    return staffStates
        .slice()
        .sort((a, b) => {
            return getRestTargetRotationScore(a, year, month) - getRestTargetRotationScore(b, year, month);
        });

}

function getRestTargetRotationScore(state, year, month) {

    return (Number(state.staff.id) * 17 + year * 3 + month * 11) % 97;

}

function improveFinalDoubleRest(context) {

    for (let pass = 0; pass < 4; pass++) {
        const before = scoreAutoShiftPlan(context);
        if (before.missingDoubleRest === 0) break;

        const candidate = findFinalDoubleRestAdjustment(context);
        if (!candidate) break;

        const snapshot = captureContextSnapshot(context);
        applyFinalDoubleRestAdjustment(candidate);

        const after = scoreAutoShiftPlan(context);
        if (!isFinalDoubleRestBetter(before, after)) {
            restoreContextSnapshot(context, snapshot);
            break;
        }
    }

}

function improveNight1LongRuns(context) {

    for (let pass = 0; pass < 3; pass++) {
        const before = scoreAutoShiftPlan(context);
        const candidate = findNight1LongRunRestSwap(context);

        if (!candidate) break;

        const snapshot = captureContextSnapshot(context);
        applyNight1LongRunRestSwap(candidate);

        const after = scoreAutoShiftPlan(context);
        if (!isNight1LongRunSwapBetter(before, after)) {
            restoreContextSnapshot(context, snapshot);
            break;
        }
    }

}

function findNight1LongRunRestSwap(context) {

    let best = null;

    context.staffStates.forEach(state => {
        getNight1LongRuns(state).forEach(run => {
            run.days.forEach(nightDay => {
                getNearbyAutoRestDays(state, run.start, run.end).forEach(restDay => {
                    const candidate = testNight1LongRunRestSwap(context, state, nightDay, restDay);
                    if (!candidate) return;

                    if (!best || comparePlanScore(candidate.score, best.score) < 0) {
                        best = candidate;
                    }
                });
            });
        });
    });

    return best;

}

function getNight1LongRuns(state) {

    const runs = [];
    const night1Shift = SHIFT_MASTER[4];

    for (let day = 0; day < state.shifts.length; day++) {
        if (state.shifts[day] !== night1Shift) continue;

        const start = day;
        let end = day;
        while (end + 1 < state.shifts.length && state.shifts[end + 1] === night1Shift) {
            end++;
        }

        if (end - start + 1 >= 4) {
            const days = [];
            for (let runDay = start; runDay <= end; runDay++) {
                days.push(runDay);
            }
            runs.push({ start, end, days });
        }

        day = end;
    }

    return runs;

}

function getNearbyAutoRestDays(state, start, end) {

    const restShift = SHIFT_MASTER[6];
    const from = Math.max(0, start - 7);
    const to = Math.min(state.shifts.length - 1, end + 7);
    const days = [];

    for (let day = from; day <= to; day++) {
        if (day >= start && day <= end) continue;
        if (state.fixed[day]) continue;
        if (!isAutoAssignedCell(state.cells[day])) continue;
        if (state.shifts[day] !== restShift) continue;
        days.push(day);
    }

    return days.sort((a, b) => Math.min(Math.abs(a - start), Math.abs(a - end)) - Math.min(Math.abs(b - start), Math.abs(b - end)));

}

function testNight1LongRunRestSwap(context, state, nightDay, restDay) {

    if (state.fixed[nightDay] || state.fixed[restDay]) return null;
    if (!isAutoAssignedCell(state.cells[nightDay]) || !isAutoAssignedCell(state.cells[restDay])) return null;

    const before = scoreAutoShiftPlan(context);
    const snapshot = captureContextSnapshot(context);

    applyNight1LongRunRestSwap({ state, nightDay, restDay });

    const after = scoreAutoShiftPlan(context);
    const result = isNight1LongRunSwapBetter(before, after)
        ? { state, nightDay, restDay, score: after }
        : null;

    restoreContextSnapshot(context, snapshot);
    return result;

}

function applyNight1LongRunRestSwap(candidate) {

    setAutoShiftValue(candidate.state, candidate.restDay, SHIFT_MASTER[4]);
    setAutoShiftValue(candidate.state, candidate.nightDay, SHIFT_MASTER[6]);

}

function isNight1LongRunSwapBetter(before, after) {

    if (after.violations !== 0) return false;
    if (after.violations > before.violations) return false;
    if (after.blanks > before.blanks) return false;
    if (after.workRange > before.workRange) return false;
    if (after.categoryTargetPenalty > before.categoryTargetPenalty) return false;
    if (after.categoryRangePenalty > before.categoryRangePenalty) return false;
    if (after.lateStandardPenalty > before.lateStandardPenalty) return false;
    if (after.missingDoubleRest > before.missingDoubleRest) return false;
    if (after.weekendRange > before.weekendRange) return false;
    if (after.night1RunPenalty >= before.night1RunPenalty) return false;

    return comparePlanScore(after, before) < 0;

}

function findFinalDoubleRestAdjustment(context) {

    let best = null;

    context.staffStates
        .filter(state => !hasConsecutiveRest(state))
        .forEach(state => {
            getRestDays(state).forEach(restDay => {
                [restDay - 1, restDay + 1].forEach(targetDay => {
                    const candidate = findDoubleRestSwapForDay(context, state, restDay, targetDay);
                    if (!candidate) return;

                    if (!best || comparePlanScore(candidate.score, best.score) < 0) {
                        best = candidate;
                    }
                });
            });
        });

    return best;

}

function findDoubleRestSwapForDay(context, state, restDay, targetDay) {

    if (targetDay < 0 || targetDay >= context.days) return null;
    if (!isWorkShift(state.shifts[targetDay])) return null;
    if (state.fixed[targetDay] || !isAutoAssignedCell(state.cells[targetDay])) return null;

    let best = null;

    context.staffStates.forEach(partner => {
        if (partner === state) return;
        if (partner.fixed[targetDay] || !isAutoAssignedCell(partner.cells[targetDay])) return;
        if (!isRestShift(partner.shifts[targetDay])) return;

        if (canAddAutoRestWithinTarget(state)) {
            const direct = testFinalDoubleRestAdjustment(context, {
                state,
                partner,
                restDay,
                targetDay,
                targetShift: state.shifts[targetDay],
                giveBackDay: null,
                giveBackShift: ""
            });

            if (direct && (!best || comparePlanScore(direct.score, best.score) < 0)) {
                best = direct;
            }
        }

        getRestDays(state).forEach(giveBackDay => {
            if (giveBackDay === restDay || giveBackDay === targetDay) return;
            if (state.fixed[giveBackDay] || partner.fixed[giveBackDay]) return;
            if (!isAutoAssignedCell(state.cells[giveBackDay]) || !isAutoAssignedCell(partner.cells[giveBackDay])) return;
            if (!isRestShift(state.shifts[giveBackDay]) || !isWorkShift(partner.shifts[giveBackDay])) return;

            const paired = testFinalDoubleRestAdjustment(context, {
                state,
                partner,
                restDay,
                targetDay,
                targetShift: state.shifts[targetDay],
                giveBackDay,
                giveBackShift: partner.shifts[giveBackDay]
            });

            if (paired && (!best || comparePlanScore(paired.score, best.score) < 0)) {
                best = paired;
            }
        });
    });

    return best;

}

function testFinalDoubleRestAdjustment(context, candidate) {

    if (!canReplaceShiftWith(context, candidate.state, candidate.targetDay, "休")) return null;
    if (!canReplaceShiftWith(context, candidate.partner, candidate.targetDay, candidate.targetShift)) return null;

    if (candidate.giveBackDay !== null) {
        if (!canReplaceShiftWith(context, candidate.state, candidate.giveBackDay, candidate.giveBackShift)) return null;
        if (!canReplaceShiftWith(context, candidate.partner, candidate.giveBackDay, "休")) return null;
    }

    const before = scoreAutoShiftPlan(context);
    const snapshot = captureContextSnapshot(context);

    applyFinalDoubleRestAdjustment(candidate);

    const after = scoreAutoShiftPlan(context);
    const result = isFinalDoubleRestBetter(before, after)
        ? { ...candidate, score: after }
        : null;

    restoreContextSnapshot(context, snapshot);
    return result;

}

function applyFinalDoubleRestAdjustment(candidate) {

    setAutoShiftValue(candidate.state, candidate.targetDay, "休");
    setAutoShiftValue(candidate.partner, candidate.targetDay, candidate.targetShift);

    if (candidate.giveBackDay !== null) {
        setAutoShiftValue(candidate.state, candidate.giveBackDay, candidate.giveBackShift);
        setAutoShiftValue(candidate.partner, candidate.giveBackDay, "休");
    }

}

function improveDoubleRestByLocalRegeneration(context) {

    const windows = collectDoubleRestWindows(context);

    for (const windowRange of windows) {
        const before = scoreAutoShiftPlan(context);
        if (before.missingDoubleRest === 0) break;

        const snapshot = captureContextSnapshot(context);

        clearAutoCellsInWindow(context, windowRange.start, windowRange.end);
        rebuildLocalWindow(context, windowRange.start, windowRange.end, windowRange.variant);
        polishLocalWindow(context, windowRange.start, windowRange.end);
        improveCategoryTargets(context);

        const after = scoreAutoShiftPlan(context);
        if (!isFinalDoubleRestBetter(before, after)) {
            restoreContextSnapshot(context, snapshot);
        }
    }

}

function collectDoubleRestWindows(context) {

    const windows = [];

    context.staffStates
        .filter(state => !hasConsecutiveRest(state))
        .forEach(state => {
            getRestDays(state).forEach(restDay => {
                [2, 3].forEach(radius => {
                    for (let variant = 0; variant < 3; variant++) {
                        windows.push({
                            start: Math.max(0, restDay - radius),
                            end: Math.min(context.days - 1, restDay + radius),
                            variant
                        });
                    }
                });
            });
        });

    return windows.slice(0, 36);

}

function isFinalDoubleRestBetter(before, after) {

    if (after.violations !== 0) return false;
    if (after.violations > before.violations) return false;
    if (after.blanks > before.blanks) return false;
    if (after.workRange > before.workRange) return false;
    if (after.categoryTargetPenalty > before.categoryTargetPenalty) return false;
    if (after.categoryRangePenalty > before.categoryRangePenalty) return false;
    if (after.lateStandardPenalty > before.lateStandardPenalty) return false;
    if (after.weekendRange > before.weekendRange) return false;
    return after.missingDoubleRest < before.missingDoubleRest;

}

function improveCategoryTargets(context) {

    for (let pass = 0; pass < 8; pass++) {
        const before = scoreAutoShiftPlan(context);
        if (before.categoryTargetPenalty === 0 && before.lateStandardPenalty === 0) break;

        const candidate = findCategoryTargetReplacement(context);
        if (!candidate) break;

        const snapshot = captureContextSnapshot(context);
        replaceAutoShift(candidate.state, candidate.day, candidate.newShift);

        const after = scoreAutoShiftPlan(context);
        if (!isCategoryReplacementBetter(before, after)) {
            restoreContextSnapshot(context, snapshot);
            break;
        }
    }

}

function findCategoryTargetReplacement(context) {

    let best = null;

    context.staffStates.forEach(state => {
        getUnderTargetShiftOptions(state).forEach(newShift => {
            state.shifts.forEach((oldShift, day) => {
                const candidate = testCategoryTargetReplacement(context, state, day, oldShift, newShift);
                if (!candidate) return;

                if (!best || comparePlanScore(candidate.score, best.score) < 0) {
                    best = candidate;
                }
            });
        });
    });

    return best;

}

function testCategoryTargetReplacement(context, state, day, oldShift, newShift) {

    if (!isWorkShift(oldShift)) return null;
    if (oldShift === newShift) return null;
    if (!isAutoAssignedCell(state.cells[day])) return null;
    if (!canReplaceShiftWith(context, state, day, newShift)) return null;
    if (!isUsefulCategoryReplacement(state, oldShift, newShift)) return null;

    const before = scoreAutoShiftPlan(context);
    const snapshot = captureContextSnapshot(context);

    replaceAutoShift(state, day, newShift);
    const after = scoreAutoShiftPlan(context);
    const result = isCategoryReplacementBetter(before, after)
        ? { state, day, oldShift, newShift, score: after }
        : null;

    restoreContextSnapshot(context, snapshot);
    return result;

}

function canReplaceShiftWith(context, state, day, newShift) {

    const oldShift = state.shifts[day];
    if (state.fixed[day]) return false;

    state.shifts[day] = "";
    const canAssign = canAssignShift(context, state, day, newShift);
    state.shifts[day] = oldShift;

    return canAssign;

}

function isUsefulCategoryReplacement(state, oldShift, newShift) {

    const before = getCategoryTargetDistance(getCategoryCounts(state));
    const beforeLateStandard = getLateStandardDistance(getCategoryCounts(state));
    const counts = getCategoryCounts(state);

    decrementCategoryCount(counts, oldShift);
    incrementCategoryCount(counts, newShift);

    const after = getCategoryTargetDistance(counts);
    const afterLateStandard = getLateStandardDistance(counts);

    if (after < before) return true;
    return after === before && afterLateStandard < beforeLateStandard;

}

function getUnderTargetShiftOptions(state) {

    const counts = getCategoryCounts(state);
    const options = [];

    if (counts.late < AUTO_SHIFT_CONFIG.targetLateCount) {
        options.push("遅");
    }

    if (counts.early < AUTO_SHIFT_CONFIG.minCategoryCount) {
        options.push(state.counts.early1 <= state.counts.early2 ? "早①" : "早②");
    }

    if (counts.night < AUTO_SHIFT_CONFIG.minCategoryCount) {
        options.push("夜①");
    }

    return options;

}

function incrementCategoryCount(counts, shift) {

    if (isEarlyShift(shift)) counts.early++;
    if (shift === "遅") counts.late++;
    if (isNightShift(shift)) counts.night++;
    if (isRestShift(shift)) counts.rest++;

}

function decrementCategoryCount(counts, shift) {

    if (isEarlyShift(shift)) counts.early--;
    if (shift === "遅") counts.late--;
    if (isNightShift(shift)) counts.night--;
    if (isRestShift(shift)) counts.rest--;

}

function isCategoryReplacementBetter(before, after) {

    if (after.violations !== 0) return false;
    if (after.violations > before.violations) return false;
    if (after.blanks > before.blanks) return false;
    if (after.workRange > before.workRange) return false;
    if (after.missingDoubleRest > before.missingDoubleRest) return false;
    if (after.weekendRange > before.weekendRange) return false;
    if (after.categoryRangePenalty > before.categoryRangePenalty) return false;
    if (after.categoryTargetPenalty < before.categoryTargetPenalty) return true;
    return after.categoryTargetPenalty === before.categoryTargetPenalty
        && after.lateStandardPenalty < before.lateStandardPenalty;

}

function localRegenerateTroubleWindows(context) {

    const windows = collectTroubleWindows(context);
    context.localRegenerateStats = {
        windows: windows.length,
        rebuilds: 0
    };

    for (const windowRange of windows) {
        const before = scoreAutoShiftPlan(context);
        const snapshot = captureContextSnapshot(context);

        clearAutoCellsInWindow(context, windowRange.start, windowRange.end);
        context.localRegenerateStats.rebuilds++;
        rebuildLocalWindow(context, windowRange.start, windowRange.end, windowRange.variant);
        polishLocalWindow(context, windowRange.start, windowRange.end);

        const after = scoreAutoShiftPlan(context);
        if (!isLocalRegenerationBetter(before, after)) {
            restoreContextSnapshot(context, snapshot);
        }
    }

}

function collectTroubleWindows(context) {

    const centers = new Set();
    let hasBlank = false;

    context.staffStates.forEach(state => {
        state.shifts.forEach((shift, day) => {
            if (shift === "") {
                centers.add(day);
                hasBlank = true;
            }
        });

        collectLongWorkCenters(state).forEach(day => centers.add(day));
        collectPersonalConnectionViolationCenters(state).forEach(day => centers.add(day));
        collectThreeRestCenters(state).forEach(day => centers.add(day));
    });

    collectRequiredRuleCenters(context).forEach(day => centers.add(day));

    const windows = [];
    [...centers].forEach(center => {
        const radiuses = hasBlank ? [3, 6] : [2];
        const variants = hasBlank ? 3 : 2;
        radiuses.forEach(radius => {
            for (let variant = 0; variant < variants; variant++) {
                windows.push({
                    start: Math.max(0, center - radius),
                    end: Math.min(context.days - 1, center + radius),
                    variant
                });
            }
        });
    });

    return windows.slice(0, hasBlank ? 24 : 12);

}

function collectLongWorkCenters(state) {

    return findLongWorkRanges(state).map(range => {
        return Math.max(0, Math.min(state.shifts.length - 1, Math.floor((range.start + range.end - 2) / 2)));
    });

}

function collectPersonalConnectionViolationCenters(state) {

    const centers = [];

    if (state.previousLastShift) {
        const firstShift = state.shifts[0] || "";
        if ((isNightShift(state.previousLastShift) && (isEarlyShift(firstShift) || firstShift === LATE_SHIFT))
            || (state.previousLastShift === NIGHT2_SHIFT && firstShift !== REST_SHIFT)
            || (state.previousLastShift === LATE_SHIFT && isEarlyShift(firstShift))) {
            centers.push(0);
        }
    }

    for (let day = 0; day < state.shifts.length - 1; day++) {
        const shift = state.shifts[day];
        const nextShift = state.shifts[day + 1];

        if ((isNightShift(shift) && (isEarlyShift(nextShift) || nextShift === LATE_SHIFT))
            || (shift === NIGHT2_SHIFT && nextShift !== REST_SHIFT)
            || (shift === LATE_SHIFT && isEarlyShift(nextShift))) {
            centers.push(day + 1);
        }
    }

    return centers;

}

function collectThreeRestCenters(state) {

    const centers = [];

    for (let day = 0; day < state.shifts.length - 2; day++) {
        if (isRestShift(state.shifts[day]) && isRestShift(state.shifts[day + 1]) && isRestShift(state.shifts[day + 2])) {
            centers.push(day + 1);
        }
    }

    return centers;

}

function collectRequiredRuleCenters(context) {

    const centers = new Set();

    const previousNight1Staff = context.staffStates.find(state => state.previousLastShift === NIGHT1_SHIFT);
    if (previousNight1Staff && !hasShiftByOtherStaff(context, 0, EARLY1_SHIFT, previousNight1Staff)) {
        centers.add(0);
    }

    const previousDate = getPreviousMonthLastDate(context);
    const previousNight2Staff = context.staffStates.find(state => state.previousLastShift === NIGHT2_SHIFT);
    if (previousDate.getDay() === 3 && previousNight2Staff && !hasShiftByOtherStaff(context, 0, EARLY2_SHIFT, previousNight2Staff)) {
        centers.add(0);
    }

    for (let day = 0; day < context.days; day++) {
        const date = new Date(context.year, context.month - 1, day + 1);

        if (date.getDay() === 3) {
            const night2Staff = context.staffStates.find(state => state.shifts[day] === NIGHT2_SHIFT);
            if (!night2Staff) {
                centers.add(day);
            } else if (day + 1 < context.days) {
                if (night2Staff.shifts[day + 1] !== REST_SHIFT) centers.add(day + 1);
                if (!hasShiftByOtherStaff(context, day + 1, EARLY2_SHIFT, night2Staff)) centers.add(day + 1);
            }
        }

        if (day >= context.days - 1) continue;

        const night1Staff = context.staffStates.find(state => state.shifts[day] === NIGHT1_SHIFT);
        if (night1Staff && !hasShiftByOtherStaff(context, day + 1, EARLY1_SHIFT, night1Staff)) {
            centers.add(day + 1);
        }
    }

    return [...centers];

}

function collectNight1LongRunCenters(state) {

    const centers = [];
    const night1Shift = SHIFT_MASTER[4];

    for (let day = 0; day < state.shifts.length; day++) {
        if (state.shifts[day] !== night1Shift) continue;

        let end = day;
        while (end + 1 < state.shifts.length && state.shifts[end + 1] === night1Shift) {
            end++;
        }

        if (end - day + 1 >= 4) {
            centers.push(Math.floor((day + end) / 2));
        }

        day = end;
    }

    return centers;

}

function getStatesWithExtremeCount(context, key, direction) {

    const values = context.staffStates.map(state => getBalanceValue(state, key));
    const target = direction === "high" ? Math.max(...values) : Math.min(...values);

    return context.staffStates.filter(state => getBalanceValue(state, key) === target);

}

function getBalanceValue(state, key) {

    if (key === "work") return countWorkDays(state);
    return state.counts[key];

}

function matchesBalanceKey(context, key, shift, day) {

    if (key === "night") return isNightShift(shift);
    if (key === "early1") return shift === "早①";
    if (key === "early2") return shift === "早②";
    if (key === "late") return shift === "遅";
    if (key === "weekendWork") return isWeekend(context, day) && isWorkShift(shift);
    return false;

}

function captureContextSnapshot(context) {

    return context.staffStates.map(state => ({
        state,
        shifts: [...state.shifts],
        sources: state.cells.map(cell => cell.dataset.source || ""),
        autoAssigned: state.cells.map(cell => cell.dataset.autoAssigned || ""),
        requiredShift: state.cells.map(cell => cell.dataset.requiredShift || "")
    }));

}

function restoreContextSnapshot(context, snapshot) {

    snapshot.forEach(item => {
        item.shifts.forEach((shift, day) => {
            const cell = item.state.cells[day];
            item.state.shifts[day] = shift;
            cell.dataset.shift = shift;
            cell.textContent = getShiftDisplayName(shift);

            if (item.sources[day]) {
                cell.dataset.source = item.sources[day];
            } else {
                delete cell.dataset.source;
            }

            if (item.autoAssigned[day]) {
                cell.dataset.autoAssigned = item.autoAssigned[day];
                cell.classList.add("autoAssignedCell");
            } else {
                delete cell.dataset.autoAssigned;
                cell.classList.remove("autoAssignedCell");
            }

            if (item.requiredShift[day]) {
                cell.dataset.requiredShift = item.requiredShift[day];
            } else {
                delete cell.dataset.requiredShift;
            }
        });

        refreshAutoCounts(item.state, context);
    });

}

function clearAutoCellsInWindow(context, start, end) {

    context.staffStates.forEach(state => {
        for (let day = start; day <= end; day++) {
            if (state.fixed[day]) continue;
            if (!isAutoAssignedCell(state.cells[day])) continue;
            if (isRequiredAutoCell(state.cells[day])) continue;
            setAutoShiftValue(state, day, "");
        }
    });

}

function rebuildLocalWindow(context, start, end, variant) {

    const originalAttempt = context.attempt;
    context.attempt = originalAttempt + variant + 1;

    getWindowDayOrder(context, start, end, 1).forEach(day => {
        const date = new Date(context.year, context.month - 1, day + 1);
        if (date.getDay() === 3) {
            placeNight2Set(context, day);
        } else {
            placeNight1Set(context, day);
        }
    });

    for (let day = Math.max(0, start - 1); day <= Math.min(context.days - 2, end); day++) {
        const night1Staff = context.staffStates.find(state => state.shifts[day] === "夜①");
        if (night1Staff && !hasShiftOnDay(context, day + 1, "早①")) {
            placeShift(context, day + 1, "早①", night1Staff);
        }

        const date = new Date(context.year, context.month - 1, day + 1);
        const night2Staff = context.staffStates.find(state => state.shifts[day] === "夜②");
        if (date.getDay() === 3 && night2Staff && !hasShiftOnDay(context, day + 1, "早②")) {
            placeShift(context, day + 1, "早②", night2Staff);
        }
    }

    getWindowDayOrder(context, start, end, 2).forEach(day => {
        getBaseShiftOrder(context).forEach(shift => {
            if (!hasShiftOnDay(context, day, shift)) {
                placeShift(context, day, shift);
            }
        });

        
    });

    getWindowDayOrder(context, start, end, 3).forEach(day => {
        getStateOrder(context, context.staffStates, day).forEach(state => {
            if (state.shifts[day] !== "") return;
            if (countRestDays(state) < AUTO_SHIFT_CONFIG.minRestDays && canAssignShift(context, state, day, "休")) {
                assignShift(state, day, "休", true);
                return;
            }

            const shift = getFillShiftOrder(context).find(candidate => canAssignShift(context, state, day, candidate));
            if (shift) {
                assignShift(state, day, shift, true);
            } else if (canAddAutoRestWithinTarget(state) && canAssignShift(context, state, day, "休")) {
                assignShift(state, day, "休", true);
            }
        });
    });

    repairRestDayBounds(context);
    reduceBlankCells(context);
    context.attempt = originalAttempt;

}

function polishLocalWindow(context, start, end) {

    for (let pass = 0; pass < 3; pass++) {
        let changed = false;

        for (let day = start; day <= end; day++) {
            for (let left = 0; left < context.staffStates.length; left++) {
                for (let right = left + 1; right < context.staffStates.length; right++) {
                    if (trySwapSameDayShifts(context, context.staffStates[left], context.staffStates[right], day)) {
                        changed = true;
                    }
                }
            }
        }

        if (!changed) break;
    }

}

function getWindowDayOrder(context, start, end, phase) {

    return getDayOrder(context, phase).filter(day => day >= start && day <= end);

}

function isLocalRegenerationBetter(before, after) {

    if (after.violations !== 0) return false;
    if (after.violations > before.violations) return false;
    if (after.threeRestBlocks > before.threeRestBlocks) return false;
    if (after.blanks < before.blanks) return true;
    if (after.blanks > before.blanks) return false;
    if (after.workRange > before.workRange) return false;
    if (after.categoryTargetPenalty > before.categoryTargetPenalty) return false;
    if (after.categoryRangePenalty > before.categoryRangePenalty) return false;
    if (after.lateStandardPenalty > before.lateStandardPenalty) return false;
    if (after.missingDoubleRest > before.missingDoubleRest) return false;

    return comparePlanScore(after, before) < 0;

}

function improveSameDayShiftBalance(context) {

    let changed = false;

    for (let day = 0; day < context.days; day++) {
        for (let left = 0; left < context.staffStates.length; left++) {
            for (let right = left + 1; right < context.staffStates.length; right++) {
                const a = context.staffStates[left];
                const b = context.staffStates[right];

                if (!canSwapAutoCells(a, b, day)) continue;
                if (!isWorkShift(a.shifts[day]) || !isWorkShift(b.shifts[day])) continue;
                if (a.shifts[day] === b.shifts[day]) continue;

                if (trySwapSameDayShifts(context, a, b, day)) {
                    changed = true;
                }
            }
        }
    }

    return changed;

}

function trySwapSameDayShifts(context, a, b, day) {

    const before = scoreAutoShiftPlan(context);
    const aShift = a.shifts[day];
    const bShift = b.shifts[day];

    setAutoShiftValue(a, day, bShift);
    setAutoShiftValue(b, day, aShift);

    const after = scoreAutoShiftPlan(context);
    if (isPolishScoreBetter(before, after)) {
        return true;
    }

    setAutoShiftValue(a, day, aShift);
    setAutoShiftValue(b, day, bShift);
    return false;

}

function fillBlanksByPreviousNightSwap(context) {

    let changed = false;

    context.staffStates.forEach(blankState => {
        blankState.shifts.forEach((shift, day) => {
            if (shift !== "" || day === 0) return;
            if (!isNightShift(blankState.shifts[day - 1])) return;
            if (countRestDays(blankState) >= AUTO_SHIFT_CONFIG.maxRestDays) return;

            const donor = findPreviousDayWorkSwapDonor(context, blankState, day);
            if (!donor) return;

            const oldBlankPrev = blankState.shifts[day - 1];
            const oldDonorPrev = donor.shifts[day - 1];
            const before = scoreAutoShiftPlan(context);

            setAutoShiftValue(blankState, day - 1, oldDonorPrev);
            setAutoShiftValue(donor, day - 1, oldBlankPrev);

            if (canAssignShift(context, blankState, day, "休")) {
                assignShift(blankState, day, "休", true);
            }

            const after = scoreAutoShiftPlan(context);
            if (isPolishScoreBetter(before, after)) {
                changed = true;
                return;
            }

            setAutoShiftValue(blankState, day, "");
            setAutoShiftValue(blankState, day - 1, oldBlankPrev);
            setAutoShiftValue(donor, day - 1, oldDonorPrev);
        });
    });

    return changed;

}

function findPreviousDayWorkSwapDonor(context, blankState, blankDay) {

    const previousDay = blankDay - 1;

    return context.staffStates
        .filter(state => state !== blankState)
        .filter(state => canSwapAutoCells(blankState, state, previousDay))
        .filter(state => isWorkShift(state.shifts[previousDay]) && !isNightShift(state.shifts[previousDay]))
        .sort((a, b) => scoreCandidate(context, a, previousDay, blankState.shifts[previousDay]) - scoreCandidate(context, b, previousDay, blankState.shifts[previousDay]))[0] || null;

}

function improveDoubleRestWithoutWorseningBalance(context) {

    let changed = false;

    context.staffStates.forEach(state => {
        if (hasConsecutiveRest(state)) return;

        for (let day = 0; day < context.days - 1; day++) {
            if (!isRestShift(state.shifts[day])) continue;

            const nextShift = state.shifts[day + 1];
            if (!isWorkShift(nextShift)) continue;
            if (state.fixed[day + 1] || !isAutoAssignedCell(state.cells[day + 1])) continue;

            const partner = context.staffStates.find(other => {
                return other !== state
                    && !other.fixed[day + 1]
                    && isAutoAssignedCell(other.cells[day + 1])
                    && isRestShift(other.shifts[day + 1]);
            });

            if (!partner) continue;

            const before = scoreAutoShiftPlan(context);
            setAutoShiftValue(state, day + 1, "休");
            setAutoShiftValue(partner, day + 1, nextShift);

            const after = scoreAutoShiftPlan(context);
            if (isPolishScoreBetter(before, after)) {
                changed = true;
                return;
            }

            setAutoShiftValue(state, day + 1, nextShift);
            setAutoShiftValue(partner, day + 1, "休");
        }
    });

    return changed;

}

function canSwapAutoCells(a, b, day) {

    return !a.fixed[day]
        && !b.fixed[day]
        && isAutoAssignedCell(a.cells[day])
        && isAutoAssignedCell(b.cells[day])
        && !isRequiredAutoCell(a.cells[day])
        && !isRequiredAutoCell(b.cells[day]);

}

function isPolishScoreBetter(before, after) {

    if (after.violations !== 0) return false;
    if (after.violations > before.violations) return false;
    if (after.blanks > before.blanks) return false;
    if (after.workRange > before.workRange) return false;
    if (after.categoryTargetPenalty > before.categoryTargetPenalty) return false;
    if (after.categoryRangePenalty > before.categoryRangePenalty) return false;
    if (after.lateStandardPenalty > before.lateStandardPenalty) return false;
    if (after.missingDoubleRest > before.missingDoubleRest) return false;

    return comparePlanScore(after, before) < 0;

}

function setAutoShiftValue(state, day, shift, options = {}) {

    if (state.fixed[day]) return false;
    if (!options.allowRequired && isRequiredAutoCell(state.cells[day]) && state.shifts[day] !== shift) return false;

    state.shifts[day] = shift;
    const cell = state.cells[day];
    cell.dataset.shift = shift;
    cell.textContent = getShiftDisplayName(shift);

    if (shift) {
        cell.dataset.source = "auto";
        cell.dataset.autoAssigned = "true";
        cell.classList.add("autoAssignedCell");
    } else {
        delete cell.dataset.source;
        delete cell.dataset.autoAssigned;
        delete cell.dataset.requiredShift;
        cell.classList.remove("autoAssignedCell");
    }

    refreshAutoCounts(state, state.context);
    return true;

}

function findAutoWorkDayForRest(context, state) {

    for (let day = context.days - 1; day >= 0; day--) {
        if (state.fixed[day]) continue;
        if (!isAutoAssignedCell(state.cells[day])) continue;
        if (!isWorkShift(state.shifts[day])) continue;
        if (!canRemoveAutoShift(context, state, day)) continue;
        return day;
    }

    return -1;

}

function getBlankTargets(context) {

    const blanks = [];

    context.staffStates.forEach(state => {
        state.shifts.forEach((shift, day) => {
            if (shift === "") {
                blanks.push({ state, day });
            }
        });
    });

    return blanks.sort((a, b) => {
        const aOptions = countFillOptions(context, a.state, a.day);
        const bOptions = countFillOptions(context, b.state, b.day);
        return aOptions - bOptions;
    });

}

function countFillOptions(context, state, day) {

    return ["早①", "早②", "遅", "夜①", "休"]
        .filter(shift => {
            if (shift === "休" && !canAddAutoRestWithinTarget(state)) return false;
            if (shift === "夜①" && !canUseNight1ForBlank(context, state, day)) return false;
            return canAssignShift(context, state, day, shift);
        }).length;

}

function fillBlankByMovingAutoRest(context, state, blankDay) {

    if (countRestDays(state) < AUTO_SHIFT_CONFIG.maxRestDays) return false;
    if (!canAssignShift(context, state, blankDay, "休")) return false;

    const restDays = getMovableAutoRestDays(context, state, blankDay);

    for (const restDay of restDays) {
        for (const shift of getRestReplacementShifts(context, state, restDay)) {
            if (moveAutoRestToBlank(context, state, blankDay, restDay, shift)) {
                return true;
            }
        }
    }

    return false;

}

function getMovableAutoRestDays(context, state, blankDay) {

    const days = [];

    for (let day = 0; day < context.days; day++) {
        if (day === blankDay) continue;
        if (state.fixed[day]) continue;
        if (state.shifts[day] !== "休") continue;
        if (!isAutoAssignedCell(state.cells[day])) continue;
        if (isRequiredAutoCell(state.cells[day])) continue;
        days.push(day);
    }

    return days.sort((a, b) => {
        return Math.abs(b - blankDay) - Math.abs(a - blankDay);
    });

}

function getRestReplacementShifts(context, state, day) {
    const shifts = ["早①", "早②", "遅"];

    if (canUseNight1ForBlank(context, state, day)) {
        shifts.push("夜①");
    }

    return shifts.sort((a, b) =>
        getShiftCount(state, a) - getShiftCount(state, b)
    );
}

function moveAutoRestToBlank(context, state, blankDay, restDay, replacementShift) {

    if (wouldCreateThreeConsecutiveRest(state, blankDay)) return false;

    return applyBlankRepairIfBetter(context, () => {
        replaceAutoShift(state, restDay, "");

        if (!canAssignShift(context, state, restDay, replacementShift)) {
            return;
        }

        if (!assignShift(state, blankDay, REST_SHIFT, true)) {
            return;
        }

        assignShift(state, restDay, replacementShift, true);
    });

}

function fillBlankByMovingAutoWork(context, blankState, day) {

    if (countRestDays(blankState) < AUTO_SHIFT_CONFIG.minRestDays) return false;

    const donors = context.staffStates
        .filter(state => state !== blankState)
        .filter(state => !state.fixed[day])
        .filter(state => isAutoAssignedCell(state.cells[day]))
        .filter(state => isWorkShift(state.shifts[day]))
        .filter(state => canRemoveAutoShift(context, state, day))
        .sort((a, b) => scoreMoveDonor(a, day) - scoreMoveDonor(b, day));

    for (const donor of donors) {
    const shift = donor.shifts[day];

    if (wouldCreateThreeConsecutiveRest(donor, day)) continue;

    if (applyBlankRepairIfBetter(context, () => {
        // 先に元担当を休みにして、勤務枠を空ける。
        replaceAutoShift(donor, day, REST_SHIFT);

        // 移動後の仮状態で、空白スタッフへ移せるか確認する。
        if (!canAssignShift(context, blankState, day, shift)) {
            return;
        }

        assignShift(blankState, day, shift, true);
    })) {
        return true;
    }
}

    return false;

}

function canRemoveAutoShift(context, state, day) {

    const shift = state.shifts[day];
    if (isRequiredAutoCell(state.cells[day])) return false;
    if (shift === "夜①" || shift === "夜②") return false;
    if (shift === "早①" && isRequiredEarlyAfterNight1(context, day, state)) return false;
    if (shift === "早②" && isRequiredEarly2AfterWednesdayNight2(context, day, state)) return false;
    if (countRestDays(state) >= AUTO_SHIFT_CONFIG.maxRestDays) return false;
    return true;

}

function isRequiredEarlyAfterNight1(context, day, state) {

    if (day <= 0) return false;
    const nightStaff = context.staffStates.find(item => item.shifts[day - 1] === "夜①");
    if (!nightStaff || nightStaff === state) return false;
    return !context.staffStates.some(item => item !== state && item !== nightStaff && item.shifts[day] === "早①");

}

function isRequiredEarly2AfterWednesdayNight2(context, day, state) {

    if (day <= 0) return false;
    const previousDate = new Date(context.year, context.month - 1, day);
    const nightStaff = context.staffStates.find(item => item.shifts[day - 1] === "夜②");
    if (previousDate.getDay() !== 3 || !nightStaff || nightStaff === state) return false;
    return !context.staffStates.some(item => item !== state && item !== nightStaff && item.shifts[day] === "早②");

}

function hasPersonalNightConnectionViolation(state) {

    const firstShift = state.shifts[0] || "";
    if (state.previousLastShift === "夜②" && firstShift !== "休") return true;
    if (isNightShift(state.previousLastShift) && (isEarlyShift(firstShift) || firstShift === "遅")) return true;
    if (state.previousLastShift === "遅" && isEarlyShift(firstShift)) return true;
    for (let day = 0; day < state.shifts.length - 1; day++) {
        const shift = state.shifts[day];
        const nextShift = state.shifts[day + 1];

        if (isNightShift(shift) && (isEarlyShift(nextShift) || nextShift === "遅")) return true;
        if (shift === "夜②" && nextShift !== "休") return true;
        if (shift === "遅" && isEarlyShift(nextShift)) return true;
    }

    return false;

}

function scoreMoveDonor(state, day) {

    return countRestDays(state) * 10 + getShiftCount(state, state.shifts[day]);

}

function chooseBlankFillShift(context, state, day) {

    if (countRestDays(state) < AUTO_SHIFT_CONFIG.minRestDays) return null;

    const shifts = ["早①", "早②", "遅"];

    if (canUseNight1ForBlank(context, state, day)) {
        shifts.push("夜①");
    }

    return shifts
        .slice()
        .sort((a, b) => getShiftCount(state, a) - getShiftCount(state, b))
        .find(shift => canAssignShift(context, state, day, shift)) || null;

}

function canUseNight1ForBlank(context, state, day) {

    if (day >= context.days - 1) return false;
    return hasShiftByOtherStaff(context, day + 1, "早①", state);

}

function moveSameDayAutoWorkToBlank(context, blankState, day) {

    if (countRestDays(blankState) < AUTO_SHIFT_CONFIG.minRestDays) return false;

    const donors = context.staffStates
        .filter(state => state !== blankState)
        .filter(state => state.shifts[day] === "遅")
        .filter(state => !state.fixed[day])
        .filter(state => isAutoAssignedCell(state.cells[day]))
        .filter(state => canRemoveAutoShift(context, state, day))
        .sort((a, b) => countRestDays(a) - countRestDays(b));

    for (const donor of donors) {
        const shift = donor.shifts[day];

        if (wouldCreateThreeConsecutiveRest(donor, day)) continue;

        if (applyBlankRepairIfBetter(context, () => {
            // 同日の勤務を移す時は、先に元担当を休みにして勤務重複を解消してから判定する。
            replaceAutoShift(donor, day, REST_SHIFT);

            if (!canAssignShift(context, blankState, day, shift)) {
                return;
            }

            assignShift(blankState, day, shift, true);
        })) {
            return true;
        }
    }

    return false;

}

function placeShift(context, day, shift, excludedState = null) {

    const candidates = getStateOrder(context, context.staffStates, day)
        .filter(state => state !== excludedState)
        .filter(state => canAssignShift(context, state, day, shift))
        .sort((a, b) => scoreCandidate(context, a, day, shift) - scoreCandidate(context, b, day, shift));

    if (candidates.length === 0) return null;

    assignShift(candidates[0], day, shift, true);
    return candidates[0];

}

function getDayOrder(context, phase) {

    const days = Array.from({ length: context.days }, (_, index) => index);
    const offset = (context.attempt * (phase + 2) + phase) % context.days;
    const ordered = days.slice(offset).concat(days.slice(0, offset));

    if ((context.attempt + phase) % 3 === 1) {
        ordered.reverse();
    }

    return ordered;

}

function getStateOrder(context, states, day) {

    const indexed = states.map((state, index) => ({ state, index }));
    const offset = states.length === 0 ? 0 : (context.attempt + day) % states.length;

    return indexed
        .sort((a, b) => {
            const aOrder = (a.index - offset + states.length) % states.length;
            const bOrder = (b.index - offset + states.length) % states.length;

            if (aOrder !== bOrder) return aOrder - bOrder;
            return a.state.staff.id - b.state.staff.id;
        })
        .map(item => item.state);

}

function getBaseShiftOrder(context) {

    return context.attempt % 2 === 0 ? ["早①", "遅"] : ["遅", "早①"];

}

function getFillShiftOrder(context) {

    const orders = [
        ["早①", "早②", "遅"],
        ["遅", "早①", "早②"],
        ["早②", "遅", "早①"]
    ];

    return orders[context.attempt % orders.length];

}

function canAssignShift(context, state, day, shift) {

    if (state.fixed[day]) return false;
    if (state.shifts[day] !== "") return false;
    if (day < 0 || day >= context.days) return false;
    const date = new Date(context.year, context.month - 1, day + 1);
const dayOfWeek = date.getDay();

// 夜②は水曜日のみ
if (shift === "夜②" && dayOfWeek !== 3) return false;

// 早②は木曜日のみ
if (shift === "早②" && dayOfWeek !== 4) return false;
    const previousShift = getPreviousShift(state, day);
    const nextShift = state.shifts[day + 1] || "";
    if (isWorkShift(shift) && hasShiftByOtherStaff(context, day, shift, state)) return false;

if (previousShift === "遅" && isEarlyShift(shift)) return false;
if (shift === "遅" && isEarlyShift(nextShift)) return false;

    if (previousShift === "夜②" && shift !== "休") return false;
    if (isNightShift(previousShift) && (isEarlyShift(shift) || shift === "遅")) return false;
    if (isNightShift(shift) && (isEarlyShift(nextShift) || nextShift === "遅")) return false;
    if (shift === "夜②" && nextShift && nextShift !== "休") return false;

    if (isWorkShift(shift)) {
        if (wouldExceedMaxConsecutiveWork(state, day, shift)) {
            return false;
        }
    }

    return true;

}

function wouldExceedMaxConsecutiveWork(state, day, shift) {

    const original = state.shifts[day];
    state.shifts[day] = shift;

    const start = Math.max(0, day - AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays);
    const end = Math.min(state.shifts.length - 1, day + AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays);
    let exceeds = false;

    for (let index = start; index <= end; index++) {
        if (getConsecutiveWorkDays(state, index) > AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays) {
            exceeds = true;
            break;
        }
    }

    state.shifts[day] = original;
    return exceeds;

}

function assignShift(state, day, shift, automatic) {

    if (state.fixed[day]) return false;
    if (state.shifts[day] !== "" && state.shifts[day] !== shift) return false;

    const oldShift = state.shifts[day];

    removeShiftFromCounts(state.counts, oldShift);
    if (state.context && isWeekend(state.context, day) && isWorkShift(oldShift)) {
        state.counts.weekendWork--;
    }

    state.shifts[day] = shift;

    addShiftToCounts(state.counts, shift);
    if (state.context && isWeekend(state.context, day) && isWorkShift(shift)) {
        state.counts.weekendWork++;
    }

    if (automatic) {
        state.cells[day].dataset.source = "auto";
        state.cells[day].dataset.autoAssigned = "true";
    }

    return true;

}

function replaceAutoShift(state, day, shift) {

    if (state.fixed[day]) return false;
    if (!isAutoAssignedCell(state.cells[day])) return false;
    if (isRequiredAutoCell(state.cells[day]) && state.shifts[day] !== shift) return false;

    const oldShift = state.shifts[day];

    removeShiftFromCounts(state.counts, oldShift);
    if (state.context && isWeekend(state.context, day) && isWorkShift(oldShift)) {
        state.counts.weekendWork--;
    }

    state.shifts[day] = shift;

    addShiftToCounts(state.counts, shift);
    if (state.context && isWeekend(state.context, day) && isWorkShift(shift)) {
        state.counts.weekendWork++;
    }

    const cell = state.cells[day];
    cell.dataset.shift = shift;
    cell.textContent = getShiftDisplayName(shift);

    if (shift) {
        cell.dataset.source = "auto";
        cell.dataset.autoAssigned = "true";
        cell.classList.add("autoAssignedCell");
    } else {
        delete cell.dataset.source;
        delete cell.dataset.autoAssigned;
        delete cell.dataset.requiredShift;
        cell.classList.remove("autoAssignedCell");
    }

    return true;

}

function refreshAutoCounts(state, context) {

    state.counts = getEmptyCounts();

    state.shifts.forEach((shift, day) => {
        addShiftToCounts(state.counts, shift);
        if (isWeekend(context, day) && isWorkShift(shift)) {
            state.counts.weekendWork++;
        }
    });

}

function chooseRestDay(context, state) {

    let bestDay = -1;
    let bestScore = -Infinity;

    for (let day = 0; day < context.days; day++) {

        if (state.fixed[day] || state.shifts[day] !== "") continue;
        const prev1 = state.shifts[day - 1] || "";
const prev2 = state.shifts[day - 2] || "";
const next1 = state.shifts[day + 1] || "";
const next2 = state.shifts[day + 2] || "";

// 自動作成では3連休を作らない
if (
    (isRestShift(prev2) && isRestShift(prev1)) ||
    (isRestShift(prev1) && isRestShift(next1)) ||
    (isRestShift(next1) && isRestShift(next2))
) {
    continue;
}
        let score = 0;
        if (getConsecutiveWorkDays(state, day - 1) >= AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays - 1) score += 30;
        if (state.shifts[day - 1] === "休" || state.shifts[day + 1] === "休") score += 18;
        if (isWeekend(context, day)) score -= 2;
        score += countWorkDays(state) - countRestDays(state);

        if (score > bestScore) {
            bestScore = score;
            bestDay = day;
        }

    }

    return bestDay;

}

function scoreCandidate(context, state, day, shift) {

    let score = countWorkDays(state) * 18;
    score += getProjectedRestTargetPenalty(state, shift) * 24;

    if (isNightShift(shift)) score += state.counts.night * 10;
    if (shift === "早①") score += state.counts.early1 * 9;
    if (shift === "早②") score += state.counts.early2 * 9;
    if (shift === "遅") score += state.counts.late * 9;
    if (isWeekend(context, day)) score += state.counts.weekendWork * 8;
    // Ver2.0 Phase2: 早①/早②の内訳ではなく、早番合算の差を配置時点で抑える。
    score += getProjectedShiftCategoryBalancePenalty(context, state, shift) * 3;

    const consecutive = getConsecutiveWorkDaysIfAssigned(state, day, shift);
    score += consecutive * 4;
    if (consecutive >= 4) score += 20;

    score += getProjectedCategoryTargetPenalty(state, shift) * 16;
    score += getProjectedLateStandardPenalty(state, shift) * 18;
    score += getProjectedWorkStreakPenalty(state, day, shift) * 4;
    score += getProjectedNight1RunPenalty(state, day, shift) * 4;
    score += getProjectedTransitionPenalty(state, day, shift) * 2;
    score += getExplorationBias(context, state, day, shift);

    return score;

}

function canAddAutoRestWithinTarget(state) {

    const restDays = state.counts.rest;
    if (restDays < AUTO_SHIFT_CONFIG.minRestDays) return true;
    return restDays < state.targetRestDays;

}

function getProjectedRestTargetPenalty(state, shift) {

    const restDays = state.counts.rest;
    const projectedRestDays = restDays + (isRestShift(shift) ? 1 : 0);

    if (projectedRestDays > state.targetRestDays) {
        return (projectedRestDays - state.targetRestDays) * 4;
    }

    if (isWorkShift(shift) && restDays < state.targetRestDays) {
        return state.targetRestDays - restDays;
    }

    return Math.abs(projectedRestDays - state.targetRestDays);

}

function getProjectedCategoryTargetPenalty(state, shift) {

    if (!isWorkShift(shift) && !isRestShift(shift)) return 0;

    const counts = getCategoryCounts(state);
    if (isEarlyShift(shift)) counts.early++;
    if (shift === "遅") counts.late++;
    if (isNightShift(shift)) counts.night++;
    if (isRestShift(shift)) counts.rest++;

    return getCategoryTargetDistance(counts);

}

function getProjectedShiftCategoryBalancePenalty(context, state, shift) {

    const category = getShiftBalanceCategory(shift);
    if (!category) return 0;

    const currentValues = context.staffStates.map(candidate => candidate.counts[category]);
    const projectedValues = context.staffStates.map(candidate => {
        return candidate.counts[category] + (candidate === state ? 1 : 0);
    });
    const currentRange = getRange(currentValues);
    const projectedRange = getRange(projectedValues);

    return Math.max(0, projectedRange - 1) * 3
        + Math.max(0, projectedRange - currentRange) * 2;

}

function getShiftBalanceCategory(shift) {

    if (isEarlyShift(shift)) return "early";
    if (shift === LATE_SHIFT) return "late";
    if (isNightShift(shift)) return "night";
    return "";

}

function getProjectedLateStandardPenalty(state, shift) {

    if (!isWorkShift(shift) && !isRestShift(shift)) return 0;

    const counts = getCategoryCounts(state);
    if (isEarlyShift(shift)) counts.early++;
    if (shift === "遅") counts.late++;
    if (isNightShift(shift)) counts.night++;
    if (isRestShift(shift)) counts.rest++;

    return getLateStandardDistance(counts);

}

function scoreSetCandidate(context, state, day, shift) {

    let score = scoreCandidate(context, state, day, shift);
    score += getNightSetWeekendBalancePenalty(context, state, day, shift);
    score += getPreviousBlankEarlyPenalty(state, day, shift);
    score += getRequiredSetCategoryRangePenalty(context, state, shift);
    score += getRecentFairnessProjectedAssignmentPenalty(context, state, day, shift);

    const workValues = context.staffStates.map(candidate => {
        return countWorkDays(candidate) + (candidate === state && isWorkShift(shift) ? 1 : 0);
    });

    const workRange = getRange(workValues);
    score += workRange * 28;
    if (workRange >= 3) score += 80;

    return score;

}

function getRequiredSetCategoryRangePenalty(context, state, shift) {

    const category = getShiftBalanceCategory(shift);
    if (!category) return 0;

    const currentValues = context.staffStates.map(candidate => candidate.counts[category]);
    const projectedValues = context.staffStates.map(candidate => {
        return candidate.counts[category] + (candidate === state ? 1 : 0);
    });
    const currentRange = getRange(currentValues);
    const projectedRange = getRange(projectedValues);

    return Math.max(0, projectedRange - 1) * 180
        + Math.max(0, projectedRange - currentRange) * 140;

}

function getRecentFairnessProjectedAssignmentPenalty(context, state, day, shift) {

    const key = getRecentFairnessKeyForShift(context, day, shift);
    if (!key) return 0;

    const currentTotals = context.staffStates.map(candidate => {
        const recent = getRecentFairnessCounts(context, candidate);
        const current = getCurrentFairnessCount(context, candidate, key);
        return recent[key] + current;
    });
    const projectedTotals = context.staffStates.map(candidate => {
        const recent = getRecentFairnessCounts(context, candidate);
        const current = getCurrentFairnessCount(context, candidate, key);
        return recent[key] + current + (candidate === state ? 1 : 0);
    });
    const targetIndex = context.staffStates.indexOf(state);
    const min = Math.min(...projectedTotals);
    const currentRange = getRange(currentTotals);
    const projectedRange = getRange(projectedTotals);
    const rangeDelta = projectedRange - currentRange;
    const staffAboveMin = targetIndex >= 0 ? Math.max(0, projectedTotals[targetIndex] - min) : 0;
    const weight = getRecentFairnessSetWeight(key);

    return staffAboveMin * weight
        + Math.max(0, rangeDelta) * weight * 5
        - Math.max(0, -rangeDelta) * weight * 4;

}

function getRecentFairnessKeyForShift(context, day, shift) {

    if (!isWorkShift(shift)) return null;
    if (shift === NIGHT2_SHIFT) return "night2";
    if (shift === EARLY2_SHIFT) return "early2";
    if (isWeekend(context, day)) return "weekendWork";
    return null;

}

function getRecentFairnessSetWeight(key) {

    if (key === "night2") return 10;
    if (key === "early2") return 0;
    return 20;

}

function getPreviousBlankEarlyPenalty(state, day, shift) {

    if (!isEarlyShift(shift)) return 0;
    if (day <= 0) return 0;
    if (state.shifts[day - 1] !== "") return 0;

    // 早番を置くと、その本人の前日空白を遅番で埋めにくくなるため、
    // 必須早番の担当者選択では前日空白のスタッフをできるだけ避ける。
    return 120;

}

function getNightSetWeekendBalancePenalty(context, state, day, shift) {

    if (!isNightShift(shift)) return 0;
    if (day + 1 >= context.days) return 0;
    if (!isWeekend(context, day + 1)) return 0;
    if (state.shifts[day + 1] !== "") return 0;

    const currentValues = context.staffStates.map(candidate => candidate.counts.weekendWork);
    const currentRange = getRange(currentValues);
    if (currentRange < 2) return 0;

    const maxWeekendWork = Math.max(...currentValues);
    const lowWeekendGap = Math.max(0, maxWeekendWork - state.counts.weekendWork);

    return lowWeekendGap * AUTO_SHIFT_CONFIG.nightBeforeWeekendLowCountWeight;

}

function getExplorationBias(context, state, day, shift) {

    if (context.attempt === 0) return 0;

    const shiftIndex = SHIFT_MASTER.indexOf(shift);
    const hash = (state.staff.id * 17 + day * 11 + shiftIndex * 7 + context.attempt * 13) % 10;
    return hash / 3;

}

function scoreAutoShiftPlan(context) {

    const ranges = getImbalanceRanges(context);
    const category = getCategoryEvaluation(context);

    return {
        violations: countAbsoluteViolations(context),
        blanks: countBlankCells(context),
        restTargetPenalty: getRestTargetPenalty(context),
        workRange: ranges.work,
        shiftCategoryRangePenalty: getShiftCategoryRangePenalty(ranges),
        shiftCategoryMaxRange: Math.max(ranges.early, ranges.late, ranges.night),
        categoryTargetPenalty: category.targetPenalty,
        categoryRangePenalty: category.rangePenalty,
        categoryMaxRange: category.maxRange,
        lateStandardPenalty: category.lateStandardPenalty,
        earlyRange: ranges.early,
        restRange: ranges.rest,
        nightRange: ranges.night,
        early1Range: ranges.early1,
        early2Range: ranges.early2,
        lateRange: ranges.late,
        weekendRange: ranges.weekendWork,
        missingDoubleRest: countMissingDoubleRest(context),
        threeRestBlocks: countThreeConsecutiveRestBlocks(context),
        restPatternPenalty: getRestPatternPenalty(context),
        workStreakPenalty: getWorkStreakPatternPenalty(context),
        night1RunPenalty: getNight1RunPatternPenalty(context),
        transitionPenalty: getTransitionPatternPenalty(context)
    };

}

function getRestTargetPenalty(context) {

    return context.staffStates.reduce((total, state) => {
        return total + Math.abs(state.counts.rest - state.targetRestDays);
    }, 0);

}

function getCategoryEvaluation(context) {

    const categories = ["early", "late", "night", "rest"];
    const ranges = getImbalanceRanges(context);
    const targetPenalty = context.staffStates.reduce((total, state) => {
        return total + getCategoryTargetDistance(getCategoryCounts(state));
    }, 0);
    const lateStandardPenalty = context.staffStates.reduce((total, state) => {
        return total + getLateStandardDistance(getCategoryCounts(state));
    }, 0);

    const rangePenalty = categories.reduce((total, key) => {
        return total + Math.max(0, ranges[key] - 1);
    }, 0);

    return {
        targetPenalty,
        lateStandardPenalty,
        rangePenalty,
        maxRange: Math.max(...categories.map(key => ranges[key]))
    };

}

function getShiftCategoryRangePenalty(ranges) {

    return ["early", "late", "night"].reduce((total, key) => {
        const overflow = Math.max(0, ranges[key] - 1);
        return total + overflow * overflow;
    }, 0);

}

function getCategoryTargetDistance(counts) {

    return getRangeDistance(counts.early, AUTO_SHIFT_CONFIG.minEarlyCount, AUTO_SHIFT_CONFIG.maxEarlyCount)
        + getRangeDistance(counts.late, AUTO_SHIFT_CONFIG.minLateCount, AUTO_SHIFT_CONFIG.maxLateCount)
        + getRangeDistance(counts.night, AUTO_SHIFT_CONFIG.minNightCount, AUTO_SHIFT_CONFIG.maxNightCount)
        + getRangeDistance(counts.rest, AUTO_SHIFT_CONFIG.minRestDays, AUTO_SHIFT_CONFIG.maxRestDays);

}

function getLateStandardDistance(counts) {

    if (counts.late >= AUTO_SHIFT_CONFIG.targetLateCount) return 0;
    return AUTO_SHIFT_CONFIG.targetLateCount - counts.late;

}

function getProjectedWorkStreakPenalty(state, day, shift) {

    if (!isWorkShift(shift)) return 0;

    const consecutive = getConsecutiveWorkDaysIfAssigned(state, day, shift);
    return getWorkStreakLengthPenalty(consecutive);

}

function getProjectedNight1RunPenalty(state, day, shift) {

    if (shift !== "夜①") return 0;

    const consecutive = getExactShiftRunLengthIfAssigned(state, day, shift);
    return getNight1RunLengthPenalty(consecutive);

}

function getProjectedTransitionPenalty(state, day, shift) {

    if (!shift) return 0;

    let penalty = 0;
    const previousShift = getPreviousShift(state, day);
    const nextShift = state.shifts[day + 1] || "";

    if (previousShift) {
        penalty += getShiftTransitionPenalty(previousShift, shift);
    }

    if (nextShift) {
        penalty += getShiftTransitionPenalty(shift, nextShift);
    }

    return penalty;

}

function getRestPatternPenalty(context) {

    const targetDoubleRestCount = context.staffStates.length;

    const result = context.staffStates.reduce((total, state) => {
        let doubleRestCount = 0;
        let penalty = 0;
        let streak = 0;

        state.shifts.forEach(shift => {
            if (isRestShift(shift)) {
                streak++;
            } else {
                if (streak >= 2) doubleRestCount += streak - 1;
                if (streak >= 3) penalty += (streak - 2) * 4;
                streak = 0;
            }
        });

        if (streak >= 2) doubleRestCount += streak - 1;
        if (streak >= 3) penalty += (streak - 2) * 4;

        return total + penalty + Math.max(0, doubleRestCount - 1) * 2;
    }, 0);

    const totalDoubleRestCount = context.staffStates.reduce((total, state) => {
        let count = 0;
        for (let day = 0; day < state.shifts.length - 1; day++) {
            if (isRestShift(state.shifts[day]) && isRestShift(state.shifts[day + 1])) count++;
        }
        return total + count;
    }, 0);

    return result + Math.max(0, totalDoubleRestCount - targetDoubleRestCount) * 2;

}

function getWorkStreakPatternPenalty(context) {

    return context.staffStates.reduce((total, state) => {
        let streak = state.previousConsecutiveWork || 0;
        let penalty = 0;

        state.shifts.forEach(shift => {
            if (isWorkShift(shift)) {
                streak++;
            } else {
                if (streak > 0) penalty += getWorkStreakLengthPenalty(streak);
                streak = 0;
            }
        });

        if (streak > 0) penalty += getWorkStreakLengthPenalty(streak);

        return total + penalty;
    }, 0);

}

function getWorkStreakLengthPenalty(length) {

    if (length <= 0) return 0;
    if (length === 3) return 0;
    if (length === 2) return 1;
    if (length === 4) return 2;
    if (length === 1) return 4;
    if (length === 5) return 12;
    return 20;

}

function getNight1RunPatternPenalty(context) {

    return context.staffStates.reduce((total, state) => {
        let streak = 0;
        let penalty = 0;

        state.shifts.forEach(shift => {
            if (shift === "夜①") {
                streak++;
            } else {
                if (streak > 0) penalty += getNight1RunLengthPenalty(streak);
                streak = 0;
            }
        });

        if (streak > 0) penalty += getNight1RunLengthPenalty(streak);

        return total + penalty;
    }, 0);

}

function getNight1RunLengthPenalty(length) {

    if (length <= 0) return 0;
    if (length === 2) return 0;
    if (length === 3) return 1;
    if (length === 1) return 2;
    if (length >= 4) return 72 + (length - 4) * 24;
    return 0;

}

function getTransitionPatternPenalty(context) {

    return context.staffStates.reduce((total, state) => {
        let penalty = 0;

        for (let day = 0; day < state.shifts.length - 1; day++) {
            penalty += getShiftTransitionPenalty(state.shifts[day], state.shifts[day + 1]);
        }

        return total + penalty;
    }, 0);

}

function getShiftTransitionPenalty(fromShift, toShift) {

    const exactPreferred = {
        "夜①→休": -1,
        "夜①→夜①": -5,
        "夜①→夜②": 0,
        "夜②→休": -4
    };
    const exactKey = `${fromShift}→${toShift}`;
    if (exactPreferred[exactKey] !== undefined) return exactPreferred[exactKey];

    const from = getShiftCategory(fromShift);
    const to = getShiftCategory(toShift);

    if (!from || !to) return 0;

    const preferred = {
        "夜→休": -2,
        "夜→夜": -3,
        "遅→夜": -3,
        "遅→遅": -4,
        "休→早": -3,
        "早→早": -4,
        "早→遅": -1
    };

    const key = `${from}→${to}`;
    if (preferred[key] !== undefined) return preferred[key];

    if (from === "夜" && (to === "早" || to === "遅")) return 6;
    if (from === "遅" && to === "早") return 2;
    if (from === "休" && to === "夜") return 1;
    if (from === "早" && to === "夜") return 1;

    return 0;

}

function getShiftCategory(shift) {

    if (!shift) return "";
    if (isRestShift(shift)) return "休";
    if (isEarlyShift(shift)) return "早";
    if (shift === "遅") return "遅";
    if (isNightShift(shift)) return "夜";
    return "";

}

function getRangeDistance(value, min, max) {

    if (value < min) return min - value;
    if (value > max) return value - max;
    return 0;

}

function getCategoryCounts(state) {

    return {
        early: state.counts.early,
        late: state.counts.late,
        night: state.counts.night,
        rest: countRestDays(state)
    };

}

function countMissingDoubleRest(context) {

    return context.staffStates.filter(state => !hasConsecutiveRest(state)).length;

}

function countAbsoluteViolations(context) {

    let count = 0;

    context.staffStates.forEach(state => {
        const restDays = countRestDays(state);
        if (restDays < AUTO_SHIFT_CONFIG.minRestDays || restDays > AUTO_SHIFT_CONFIG.maxRestDays) {
            count += Math.abs(restDays - clamp(restDays, AUTO_SHIFT_CONFIG.minRestDays, AUTO_SHIFT_CONFIG.maxRestDays)) + 1;
        }

        count += findLongWorkRanges(state).length * 5;
        if (hasPersonalNightConnectionViolation(state)) count += 5;
    });

    count += countThreeConsecutiveRestBlocks(context) * 3;
    count += countThursdayRestRuleViolations(context) * 5;

    for (let day = 0; day < context.days - 1; day++) {
        const night1Staff = context.staffStates.find(state => state.shifts[day] === "夜①");
        if (night1Staff && !hasShiftByOtherStaff(context, day + 1, "早①", night1Staff)) count += 3;

        const date = new Date(context.year, context.month - 1, day + 1);
        const night2Staff = context.staffStates.find(state => state.shifts[day] === "夜②");
        if (date.getDay() === 3 && night2Staff && !hasShiftByOtherStaff(context, day + 1, "早②", night2Staff)) count += 3;
    }
    for (let day = 0; day < context.days; day++) {
        const date = new Date(context.year, context.month - 1, day + 1);
        if (date.getDay() === 3) {
            const night2Staff = context.staffStates.find(state => state.shifts[day] === NIGHT2_SHIFT);
            if (!night2Staff) {
                count += 5;
            } else if (day + 1 < context.days) {
                if (night2Staff.shifts[day + 1] !== REST_SHIFT) count += 5;
                if (!hasShiftByOtherStaff(context, day + 1, EARLY2_SHIFT, night2Staff)) count += 5;
            }
        }
    }
    for (let day = 0; day < context.days; day++) {
    const workShifts = context.staffStates
        .map(state => state.shifts[day])
        .filter(shift => isWorkShift(shift));

    const duplicateCount = workShifts.length - new Set(workShifts).size;
    count += duplicateCount * 5;
}
    count += countMonthBoundaryGlobalRuleViolations(context);

    return count;

}

function countThursdayRestRuleViolations(context) {

    let count = 0;

    for (let day = 0; day < context.days; day++) {
        if (!isThursdayDay(context, day)) continue;
        if (countAutoTargetRestOnDay(context, day) !== 2) count++;
    }

    return count;

}

function countAutoTargetRestOnDay(context, day) {

    return context.staffStates.filter(state => isRestShift(state.shifts[day])).length;

}

function countBlankCells(context) {

    return context.staffStates.reduce((total, state) => {
        return total + state.shifts.filter(shift => shift === "").length;
    }, 0);

}

function getImbalanceRanges(context) {

    return {
        early: getRange(context.staffStates.map(state => state.counts.early)),
        night: getRange(context.staffStates.map(state => state.counts.night)),
        early1: getRange(context.staffStates.map(state => state.counts.early1)),
        early2: getRange(context.staffStates.map(state => state.counts.early2)),
        late: getRange(context.staffStates.map(state => state.counts.late)),
        rest: getRange(context.staffStates.map(countRestDays)),
        weekendWork: getRange(context.staffStates.map(state => state.counts.weekendWork)),
        work: getRange(context.staffStates.map(countWorkDays))
    };

}

function createShiftPlanFingerprint(context) {

    return context.staffStates
        .map(state => `${state.staff.id}:${state.shifts.join("|")}`)
        .join(";");

}

function getRange(values) {

    if (values.length <= 1) return 0;
    return Math.max(...values) - Math.min(...values);

}

function clamp(value, min, max) {

    return Math.min(max, Math.max(min, value));

}

function validateAutoShift(context) {

    const warnings = [];
    clearWarningCells();

    context.staffStates.forEach(state => {

        state.shifts.forEach((shift, day) => {
            if (shift === "") {
                warnings.push(`⚠ ${state.staff.name}さん：${day + 1}日が空白のままです`);
                markCells(state, day, day);
            }
        });

        const restDays = countRestDays(state);
        if (restDays < AUTO_SHIFT_CONFIG.minRestDays || restDays > AUTO_SHIFT_CONFIG.maxRestDays) {
            warnings.push(`⚠ ${state.staff.name}さん：今月の休日数が${restDays}日です`);
            markStaffCells(state);
        }

        for (let day = 0; day < state.shifts.length - 2; day++) {
            if (isRestShift(state.shifts[day]) && isRestShift(state.shifts[day + 1]) && isRestShift(state.shifts[day + 2])) {
                warnings.push(`⚠ ${state.staff.name}さん：${day + 1}日〜${day + 3}日が3連休です`);
                markCells(state, day, day + 2);
            }
        }

        const longWorkRanges = findLongWorkRanges(state);
        longWorkRanges.forEach(range => {
            warnings.push(`⚠ ${state.staff.name}さん：${range.start}日～${range.end}日が${range.length}連勤です`);
            markCells(state, range.start - 1, range.end - 1);
        });

        const firstShift = state.shifts[0] || "";
        if (isNightShift(state.previousLastShift) && (isEarlyShift(firstShift) || firstShift === "遅")) {
            warnings.push(`⚠ ${state.staff.name}さん：前月末の夜勤翌日に1日${getShiftDisplayName(firstShift)}が入っています`);
            markCells(state, 0, 0);
        }

        if (state.previousLastShift === "夜②" && firstShift !== "休") {
            warnings.push(`⚠ ${state.staff.name}さん：前月末の夜②翌日の1日が休みではありません`);
            markCells(state, 0, 0);
        }
        if (state.previousLastShift === "遅" && isEarlyShift(firstShift)) {
    warnings.push(`⚠ ${state.staff.name}さん：前月末の遅番翌日に1日${getShiftDisplayName(firstShift)}が入っています`);
    markCells(state, 0, 0);
}
        for (let day = 0; day < context.days - 1; day++) {
            const shift = state.shifts[day];
            const nextShift = state.shifts[day + 1];

            if (isNightShift(shift) && (isEarlyShift(nextShift) || nextShift === "遅")) {
                warnings.push(`⚠ ${state.staff.name}さん：${day + 1}日の夜勤翌日に${day + 2}日${getShiftDisplayName(nextShift)}が入っています`);
                markCells(state, day, day + 1);
            }
            if (shift === "遅" && isEarlyShift(nextShift)) {
    warnings.push(`⚠ ${state.staff.name}さん：${day + 1}日の遅番翌日に${day + 2}日${getShiftDisplayName(nextShift)}が入っています`);
    markCells(state, day, day + 1);
}
            if (shift === "夜②" && nextShift !== "休") {
                warnings.push(`⚠ ${state.staff.name}さん：夜②翌日の${day + 2}日が休みではありません`);
                markCells(state, day, day + 1);
            }
        }

        if (!hasConsecutiveRest(state)) {
            warnings.push(`⚠ ${state.staff.name}さん：2連休がありません`);
        }

    });
    for (let day = 0; day < context.days; day++) {
    ["早①", "早②", "遅", "夜①", "夜②"].forEach(shift => {
        const duplicatedStaff = context.staffStates.filter(
            state => state.shifts[day] === shift
        );

        if (duplicatedStaff.length > 1) {
            warnings.push(
                `⚠ ${day + 1}日：${getShiftDisplayName(shift)}が${duplicatedStaff.length}人重複しています`
            );

            duplicatedStaff.forEach(state => {
                markCells(state, day, day);
            });
        }
    });
}
    const previousNight1Staff = context.staffStates.find(state => state.previousLastShift === "夜①");
    if (previousNight1Staff && !hasShiftByOtherStaff(context, 0, "早①", previousNight1Staff)) {
        warnings.push(`⚠ 前月末${getShiftDisplayName("夜①")}の翌日1日に、別社員の${getShiftDisplayName("早①")}がありません`);
    }

    const previousDate = getPreviousMonthLastDate(context);
    const previousNight2Staff = context.staffStates.find(state => state.previousLastShift === "夜②");
    if (previousDate.getDay() === 3 && previousNight2Staff && !hasShiftByOtherStaff(context, 0, "早②", previousNight2Staff)) {
        warnings.push("⚠ 前月末水曜夜②の翌日1日に、別社員の早②がありません");
    }

    for (let day = 0; day < context.days - 1; day++) {

        const night1Staff = context.staffStates.find(state => state.shifts[day] === "夜①");
        if (night1Staff && !hasShiftByOtherStaff(context, day + 1, "早①", night1Staff)) {
            warnings.push(`⚠ ${day + 1}日${getShiftDisplayName("夜①")}の翌日${day + 2}日に、別社員の${getShiftDisplayName("早①")}がありません`);
        }

       const date = new Date(context.year, context.month - 1, day + 1);

if (date.getDay() === 3) {

    const night2Staff = context.staffStates.find(
        state => state.shifts[day] === "夜②"
    );

    if (!night2Staff) {
        warnings.push(`⚠ ${day + 1}日（水）：夜②がありません`);
    } else {

        const early2Staff = context.staffStates.find(
            state => state.shifts[day + 1] === "早②"
        );

        if (!early2Staff) {
            warnings.push(`⚠ ${day + 2}日（木）：早②がありません`);
        } else if (early2Staff === night2Staff) {
            warnings.push(`⚠ ${day + 1}日夜②と${day + 2}日早②が同じ社員です`);
            markCells(night2Staff, day, day + 1);
        }
    }
}

    }

    for (let day = 0; day < context.days; day++) {
        const date = new Date(context.year, context.month - 1, day + 1);
        if (date.getDay() !== 3) continue;

        const night2Staff = context.staffStates.find(state => state.shifts[day] === NIGHT2_SHIFT);
        if (!night2Staff) {
            warnings.push(`⚠ ${day + 1}日（水）：${getShiftDisplayName(NIGHT2_SHIFT)}がありません`);
            continue;
        }

        if (day + 1 >= context.days) continue;

        if (night2Staff.shifts[day + 1] !== REST_SHIFT) {
            warnings.push(`⚠ ${night2Staff.staff.name}さん：${day + 1}日${getShiftDisplayName(NIGHT2_SHIFT)}翌日の${day + 2}日が休みではありません`);
            markCells(night2Staff, day, day + 1);
        }

        if (!hasShiftByOtherStaff(context, day + 1, EARLY2_SHIFT, night2Staff)) {
            warnings.push(`⚠ ${day + 2}日（木）：${getShiftDisplayName(EARLY2_SHIFT)}がありません`);
        }
    }

    for (let day = 0; day < context.days; day++) {
        if (!isThursdayDay(context, day)) continue;

        const restStates = context.staffStates.filter(state => isRestShift(state.shifts[day]));
        if (restStates.length !== 2) {
            warnings.push(`⚠ ${day + 1}日（木）：休みが${restStates.length}名です（2名必要）`);
            context.staffStates.forEach(state => markCells(state, day, day));
        }
    }

    addImbalanceWarnings(context, warnings);

    if (warnings.length === 0) {
        warnings.push("自動作成が完了しました。必要に応じて手直ししてください。");
    }

    return warnings;

}

function showAutoWarnings(warnings) {

    const area = getAutoWarningArea();
    area.innerHTML = warnings.map(message => `<div>${message}</div>`).join("");
    area.hidden = warnings.length === 0;

}

function clearAutoWarnings() {

    const area = document.getElementById("autoWarnings");
    if (area) {
        area.innerHTML = "";
        area.hidden = true;
    }
    clearWarningCells();

}

function getAutoWarningArea() {

    let area = document.getElementById("autoWarnings");
    if (area) return area;

    area = document.createElement("section");
    area.id = "autoWarnings";
    area.className = "autoWarnings";
    area.hidden = true;

    const wrapper = document.querySelector(".tableWrapper");
    wrapper.parentNode.insertBefore(area, wrapper);

    return area;

}

function writeAutoShiftToTable(context) {

    context.staffStates.forEach(state => {
        state.shifts.forEach((shift, day) => {
            if (state.fixed[day]) return;

            const cell = state.cells[day];
            cell.dataset.shift = shift;
            cell.textContent = getShiftDisplayName(shift);

            if (shift) {
                cell.dataset.source = "auto";
                cell.dataset.autoAssigned = "true";
                cell.classList.add("autoAssignedCell");
            } else {
                delete cell.dataset.source;
                delete cell.dataset.autoAssigned;
                delete cell.dataset.requiredShift;
                cell.classList.remove("autoAssignedCell");
            }
        });
    });

}

function getPreviousShifts(previousData, staffId) {

    if (!previousData || !Array.isArray(previousData.rows)) return [];

    const row = previousData.rows.find(item => Number(item.staffId) === Number(staffId));
    return row && Array.isArray(row.shifts) ? row.shifts : [];

}

function getPreviousMonthValue(year, month) {

    const previous = new Date(year, month - 2, 1);
    return `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}`;

}

function hasShiftOnDay(context, day, shift) {

    return context.staffStates.some(state => state.shifts[day] === shift);

}

function hasShiftByOtherStaff(context, day, shift, excludedState) {

    return context.staffStates.some(state => state !== excludedState && state.shifts[day] === shift);

}

function getPreviousMonthLastDate(context) {

    return new Date(context.year, context.month - 1, 0);

}

function countMonthBoundaryGlobalRuleViolations(context) {

    let count = 0;

    const previousNight1Staff = context.staffStates.find(state => state.previousLastShift === "夜①");
    if (previousNight1Staff && !hasShiftByOtherStaff(context, 0, "早①", previousNight1Staff)) {
        count += 3;
    }

    const previousDate = getPreviousMonthLastDate(context);
    const previousNight2Staff = context.staffStates.find(state => state.previousLastShift === "夜②");
    if (previousDate.getDay() === 3 && previousNight2Staff && !hasShiftByOtherStaff(context, 0, "早②", previousNight2Staff)) {
        count += 3;
    }

    return count;

}

function isWeekend(context, day) {

    const week = new Date(context.year, context.month - 1, day + 1).getDay();
    return week === 0 || week === 6;

}

function getPreviousShift(state, day) {

    if (day > 0) return state.shifts[day - 1];
    return state.previousLastShift || "";

}

function getConsecutiveWorkDaysIfAssigned(state, day, shift) {

    const original = state.shifts[day];
    state.shifts[day] = shift;
    const count = getConsecutiveWorkDays(state, day);
    state.shifts[day] = original;
    return count;

}

function getExactShiftRunLengthIfAssigned(state, day, shift) {

    const original = state.shifts[day];
    state.shifts[day] = shift;

    let start = day;
    while (start > 0 && state.shifts[start - 1] === shift) start--;

    let end = day;
    while (end < state.shifts.length - 1 && state.shifts[end + 1] === shift) end++;

    state.shifts[day] = original;
    return end - start + 1;

}

function getConsecutiveWorkDays(state, day) {

    if (day < 0) return state.previousConsecutiveWork || 0;

    let count = 0;
    for (let i = day; i >= 0; i--) {
        if (!isWorkShift(state.shifts[i])) break;
        count++;
    }

    if (day - count < 0) {
        count += state.previousConsecutiveWork || 0;
    }

    return count;

}

function countTrailingWorkDays(shifts) {

    let count = 0;
    for (let i = shifts.length - 1; i >= 0; i--) {
        if (!isWorkShift(shifts[i])) break;
        count++;
    }
    return count;

}

function findLongWorkRanges(state) {

    const ranges = [];
    let start = null;
    let length = state.previousConsecutiveWork || 0;

    for (let day = 0; day < state.shifts.length; day++) {
        if (isWorkShift(state.shifts[day])) {
            if (start === null) start = Math.max(0, day - length);
            length++;
        } else {
            if (length > AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays) {
                ranges.push({ start: start + 1, end: day, length });
            }
            start = null;
            length = 0;
        }
    }

    if (length > AUTO_SHIFT_CONFIG.maxConsecutiveWorkDays) {
        ranges.push({ start: (start || 0) + 1, end: state.shifts.length, length });
    }

    return ranges;

}

function findBlankDayInRange(state, start, end) {

    for (let day = end; day >= start; day--) {
        if (!state.fixed[day] && state.shifts[day] === "") return day;
    }
    return -1;

}

function countRestDays(state) {

    return state.shifts.filter(isRestShift).length;

}

function countWorkDays(state) {

    return state.shifts.filter(isWorkShift).length;

}

function countExactShift(state, shift) {

    return state.shifts.filter(value => value === shift).length;

}

function hasConsecutiveRest(state) {

    for (let day = 0; day < state.shifts.length - 1; day++) {
        if (isRestShift(state.shifts[day]) && isRestShift(state.shifts[day + 1])) return true;
    }
    return false;

}

function getRestDays(state) {

    return state.shifts
        .map((shift, day) => ({ shift, day }))
        .filter(item => isRestShift(item.shift))
        .map(item => item.day);

}

function markStaffCells(state) {

    state.cells.forEach(cell => cell.classList.add("autoWarningCell"));

}

function markCells(state, start, end) {

    for (let day = start; day <= end; day++) {
        if (state.cells[day]) state.cells[day].classList.add("autoWarningCell");
    }

}

function clearWarningCells() {

    document.querySelectorAll(".autoWarningCell").forEach(cell => {
        cell.classList.remove("autoWarningCell");
    });

}

function addImbalanceWarnings(context, warnings) {

    [
        { key: "early", label: "早勤務回数" },
        { key: "late", label: "遅勤務回数" },
        { key: "night", label: "夜勤務回数" },
        { key: "work", label: "総勤務回数", value: countWorkDays }
    ].forEach(item => {
        const values = context.staffStates.map(state => item.value ? item.value(state) : state.counts[item.key]);
        if (values.length <= 1) return;

        const max = Math.max(...values);
        const min = Math.min(...values);

        if (max - min >= AUTO_SHIFT_CONFIG.largeImbalanceThreshold) {
            warnings.push(`⚠ ${item.label}に大きな偏りがあります`);
        }
    });

    addRecentFairnessImbalanceWarnings(context, warnings);

}

function addRecentFairnessImbalanceWarnings(context, warnings) {

    if (!context || !context.recentFairness) return;

    [
        { key: "weekendWork", label: "土日勤務回数" },
        { key: "night2", label: "夜②回数" },
        { key: "early2", label: "早②回数" }
    ].forEach(item => {
        const values = context.staffStates.map(state => {
            const recent = getRecentFairnessCounts(context, state);
            return recent[item.key] + getCurrentFairnessCount(context, state, item.key);
        });

        if (values.length <= 1) return;

        const max = Math.max(...values);
        const min = Math.min(...values);

        if (max - min >= getRecentFairnessWarningThreshold()) {
            warnings.push(`⚠ ${getRecentFairnessWarningPeriodLabel(context)}で${item.label}に偏りがあります`);
        }
    });

}

function getRecentFairnessWarningThreshold() {

    return AUTO_SHIFT_CONFIG.largeImbalanceThreshold;

}

function getRecentFairnessWarningPeriodLabel(context) {

    return context.recentFairness.monthsLoaded >= 3
        ? "直近3か月＋当月累計"
        : "参照可能期間＋当月累計";

}

function getShiftCount(state, shift) {

    if (shift === "早①") return state.counts.early1;
    if (shift === "早②") return state.counts.early2;
    if (shift === "遅") return state.counts.late;
    if (isNightShift(shift)) return state.counts.night;
    return 0;

}

function getEmptyCounts() {

    return {
        early: 0,
        early1: 0,
        early2: 0,
        late: 0,
        night: 0,
        rest: 0,
        weekendWork: 0
    };

}

function addShiftToCounts(counts, shift) {

    if (shift === "早①") {
        counts.early++;
        counts.early1++;
    } else if (shift === "早②") {
        counts.early++;
        counts.early2++;
    } else if (shift === "遅") {
        counts.late++;
    } else if (isNightShift(shift)) {
        counts.night++;
    } else if (isRestShift(shift)) {
        counts.rest++;
    }

}

function removeShiftFromCounts(counts, shift) {

    if (shift === "早①") {
        counts.early--;
        counts.early1--;
    } else if (shift === "早②") {
        counts.early--;
        counts.early2--;
    } else if (shift === "遅") {
        counts.late--;
    } else if (isNightShift(shift)) {
        counts.night--;
    } else if (isRestShift(shift)) {
        counts.rest--;
    }

}

function isEarlyShift(shift) {
    return shift === "早①" || shift === "早②";
}

function isNightShift(shift) {
    return shift === "夜①" || shift === "夜②";
}

function isRestShift(shift) {
    return shift === "休" || shift === "有";
}

function isWorkShift(shift) {
    return shift !== "" && !isRestShift(shift);
}
