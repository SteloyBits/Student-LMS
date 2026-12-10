const courseList = document.getElementById("courseList");
const courseForm = document.getElementById("courseForm");
const searchCourse = document.getElementById("searchCourse");
const messageEl = document.getElementById("message");
const adminUsersList = document.getElementById("adminUsersList");
const adminRoleMessage = document.getElementById("adminRoleMessage");

let allCourses = [];
let enrollmentMap = new Map(); // course_id -> percent

function showDashboardMessage(text, isError = false) {
    if (!messageEl) return;
    messageEl.textContent = text;
    messageEl.style.color = isError ? "#dc2626" : "#16a34a";
}

function showAdminMessage(text, isError = false) {
    if (!adminRoleMessage) return;
    adminRoleMessage.textContent = text;
    adminRoleMessage.style.color = isError ? "#dc2626" : "#16a34a";
}

function updateWelcomeBanner(isLoggedIn) {
    const heading = document.querySelector(".welcome h1");
    const subtext = document.querySelector(".welcome p");
    if (!heading || !subtext) return;

    if (isLoggedIn) {
        heading.textContent = "Welcome to Your Learning Dashboard 👋";
        subtext.textContent = "Discover courses and continue your learning journey.";
    } else {
        heading.textContent = "Explore Our Courses 📚";
        subtext.textContent = "Browse available courses below. Sign in to enroll and track your progress.";
    }
}

async function loadDashboard(searchQuery = "") {
    try {
        const endpoint = searchQuery
            ? `/courses?search=${encodeURIComponent(searchQuery)}`
            : "/courses";

        const userId = getStoredUserId();
        updateWelcomeBanner(Boolean(userId));
        const [coursesData, enrolledData] = await Promise.all([
            apiRequest(endpoint),
            userId ? apiRequest(`/users/${userId}/enrollments`).catch(() => []) : Promise.resolve([]),
        ]);

        if (!searchQuery) {
            allCourses = coursesData;
        }

        enrollmentMap = new Map(
            (enrolledData || []).map((item) => [item.id, Number(item.percent) || 0])
        );

        displayCourses(coursesData);
        updateStats(searchQuery ? allCourses : coursesData, enrolledData || []);
    } catch (err) {
        courseList.innerHTML = `<p style="color:#dc2626;">Unable to load courses: ${esc(err.message)}</p>`;
    }
}

function displayCourses(courseData) {
    courseList.innerHTML = "";

    if (!courseData || courseData.length === 0) {
        const emptyHint = canCreateCourses()
            ? "No courses found. Create one below to get started!"
            : "No courses are available right now.";
        courseList.innerHTML = `<p style="color:#64748b;grid-column:1 / -1;">${emptyHint}</p>`;
        return;
    }

    const isLoggedIn = Boolean(getStoredUserId());

    courseList.innerHTML = courseData
        .map((course) => {
            const isEnrolled = enrollmentMap.has(course.id);
            const progress = isEnrolled ? enrollmentMap.get(course.id) : 0;

            const progressHtml = isLoggedIn
                ? `
                    <div class="progress-bar">
                        <div class="progress" style="width: ${progress}%"></div>
                    </div>
                    <p>${progress}% completed${isEnrolled ? " · Enrolled" : ""}</p>
                  `
                : "";

            const actionButtons = isEnrolled
                ? `<button type="button" onclick="viewCourse(${course.id})">Continue Learning</button>`
                : isLoggedIn
                    ? `<button type="button" onclick="enrollAndOpen(${course.id})">Enroll Now</button>
                       <button type="button" onclick="viewCourse(${course.id})" style="background:#e2e8f0;color:#1e293b;margin-left:8px;">View Course Details</button>`
                    : `<button type="button" onclick="viewCourse(${course.id})">View Course Details</button>`;

            return `
                <div class="course-card">
                    <div class="course-icon">📚</div>
                    <h3>${esc(course.title)}</h3>
                    <p>${esc(course.description)}</p>
                    <p><strong>Category:</strong> ${esc(course.category || "General")}</p>
                    <p><strong>Instructor:</strong> ${esc(course.instructor_name || "Unassigned")}</p>
                    ${progressHtml}
                    <div>${actionButtons}</div>
                </div>
            `;
        })
        .join("");
}

