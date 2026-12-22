const courseList = document.getElementById("courseList");
const searchCourse = document.getElementById("searchCourse");
const messageEl = document.getElementById("message");

let allCourses = [];
let enrollmentMap = new Map(); // course_id -> percent

function showDashboardMessage(text, isError = false) {
    if (!messageEl) return;
    messageEl.textContent = text;
    messageEl.style.color = isError ? "#dc2626" : "#16a34a";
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
            ? 'No courses found. Use the "Create Course" button in the navigation bar to add one!'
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
                    <div class="course-card-thumb">
                        <img src="${esc(getCourseCoverImage(course))}" alt="${esc(course.title)}" loading="lazy">
                        <span class="course-card-thumb-badge">${esc(course.category || "General")}</span>
                    </div>
                    <h3>${esc(course.title)}</h3>
                    ${renderCourseRatingBadge(course)}
                    <p>${esc(course.description)}</p>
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

window.addEventListener("lms:auth-changed", () => {
    loadDashboard(searchCourse.value.trim());
});

loadDashboard();
