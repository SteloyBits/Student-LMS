const courseId = Number(new URLSearchParams(window.location.search).get("id"));
const courseTitleEl = document.getElementById("courseTitle");
const courseDescriptionEl = document.getElementById("courseDescription");
const progressBarEl = document.getElementById("progressBar");
const progressTextEl = document.getElementById("progressText");
const materialsList = document.getElementById("materialsList");
const backNavLink = document.getElementById("backNavLink");

function updateBackLink(isLoggedIn) {
    if (!backNavLink) return;
    if (isLoggedIn) {
        backNavLink.href = "dashboard.html";
        backNavLink.textContent = "← Back to Dashboard";
    } else if (courseId) {
        backNavLink.href = "course-details.html";
        backNavLink.textContent = "← Back to Courses";
    } else {
        backNavLink.href = "index.html";
        backNavLink.textContent = "← Back to Home";
    }
}

let currentCourse = null;
let currentMaterials = [];
let completedMaterialIds = new Set();
let isEnrolled = false;

function setProgressUI(percent, subtitle = null) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    if (progressBarEl) {
        progressBarEl.style.width = `${clamped}%`;
    }
    if (progressTextEl) {
        progressTextEl.textContent = subtitle || `${clamped}% Completed`;
    }
}

function renderCatalogCard(c, userId, enrollMap) {
    const isCourseEnrolled = enrollMap.has(c.id);
    const pct = isCourseEnrolled ? enrollMap.get(c.id) : 0;

    const progressBlock =
        userId && isCourseEnrolled
            ? `
                <div class="progress-bar">
                    <div class="progress" style="width:${pct}%"></div>
                </div>
                <p>${pct}% completed · Enrolled</p>
              `
            : "";

    const actionHtml = !userId
        ? `<button type="button" onclick="window.location.href='course-details.html?id=${c.id}'">Open Course</button>`
        : isCourseEnrolled
            ? `<button type="button" onclick="window.location.href='course-details.html?id=${c.id}'">Continue Learning</button>`
            : `<button type="button" onclick="enrollFromCatalog(${c.id})">Enroll Now</button>
               <button type="button" onclick="window.location.href='course-details.html?id=${c.id}'" style="background:#e2e8f0;color:#1e293b;margin-left:8px;">View Details</button>`;

    return `
        <div class="course-card">
            <div class="course-card-thumb">
                <img src="${esc(getCourseCoverImage(c))}" alt="${esc(c.title)}" loading="lazy">
                <span class="course-card-thumb-badge">${esc(c.category || "General")}</span>
            </div>
            <h3>${esc(c.title)}</h3>
            <p>${esc(c.description)}</p>
            <p><strong>Instructor:</strong> ${esc(c.instructor_name || "Unassigned")}</p>
            ${progressBlock}
            <div>${actionHtml}</div>
        </div>
    `;
}

function removeOtherCoursesSection() {
    const existingOther = document.getElementById("otherCoursesSection");
    if (existingOther) {
        existingOther.remove();
    }
}

async function enrollFromCatalog(targetCourseId) {
    const user = await ensureAuthenticated();
    if (!user) return;

    try {
        await apiRequest("/enrollments", "POST", {
            user_id: user.id,
            course_id: targetCourseId,
        });
        window.location.href = `course-details.html?id=${targetCourseId}`;
    } catch (err) {
        alert(err.message);
    }
}

