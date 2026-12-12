const form = document.getElementById("createCourseForm");
const message = document.getElementById("message");
const editCourseId = Number(new URLSearchParams(window.location.search).get("id")) || null;

const VALID_TYPES = ["Document", "Video", "Quiz", "Assignment"];

function showFormMessage(text, isError = false) {
    if (!message) return;
    message.textContent = text;
    message.style.color = isError ? "#dc2626" : "#16a34a";
}

function parseMaterialLine(rawLine, index) {
    const line = rawLine.trim();
    let title = line;
    let material_type = "Document";
    let resource_url = `#lesson-${index + 1}`;

    if (line.includes("|")) {
        const parts = line.split("|").map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 3) {
            title = parts[0];
            const matchedType = VALID_TYPES.find(
                (t) => t.toLowerCase() === parts[1].toLowerCase()
            );
            material_type = matchedType || "Document";
            resource_url = parts.slice(2).join("|");
            return { title, material_type, resource_url };
        }
        if (parts.length === 2) {
            title = parts[0];
            resource_url = parts[1];
            return { title, material_type, resource_url };
        }
    }

    const urlMatch = line.match(/(https?:\/\/\S+)/i);
    if (urlMatch) {
        resource_url = urlMatch[1];
        const withoutUrl = line
            .replace(urlMatch[0], "")
            .replace(/[-–—:|]+\s*$/, "")
            .trim();
        title = withoutUrl || `Resource ${index + 1}`;
        if (/youtube\.com|youtu\.be|\.mp4|vimeo\.com/i.test(resource_url)) {
            material_type = "Video";
        }
    } else if (/quiz/i.test(title)) {
        material_type = "Quiz";
    } else if (/assignment|exercise|project/i.test(title)) {
        material_type = "Assignment";
    }

    return { title, material_type, resource_url };
}

async function guardAndPrefillCourseForm() {
    // Wait for authoritative user & role verification from backend
    const verifiedUser = await waitForVerifiedSession();

    if (!verifiedUser || !verifiedUser.id) {
        const nextUrl = encodeURIComponent(
            `course-form.html${window.location.search}`
        );
        window.location.href = `login.html?next=${nextUrl}`;
        return;
    }

    if (!canCreateCourses(verifiedUser)) {
        // Ordinary 'user' role cannot access course creation/editing interface
        window.location.href = "dashboard.html";
        return;
    }

    const instructorSelect = document.getElementById("instructorSelect");
    if (instructorSelect && isAdminUser(verifiedUser)) {
        try {
            const users = await apiRequest("/auth/users");
            const instructors = (users || []).filter(
                (u) => String(u.role).toLowerCase() === "instructor"
            );
            instructorSelect.innerHTML =
                `<option value="${verifiedUser.id}">Myself (${esc(verifiedUser.full_name)})</option>` +
                instructors
                    .map(
                        (inst) =>
                            `<option value="${inst.id}">${esc(inst.full_name)} (${esc(inst.email)})</option>`
                    )
                    .join("");
        } catch (_) {
            // Keep default option if user fetch fails
        }
    }

    if (!editCourseId) return;

    const heading = document.querySelector(".welcome h1");
    const submitBtn = form.querySelector('button[type="submit"]');
    const materialsInput = document.getElementById("materials");

    if (heading) heading.textContent = "Edit Course 📚";
    if (submitBtn) submitBtn.textContent = "Save Changes";
    if (materialsInput) {
        materialsInput.required = false;
        materialsInput.placeholder =
            "Optional: enter additional learning materials to append, one per line";
    }

    try {
        const course = await apiRequest(`/courses/${editCourseId}`);
        if (!canManageCourse(course, verifiedUser)) {
            window.location.href = `course-details.html?id=${editCourseId}`;
            return;
        }
        document.getElementById("title").value = course.title || "";
        document.getElementById("description").value = course.description || "";
        document.getElementById("category").value = course.category || "";
        if (instructorSelect && course.instructor_id) {
            instructorSelect.value = String(course.instructor_id);
        }
    } catch (err) {
        showFormMessage(`Unable to load course: ${err.message}`, true);
    }
}

form.addEventListener("submit", async function (event) {
    event.preventDefault();
    showFormMessage("");

    const user = await waitForVerifiedSession();
    if (!user || !canCreateCourses(user)) {
        window.location.href = "dashboard.html";
        return;
    }

    const title = document.getElementById("title").value.trim();
    const description = document.getElementById("description").value.trim();
    const category = document.getElementById("category").value.trim();
    const materialLines = document
        .getElementById("materials")
        .value.split("\n")
        .map((item) => item.trim())
        .filter(Boolean);

    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
        let targetCourseId = editCourseId;

        const instructorSelect = document.getElementById("instructorSelect");
        const chosenInstructorId =
            isAdminUser(user) && instructorSelect && instructorSelect.value
                ? Number(instructorSelect.value)
                : user.id;

        if (editCourseId) {
            const updatePayload = {
                title,
                description,
                category: category || null,
            };
            if (isAdminUser(user)) {
                updatePayload.instructor_id = chosenInstructorId;
            }
            await apiRequest(`/courses/${editCourseId}`, "PUT", updatePayload);
        } else {
            const createdCourse = await apiRequest("/courses", "POST", {
                title,
                description,
                category: category || null,
                instructor_id: chosenInstructorId,
            });
            targetCourseId = createdCourse.id;
        }

        for (let i = 0; i < materialLines.length; i++) {
            const matPayload = parseMaterialLine(materialLines[i], i);
            await apiRequest(
                `/courses/${targetCourseId}/materials`,
                "POST",
                matPayload
            );
        }

        showFormMessage(
            editCourseId
                ? "Course updated successfully!"
                : "Course created successfully!"
        );

        if (!editCourseId) {
            form.reset();
        }

        setTimeout(() => {
            window.location.href = `course-details.html?id=${targetCourseId}`;
        }, 900);
    } catch (err) {
        showFormMessage(err.message, true);
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
});

guardAndPrefillCourseForm();
