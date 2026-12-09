// Shared API client, HTML escaping, and authentication/session manager
// Loaded on index.html, login.html, signup.html, dashboard.html, course-details.html, and course-form.html

const isLocalStaticServer =
    !window.location.protocol.startsWith("http") ||
    ["5500", "5501", "3000", "5173"].includes(window.location.port);

const API_BASE_URL = isLocalStaticServer ? "http://127.0.0.1:8000" : "";

function esc(value) {
    const div = document.createElement("div");
    div.textContent = value ?? "";
    return div.innerHTML;
}

async function apiRequest(path, method = "GET", body = null) {
    const options = {
        method,
        headers: { "Content-Type": "application/json" },
    };
    if (body !== null) {
        options.body = JSON.stringify(body);
    }

    const response = await fetch(`${API_BASE_URL}${path}`, options);
    const data =
        response.status === 204
            ? null
            : await response.json().catch(() => null);

    if (!response.ok) {
        const detail = data && data.detail;
        const errMsg =
            typeof detail === "string"
                ? detail
                : Array.isArray(detail) && detail.length > 0
                    ? detail.map((item) => item.msg).join(", ")
                    : `Request failed (${response.status})`;
        throw new Error(errMsg);
    }

    return data;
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
    return uid ? { id: uid, full_name: "", email: "" } : null;
}

function saveUserSession(userObj) {
    localStorage.setItem("user_id", String(userObj.id));
    localStorage.setItem("user", JSON.stringify(userObj));
    updateHeaderAuthUI();
    window.dispatchEvent(new CustomEvent("lms:auth-changed", { detail: userObj }));
}

function clearUserSession() {
    localStorage.removeItem("user_id");
    localStorage.removeItem("user");
    updateHeaderAuthUI();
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

function updateHeaderAuthUI() {
    const header = document.querySelector("header");
    if (!header) return;

    const nav = header.querySelector("nav");
    if (nav && !nav.querySelector('a[href="course-form.html"]')) {
        const createLink = document.createElement("a");
        createLink.href = "course-form.html";
        createLink.textContent = "Create Course";
        nav.appendChild(createLink);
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

    const user = getStoredUser();
    const currentPage = (window.location.pathname.split("/").pop() || "index.html").toLowerCase();

    if (user && user.id) {
        const label = user.full_name || user.email || `User #${user.id}`;
        actionsBox.innerHTML = `<a href="#" id="lmsLogoutBtn" class="login-btn">${esc(label)} · Logout</a>`;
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
                saveUserSession(user);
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
                saveUserSession(user);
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

async function hydrateStoredSession() {
    const uid = getStoredUserId();
    updateHeaderAuthUI();
    if (!uid) return;

    try {
        const freshUser = await apiRequest(`/auth/users/${uid}`);
        saveUserSession(freshUser);
    } catch (err) {
        if (String(err.message).includes("404") || String(err.message).includes("not found")) {
            clearUserSession();
        }
    }
}

async function hydrateLandingCourses() {
    const landingGrid = document.querySelector("section.courses#courses .course-grid");
    if (!landingGrid) return;

    try {
        const courses = await apiRequest("/courses");
        if (!Array.isArray(courses) || courses.length === 0) return;

        const icons = ["💻", "🐍", "🎨", "📚", "🚀", "🧠"];
        landingGrid.innerHTML = courses
            .slice(0, 6)
            .map(
                (course, idx) => `
                <div class="course-card">
                    <div class="course-icon">${icons[idx % icons.length]}</div>
                    <h3>${esc(course.title)}</h3>
                    <p>${esc(course.description)}</p>
                    <a href="course-details.html?id=${course.id}">View Course →</a>
                </div>
            `
            )
            .join("");
    } catch (_) {
        // Keep static showcase cards if backend is unreachable
    }
}

hydrateStoredSession();
initAuthPages();
hydrateLandingCourses();