async function loadCourseCatalog() {
    courseTitleEl.textContent = "Courses";
    courseDescriptionEl.textContent =
        "Continue your enrolled courses or explore new subjects below.";

    const topSection = materialsList.closest("section.add-course");
    const sectionHeading = materialsList.previousElementSibling;

    try {
        const verifiedUser = await waitForVerifiedSession();
        const userId = verifiedUser ? verifiedUser.id : null;
        updateBackLink(Boolean(userId));
        const [courses, enrolled] = await Promise.all([
            apiRequest("/courses"),
            userId ? apiRequest(`/users/${userId}/enrollments`).catch(() => []) : Promise.resolve([]),
        ]);

        const enrollMap = new Map(
            (enrolled || []).map((item) => [item.id, Number(item.percent) || 0])
        );

        const avg = enrolled.length
            ? Math.round(
                  enrolled.reduce((s, c) => s + (Number(c.percent) || 0), 0) /
                      enrolled.length
              )
            : 0;
        setProgressUI(
            avg,
            enrolled.length
                ? `${avg}% Overall Progress (${enrolled.length} enrolled)`
                : "Enroll in a course below to start tracking your progress"
        );

        if (!courses.length) {
            removeOtherCoursesSection();
            if (sectionHeading && sectionHeading.tagName === "H2") {
                sectionHeading.textContent = "Courses Catalog";
            }
            const createPrompt = canCreateCourses(verifiedUser)
                ? ` <a href="course-form.html" style="color:#6366f1;font-weight:bold;">Create the first course →</a>`
                : "";
            materialsList.innerHTML = `<p style="color:#64748b;">No courses available yet.${createPrompt}</p>`;
            return;
        }

        // Visitor view: single catalog section with all courses
        if (!userId) {
            removeOtherCoursesSection();
            courseTitleEl.textContent = "All Available Courses";
            courseDescriptionEl.textContent =
                "Browse our courses below. Sign in to enroll and track your progress.";
            if (sectionHeading && sectionHeading.tagName === "H2") {
                sectionHeading.textContent = "Courses Catalog";
            }
            materialsList.innerHTML = `
                <div class="course-grid">
                    ${courses.map((c) => renderCatalogCard(c, null, enrollMap)).join("")}
                </div>
            `;
            return;
        }

        // Logged-in view: Top section = Enrolled Courses ONLY; Bottom section = Other Courses
        const enrolledCourses = courses.filter((c) => enrollMap.has(c.id));
        const otherCourses = courses.filter((c) => !enrollMap.has(c.id));

        if (sectionHeading && sectionHeading.tagName === "H2") {
            sectionHeading.textContent = "My Enrolled Courses";
        }

        materialsList.innerHTML = enrolledCourses.length
            ? `<div class="course-grid">
                   ${enrolledCourses.map((c) => renderCatalogCard(c, userId, enrollMap)).join("")}
               </div>`
            : `<p style="color:#64748b;">You are not enrolled in any courses yet. Choose from the courses below to get started!</p>`;

        let otherSection = document.getElementById("otherCoursesSection");
        if (!otherSection && topSection && topSection.parentNode) {
            otherSection = document.createElement("section");
            otherSection.id = "otherCoursesSection";
            otherSection.className = "add-course";
            topSection.insertAdjacentElement("afterend", otherSection);
        }

        if (otherSection) {
            otherSection.innerHTML = `
                <h2>Other Available Courses</h2>
                ${
                    otherCourses.length
                        ? `<div class="course-grid">
                               ${otherCourses.map((c) => renderCatalogCard(c, userId, enrollMap)).join("")}
                           </div>`
                        : `<p style="color:#64748b;">You are enrolled in every available course!</p>`
                }
            `;
        }
    } catch (err) {
        removeOtherCoursesSection();
        materialsList.innerHTML = `<p style="color:#dc2626;">Failed to load courses: ${esc(err.message)}</p>`;
    }
}

async function loadCourseDetails() {
    if (!courseId) {
        await loadCourseCatalog();
        return;
    }

    removeOtherCoursesSection();

    try {
        const verifiedUser = await waitForVerifiedSession();
        const userId = verifiedUser ? verifiedUser.id : null;
        updateBackLink(Boolean(userId));
        const [course, materials, enrollments, progressRows] = await Promise.all([
            apiRequest(`/courses/${courseId}`),
            apiRequest(`/courses/${courseId}/materials`),
            userId ? apiRequest(`/users/${userId}/enrollments`).catch(() => []) : Promise.resolve([]),
            userId
                ? apiRequest(`/courses/${courseId}/progress?user_id=${userId}`).catch(() => [])
                : Promise.resolve([]),
        ]);

        currentCourse = course;
        currentMaterials = materials || [];
        isEnrolled = (enrollments || []).some((item) => item.id === courseId);
        completedMaterialIds = new Set(
            (progressRows || [])
                .filter((row) => row.is_completed)
                .map((row) => row.material_id)
        );

        renderCourseHeader(verifiedUser);
        renderMaterials(verifiedUser);
        updateCourseProgress();
    } catch (err) {
        courseTitleEl.textContent = "Course Not Found";
        courseDescriptionEl.textContent = "";
        setProgressUI(0);
        materialsList.innerHTML = `<p style="color:#64748b;">Please return to the <a href="dashboard.html" style="color:#6366f1;">dashboard</a> and select a valid course.</p>`;
    }
}

