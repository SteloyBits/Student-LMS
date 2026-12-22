// Shared API client, role helpers, and authentication/session manager
// Loaded on index.html, login.html, signup.html, dashboard.html, course-details.html, and course-form.html

const isLocalStaticServer =
    !window.location.protocol.startsWith("http") ||
    ["5500", "5501", "3000", "5173"].includes(window.location.port);

const API_BASE_URL = isLocalStaticServer ? "http://127.0.0.1:8000" : "";

const COURSE_IMAGE_BY_ID = {
    1: "images/courses/course-fullstack.jpg",
    2: "images/courses/course-python.jpg",
    3: "images/courses/course-football.jpg",
    4: "images/courses/course-transformers.jpg",
    5: "images/courses/course-fastapi.jpg",
    6: "images/courses/course-datascience.jpg",
    7: "images/courses/course-uiux.jpg",
    8: "images/courses/course-cloud.jpg",
    9: "images/courses/course-postgres.jpg",
};

function getCourseCoverImage(course) {
    if (!course) return "images/courses/course-default.jpg";
    if (course.image_url) return course.image_url;

    const idNum = Number(course.id);
    if (idNum && COURSE_IMAGE_BY_ID[idNum]) {
        return COURSE_IMAGE_BY_ID[idNum];
    }

    const haystack = `${course.title || ""} ${course.category || ""}`.toLowerCase();
    if (/fastapi|rest api|api/.test(haystack)) return "images/courses/course-fastapi.jpg";
    if (/transformer|artificial intelligence|\bai\b|neural|deep learning|llm|gpt/.test(haystack)) {
        return "images/courses/course-transformers.jpg";
    }
    if (/data science|machine learning|analytics|pandas/.test(haystack)) {
        return "images/courses/course-datascience.jpg";
    }
    if (/python/.test(haystack)) return "images/courses/course-python.jpg";
    if (/ui\/ux|\bux\b|\bui\b|design|figma/.test(haystack)) {
        return "images/courses/course-uiux.jpg";
    }
    if (/cloud|serverless|devops|vercel|aws|deploy/.test(haystack)) {
        return "images/courses/course-cloud.jpg";
    }
    if (/postgres|sql|database|relational/.test(haystack)) {
        return "images/courses/course-postgres.jpg";
    }
    if (/football|soccer|wing|tactic|sport/.test(haystack)) {
        return "images/courses/course-football.jpg";
    }
    if (/web|full-stack|fullstack|frontend|javascript|html|software/.test(haystack)) {
        return "images/courses/course-fullstack.jpg";
    }
    return "images/courses/course-default.jpg";
}

function esc(value) {
    const div = document.createElement("div");
    div.textContent = value ?? "";
    return div.innerHTML;
}

function renderStarsString(ratingValue) {
    const filled = Math.max(0, Math.min(5, Math.round(Number(ratingValue) || 0)));
    return "★".repeat(filled) + "☆".repeat(5 - filled);
}

function renderCourseRatingBadge(course) {
    const count = Number(course && course.review_count) || 0;
    const avg = Number(course && course.average_rating) || 0;
    if (count > 0) {
        const formattedAvg = avg.toFixed(1);
        const label = count === 1 ? "1 review" : `${count} reviews`;
        return `
            <div class="course-rating-row" aria-label="Rated ${formattedAvg} out of 5 from ${label}">
                <span class="rating-stars" aria-hidden="true">${renderStarsString(avg)}</span>
                <strong class="rating-score">${formattedAvg}</strong>
                <span class="rating-count">(${label})</span>
            </div>
        `;
    }
    return `
        <div class="course-rating-row is-unrated" aria-label="No ratings yet">
            <span class="rating-stars" aria-hidden="true">☆☆☆☆☆</span>
            <span class="rating-count">No ratings yet</span>
        </div>
    `;
}

function getStoredUserId() {
    const rawId = localStorage.getItem("user_id");
    if (rawId && !Number.isNaN(Number(rawId))) {
        return Number(rawId);
    }
    try {
        const cached = JSON.parse(localStorage.getItem("user") || "null");
        if (cached && cached.id) {
            localStorage.setItem("user_id", String(cached.id));
            return Number(cached.id);
        }
    } catch (_) {
        // Ignore malformed JSON
    }
    return null;
}

function getStoredUser() {
    try {
        const cached = JSON.parse(localStorage.getItem("user") || "null");
        if (cached && cached.id) return cached;
    } catch (_) {
        // Ignore malformed JSON
    }
    const uid = getStoredUserId();
    return uid ? { id: uid, full_name: "", email: "", role: "user" } : null;
}

