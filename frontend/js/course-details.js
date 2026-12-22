const courseId = Number(new URLSearchParams(window.location.search).get("id"));
const courseTitleEl = document.getElementById("courseTitle");
const courseDescriptionEl = document.getElementById("courseDescription");
const progressBarEl = document.getElementById("progressBar");
const progressTextEl = document.getElementById("progressText");
const materialsList = document.getElementById("materialsList");
const backNavLink = document.getElementById("backNavLink");
const reviewsSection = document.getElementById("reviewsSection");
const reviewsContainer = document.getElementById("reviewsContainer");

const STAR_LABELS = {
    1: "1 Star — Needs Improvement",
    2: "2 Stars — Fair",
    3: "3 Stars — Good",
    4: "4 Stars — Very Good",
    5: "5 Stars — Excellent",
};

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
let currentReviewSummary = null;
let selectedStarRating = 0;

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
            ${renderCourseRatingBadge(c)}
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
    if (reviewsSection) {
        reviewsSection.style.display = "none";
    }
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
        const [course, materials, enrollments, progressRows, reviewSummary] = await Promise.all([
            apiRequest(`/courses/${courseId}`),
            apiRequest(`/courses/${courseId}/materials`),
            userId ? apiRequest(`/users/${userId}/enrollments`).catch(() => []) : Promise.resolve([]),
            userId
                ? apiRequest(`/courses/${courseId}/progress?user_id=${userId}`).catch(() => [])
                : Promise.resolve([]),
            apiRequest(`/courses/${courseId}/reviews`).catch(() => ({
                course_id: courseId,
                average_rating: 0,
                review_count: 0,
                rating_distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
                reviews: [],
            })),
        ]);

        currentCourse = course;
        currentMaterials = materials || [];
        currentReviewSummary = reviewSummary;
        isEnrolled = (enrollments || []).some((item) => item.id === courseId);
        completedMaterialIds = new Set(
            (progressRows || [])
                .filter((row) => row.is_completed)
                .map((row) => row.material_id)
        );

        renderCourseHeader(verifiedUser);
        renderMaterials(verifiedUser);
        updateCourseProgress();
        renderReviewsSection(verifiedUser);
    } catch (err) {
        if (reviewsSection) {
            reviewsSection.style.display = "none";
        }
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
    const revCount = Number(currentCourse.review_count) || 0;
    const revAvg = Number(currentCourse.average_rating) || 0;
    const ratingHeaderPill = revCount > 0
        ? `<a href="#reviewsSection" class="course-header-rating-pill"><span class="rating-stars">${renderStarsString(revAvg)}</span> <strong>${revAvg.toFixed(1)}</strong> (${revCount} ${revCount === 1 ? "review" : "reviews"})</a>`
        : `<a href="#reviewsSection" class="course-header-rating-pill is-unrated">☆ No reviews yet</a>`;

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
        <div style="margin-bottom:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">${categoryBadge}${instructorBadge}${ratingHeaderPill}</div>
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

function getInitials(name) {
    const parts = String(name || "Learner")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (!parts.length) return "L";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatReviewDate(isoStr) {
    if (!isoStr) return "Recently";
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return "Recently";
    return dt.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
    });
}