function renderCourseHeader(verifiedUser) {
    courseTitleEl.textContent = currentCourse.title;

    const canManage = canManageCourse(currentCourse, verifiedUser);
    const categoryBadge = currentCourse.category
        ? `<span style="display:inline-block;background:#e0e7ff;color:#4338ca;padding:4px 10px;border-radius:999px;font-size:13px;font-weight:bold;margin-right:10px;">${esc(currentCourse.category)}</span>`
        : "";
    const instructorBadge = `<span style="display:inline-block;background:#f1f5f9;color:#334155;padding:4px 12px;border-radius:999px;font-size:13px;font-weight:bold;">Instructor: ${esc(currentCourse.instructor_name || "Unassigned")}</span>`;

    let controlsHtml = "";
    if (canManage) {
        controlsHtml += `
            <div style="margin-top:16px;display:flex;flex-wrap:wrap;gap:10px;">
                <a href="course-form.html?id=${currentCourse.id}" class="primary-btn" style="display:inline-block;font-size:14px;padding:9px 16px;">Edit Course</a>
                <button type="button" onclick="handleDeleteCourse()" style="background:#fee2e2;color:#b91c1c;border:none;padding:9px 16px;border-radius:8px;cursor:pointer;font-weight:bold;">Delete Course</button>
            </div>
        `;
    } else if (isEnrolled) {
        controlsHtml = `
            <div style="margin-top:16px;">
                <span style="color:#16a34a;font-weight:bold;margin-right:12px;">✓ Enrolled</span>
                <button type="button" onclick="handleUnenroll()" style="background:#fee2e2;color:#b91c1c;border:none;padding:8px 14px;border-radius:8px;cursor:pointer;font-weight:bold;">Unenroll</button>
            </div>
        `;
    } else {
        controlsHtml = `
            <div style="margin-top:16px;">
                <button type="button" onclick="handleEnroll()" class="primary-btn" style="border:none;cursor:pointer;font-size:14px;">Enroll in Course</button>
            </div>
        `;
    }

    courseDescriptionEl.innerHTML = `
        <div style="margin-bottom:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">${categoryBadge}${instructorBadge}</div>
        <div>${esc(currentCourse.description)}</div>
        ${controlsHtml}
    `;
}

function renderMaterials(verifiedUser) {
    const canManage = canManageCourse(currentCourse, verifiedUser);
    const viewerRole = getUserRole(verifiedUser);
    const isExemptFromLocks = viewerRole === "instructor" || viewerRole === "admin";
    let html = "";

    if (!currentMaterials.length) {
        html += `<p style="color:#64748b;margin-bottom:20px;">No learning materials have been added to this course yet.</p>`;
    } else {
        if (viewerRole === "user") {
            html += `<p style="color:#475569;margin-bottom:16px;font-size:14px;">Complete each material in order to unlock the next step.</p>`;
        }

        html += `<div class="course-grid" style="margin-bottom:25px;">`;
        let allPrecedingCompleted = true;

        currentMaterials.forEach((material, idx) => {
            const completed = completedMaterialIds.has(material.id);
            const isLocked =
                !isExemptFromLocks &&
                (Boolean(material.is_locked) || (idx > 0 && !allPrecedingCompleted));

            const prevMaterial = idx > 0 ? currentMaterials[idx - 1] : null;

            const hasExternalLink =
                !isLocked &&
                material.resource_url &&
                (material.resource_url.startsWith("http://") ||
                    material.resource_url.startsWith("https://"));

            let linkHtml = "";
            if (isLocked) {
                linkHtml = `<p class="material-locked-label">🔒 Locked ${esc(material.material_type)}</p>`;
            } else if (hasExternalLink) {
                linkHtml = `<p><a href="${esc(material.resource_url)}" target="_blank" rel="noopener noreferrer">Open ${esc(material.material_type)} ↗</a></p>`;
            } else {
                linkHtml = `<p><strong>Resource:</strong> ${esc(material.material_type)} Lesson</p>`;
            }

            let statusHtml = "";
            if (isLocked) {
                const prereqText = prevMaterial
                    ? `Complete Step ${idx} ("${esc(prevMaterial.title)}") to unlock`
                    : "Complete the previous material to unlock";
                statusHtml = `<p class="material-prereq-hint">${prereqText}</p>`;
            } else {
                statusHtml = `<p>${completed ? "Completed ✅" : "Unlocked · Not Completed"}</p>`;
            }

            const deleteBtnHtml = canManage
                ? `<button type="button" onclick="handleDeleteMaterial(${material.id})" style="background:#fee2e2;color:#b91c1c;margin-left:8px;">Remove</button>`
                : "";

            const actionBtnHtml = isLocked
                ? `<button type="button" class="btn-material-locked" disabled title="Complete the previous material first">🔒 Locked</button>`
                : `<button type="button" onclick="toggleMaterial(${material.id}, ${!completed})">
                       ${completed ? "Completed (Undo)" : "Mark as Completed"}
                   </button>`;

            html += `
                <div class="course-card${isLocked ? " material-card-locked" : ""}">
                    <div class="material-step-row">
                        <span class="material-step-badge">Step ${idx + 1}</span>
                        <span class="material-type-pill">${esc(material.material_type)}</span>
                    </div>
                    <h3>${esc(material.title)}</h3>
                    ${linkHtml}
                    ${statusHtml}
                    <div>
                        ${actionBtnHtml}
                        ${deleteBtnHtml}
                    </div>
                </div>
            `;

            if (!completed) {
                allPrecedingCompleted = false;
            }
        });
        html += `</div>`;
    }

    if (canManage) {
        html += `
            <div style="border-top:1px solid #e2e8f0;padding-top:24px;margin-top:10px;">
                <h3 style="margin-bottom:14px;">Add Learning Material</h3>
                <form id="addMaterialForm">
                    <input type="text" id="newMatTitle" placeholder="Material Title" required maxlength="150">
                    <select id="newMatType" required style="padding:14px;border:1px solid #ddd;border-radius:8px;font-family:Arial,sans-serif;">
                        <option value="Document">Document</option>
                        <option value="Video">Video</option>
                        <option value="Quiz">Quiz</option>
                        <option value="Assignment">Assignment</option>
                    </select>
                    <input type="url" id="newMatUrl" placeholder="Resource URL (https://...)" required maxlength="500">
                    <button type="submit" class="primary-btn">Add Material</button>
                </form>
                <p id="materialFeedback" style="margin-top:12px;"></p>
            </div>
        `;
    }

    materialsList.innerHTML = html;

    const addMaterialForm = document.getElementById("addMaterialForm");
    if (addMaterialForm) {
        addMaterialForm.addEventListener("submit", handleAddMaterial);
    }
}