function getUserRole(userObj = getStoredUser()) {
    if (!userObj || !userObj.id) return null;
    const role = String(userObj.role || "user").toLowerCase();
    return ["user", "instructor", "admin"].includes(role) ? role : "user";
}

function canCreateCourses(userObj = getStoredUser()) {
    const role = getUserRole(userObj);
    return role === "instructor" || role === "admin";
}

function isAdminUser(userObj = getStoredUser()) {
    return getUserRole(userObj) === "admin";
}

function canManageCourse(courseObj, userObj = getStoredUser()) {
    if (!userObj || !userObj.id || !courseObj) return false;
    const role = getUserRole(userObj);
    if (role === "admin") return true;
    if (role === "instructor" && Number(courseObj.instructor_id) === Number(userObj.id)) {
        return true;
    }
    return false;
}

async function apiRequest(path, method = "GET", body = null) {
    const headers = { "Content-Type": "application/json" };
    const storedUid = getStoredUserId();
    if (storedUid) {
        headers["X-User-Id"] = String(storedUid);
    }

    const options = { method, headers };
    if (body !== null) {
        options.body = JSON.stringify(body);
    }

    const response = await fetch(`${API_BASE_URL}${path}`, options);
    let data = null;
    if (response.status !== 204) {
        const rawText = await response.text().catch(() => "");
        if (rawText) {
            try {
                data = JSON.parse(rawText);
            } catch (_) {
                data = null;
            }
        }
    }

    if (!response.ok) {
        const detail = data && data.detail;
        const vercelErr = response.headers.get("x-vercel-error");
        const errMsg =
            typeof detail === "string"
                ? detail
                : Array.isArray(detail) && detail.length > 0
                    ? detail.map((item) => item.msg).join(", ")
                    : vercelErr
                        ? `Server error (${response.status}: ${vercelErr}). Verify DATABASE_URL in Vercel Environment Variables.`
                        : `Request failed (${response.status})`;
        throw new Error(errMsg);
    }

    return data;
}

function applyRoleVisibility(userObj = getStoredUser(), verified = false) {
    if (!document.body) return;
    const isAuthed = Boolean(userObj && userObj.id);
    // Only reveal privileged UI after role is verified (or immediately from fresh login response)
    const allowCreator = verified && canCreateCourses(userObj);
    const allowAdmin = verified && isAdminUser(userObj);
    document.body.classList.toggle("is-authenticated", isAuthed);
    document.body.classList.toggle("is-course-creator", allowCreator);
    document.body.classList.toggle("is-admin", allowAdmin);
}

function saveUserSession(userObj, verified = true) {
    localStorage.setItem("user_id", String(userObj.id));
    localStorage.setItem("user", JSON.stringify(userObj));
    applyRoleVisibility(userObj, verified);
    updateHeaderAuthUI(verified ? userObj : null);
    window.dispatchEvent(new CustomEvent("lms:auth-changed", { detail: userObj }));
}

function clearUserSession() {
    localStorage.removeItem("user_id");
    localStorage.removeItem("user");
    applyRoleVisibility(null, false);
    updateHeaderAuthUI(null);
    window.dispatchEvent(new CustomEvent("lms:auth-changed", { detail: null }));
}

function getSafeNextUrl() {
    const rawNext = new URLSearchParams(window.location.search).get("next");
    if (
        rawNext &&
        !rawNext.startsWith("http://") &&
        !rawNext.startsWith("https://") &&
        !rawNext.startsWith("//")
    ) {
        return rawNext;
    }
    return "dashboard.html";
}

function getCurrentRelativeUrl() {
    const file = window.location.pathname.split("/").pop() || "dashboard.html";
    return `${file}${window.location.search}`;
}

async function ensureAuthenticated() {
    const existing = getStoredUser();
    if (existing && existing.id) {
        return existing;
    }
    const nextTarget = encodeURIComponent(getCurrentRelativeUrl());
    window.location.href = `login.html?next=${nextTarget}`;
    return null;
}

