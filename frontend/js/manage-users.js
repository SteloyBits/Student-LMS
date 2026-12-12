const adminUsersList = document.getElementById("adminUsersList");
const adminRoleMessage = document.getElementById("adminRoleMessage");
const searchUsersInput = document.getElementById("searchUsersInput");
const filterRoleSelect = document.getElementById("filterRoleSelect");

const statTotalUsers = document.getElementById("statTotalUsers");
const statInstructors = document.getElementById("statInstructors");
const statAdmins = document.getElementById("statAdmins");

let cachedUsers = [];
let cachedCourses = [];

function showAdminMessage(text, isError = false) {
    if (!adminRoleMessage) return;
    adminRoleMessage.textContent = text;
    adminRoleMessage.style.color = isError ? "#dc2626" : "#16a34a";
}

function updateUserStats(users) {
    if (statTotalUsers) statTotalUsers.textContent = String(users.length);
    if (statInstructors) {
        statInstructors.textContent = String(
            users.filter((u) => String(u.role).toLowerCase() === "instructor").length
        );
    }
    if (statAdmins) {
        statAdmins.textContent = String(
            users.filter((u) => String(u.role).toLowerCase() === "admin").length
        );
    }
}

function renderUsersTable() {
    const query = (searchUsersInput.value || "").trim().toLowerCase();
    const roleFilter = (filterRoleSelect.value || "").trim().toLowerCase();
    const currentUid = getStoredUserId();

    const filteredUsers = cachedUsers.filter((u) => {
        const uRole = String(u.role || "user").toLowerCase();
        if (roleFilter && uRole !== roleFilter) return false;
        if (!query) return true;
        return (
            (u.full_name || "").toLowerCase().includes(query) ||
            (u.email || "").toLowerCase().includes(query) ||
            uRole.includes(query)
        );
    });

    if (!filteredUsers.length) {
        adminUsersList.innerHTML = `<p style="color:#64748b;padding:16px 0;">No users match your search filter.</p>`;
        return;
    }

    adminUsersList.innerHTML = `
        <table class="user-role-table">
            <thead>
                <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Current Role</th>
                    <th>Change Role</th>
                    <th>Assign Courses (Instructors)</th>
                </tr>
            </thead>
            <tbody>
                ${filteredUsers
                    .map((u) => {
                        const role = String(u.role || "user").toLowerCase();
                        const isSelf = u.id === currentUid;
                        const assignedCourses = cachedCourses.filter(
                            (c) => Number(c.instructor_id) === Number(u.id)
                        );
                        const availableToAssign = cachedCourses.filter(
                            (c) => Number(c.instructor_id) !== Number(u.id)
                        );

                        let assignColHtml = "";
                        if (role === "instructor") {
                            const chipsHtml = assignedCourses.length
                                ? `<div class="assigned-course-chips">
                                       ${assignedCourses
                                           .map(
                                               (c) =>
                                                   `<a href="course-details.html?id=${c.id}" class="assigned-course-chip" title="Open course">${esc(c.title)}</a>`
                                           )
                                           .join("")}
                                   </div>`
                                : `<div style="color:#64748b;font-size:12px;margin-bottom:6px;">No courses assigned yet</div>`;

                            const selectorHtml = availableToAssign.length
                                ? `<div class="assign-course-controls">
                                       <select id="assignCourseSelect-${u.id}" class="role-select">
                                           <option value="">Select a course...</option>
                                           ${availableToAssign
                                               .map(
                                                   (c) =>
                                                       `<option value="${c.id}">${esc(c.title)}${c.instructor_name ? ` (currently: ${esc(c.instructor_name)})` : ""}</option>`
                                               )
                                               .join("")}
                                       </select>
                                       <button type="button" class="primary-btn" style="padding:8px 12px;font-size:13px;" onclick="assignCourseToInstructor(${u.id})">
                                           Assign
                                       </button>
                                   </div>`
                                : `<div style="color:#16a34a;font-size:12px;font-weight:bold;">Assigned to all courses</div>`;

                            assignColHtml = `${chipsHtml}${selectorHtml}`;
                        } else if (role === "admin") {
                            assignColHtml = `<span style="color:#64748b;font-size:12px;">Admin manages all courses</span>`;
                        } else {
                            assignColHtml = `<span style="color:#94a3b8;font-size:12px;">Promote to <strong>instructor</strong> to assign courses</span>`;
                        }

                        return `
                            <tr>
                                <td><strong>${esc(u.full_name)}</strong>${isSelf ? " <em>(You)</em>" : ""}</td>
                                <td>${esc(u.email)}</td>
                                <td><span class="role-badge role-${esc(role)}">${esc(role)}</span></td>
                                <td>
                                    <select id="roleSelect-${u.id}" class="role-select">
                                        <option value="user" ${role === "user" ? "selected" : ""}>user</option>
                                        <option value="instructor" ${role === "instructor" ? "selected" : ""}>instructor</option>
                                        <option value="admin" ${role === "admin" ? "selected" : ""}>admin</option>
                                    </select>
                                    <button type="button" class="primary-btn" style="padding:8px 14px;font-size:13px;" onclick="changeUserRole(${u.id})">
                                        Save
                                    </button>
                                </td>
                                <td>${assignColHtml}</td>
                            </tr>
                        `;
                    })
                    .join("")}
            </tbody>
        </table>
    `;
}

