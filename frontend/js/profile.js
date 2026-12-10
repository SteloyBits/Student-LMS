const profileAvatar = document.getElementById("profileAvatar");
const profileHeadingName = document.getElementById("profileHeadingName");
const profileRoleBadge = document.getElementById("profileRoleBadge");
const profileJoinedDate = document.getElementById("profileJoinedDate");
const profileAlert = document.getElementById("profileAlert");

const displayNameRow = document.getElementById("displayNameRow");
const profileFullNameValue = document.getElementById("profileFullNameValue");
const editNameBtn = document.getElementById("editNameBtn");
const editNameForm = document.getElementById("editNameForm");
const editNameInput = document.getElementById("editNameInput");
const cancelNameBtn = document.getElementById("cancelNameBtn");

const displayEmailRow = document.getElementById("displayEmailRow");
const profileEmailValue = document.getElementById("profileEmailValue");
const editEmailBtn = document.getElementById("editEmailBtn");
const editEmailForm = document.getElementById("editEmailForm");
const editEmailInput = document.getElementById("editEmailInput");
const cancelEmailBtn = document.getElementById("cancelEmailBtn");

const profileEnrolledCount = document.getElementById("profileEnrolledCount");
const profileCompletedCount = document.getElementById("profileCompletedCount");
const profileAvgProgress = document.getElementById("profileAvgProgress");
const enrolledPillCount = document.getElementById("enrolledPillCount");
const profileEnrolledList = document.getElementById("profileEnrolledList");

let activeUser = null;
let alertTimer = null;

function getInitials(name, email) {
    const src = (name || email || "U").trim();
    const parts = src.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return src.slice(0, 2).toUpperCase();
}

function formatJoinedDate(isoString) {
    if (!isoString) return "";
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return "";
    return `Joined ${dt.toLocaleDateString(undefined, {
        month: "short",
        year: "numeric",
    })}`;
}

function showProfileAlert(text, type = "success") {
    if (!profileAlert) return;
    profileAlert.textContent = text;
    profileAlert.className = `auth-alert ${type}`;
    clearTimeout(alertTimer);
    if (type === "success") {
        alertTimer = setTimeout(() => {
            profileAlert.className = "auth-alert";
            profileAlert.textContent = "";
        }, 3500);
    }
}

function clearProfileAlert() {
    if (!profileAlert) return;
    profileAlert.className = "auth-alert";
    profileAlert.textContent = "";
}

function renderProfileDetails(user) {
    activeUser = user;
    const role = getUserRole(user) || "user";

    profileAvatar.textContent = getInitials(user.full_name, user.email);
    profileHeadingName.textContent = user.full_name || "Student Profile";
    profileRoleBadge.textContent = role;
    profileRoleBadge.className = `role-badge role-${role}`;
    profileJoinedDate.textContent = formatJoinedDate(user.created_at);

    profileFullNameValue.textContent = user.full_name || "—";
    profileEmailValue.textContent = user.email || "—";
}

function renderEnrolledCourses(enrolledCourses) {
    const list = Array.isArray(enrolledCourses) ? enrolledCourses : [];
    const count = list.length;
    const completed = list.filter((c) => Number(c.percent) === 100).length;
    const avg = count
        ? Math.round(
              list.reduce((sum, c) => sum + (Number(c.percent) || 0), 0) / count
          )
        : 0;

    profileEnrolledCount.textContent = String(count);
    profileCompletedCount.textContent = String(completed);
    profileAvgProgress.textContent = `${avg}%`;
    enrolledPillCount.textContent = String(count);

    if (count === 0) {
        profileEnrolledList.innerHTML = `
            <div style="margin:auto 0;text-align:center;padding:24px 12px;">
                <p style="color:#64748b;margin-bottom:16px;">You haven't enrolled in any courses yet.</p>
                <a href="dashboard.html" class="primary-btn" style="display:inline-block;">Explore Courses →</a>
            </div>
        `;
        return;
    }

    profileEnrolledList.innerHTML = list
        .map((course) => {
            const pct = Math.max(0, Math.min(100, Number(course.percent) || 0));
            return `
                <div class="enrolled-course-item">
                    <div class="enrolled-course-top">
                        <div>
                            <h3>${esc(course.title)}</h3>
                            <span class="enrolled-course-cat">${esc(course.category || "General")} · Instructor: ${esc(course.instructor_name || "Unassigned")}</span>
                        </div>
                        <a href="course-details.html?id=${course.id}" class="enrolled-course-link">
                            ${pct === 100 ? "Review →" : "Continue →"}
                        </a>
                    </div>
                    <div class="enrolled-progress-row">
                        <div class="progress-bar">
                            <div class="progress" style="width:${pct}%"></div>
                        </div>
                        <span class="enrolled-pct-label">${pct}%</span>
                    </div>
                </div>
            `;
        })
        .join("");
}