function updateHeaderAuthUI(verifiedUser = null) {
    const header = document.querySelector("header");
    if (!header) return;

    const user = verifiedUser || getStoredUser();
    const isAuthed = Boolean(user && user.id);
    const showCreatorNav = Boolean(verifiedUser && canCreateCourses(verifiedUser));
    const showAdminNav = Boolean(verifiedUser && isAdminUser(verifiedUser));
    const currentPage = (window.location.pathname.split("/").pop() || "index.html").toLowerCase();

    const nav = header.querySelector("nav");
    if (nav) {
        // Profile link for all authenticated users
        let profileLink = nav.querySelector('a[href="profile.html"]');
        if (isAuthed && !profileLink) {
            profileLink = document.createElement("a");
            profileLink.href = "profile.html";
            profileLink.id = "navProfileLink";
            profileLink.textContent = "Profile";
            nav.appendChild(profileLink);
        } else if (!isAuthed && profileLink) {
            profileLink.remove();
        }

        // Elevated Button 1: "+ Create Course" (Instructor + Admin)
        let createBtn = nav.querySelector('a[href="course-form.html"]');
        if (showCreatorNav && !createBtn) {
            createBtn = document.createElement("a");
            createBtn.href = "course-form.html";
            createBtn.id = "navCreateCourseLink";
            createBtn.className = "nav-role-btn";
            createBtn.textContent = "+ Create Course";
            nav.appendChild(createBtn);
        } else if (!showCreatorNav && createBtn) {
            createBtn.remove();
        }

        // Elevated Button 2: "Manage Users" (Admin ONLY)
        let manageUsersBtn = nav.querySelector('a[href="manage-users.html"]');
        if (showAdminNav && !manageUsersBtn) {
            manageUsersBtn = document.createElement("a");
            manageUsersBtn.href = "manage-users.html";
            manageUsersBtn.id = "navManageUsersLink";
            manageUsersBtn.className = "nav-role-btn";
            manageUsersBtn.textContent = "Manage Users";
            nav.appendChild(manageUsersBtn);
        } else if (!showAdminNav && manageUsersBtn) {
            manageUsersBtn.remove();
        }

        // Highlight active page link/button
        nav.querySelectorAll("a").forEach((link) => {
            const linkFile = (link.getAttribute("href") || "").split("?")[0].toLowerCase();
            link.classList.toggle("active-nav", linkFile === currentPage);
        });
    }

    let actionsBox = header.querySelector("#lmsHeaderActions");
    if (!actionsBox) {
        actionsBox = document.createElement("div");
        actionsBox.id = "lmsHeaderActions";
        actionsBox.className = "header-actions";

        const existingBtn = header.querySelector(".login-btn");
        if (existingBtn) {
            existingBtn.replaceWith(actionsBox);
        } else {
            header.appendChild(actionsBox);
        }
    }

    if (user && user.id) {
        const label = user.full_name || user.email || `User #${user.id}`;
        const role = getUserRole(user);
        const roleTag =
            role === "admin"
                ? " (Admin)"
                : role === "instructor"
                    ? " (Instructor)"
                    : "";
        actionsBox.innerHTML = `
            <a href="profile.html" class="secondary-nav-btn" title="View Profile">${esc(label)}${roleTag}</a>
            <a href="#" id="lmsLogoutBtn" class="login-btn">Logout</a>
        `;
        document.getElementById("lmsLogoutBtn").addEventListener("click", (e) => {
            e.preventDefault();
            clearUserSession();
            if (currentPage !== "index.html") {
                window.location.href = "login.html";
            }
        });
    } else if (currentPage === "login.html") {
        const nextQuery = window.location.search || "";
        actionsBox.innerHTML = `<a href="signup.html${nextQuery}" class="login-btn">Sign Up</a>`;
    } else if (currentPage === "signup.html") {
        const nextQuery = window.location.search || "";
        actionsBox.innerHTML = `<a href="login.html${nextQuery}" class="login-btn">Login</a>`;
    } else {
        const isLanding = Boolean(document.querySelector(".hero"));
        actionsBox.innerHTML = `
            <a href="login.html" class="secondary-nav-btn">Login</a>
            <a href="signup.html" class="login-btn">${isLanding ? "Get Started" : "Sign Up"}</a>
        `;
    }
}

function showAuthPageAlert(message, type = "error") {
    const alertBox = document.getElementById("authAlert");
    if (!alertBox) return;
    alertBox.textContent = message;
    alertBox.className = `auth-alert ${type}`;
}

function clearAuthPageAlert() {
    const alertBox = document.getElementById("authAlert");
    if (!alertBox) return;
    alertBox.textContent = "";
    alertBox.className = "auth-alert";
}