function renderReviewsSection(verifiedUser) {
    if (!reviewsSection || !reviewsContainer || !currentCourse) return;
    reviewsSection.style.display = "block";

    const summary = currentReviewSummary || {
        average_rating: 0,
        review_count: 0,
        rating_distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
        reviews: [],
    };
    const count = Number(summary.review_count) || 0;
    const avg = Number(summary.average_rating) || 0;
    const dist = summary.rating_distribution || {};
    const reviews = Array.isArray(summary.reviews) ? summary.reviews : [];

    const userId = verifiedUser ? Number(verifiedUser.id) : null;
    const isAdmin = isAdminUser(verifiedUser);
    const isCourseOwner =
        userId !== null && Number(currentCourse.instructor_id) === userId;
    const myReview = userId
        ? reviews.find((r) => Number(r.user_id) === userId) || null
        : null;

    selectedStarRating = myReview ? Number(myReview.rating) : 0;

    const distRowsHtml = [5, 4, 3, 2, 1]
        .map((star) => {
            const starCount = Number(dist[star] ?? dist[String(star)]) || 0;
            const pct = count > 0 ? Math.round((starCount / count) * 100) : 0;
            return `
                <div class="rating-dist-row">
                    <span class="rating-dist-label">${star} ★</span>
                    <div class="rating-dist-bar">
                        <div class="rating-dist-fill" style="width: ${pct}%"></div>
                    </div>
                    <span class="rating-dist-count">${starCount}</span>
                </div>
            `;
        })
        .join("");

    let composerHtml = "";
    if (!userId) {
        const nextParam = encodeURIComponent(`course-details.html?id=${courseId}`);
        composerHtml = `
            <div class="review-composer-callout">
                <h3>Share Your Feedback</h3>
                <p><a href="login.html?next=${nextParam}">Sign in</a> and enroll in this course to rate it and write a review.</p>
            </div>
        `;
    } else if (isCourseOwner) {
        composerHtml = `
            <div class="review-composer-callout">
                <h3>Instructor View</h3>
                <p>You are the instructor for this course. Enrolled learners can rate and review your course below.</p>
            </div>
        `;
    } else if (!isEnrolled && !isAdmin) {
        composerHtml = `
            <div class="review-composer-callout">
                <h3>Want to Rate This Course?</h3>
                <p>Enroll in this course to unlock the 1–5 star rating selector and share your learning experience.</p>
                <button type="button" onclick="handleEnroll()" class="primary-btn" style="border:none;cursor:pointer;font-size:14px;margin-top:8px;">Enroll to Review</button>
            </div>
        `;
    } else {
        const existingComment = myReview && myReview.comment ? myReview.comment : "";
        const starBtns = [1, 2, 3, 4, 5]
            .map(
                (star) => `
                <button
                    type="button"
                    class="star-picker-btn${star <= selectedStarRating ? " active" : ""}"
                    data-star="${star}"
                    aria-label="Rate ${star} out of 5 stars"
                >★</button>
            `
            )
            .join("");

        composerHtml = `
            <form id="courseReviewForm" class="review-composer-form">
                <h3>${myReview ? "Update Your Review" : "Rate & Review This Course"}</h3>
                <div class="star-picker-wrap">
                    <div class="star-picker" id="starPickerGroup" role="radiogroup" aria-label="Course star rating">
                        ${starBtns}
                    </div>
                    <span class="star-picker-status" id="starPickerStatus">
                        ${selectedStarRating ? STAR_LABELS[selectedStarRating] : "Select a star rating (1–5)"}
                    </span>
                </div>
                <textarea
                    id="reviewCommentInput"
                    rows="3"
                    maxlength="600"
                    placeholder="What stood out about the lessons, pacing, or projects? (Optional, max 600 chars)"
                >${esc(existingComment)}</textarea>
                <div class="review-form-actions">
                    <button type="submit" id="reviewSubmitBtn" class="primary-btn" style="border:none;cursor:pointer;font-size:14px;">
                        ${myReview ? "Update Review" : "Submit Review"}
                    </button>
                    ${
                        myReview
                            ? `<button type="button" id="deleteMyReviewBtn" class="btn-review-delete">Delete My Review</button>`
                            : ""
                    }
                </div>
                <p id="reviewFormFeedback" class="review-form-feedback"></p>
            </form>
        `;
    }

    const reviewsFeedHtml = reviews.length
        ? `<div class="reviews-feed">
               ${reviews
                   .map((rev) => {
                       const isMine = userId !== null && Number(rev.user_id) === userId;
                       const canRemove = isMine || isAdmin;
                       return `
                           <article class="review-item-card${isMine ? " is-own-review" : ""}">
                               <div class="review-item-header">
                                   <div class="review-author-block">
                                       <div class="review-avatar">${esc(getInitials(rev.reviewer_name))}</div>
                                       <div>
                                           <div class="review-author-name">
                                               ${esc(rev.reviewer_name || "Learner")}
                                               ${isMine ? '<span class="review-you-pill">You</span>' : ""}
                                           </div>
                                           <div class="review-date">${esc(formatReviewDate(rev.updated_at || rev.created_at))}</div>
                                       </div>
                                   </div>
                                   <div class="review-item-rating">
                                       <span class="rating-stars">${renderStarsString(rev.rating)}</span>
                                       <strong>${Number(rev.rating).toFixed(1)}</strong>
                                   </div>
                               </div>
                               ${
                                   rev.comment
                                       ? `<p class="review-item-comment">${esc(rev.comment)}</p>`
                                       : `<p class="review-item-comment is-empty">Rated ${rev.rating} out of 5 stars</p>`
                               }
                               ${
                                   canRemove
                                       ? `<div class="review-item-footer">
                                              <button type="button" class="btn-review-inline-delete" onclick="handleDeleteReview(${rev.id})">Delete</button>
                                          </div>`
                                       : ""
                               }
                           </article>
                       `;
                   })
                   .join("")}
           </div>`
        : `<p class="reviews-empty-state">No learner reviews yet. Be the first to rate this course!</p>`;

    reviewsContainer.innerHTML = `
        <div class="reviews-overview-grid">
            <div class="reviews-summary-box">
                <div class="reviews-score-column">
                    <div class="reviews-big-score">${count > 0 ? avg.toFixed(1) : "—"}</div>
                    <div class="rating-stars reviews-big-stars">${renderStarsString(avg)}</div>
                    <div class="reviews-total-caption">
                        ${count === 0 ? "No ratings yet" : `${count} ${count === 1 ? "rating" : "ratings"}`}
                    </div>
                </div>
                <div class="reviews-dist-column">
                    ${distRowsHtml}
                </div>
            </div>
            <div class="reviews-composer-box">
                ${composerHtml}
            </div>
        </div>
        ${reviewsFeedHtml}
    `;

    wireReviewComposerInteractions();
}