function toggleFieldEditor(field, editing) {
    clearProfileAlert();
    if (field === "name") {
        displayNameRow.style.display = editing ? "none" : "flex";
        editNameForm.classList.toggle("active", editing);
        if (editing && activeUser) {
            editNameInput.value = activeUser.full_name || "";
            editNameInput.focus();
            editNameInput.select();
        }
    } else if (field === "email") {
        displayEmailRow.style.display = editing ? "none" : "flex";
        editEmailForm.classList.toggle("active", editing);
        if (editing && activeUser) {
            editEmailInput.value = activeUser.email || "";
            editEmailInput.focus();
            editEmailInput.select();
        }
    }
}

editNameBtn.addEventListener("click", () => toggleFieldEditor("name", true));
cancelNameBtn.addEventListener("click", () => toggleFieldEditor("name", false));
editNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") toggleFieldEditor("name", false);
});

editEmailBtn.addEventListener("click", () => toggleFieldEditor("email", true));
cancelEmailBtn.addEventListener("click", () => toggleFieldEditor("email", false));
editEmailInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") toggleFieldEditor("email", false);
});

editNameForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeUser) return;

    const newName = editNameInput.value.trim();
    if (newName.length < 2) {
        showProfileAlert("Full name must be at least 2 characters.", "error");
        return;
    }
    if (newName === activeUser.full_name) {
        toggleFieldEditor("name", false);
        return;
    }

    const saveBtn = editNameForm.querySelector("button[type='submit']");
    saveBtn.disabled = true;
    try {
        const updated = await apiRequest(`/auth/users/${activeUser.id}`, "PATCH", {
            full_name: newName,
        });
        saveUserSession(updated, true);
        renderProfileDetails(updated);
        toggleFieldEditor("name", false);
        showProfileAlert("Full name updated successfully!", "success");
    } catch (err) {
        showProfileAlert(err.message, "error");
    } finally {
        saveBtn.disabled = false;
    }
});

editEmailForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeUser) return;

    const newEmail = editEmailInput.value.trim().toLowerCase();
    if (!newEmail) {
        showProfileAlert("Please enter a valid email address.", "error");
        return;
    }
    if (newEmail === (activeUser.email || "").toLowerCase()) {
        toggleFieldEditor("email", false);
        return;
    }

    const saveBtn = editEmailForm.querySelector("button[type='submit']");
    saveBtn.disabled = true;
    try {
        const updated = await apiRequest(`/auth/users/${activeUser.id}`, "PATCH", {
            email: newEmail,
        });
        saveUserSession(updated, true);
        renderProfileDetails(updated);
        toggleFieldEditor("email", false);
        showProfileAlert("Email address updated successfully!", "success");
    } catch (err) {
        showProfileAlert(err.message, "error");
    } finally {
        saveBtn.disabled = false;
    }
});

async function initProfilePage() {
    const verifiedUser = await waitForVerifiedSession();
    if (!verifiedUser || !verifiedUser.id) {
        window.location.href = "login.html?next=profile.html";
        return;
    }

    renderProfileDetails(verifiedUser);

    try {
        const enrolled = await apiRequest(`/users/${verifiedUser.id}/enrollments`);
        renderEnrolledCourses(enrolled);
    } catch (err) {
        profileEnrolledList.innerHTML = `<p style="color:#dc2626;">Unable to load enrolled courses: ${esc(err.message)}</p>`;
    }
}

initProfilePage();