function updateCourseProgress() {
    const total = currentMaterials.length;
    if (total === 0) {
        setProgressUI(0, "0% Completed (0 materials)");
        return;
    }

    const completedCount = currentMaterials.filter((m) =>
        completedMaterialIds.has(m.id)
    ).length;
    const percent = Math.round((completedCount / total) * 100);
    setProgressUI(percent, `${percent}% Completed (${completedCount}/${total} materials)`);
}

async function handleEnroll() {
    const user = await ensureAuthenticated();
    if (!user) return;

    try {
        await apiRequest("/enrollments", "POST", {
            user_id: user.id,
            course_id: courseId,
        });
        await loadCourseDetails();
    } catch (err) {
        alert(err.message);
    }
}

async function handleUnenroll() {
    const user = await ensureAuthenticated();
    if (!user) return;

    try {
        await apiRequest(`/users/${user.id}/enrollments/${courseId}`, "DELETE");
        await loadCourseDetails();
    } catch (err) {
        alert(err.message);
    }
}

async function toggleMaterial(materialId, markCompleted) {
    const user = await ensureAuthenticated();
    if (!user) return;

    try {
        if (!isEnrolled && currentCourse.instructor_id !== user.id) {
            await apiRequest("/enrollments", "POST", {
                user_id: user.id,
                course_id: courseId,
            });
        }

        await apiRequest(
            `/courses/${courseId}/materials/${materialId}/progress`,
            "PUT",
            {
                user_id: user.id,
                is_completed: markCompleted,
            }
        );

        await loadCourseDetails();
    } catch (err) {
        alert(err.message);
    }
}

async function handleAddMaterial(event) {
    event.preventDefault();
    const feedback = document.getElementById("materialFeedback");
    try {
        await apiRequest(`/courses/${courseId}/materials`, "POST", {
            title: document.getElementById("newMatTitle").value.trim(),
            material_type: document.getElementById("newMatType").value,
            resource_url: document.getElementById("newMatUrl").value.trim(),
        });
        await loadCourseDetails();
    } catch (err) {
        if (feedback) {
            feedback.textContent = err.message;
            feedback.style.color = "#dc2626";
        }
    }
}

async function handleDeleteMaterial(materialId) {
    try {
        await apiRequest(`/courses/${courseId}/materials/${materialId}`, "DELETE");
        await loadCourseDetails();
    } catch (err) {
        alert(err.message);
    }
}

async function handleDeleteCourse() {
    if (!confirm("Delete this course and all of its materials?")) return;
    try {
        await apiRequest(`/courses/${courseId}`, "DELETE");
        window.location.href = "dashboard.html";
    } catch (err) {
        alert(err.message);
    }
}

window.enrollFromCatalog = enrollFromCatalog;
window.handleEnroll = handleEnroll;
window.handleUnenroll = handleUnenroll;
window.toggleMaterial = toggleMaterial;
window.handleDeleteMaterial = handleDeleteMaterial;
window.handleDeleteCourse = handleDeleteCourse;

window.addEventListener("lms:auth-changed", () => {
    loadCourseDetails();
});

loadCourseDetails();