function wireReviewComposerInteractions() {
    const pickerGroup = document.getElementById("starPickerGroup");
    const statusEl = document.getElementById("starPickerStatus");
    const reviewForm = document.getElementById("courseReviewForm");
    const deleteMyBtn = document.getElementById("deleteMyReviewBtn");

    if (pickerGroup) {
        const starButtons = Array.from(pickerGroup.querySelectorAll(".star-picker-btn"));
        const paintStars = (activeRating) => {
            starButtons.forEach((btn) => {
                const starVal = Number(btn.dataset.star);
                btn.classList.toggle("active", starVal <= activeRating);
            });
            if (statusEl) {
                statusEl.textContent = activeRating
                    ? STAR_LABELS[activeRating]
                    : "Select a star rating (1–5)";
            }
        };

        starButtons.forEach((btn) => {
            btn.addEventListener("mouseenter", () => {
                paintStars(Number(btn.dataset.star));
            });
            btn.addEventListener("click", () => {
                selectedStarRating = Number(btn.dataset.star);
                paintStars(selectedStarRating);
            });
        });

        pickerGroup.addEventListener("mouseleave", () => {
            paintStars(selectedStarRating);
        });
    }

    if (reviewForm) {
        reviewForm.addEventListener("submit", handleReviewSubmit);
    }
    if (deleteMyBtn) {
        deleteMyBtn.addEventListener("click", handleDeleteOwnReview);
    }
}

async function refreshReviewsAndCourseMeta() {
    const verifiedUser = await waitForVerifiedSession();
    const [updatedCourse, updatedSummary] = await Promise.all([
        apiRequest(`/courses/${courseId}`),
        apiRequest(`/courses/${courseId}/reviews`),
    ]);
    currentCourse = updatedCourse;
    currentReviewSummary = updatedSummary;
    renderCourseHeader(verifiedUser);
    renderReviewsSection(verifiedUser);
}

async function handleReviewSubmit(event) {
    event.preventDefault();
    const feedbackEl = document.getElementById("reviewFormFeedback");
    const submitBtn = document.getElementById("reviewSubmitBtn");
    const commentInput = document.getElementById("reviewCommentInput");

    if (!selectedStarRating || selectedStarRating < 1 || selectedStarRating > 5) {
        if (feedbackEl) {
            feedbackEl.textContent = "Please click a star (1 to 5) before submitting your review.";
            feedbackEl.style.color = "#dc2626";
        }
        return;
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
        await apiRequest(`/courses/${courseId}/reviews`, "POST", {
            rating: selectedStarRating,
            comment: commentInput ? commentInput.value.trim() : "",
        });
        await refreshReviewsAndCourseMeta();
        const refreshedFeedback = document.getElementById("reviewFormFeedback");
        if (refreshedFeedback) {
            refreshedFeedback.textContent = "Your review has been saved!";
            refreshedFeedback.style.color = "#16a34a";
        }
    } catch (err) {
        if (feedbackEl) {
            feedbackEl.textContent = err.message;
            feedbackEl.style.color = "#dc2626";
        }
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

async function handleDeleteOwnReview() {
    try {
        await apiRequest(`/courses/${courseId}/reviews/me`, "DELETE");
        await refreshReviewsAndCourseMeta();
    } catch (err) {
        alert(err.message);
    }
}

async function handleDeleteReview(reviewId) {
    try {
        await apiRequest(`/courses/${courseId}/reviews/${reviewId}`, "DELETE");
        await refreshReviewsAndCourseMeta();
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
window.handleDeleteReview = handleDeleteReview;

window.addEventListener("lms:auth-changed", () => {
    loadCourseDetails();
});

loadCourseDetails();