async function loadManageUsersData() {
    try {
        const [users, courses] = await Promise.all([
            apiRequest("/auth/users"),
            apiRequest("/courses"),
        ]);
        cachedUsers = users || [];
        cachedCourses = courses || [];
        updateUserStats(cachedUsers);
        renderUsersTable();
    } catch (err) {
        adminUsersList.innerHTML = `<p style="color:#dc2626;">Unable to load users: ${esc(err.message)}</p>`;
    }
}

async function changeUserRole(targetUserId) {
    showAdminMessage("");
    const selectEl = document.getElementById(`roleSelect-${targetUserId}`);
    if (!selectEl) return;

    try {
        const updated = await apiRequest(`/auth/users/${targetUserId}/role`, "PATCH", {
            role: selectEl.value,
        });
        showAdminMessage(`Updated ${updated.full_name}'s role to "${updated.role}".`);
        if (updated.id === getStoredUserId()) {
            saveUserSession(updated, true);
        }
        await loadManageUsersData();
    } catch (err) {
        showAdminMessage(err.message, true);
    }
}

async function assignCourseToInstructor(instructorId) {
    showAdminMessage("");
    const selectEl = document.getElementById(`assignCourseSelect-${instructorId}`);
    if (!selectEl || !selectEl.value) {
        showAdminMessage("Please select a course to assign.", true);
        return;
    }

    const selectedCourseId = Number(selectEl.value);
    try {
        const updatedCourse = await apiRequest(
            `/courses/${selectedCourseId}/assign`,
            "PATCH",
            { instructor_id: instructorId }
        );
        showAdminMessage(
            `Assigned "${updatedCourse.title}" to ${updatedCourse.instructor_name || "instructor"}.`
        );
        await loadManageUsersData();
    } catch (err) {
        showAdminMessage(err.message, true);
    }
}

searchUsersInput.addEventListener("input", renderUsersTable);
filterRoleSelect.addEventListener("change", renderUsersTable);

window.changeUserRole = changeUserRole;
window.assignCourseToInstructor = assignCourseToInstructor;

async function initManageUsersPage() {
    const verifiedUser = await waitForVerifiedSession();
    if (!verifiedUser || !verifiedUser.id) {
        window.location.href = "login.html?next=manage-users.html";
        return;
    }
    if (!isAdminUser(verifiedUser)) {
        window.location.href = "dashboard.html";
        return;
    }
    await loadManageUsersData();
}

initManageUsersPage();