function updateStats(coursesForCount, enrolledCourses) {
    const totalEl = document.getElementById("totalCourses");
    const completedEl = document.getElementById("completedCourses");
    const progressEl = document.getElementById("learningProgress");

    if (totalEl) {
        totalEl.textContent = String(coursesForCount.length);
    }

    const completedCount = enrolledCourses.filter(
        (course) => Number(course.percent) === 100
    ).length;

    if (completedEl) {
        completedEl.textContent = String(completedCount);
    }

    const avgProgress = enrolledCourses.length
        ? Math.round(
              enrolledCourses.reduce(
                  (sum, course) => sum + (Number(course.percent) || 0),
                  0
              ) / enrolledCourses.length
          )
        : 0;

    if (progressEl) {
        progressEl.textContent = `${avgProgress}%`;
    }
}

async function loadAdminUsers() {
    if (!adminUsersList || !isAdminUser()) {
        if (adminUsersList) adminUsersList.innerHTML = "";
        return;
    }

    try {
        const [users, courses] = await Promise.all([
            apiRequest("/auth/users"),
            apiRequest("/courses"),
        ]);
        const currentUid = getStoredUserId();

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
                    ${users
                        .map((u) => {
                            const role = String(u.role || "user").toLowerCase();
                            const isSelf = u.id === currentUid;
                            const assignedCourses = (courses || []).filter(
                                (c) => Number(c.instructor_id) === Number(u.id)
                            );
                            const availableToAssign = (courses || []).filter(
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
                                    <td>${esc(u.full_name)}${isSelf ? " <em>(You)</em>" : ""}</td>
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
    } catch (err) {
        adminUsersList.innerHTML = `<p style="color:#dc2626;">Unable to load users: ${esc(err.message)}</p>`;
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
        await Promise.all([
            loadDashboard(searchCourse.value.trim()),
            loadAdminUsers(),
        ]);
    } catch (err) {
        showAdminMessage(err.message, true);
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
        await loadAdminUsers();
    } catch (err) {
        showAdminMessage(err.message, true);
    }
}

if (courseForm) {
    courseForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        showDashboardMessage("");

        const user = getStoredUser();
        if (!user || !canCreateCourses(user)) {
            showDashboardMessage("Only instructors and administrators can create courses.", true);
            return;
        }

        const title = document.getElementById("courseTitle").value.trim();
        const description = document.getElementById("courseDescription").value.trim();
        const category = document.getElementById("courseCategory").value.trim();

        try {
            const created = await apiRequest("/courses", "POST", {
                title,
                description,
                category: category || null,
                instructor_id: user.id,
            });

            courseForm.reset();
            showDashboardMessage(`Course "${created.title}" added successfully!`);
            await loadDashboard(searchCourse.value.trim());
        } catch (err) {
            showDashboardMessage(err.message, true);
        }
    });
}

let searchDebounce = null;
searchCourse.addEventListener("input", function () {
    clearTimeout(searchDebounce);
    const query = searchCourse.value.trim();
    searchDebounce = setTimeout(() => {
        loadDashboard(query);
    }, 200);
});

async function enrollAndOpen(courseId) {
    const user = await ensureAuthenticated();
    if (!user) return;

    try {
        await apiRequest("/enrollments", "POST", {
            user_id: user.id,
            course_id: courseId,
        });
        window.location.href = `course-details.html?id=${courseId}`;
    } catch (err) {
        showDashboardMessage(err.message, true);
    }
}

function viewCourse(id) {
    window.location.href = `course-details.html?id=${id}`;
}

window.enrollAndOpen = enrollAndOpen;
window.viewCourse = viewCourse;
window.changeUserRole = changeUserRole;
window.assignCourseToInstructor = assignCourseToInstructor;

window.addEventListener("lms:auth-changed", () => {
    loadDashboard(searchCourse.value.trim());
    loadAdminUsers();
});

loadDashboard();
waitForVerifiedSession().then(() => {
    loadAdminUsers();
});