function initAuthPages() {
    const loginForm = document.getElementById("loginPageForm");
    const signupForm = document.getElementById("signupPageForm");

    if (!loginForm && !signupForm) return;

    const existingUser = getStoredUser();
    if (existingUser && existingUser.id) {
        window.location.href = getSafeNextUrl();
        return;
    }

    const nextParam = new URLSearchParams(window.location.search).get("next");
    if (nextParam) {
        const switchSignup = document.getElementById("switchToSignup");
        const switchLogin = document.getElementById("switchToLogin");
        if (switchSignup) {
            switchSignup.href = `signup.html?next=${encodeURIComponent(nextParam)}`;
        }
        if (switchLogin) {
            switchLogin.href = `login.html?next=${encodeURIComponent(nextParam)}`;
        }
    }

    if (loginForm) {
        loginForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            clearAuthPageAlert();

            const email = document.getElementById("loginEmail").value.trim();
            const password = document.getElementById("loginPassword").value;
            const submitBtn = document.getElementById("loginSubmitBtn");

            if (!email || !password) {
                showAuthPageAlert("Please enter your email and password.");
                return;
            }

            submitBtn.disabled = true;
            try {
                const user = await apiRequest("/auth/login", "POST", { email, password });
                saveUserSession(user, true);
                showAuthPageAlert("Signed in successfully! Redirecting...", "success");
                setTimeout(() => {
                    window.location.href = getSafeNextUrl();
                }, 400);
            } catch (err) {
                showAuthPageAlert(err.message, "error");
            } finally {
                submitBtn.disabled = false;
            }
        });
    }

    if (signupForm) {
        signupForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            clearAuthPageAlert();

            const full_name = document.getElementById("signupName").value.trim();
            const email = document.getElementById("signupEmail").value.trim();
            const password = document.getElementById("signupPassword").value;
            const confirmPassword = document.getElementById("signupConfirmPassword").value;
            const submitBtn = document.getElementById("signupSubmitBtn");

            if (!full_name || !email || !password) {
                showAuthPageAlert("Please fill in all required fields.");
                return;
            }
            if (password.length < 6) {
                showAuthPageAlert("Password must be at least 6 characters.");
                return;
            }
            if (password !== confirmPassword) {
                showAuthPageAlert("Passwords do not match.");
                return;
            }

            submitBtn.disabled = true;
            try {
                const user = await apiRequest("/auth/register", "POST", {
                    full_name,
                    email,
                    password,
                });
                saveUserSession(user, true);
                showAuthPageAlert("Account created! Redirecting...", "success");
                setTimeout(() => {
                    window.location.href = getSafeNextUrl();
                }, 400);
            } catch (err) {
                showAuthPageAlert(err.message, "error");
            } finally {
                submitBtn.disabled = false;
            }
        });
    }
}

let sessionReadyResolve = null;
const sessionReadyPromise = new Promise((resolve) => {
    sessionReadyResolve = resolve;
});

function waitForVerifiedSession() {
    return sessionReadyPromise;
}

async function hydrateStoredSession() {
    const uid = getStoredUserId();
    if (!uid) {
        applyRoleVisibility(null, false);
        updateHeaderAuthUI(null);
        sessionReadyResolve(null);
        return;
    }

    // Apply authenticated state for stored session while verifying role with backend
    applyRoleVisibility(getStoredUser(), false);
    updateHeaderAuthUI(null);

    try {
        // Verify authoritative role status from backend DB before unlocking privileged UI
        const freshUser = await apiRequest(`/auth/users/${uid}`);
        saveUserSession(freshUser, true);
        sessionReadyResolve(freshUser);
    } catch (err) {
        if (String(err.message).includes("404") || String(err.message).includes("not found")) {
            clearUserSession();
            sessionReadyResolve(null);
            return;
        }
        sessionReadyResolve(getStoredUser());
    }
}

function updateLandingAuthCTAs(verifiedUser = null) {
    const user = verifiedUser || getStoredUser();
    const isAuthed = Boolean(user && user.id);

    const heroSecondary = document.getElementById("heroSecondaryCta");
    const bottomPrimary = document.getElementById("bottomPrimaryCta");
    const educatorLink = document.getElementById("educatorCtaLink");
    const footerAuth = document.getElementById("footerAuthLink");
    const footerSignup = document.getElementById("footerSignupLink");

    if (heroSecondary) {
        heroSecondary.textContent = isAuthed ? "Open My Dashboard" : "Create Free Account";
        heroSecondary.href = isAuthed ? "dashboard.html" : "signup.html";
    }
    if (bottomPrimary) {
        bottomPrimary.textContent = isAuthed ? "Open My Dashboard →" : "Get Started for Free →";
        bottomPrimary.href = isAuthed ? "dashboard.html" : "signup.html";
    }
    if (educatorLink) {
        if (verifiedUser && canCreateCourses(verifiedUser)) {
            educatorLink.textContent = "Create a New Course →";
            educatorLink.href = "course-form.html";
        } else if (isAuthed) {
            educatorLink.textContent = "Go to Dashboard →";
            educatorLink.href = "dashboard.html";
        } else {
            educatorLink.textContent = "Sign In to Manage →";
            educatorLink.href = "login.html";
        }
    }
    if (footerAuth) {
        footerAuth.textContent = isAuthed ? "Dashboard" : "Login";
        footerAuth.href = isAuthed ? "dashboard.html" : "login.html";
    }
    if (footerSignup) {
        footerSignup.textContent = isAuthed ? "My Profile" : "Sign Up";
        footerSignup.href = isAuthed ? "profile.html" : "signup.html";
    }
}

async function hydrateLandingCourses() {
    const landingGrid = document.querySelector("section.courses#courses .course-grid");
    if (!landingGrid) return;

    try {
        const courses = await apiRequest("/courses");
        if (!Array.isArray(courses) || courses.length === 0) return;

        const countEl = document.getElementById("heroCourseCount");
        if (countEl) {
            countEl.textContent = `${courses.length}`;
        }

        const icons = ["💻", "🐍", "🎨", "📚", "🚀", "🧠", "☁️", "🗄️", "⚽"];
        const categoryBar = document.getElementById("landingCategoryBar");
        const categories = [
            "All",
            ...Array.from(
                new Set(courses.map((c) => (c.category || "General").trim()).filter(Boolean))
            ),
        ];

        let selectedCategory = "All";

        function renderFeaturedGrid() {
            const visible =
                selectedCategory === "All"
                    ? courses.slice(0, 6)
                    : courses
                          .filter(
                              (c) =>
                                  (c.category || "General").trim().toLowerCase() ===
                                  selectedCategory.toLowerCase()
                          )
                          .slice(0, 6);

            landingGrid.innerHTML = visible
                .map(
                    (course) => `
                    <div class="course-card">
                        <div class="course-card-thumb">
                            <img src="${esc(getCourseCoverImage(course))}" alt="${esc(course.title)}" loading="lazy">
                            <span class="course-card-thumb-badge">${esc(course.category || "General")}</span>
                        </div>
                        <h3>${esc(course.title)}</h3>
                        ${renderCourseRatingBadge(course)}
                        <p>${esc(course.description)}</p>
                        <p style="font-size:14px;margin-bottom:15px;"><strong>Instructor:</strong> ${esc(course.instructor_name || "Unassigned")}</p>
                        <a href="course-details.html?id=${course.id}">View Course →</a>
                    </div>
                `
                )
                .join("");

            if (categoryBar) {
                categoryBar.querySelectorAll(".category-filter-pill").forEach((btn) => {
                    btn.classList.toggle("active", btn.dataset.cat === selectedCategory);
                });
            }
        }

        if (categoryBar && categories.length > 1) {
            categoryBar.innerHTML = categories
                .map(
                    (cat) =>
                        `<button type="button" class="category-filter-pill${cat === "All" ? " active" : ""}" data-cat="${esc(cat)}">${esc(cat)}</button>`
                )
                .join("");

            categoryBar.querySelectorAll(".category-filter-pill").forEach((btn) => {
                btn.addEventListener("click", () => {
                    selectedCategory = btn.dataset.cat;
                    renderFeaturedGrid();
                });
            });
        }

        renderFeaturedGrid();
    } catch (_) {
        // Keep static showcase cards if backend is unreachable
    }
}

window.getCourseCoverImage = getCourseCoverImage;
window.renderStarsString = renderStarsString;
window.renderCourseRatingBadge = renderCourseRatingBadge;
window.getUserRole = getUserRole;
window.canCreateCourses = canCreateCourses;
window.isAdminUser = isAdminUser;
window.canManageCourse = canManageCourse;
window.waitForVerifiedSession = waitForVerifiedSession;

window.addEventListener("lms:auth-changed", (e) => {
    updateLandingAuthCTAs(e.detail);
});

updateLandingAuthCTAs(null);
hydrateStoredSession();
initAuthPages();
hydrateLandingCourses();
